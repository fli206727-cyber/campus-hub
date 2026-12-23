'use strict';
/** routes/users.js — 当前用户资料、积分流水、收藏、消息、修改密码 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, toUser, toItem } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { authRequired } = require('../middleware/auth');
const { tx, addLedger } = require('../lib/tx');

const router = express.Router();
router.use(authRequired);

function currentUser(req) {
  return toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id));
}

function userLedger(userId, limit) {
  return db.prepare(
    'SELECT id, user_id, delta, title, type, balance, ref, created_at FROM ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
  ).all(userId, limit || 100).map((r) => ({
    id: r.id, userId: r.user_id, delta: r.delta, title: r.title, type: r.type,
    balance: r.balance, ref: r.ref, date: r.created_at
  }));
}

function userFavorites(userId) {
  const rows = db.prepare(
    'SELECT i.* FROM favorites f JOIN items i ON i.id = f.item_id WHERE f.user_id = ? ORDER BY f.created_at DESC'
  ).all(userId);
  return rows.map(toItem);
}

function userMessages(userId) {
  return db.prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId)
    .map((m) => ({ id: m.id, title: m.title, body: m.body, read: !!m.read, date: m.created_at }));
}

router.get('/me', wrap((req, res) => {
  const user = currentUser(req);
  ok(res, {
    user,
    ledger: userLedger(user.id),
    favorites: userFavorites(user.id),
    messages: userMessages(user.id)
  });
}));

// 修改姓名：同步更新该用户发布条目的展示名
router.patch('/me', wrap((req, res) => {
  const name = String((req.body || {}).username || '').trim();
  if (name.length < 2 || name.length > 20) throw new ApiError(400, '姓名长度需为 2–20 个字符', 'INVALID_USERNAME');
  const dup = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(name, req.user.id);
  if (dup) throw new ApiError(409, '该姓名已被使用', 'DUPLICATE_USERNAME');
  tx(() => {
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, req.user.id);
    db.prepare('UPDATE items SET owner_name = ? WHERE owner_id = ?').run(name, req.user.id);
  });
  ok(res, { user: currentUser(req) }, '姓名已更新');
}));

router.post('/me/password', wrap((req, res) => {
  const oldPassword = String((req.body || {}).oldPassword || '').trim();
  const newPassword = String((req.body || {}).newPassword || '').trim();
  if (newPassword.length < 6 || newPassword.length > 32) {
    throw new ApiError(400, '新密码长度需为 6–32 位', 'INVALID_PASSWORD');
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(oldPassword, row.password_hash)) {
    throw new ApiError(400, '原密码不正确', 'BAD_PASSWORD');
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), req.user.id);
  ok(res, null, '密码已修改');
}));

router.get('/me/ledger', wrap((req, res) => {
  ok(res, { ledger: userLedger(req.user.id) });
}));

router.get('/me/favorites', wrap((req, res) => {
  ok(res, { favorites: userFavorites(req.user.id) });
}));

// 收藏 / 取消收藏（toggle）
router.post('/me/favorites/:itemId', wrap((req, res) => {
  const itemId = String(req.params.itemId);
  const item = db.prepare('SELECT id FROM items WHERE id = ?').get(itemId);
  if (!item) throw new ApiError(404, '条目不存在', 'NOT_FOUND');
  const existing = db.prepare('SELECT 1 AS x FROM favorites WHERE user_id = ? AND item_id = ?').get(req.user.id, itemId);
  let favorited;
  if (existing) {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND item_id = ?').run(req.user.id, itemId);
    favorited = false;
  } else {
    db.prepare('INSERT INTO favorites (user_id, item_id, created_at) VALUES (?, ?, ?)').run(req.user.id, itemId, now());
    favorited = true;
  }
  ok(res, { itemId, favorited }, favorited ? '已收藏' : '已取消收藏');
}));

router.get('/me/messages', wrap((req, res) => {
  ok(res, { messages: userMessages(req.user.id) });
}));

router.post('/me/messages/:id/read', wrap((req, res) => {
  const r = db.prepare('UPDATE messages SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (!r.changes) throw new ApiError(404, '消息不存在', 'NOT_FOUND');
  ok(res, null);
}));

module.exports = router;
