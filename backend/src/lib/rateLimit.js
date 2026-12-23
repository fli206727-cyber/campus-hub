'use strict';
/**
 * rateLimit.js — 内存限流（零依赖）
 * 1) 登录失败限流：以「IP + 账号」为键统计失败次数，10 分钟窗口内最多允许 10 次失败，
 *    超出后后续登录直接返回 429，登录成功后清零。仅用于防爆破，不落库。
 * 2) 通用接口频率限制：hit(scope, key, limit, windowMs) 滑动窗口计数每次请求
 *    （不区分成功 / 失败），超限由 limitMiddleware 返回 429 TOO_MANY_REQUESTS + Retry-After。
 */
const { ApiError } = require('./http');

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 10;
const MAX_KEYS = 500;

/** key = IP|account（账号统一小写，避免大小写绕过） */
const attempts = new Map();

function keyOf(ip, account) {
  return String(ip || 'unknown') + '|' + String(account || '').trim().toLowerCase();
}

function prune(list, nowTs) {
  return list.filter((t) => nowTs - t < WINDOW_MS);
}

/** 清理过期 key（Map 过大时调用，避免内存无限增长） */
function sweep(nowTs) {
  attempts.forEach((list, key) => {
    if (!prune(list, nowTs).length) attempts.delete(key);
  });
}

/**
 * 检查是否已被限流
 * @returns {{blocked:boolean, retryAfterSec:number}}
 */
function check(ip, account) {
  const key = keyOf(ip, account);
  const nowTs = Date.now();
  const list = prune(attempts.get(key) || [], nowTs);
  if (!list.length) {
    attempts.delete(key);
    return { blocked: false, retryAfterSec: 0 };
  }
  attempts.set(key, list);
  if (list.length >= MAX_FAILS) {
    const oldest = list[0]; // 窗口内最早一次失败：它滑出窗口后才解除限制
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (nowTs - oldest)) / 1000))
    };
  }
  return { blocked: false, retryAfterSec: 0 };
}

/** 记录一次登录失败，返回窗口内的失败次数 */
function fail(ip, account) {
  const key = keyOf(ip, account);
  const nowTs = Date.now();
  const list = prune(attempts.get(key) || [], nowTs);
  list.push(nowTs);
  attempts.set(key, list);
  if (attempts.size > MAX_KEYS) sweep(nowTs);
  return list.length;
}

/** 登录成功后清零该账号的失败计数 */
function reset(ip, account) {
  attempts.delete(keyOf(ip, account));
}

/* ------------------------------ 通用接口频率限制 ------------------------------ */

const MAX_HIT_KEYS = 2000;
/** 通用计数：key = scope|维度 → { times: 请求时间戳列表, win: 窗口毫秒 } */
const hits = new Map();

/** 清理过期的计数 key（Map 过大时调用，避免内存无限增长） */
function sweepHits(nowTs) {
  hits.forEach((entry, key) => {
    if (!entry.times.some((t) => nowTs - t < entry.win)) hits.delete(key);
  });
}

/**
 * 记录一次请求并判断是否超出限额（滑动窗口；超限请求不再计入，旧请求滑出窗口后自动恢复）
 * @param {string} scope 计数分组（如 register / feedback / messages）
 * @param {string} key 计数维度（如 IP 或 IP|用户id）
 * @param {number} limit 窗口内允许的最大请求数
 * @param {number} windowMs 窗口长度（毫秒，缺省 10 分钟）
 * @returns {{allowed:boolean, retryAfterSec:number}}
 */
function hit(scope, key, limit, windowMs) {
  const fullKey = String(scope || 'api') + '|' + String(key === undefined || key === null ? 'unknown' : key);
  const win = windowMs > 0 ? windowMs : WINDOW_MS;
  const nowTs = Date.now();
  const entry = hits.get(fullKey) || { times: [], win };
  entry.win = win;
  entry.times = entry.times.filter((t) => nowTs - t < win);
  if (entry.times.length >= limit) {
    hits.set(fullKey, entry);
    const oldest = entry.times[0];
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((win - (nowTs - oldest)) / 1000)) };
  }
  entry.times.push(nowTs);
  hits.set(fullKey, entry);
  if (hits.size > MAX_HIT_KEYS) sweepHits(nowTs);
  return { allowed: true, retryAfterSec: 0 };
}

/** 取请求来源 IP（优先 req.ip，其次 socket 地址） */
function ipOf(req) {
  return (req && (req.ip || (req.socket && req.socket.remoteAddress))) || 'unknown';
}

/**
 * 路由中间件：按 scope + 维度限流，超限时返回 429 TOO_MANY_REQUESTS 并带 Retry-After 秒数
 * @param {string} scope 计数分组
 * @param {number} limit 窗口内最大请求数
 * @param {number} windowMs 窗口长度（毫秒）
 * @param {(req:object)=>string} [keyFn] 计数维度，缺省按 IP
 */
function limitMiddleware(scope, limit, windowMs, keyFn) {
  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : ipOf(req);
    const result = hit(scope, key, limit, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return next(new ApiError(429, '操作过于频繁，请稍后重试', 'TOO_MANY_REQUESTS'));
    }
    return next();
  };
}

module.exports = { check, fail, reset, hit, ipOf, limitMiddleware, WINDOW_MS, MAX_FAILS };
