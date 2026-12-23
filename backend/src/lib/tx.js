'use strict';
/** tx.js — 事务、积分账本、审计日志的共享助手 */
const { db, now, uid } = require('../db');
const { ApiError } = require('./http');

/** 同步事务包装（node:sqlite 为同步 API） */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (e) { /* ignore */ }
    throw err;
  }
}

/**
 * 记一笔积分变动并更新余额
 * @returns {{balance:number, entry:object}} 余额不足时抛 400
 */
function addLedger(userId, delta, title, type, ref) {
  const row = db.prepare('SELECT id, points FROM users WHERE id = ?').get(userId);
  if (!row) throw new ApiError(404, '目标用户不存在', 'USER_NOT_FOUND');
  const balance = row.points + delta;
  if (balance < 0) throw new ApiError(400, '积分不足，无法完成抵扣', 'INSUFFICIENT_POINTS');
  const entry = {
    id: uid('TX'),
    userId,
    delta,
    title: title || '积分变动',
    type: type || 'other',
    balance,
    ref: ref || null,
    date: now()
  };
  db.prepare('UPDATE users SET points = ? WHERE id = ?').run(balance, userId);
  db.prepare(
    'INSERT INTO ledger (id, user_id, delta, title, type, balance, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(entry.id, userId, delta, entry.title, entry.type, balance, entry.ref, entry.date);
  return { balance, entry };
}

/** 写审计日志：管理员的后台操作必须留痕 */
function audit(actor, action, targetType, targetId, detail) {
  db.prepare(
    'INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    uid('A'),
    actor ? actor.id : null,
    actor ? actor.username : 'system',
    actor ? actor.role : 'system',
    action,
    targetType || null,
    targetId != null ? String(targetId) : null,
    detail ? (typeof detail === 'string' ? detail : JSON.stringify(detail)) : null,
    now()
  );
}

module.exports = { tx, addLedger, audit };
