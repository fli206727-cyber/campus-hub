'use strict';
/**
 * rateLimit.js — 登录失败限流（零依赖内存实现）
 * 以「IP + 账号」为键统计失败次数：10 分钟窗口内最多允许 10 次失败，
 * 超出后后续登录直接返回 429，登录成功后清零。仅用于防爆破，不落库。
 */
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

module.exports = { check, fail, reset, WINDOW_MS, MAX_FAILS };
