'use strict';
/** routes/auth.js — 注册 / 登录 / 当前用户（注册与登录均校验「注册名单」配对） */
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, uid, toUser } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { signToken, authRequired } = require('../middleware/auth');
const { ROLES, PERMISSIONS, can } = require('../lib/roles');
const { PRICING } = require('../lib/constants');
const { tx, addLedger } = require('../lib/tx');
const rateLimit = require('../lib/rateLimit');

const router = express.Router();

/** 未在注册名单 / 姓名与学号不匹配时的统一文案 */
const NOT_IN_ROSTER_MESSAGE = '姓名与学号 / 工号不匹配，未在注册名单中。请联系辅导员、所在学院或相关职能部门（管理员）核对后重试。';
const IDENTITY_MISMATCH_MESSAGE = '该账号的姓名与学号 / 工号不在注册名单中，请联系辅导员或管理员核对。';

function validateUsername(name) {
  const v = String(name || '').trim();
  if (v.length < 2 || v.length > 20) throw new ApiError(400, '姓名长度需为 2–20 个字符', 'INVALID_USERNAME');
  return v;
}

/** 学号 / 工号统一 11 位数字 */
function validateStudentId(sid) {
  const v = String(sid || '').trim();
  if (!/^\d{11}$/.test(v)) throw new ApiError(400, '学号 / 工号需为 11 位数字', 'INVALID_STUDENT_ID');
  return v;
}

/** 用户可见的权限点列表 */
function permissionsOf(role) {
  return PERMISSIONS.filter((p) => can(role, p.key)).map((p) => p.key);
}

/** 按「姓名 + 编码」精确查找注册名单行 */
function findRosterEntry(name, code) {
  return db.prepare('SELECT * FROM roster WHERE name = ? AND code = ?').get(String(name || '').trim(), String(code || '').trim());
}

/** 登录 IP：x-forwarded-for 有值时取首个地址，否则 req.ip */
function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  const first = xff ? String(xff).split(',')[0].trim() : '';
  return first || req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

/**
 * 登录名单准入：以学号 / 工号为锚点，名单行的姓名与当前姓名一致，
 * 或该名单行已绑定到当前账号（改名时同步写入 used_by）均视为通过。
 */
function rosterAllowsLogin(row) {
  return !!db.prepare('SELECT id FROM roster WHERE code = ? AND (name = ? OR used_by = ?)')
    .get(String(row.student_id || '').trim(), String(row.username || '').trim(), row.id);
}

// 注册：姓名 + 11 位学号 / 工号（须与注册名单精确匹配），密码默认等于学号 / 工号
// 频率限制：同一 IP 10 分钟最多 20 次注册请求（请求进入即计数，校验失败也计）
router.post('/register', rateLimit.limitMiddleware('register', 20, rateLimit.WINDOW_MS), wrap((req, res) => {
  const username = validateUsername(req.body.username);
  const studentId = validateStudentId(req.body.studentId);
  const rawPassword = String(req.body.password || studentId).trim();
  if (rawPassword.length < 6 || rawPassword.length > 32) {
    throw new ApiError(400, '密码长度需为 6–32 位', 'INVALID_PASSWORD');
  }

  // 已注册过（同名或同编码）直接拒绝
  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR student_id = ?').get(username, studentId);
  if (exists) throw new ApiError(409, '该姓名或学号 / 工号已注册，请直接登录', 'ALREADY_EXISTS');

  // 注册名单唯一准入：姓名 + 11 位编码必须精确命中一条记录
  const entry = findRosterEntry(username, studentId);
  if (!entry) throw new ApiError(400, NOT_IN_ROSTER_MESSAGE, 'NOT_IN_ROSTER');
  if (entry.used_by) throw new ApiError(409, '该姓名或学号 / 工号已注册，请直接登录', 'ALREADY_EXISTS');

  const role = entry.role || (entry.kind === 'admin' ? ROLES.ADMIN : ROLES.USER);
  const id = uid('u');
  const ts = now();
  const result = tx(() => {
    db.prepare(`
      INSERT INTO users (id, username, student_id, password_hash, role, identity, identity_label, status, points, credit, tasks_done, joined, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, 5.0, 0, ?, ?)
    `).run(id, username, studentId, bcrypt.hashSync(rawPassword, 10), role, entry.kind || 'student', entry.title || '', ts.slice(0, 10), ts);
    // 名单行标记为已使用，防止同一名额被重复注册
    db.prepare('UPDATE roster SET used_by = ?, used_at = ? WHERE id = ?').run(id, ts, entry.id);
    addLedger(id, PRICING.SIGNUP_BONUS, '新同学报到礼', 'bonus', null);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  });
  const user = toUser(result);
  ok(res, { token: signToken(user), user, permissions: permissionsOf(user.role) }, '注册成功，已赠送 ' + PRICING.SIGNUP_BONUS + ' 积分');
}));

// 登录：支持姓名或学号 / 工号 + 密码；封禁账号拒绝登录；姓名 + 编码须仍在名单中；同一 IP + 账号失败过多限流
router.post('/login', wrap((req, res) => {
  const account = String(req.body.username || '').trim();
  const password = String(req.body.password || '').trim();
  if (!account || !password) throw new ApiError(400, '请填写姓名（或学号 / 工号）与密码', 'MISSING_FIELDS');

  const ip = clientIp(req);
  const limit = rateLimit.check(ip, account);
  if (limit.blocked) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    throw new ApiError(429, '登录尝试次数过多，请 10 分钟后再试', 'TOO_MANY_ATTEMPTS');
  }

  const row = db.prepare('SELECT * FROM users WHERE username = ? OR student_id = ?').get(account, account);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    rateLimit.fail(ip, account);
    throw new ApiError(401, '姓名 / 学号 / 工号或密码不正确，请重试', 'BAD_CREDENTIALS');
  }
  if (row.status !== 'active') {
    throw new ApiError(403, '该账号已被封禁，请联系管理员', 'ACCOUNT_BANNED');
  }
  if (!rosterAllowsLogin(row)) {
    throw new ApiError(403, IDENTITY_MISMATCH_MESSAGE, 'IDENTITY_MISMATCH');
  }
  rateLimit.reset(ip, account);
  const user = toUser(row);
  ok(res, { token: signToken(user), user, permissions: permissionsOf(user.role) }, '登录成功');
}));

// 当前登录用户（刷新页面后恢复会话）
router.get('/me', authRequired, wrap((req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const user = toUser(row);
  ok(res, { user, permissions: permissionsOf(user.role) });
}));

// 登出：JWT 无状态，客户端丢弃 token 即可；这里只做统一回应
router.post('/logout', authRequired, wrap((req, res) => {
  ok(res, null, '已退出登录');
}));

module.exports = router;
module.exports.permissionsOf = permissionsOf;
module.exports.NOT_IN_ROSTER_MESSAGE = NOT_IN_ROSTER_MESSAGE;
module.exports.IDENTITY_MISMATCH_MESSAGE = IDENTITY_MISMATCH_MESSAGE;
