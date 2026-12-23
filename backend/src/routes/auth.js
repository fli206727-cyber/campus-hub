'use strict';
/** routes/auth.js — 注册 / 登录 / 当前用户 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, uid, toUser } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { signToken, authRequired } = require('../middleware/auth');
const { ROLES, PERMISSIONS, can } = require('../lib/roles');
const { PRICING } = require('../lib/constants');
const { tx, addLedger } = require('../lib/tx');

const router = express.Router();

function validateUsername(name) {
  const v = String(name || '').trim();
  if (v.length < 2 || v.length > 20) throw new ApiError(400, '姓名长度需为 2–20 个字符', 'INVALID_USERNAME');
  return v;
}

function validateStudentId(sid) {
  const v = String(sid || '').trim();
  if (!/^\d{6,12}$/.test(v)) throw new ApiError(400, '学号需为 6–12 位数字', 'INVALID_STUDENT_ID');
  return v;
}

/** 用户可见的权限点列表 */
function permissionsOf(role) {
  return PERMISSIONS.filter((p) => can(role, p.key)).map((p) => p.key);
}

// 注册：姓名 + 学号，密码默认等于学号（与前端离线版规则一致）
router.post('/register', wrap((req, res) => {
  const username = validateUsername(req.body.username);
  const studentId = validateStudentId(req.body.studentId);
  const rawPassword = String(req.body.password || studentId).trim();
  if (rawPassword.length < 6 || rawPassword.length > 32) {
    throw new ApiError(400, '密码长度需为 6–32 位', 'INVALID_PASSWORD');
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR student_id = ?').get(username, studentId);
  if (exists) throw new ApiError(409, '该姓名或学号已注册，请直接登录', 'ALREADY_EXISTS');

  const id = uid('u');
  const ts = now();
  const result = tx(() => {
    db.prepare(`
      INSERT INTO users (id, username, student_id, password_hash, role, status, points, credit, tasks_done, joined, created_at)
      VALUES (?, ?, ?, ?, 'user', 'active', 0, 5.0, 0, ?, ?)
    `).run(id, username, studentId, bcrypt.hashSync(rawPassword, 10), ts.slice(0, 10), ts);
    addLedger(id, PRICING.SIGNUP_BONUS, '新同学报到礼', 'bonus', null);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  });
  const user = toUser(result);
  ok(res, { token: signToken(user), user, permissions: permissionsOf(user.role) }, '注册成功，已赠送 ' + PRICING.SIGNUP_BONUS + ' 积分');
}));

// 登录：支持姓名或学号 + 密码；封禁账号拒绝登录
router.post('/login', wrap((req, res) => {
  const account = String(req.body.username || '').trim();
  const password = String(req.body.password || '').trim();
  if (!account || !password) throw new ApiError(400, '请填写姓名（或学号）与密码', 'MISSING_FIELDS');

  const row = db.prepare('SELECT * FROM users WHERE username = ? OR student_id = ?').get(account, account);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    throw new ApiError(401, '姓名 / 学号或密码不正确，请重试', 'BAD_CREDENTIALS');
  }
  if (row.status !== 'active') {
    throw new ApiError(403, '该账号已被封禁，请联系管理员', 'ACCOUNT_BANNED');
  }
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
