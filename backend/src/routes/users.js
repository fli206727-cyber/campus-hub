'use strict';
/** routes/users.js — 当前用户资料、积分流水、收藏、消息、修改密码 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, toUser, toItem } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { authRequired } = require('../middleware/auth');
const { tx, addLedger, audit } = require('../lib/tx');
const { uid } = require('../db');

const router = express.Router();
router.use(authRequired);

const RENAME_STATUS_LABELS = { pending: '待审核', approved: '已通过', rejected: '已拒绝' };

function toRenameRequest(r) {
  if (!r) return null;
  return {
    id: r.id,
    userId: r.user_id,
    oldName: r.old_name,
    newName: r.new_name,
    reason: r.reason || '',
    status: r.status,
    statusLabel: RENAME_STATUS_LABELS[r.status] || r.status,
    reviewNote: r.review_note || '',
    reviewedBy: r.reviewed_by || null,
    reviewedAt: r.reviewed_at || null,
    createdAt: r.created_at
  };
}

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
  // 本人收藏夹里自己的匿名条目同样展示真实发布者
  return rows.map((row) => toItem(row, { reveal: row.owner_id === userId }));
}

function userMessages(userId) {
  return db.prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId)
    .map((m) => ({ id: m.id, title: m.title, body: m.body, read: !!m.read, date: m.created_at }));
}

function userRenameRequests(userId) {
  return db.prepare(
    'SELECT * FROM rename_requests WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20'
  ).all(userId).map(toRenameRequest);
}

router.get('/me', wrap((req, res) => {
  const user = currentUser(req);
  ok(res, {
    user,
    ledger: userLedger(user.id),
    favorites: userFavorites(user.id),
    messages: userMessages(user.id),
    renameRequests: userRenameRequests(user.id)
  });
}));

/**
 * 提交改名申请：不立即生效，需管理员在后台审核通过后才更新 users / items / roster。
 * 提交时先做一次重名与名单冲突预检，避免明显不可通过的申请进入队列。
 */
function submitRenameRequest(req, res) {
  const body = req.body || {};
  const name = String(body.username || '').trim();
  const reason = String(body.reason || '').trim().slice(0, 100);
  if (name.length < 2 || name.length > 20) throw new ApiError(400, '姓名长度需为 2–20 个字符', 'INVALID_USERNAME');
  const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!me) throw new ApiError(404, '用户不存在', 'USER_NOT_FOUND');
  if (name === me.username) throw new ApiError(400, '新姓名与当前姓名相同，无需修改', 'SAME_USERNAME');
  // 注册名单内其他人员（未被本人绑定的记录）已占用该姓名 → 拒绝，防止冒名顶替或名单重名
  const rosterDup = db.prepare('SELECT id FROM roster WHERE name = ? AND (used_by IS NULL OR used_by != ?)').get(name, req.user.id);
  if (rosterDup) throw new ApiError(409, '该姓名与注册名单中的其他人员冲突，请换一个姓名', 'DUPLICATE_ROSTER_NAME');
  const dup = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(name, req.user.id);
  if (dup) throw new ApiError(409, '该姓名已被使用', 'DUPLICATE_USERNAME');
  const pending = db.prepare("SELECT id FROM rename_requests WHERE user_id = ? AND status = 'pending'").get(req.user.id);
  if (pending) {
    throw new ApiError(409, '你有一条待审核的改名申请，请等待管理员处理后再提交', 'PENDING_RENAME_EXISTS');
  }
  const id = uid('RN');
  const ts = now();
  tx(() => {
    db.prepare(
      'INSERT INTO rename_requests (id, user_id, old_name, new_name, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, req.user.id, me.username, name, reason, 'pending', ts);
    audit(req.user, 'rename.request', 'rename', id, { from: me.username, to: name, reason });
  });
  const request = toRenameRequest(db.prepare('SELECT * FROM rename_requests WHERE id = ?').get(id));
  ok(res, { request, pending: true }, '改名申请已提交，等待管理员审核');
}

// 修改姓名（提交申请，等待管理员审核）
router.patch('/me', wrap(submitRenameRequest));
router.post('/me/rename', wrap(submitRenameRequest));

router.get('/me/renames', wrap((req, res) => {
  ok(res, { renameRequests: userRenameRequests(req.user.id) });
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
