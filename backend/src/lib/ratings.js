'use strict';
/** lib/ratings.js — 信用评价创建与序列化（供 items / ratings / admin 路由复用） */
const { db, now, uid, completedParticipants, creditOf } = require('../db');
const { ok, ApiError } = require('./http');
const { tx, audit } = require('./tx');

/** 公开评价对象（opts.hideFrom 隐藏匿名条目评价者姓名；opts.includeTo 供后台展示双方） */
function serializeRating(r, opts) {
  opts = opts || {};
  const from = db.prepare('SELECT username FROM users WHERE id = ?').get(r.from_user_id);
  const to = db.prepare('SELECT username FROM users WHERE id = ?').get(r.to_user_id);
  const item = db.prepare('SELECT title FROM items WHERE id = ?').get(r.item_id);
  const out = {
    id: r.id,
    itemId: r.item_id,
    itemTitle: item ? item.title : '',
    score: r.score,
    comment: r.comment || '',
    createdAt: r.created_at,
    fromId: r.from_user_id,
    toId: r.to_user_id,
    fromName: opts.hideFrom ? '匿名同学' : (from ? from.username : '匿名同学')
  };
  if (opts.includeTo) out.toName = to ? to.username : '';
  return out;
}

/** POST /api/items/:id/rating 的处理函数（由 items.js 以 wrap 挂载） */
function createRating(req, res) {
  const body = req.body || {};
  const score = body.score;
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new ApiError(400, '评分必须为 1–5 的整数', 'INVALID_SCORE');
  }
  const comment = String(body.comment || '').trim();
  if (comment.length > 200) throw new ApiError(400, '评价内容最多 200 字', 'INVALID_COMMENT');

  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '条目不存在', 'NOT_FOUND');
  const participants = completedParticipants(row);
  if (!participants || !participants[0] || !participants[1]) {
    throw new ApiError(409, '该条目尚未完成，不能评价', 'NOT_COMPLETED');
  }
  if (participants.indexOf(req.user.id) === -1) {
    throw new ApiError(403, '只有交易双方可以评价', 'NOT_PARTICIPANT');
  }
  const toUserId = participants[0] === req.user.id ? participants[1] : participants[0];
  if (!toUserId || toUserId === req.user.id) {
    throw new ApiError(400, '不能评价自己', 'CANNOT_RATE_SELF');
  }
  const existing = db.prepare('SELECT id FROM ratings WHERE item_id = ? AND from_user_id = ?').get(row.id, req.user.id);
  if (existing) throw new ApiError(409, '你已评价过该条目，不能重复评价', 'ALREADY_RATED');

  const id = uid('RA');
  const ts = now();
  tx(() => {
    db.prepare(
      'INSERT INTO ratings (id, item_id, from_user_id, to_user_id, score, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, row.id, req.user.id, toUserId, score, comment, ts);
    audit(req.user, 'rating.create', 'rating', id, { itemId: row.id, score, toUserId });
  });
  const rating = db.prepare('SELECT * FROM ratings WHERE id = ?').get(id);
  ok(res, { rating: serializeRating(rating), credit: creditOf(toUserId) }, '评价成功');
}

module.exports = { createRating, serializeRating };
