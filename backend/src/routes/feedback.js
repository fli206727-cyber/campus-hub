'use strict';
/** routes/feedback.js — 反馈提交（游客可提交）与我的反馈 */
const express = require('express');
const { db, now, uid } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { authRequired } = require('../middleware/auth');
const rateLimit = require('../lib/rateLimit');

const router = express.Router();

// 反馈提交：同一 IP 10 分钟最多 15 次（防止刷反馈），请求进入即计数（校验失败也计）
router.post('/', rateLimit.limitMiddleware('feedback', 15, rateLimit.WINDOW_MS), wrap((req, res) => {
  const body = req.body || {};
  const content = String(body.content || '').trim();
  if (content.length < 5 || content.length > 500) {
    throw new ApiError(400, '反馈内容需为 5–500 个字符', 'INVALID_CONTENT');
  }
  const name = String(body.name || '').trim().slice(0, 20) || (req.user ? req.user.username : '匿名同学');
  const contact = String(body.contact || '').trim().slice(0, 50);
  const type = String(body.type || '其他').trim().slice(0, 20);
  const id = uid('F');
  db.prepare(
    'INSERT INTO feedback (id, user_id, name, contact, type, content, status, reply, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, req.user ? req.user.id : null, name, contact, type, content, '待处理', null, now());
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(id);
  ok(res, { feedback: serialize(row) }, '反馈已提交，感谢你的建议');
}));

router.get('/mine', authRequired, wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM feedback WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  ok(res, { feedback: rows.map(serialize) });
}));

function serialize(r) {
  return {
    id: r.id, userId: r.user_id, name: r.name, contact: r.contact, type: r.type,
    content: r.content, status: r.status, reply: r.reply, date: r.created_at
  };
}

module.exports = router;
module.exports.serialize = serialize;
