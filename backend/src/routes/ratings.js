'use strict';
/** routes/ratings.js — 公开评价列表（支持 userId / itemId / fromUserId 组合过滤与匿名保护） */
const express = require('express');
const { db, completedParticipants, creditOf } = require('../db');
const { ok, wrap } = require('../lib/http');
const { isAdmin } = require('../middleware/auth');
const { serializeRating } = require('../lib/ratings');

const router = express.Router();

router.get('/', wrap((req, res) => {
  const where = [];
  const params = [];
  const userId = String(req.query.userId || '').trim();
  const itemId = String(req.query.itemId || '').trim();
  const fromUserId = String(req.query.fromUserId || '').trim();
  if (userId) { where.push('r.to_user_id = ?'); params.push(userId); }
  if (itemId) { where.push('r.item_id = ?'); params.push(itemId); }
  if (fromUserId) { where.push('r.from_user_id = ?'); params.push(fromUserId); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.prepare(
    'SELECT r.*, i.anonymous AS item_anonymous, i.type AS item_type, i.status AS item_status, i.owner_id AS item_owner_id, i.extra AS item_extra ' +
    'FROM ratings r LEFT JOIN items i ON i.id = r.item_id ' + whereSql + ' ORDER BY r.created_at DESC, r.id DESC LIMIT 200'
  ).all(...params);
  const viewer = req.user ? req.user.id : null;
  const ratings = rows.map((r) => {
    let hideFrom = false;
    if (r.item_anonymous) {
      const participants = completedParticipants({
        type: r.item_type, status: r.item_status, owner_id: r.item_owner_id, extra: r.item_extra
      }) || [];
      const canSee = !!viewer && (isAdmin(req.user) || viewer === r.from_user_id || participants.indexOf(viewer) !== -1);
      hideFrom = !canSee;
    }
    return serializeRating(r, { hideFrom });
  });
  ok(res, userId ? { ratings, credit: creditOf(userId) } : { ratings });
}));

module.exports = router;
