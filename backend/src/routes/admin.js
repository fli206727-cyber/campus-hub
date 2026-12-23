'use strict';
/**
 * routes/admin.js — 管理后台接口
 * 权限分层：
 *   admin      → 内容审核、用户封禁/解封、积分调整、反馈处理、统计、日志
 *   superadmin → 额外可任命/撤销管理员、删除用户
 * 所有写操作都会写入 audit_logs 审计日志。
 */
const express = require('express');
const { db, now, toUser, toItem } = require('../db');
const { ok, wrap, ApiError, intParam } = require('../lib/http');
const { authRequired, requirePerm, isAdmin } = require('../middleware/auth');
const { ROLES, ROLE_LABELS, can } = require('../lib/roles');
const { TYPES, STATUSES, PRICING } = require('../lib/constants');
const pricing = require('../lib/pricing');
const { tx, addLedger, audit } = require('../lib/tx');

const router = express.Router();
router.use(authRequired);

function getUserRow(id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(String(id));
  if (!row) throw new ApiError(404, '用户不存在', 'USER_NOT_FOUND');
  return row;
}

/* ------------------------------ 统计 ------------------------------ */

router.get('/stats', requirePerm('admin:stats:view'), wrap((req, res) => {
  const count = (sql, ...params) => db.prepare(sql).get(...params).n;
  const byStatus = {};
  db.prepare('SELECT status, COUNT(*) AS n FROM items GROUP BY status').all()
    .forEach((r) => { byStatus[r.status] = r.n; });
  const byType = {};
  db.prepare('SELECT type, COUNT(*) AS n FROM items GROUP BY type').all()
    .forEach((r) => { byType[r.type] = r.n; });
  const flow = db.prepare('SELECT COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS income, COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS outcome FROM ledger').get();
  const since = new Date(Date.now() - 7 * 86400000).toISOString();

  ok(res, {
    stats: {
      users: {
        total: count('SELECT COUNT(*) AS n FROM users'),
        active: count("SELECT COUNT(*) AS n FROM users WHERE status = 'active'"),
        banned: count("SELECT COUNT(*) AS n FROM users WHERE status = 'banned'"),
        admins: count("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
        superadmins: count("SELECT COUNT(*) AS n FROM users WHERE role = 'superadmin'"),
        newIn7d: count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', since)
      },
      items: {
        total: count('SELECT COUNT(*) AS n FROM items'),
        byType,
        byStatus,
        newIn7d: count('SELECT COUNT(*) AS n FROM items WHERE created_at >= ?', since)
      },
      points: {
        income: flow.income,
        outcome: flow.outcome,
        transactions: count('SELECT COUNT(*) AS n FROM ledger')
      },
      feedback: {
        total: count('SELECT COUNT(*) AS n FROM feedback'),
        pending: count("SELECT COUNT(*) AS n FROM feedback WHERE status = '待处理'")
      }
    },
    recent: {
      items: db.prepare('SELECT * FROM items ORDER BY created_at DESC LIMIT 5').all().map(toItem),
      logs: db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 5').all().map(logRow)
    }
  });
}));

/* ------------------------------ 用户管理 ------------------------------ */

router.get('/users', requirePerm('admin:user:manage'), wrap((req, res) => {
  const where = [];
  const params = [];
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(username LIKE ? OR student_id LIKE ?)');
    params.push('%' + q + '%', '%' + q + '%');
  }
  if (req.query.role) { where.push('role = ?'); params.push(String(req.query.role)); }
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  const page = intParam(req.query.page, 1, 1, 10000);
  const limit = intParam(req.query.limit, 20, 1, 100);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare('SELECT COUNT(*) AS n FROM users ' + whereSql).get(...params).n;
  const rows = db.prepare(
    'SELECT * FROM users ' + whereSql + ' ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?'
  ).all(...params, limit, (page - 1) * limit);
  const users = rows.map((row) => {
    const u = toUser(row);
    u.itemCount = db.prepare('SELECT COUNT(*) AS n FROM items WHERE owner_id = ?').get(row.id).n;
    return u;
  });
  ok(res, { users, total, page, limit });
}));

router.get('/users/:id', requirePerm('admin:user:manage'), wrap((req, res) => {
  const row = getUserRow(req.params.id);
  const user = toUser(row);
  user.itemCount = db.prepare('SELECT COUNT(*) AS n FROM items WHERE owner_id = ?').get(row.id).n;
  const ledger = db.prepare(
    'SELECT id, delta, title, type, balance, ref, created_at FROM ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
  ).all(row.id).map((r) => ({ id: r.id, delta: r.delta, title: r.title, type: r.type, balance: r.balance, ref: r.ref, date: r.created_at }));
  ok(res, { user, ledger });
}));

/**
 * 修改用户：status（封禁/解封）需要 admin:user:manage；role 变更仅 superadmin
 * 防锁死：不能封禁自己、不能修改自己的角色、不能动其他超级管理员
 */
router.patch('/users/:id', wrap((req, res) => {
  const row = getUserRow(req.params.id);
  const body = req.body || {};
  const actor = req.user;
  const isSelf = row.id === actor.id;

  if (body.status !== undefined) {
    if (!can(actor.role, 'admin:user:manage')) throw new ApiError(403, '权限不足', 'FORBIDDEN');
    if (['active', 'banned'].indexOf(body.status) === -1) throw new ApiError(400, '状态仅支持 active / banned', 'INVALID_STATUS');
    if (isSelf) throw new ApiError(400, '不能封禁或解封自己的账号', 'SELF_OPERATION');
    if (row.role === ROLES.SUPERADMIN) throw new ApiError(403, '不能封禁超级管理员', 'FORBIDDEN');
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(body.status, row.id);
    audit(actor, 'user.status', 'user', row.id, { from: row.status, to: body.status, username: row.username });
  }

  if (body.role !== undefined) {
    if (!can(actor.role, 'admin:role:manage')) {
      throw new ApiError(403, '只有超级管理员可以修改角色', 'FORBIDDEN');
    }
    if (['user', 'admin', 'superadmin'].indexOf(body.role) === -1) throw new ApiError(400, '角色不合法', 'INVALID_ROLE');
    if (isSelf) throw new ApiError(400, '不能修改自己的角色，避免后台失去超级管理员', 'SELF_OPERATION');
    if (row.role === ROLES.SUPERADMIN) throw new ApiError(403, '不能修改其他超级管理员的角色', 'FORBIDDEN');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, row.id);
    audit(actor, 'user.role', 'user', row.id, { from: row.role, to: body.role, username: row.username });
    // 角色变更通知
    db.prepare('INSERT INTO messages (id, user_id, title, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)')
      .run(require('../db').uid('M'), row.id, '账号角色变更通知',
        '你的账号角色已被管理员调整为「' + (ROLE_LABELS[body.role] || body.role) + '」。', now());
  }

  if (body.status === undefined && body.role === undefined) {
    throw new ApiError(400, '没有可修改的字段（仅支持 role / status）', 'NOTHING_TO_UPDATE');
  }
  ok(res, { user: toUser(getUserRow(row.id)) }, '已更新');
}));

// 调整积分（带原因，写入流水与审计）
router.post('/users/:id/points', requirePerm('admin:user:manage'), wrap((req, res) => {
  const row = getUserRow(req.params.id);
  const body = req.body || {};
  const delta = parseInt(body.delta, 10);
  const reason = String(body.reason || '').trim();
  if (!Number.isFinite(delta) || delta === 0) throw new ApiError(400, '积分变动值必须是非零整数', 'INVALID_DELTA');
  if (Math.abs(delta) > PRICING.ADMIN_DELTA_MAX) {
    throw new ApiError(400, '单次调整幅度不能超过 ' + PRICING.ADMIN_DELTA_MAX + ' 积分', 'DELTA_TOO_LARGE');
  }
  if (reason.length < 2 || reason.length > 60) throw new ApiError(400, '请填写 2–60 字的原因说明', 'INVALID_REASON');

  const result = tx(() => {
    const r = addLedger(row.id, delta, '管理员调整 · ' + reason, 'admin', null);
    audit(req.user, 'user.points', 'user', row.id, { delta, reason, balance: r.balance, username: row.username });
    return r;
  });
  ok(res, { user: toUser(getUserRow(row.id)), balance: result.balance }, '积分已调整');
}));

router.delete('/users/:id', requirePerm('admin:user:delete'), wrap((req, res) => {
  const row = getUserRow(req.params.id);
  if (row.id === req.user.id) throw new ApiError(400, '不能删除自己的账号', 'SELF_OPERATION');
  if (row.role === ROLES.SUPERADMIN) throw new ApiError(403, '不能删除超级管理员', 'FORBIDDEN');
  tx(() => {
    db.prepare('UPDATE items SET owner_id = NULL WHERE owner_id = ?').run(row.id);
    db.prepare('DELETE FROM favorites WHERE user_id = ?').run(row.id);
    db.prepare('DELETE FROM messages WHERE user_id = ?').run(row.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(row.id);
    audit(req.user, 'user.delete', 'user', row.id, { username: row.username, studentId: row.student_id });
  });
  ok(res, { id: row.id }, '用户已删除');
}));

/* ------------------------------ 内容审核 ------------------------------ */

router.get('/items', requirePerm('admin:moderate'), wrap((req, res) => {
  const where = [];
  const params = [];
  const type = String(req.query.type || '').trim();
  if (type) {
    if (TYPES.indexOf(type) === -1) throw new ApiError(400, '未知的条目类型', 'INVALID_TYPE');
    where.push('type = ?'); params.push(type);
  }
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(title LIKE ? OR description LIKE ? OR owner_name LIKE ? OR id LIKE ?)');
    const like = '%' + q.slice(0, 40) + '%';
    params.push(like, like, like, like);
  }
  const page = intParam(req.query.page, 1, 1, 10000);
  const limit = intParam(req.query.limit, 15, 1, 100);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare('SELECT COUNT(*) AS n FROM items ' + whereSql).get(...params).n;
  const rows = db.prepare(
    'SELECT * FROM items ' + whereSql + ' ORDER BY updated_at DESC, created_at DESC LIMIT ? OFFSET ?'
  ).all(...params, limit, (page - 1) * limit);
  ok(res, { items: rows.map(toItem), total, page, limit });
}));

// 管理员强制改状态（审核下架 / 恢复），不触发积分结算
router.patch('/items/:id', requirePerm('admin:moderate'), wrap((req, res) => {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '条目不存在', 'NOT_FOUND');
  const body = req.body || {};
  if (body.status === undefined) throw new ApiError(400, '请提供要修改的状态', 'MISSING_STATUS');
  if (STATUSES[row.type].indexOf(body.status) === -1) {
    throw new ApiError(400, '该类型仅支持状态：' + STATUSES[row.type].join('、'), 'INVALID_STATUS');
  }
  db.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?').run(body.status, now(), row.id);
  audit(req.user, 'item.status', 'item', row.id, { title: row.title, from: row.status, to: body.status });
  ok(res, { item: toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(row.id)) }, '状态已更新');
}));

router.delete('/items/:id', requirePerm('admin:moderate'), wrap((req, res) => {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '条目不存在', 'NOT_FOUND');
  const extra = pricing.parseExtra(row);
  let refunded = 0;
  tx(() => {
    // 管理员删除同样把未结算的托管积分退回发布者，避免积分凭空消失
    if (row.type !== 'idle') {
      refunded = pricing.refundEscrow(row, pricing.escrowHeld(row, extra), '条目删除退回', row.id);
    }
    db.prepare('DELETE FROM items WHERE id = ?').run(row.id);
    db.prepare('DELETE FROM favorites WHERE item_id = ?').run(row.id);
    audit(req.user, 'item.delete', 'item', row.id, { title: row.title, owner: row.owner_name, type: row.type, refunded });
  });
  ok(res, { id: row.id, refunded }, refunded > 0 ? '条目已删除，托管积分 ' + refunded + ' 已退回发布者' : '条目已删除');
}));

/* ------------------------------ 反馈处理 ------------------------------ */

const FEEDBACK_STATUSES = ['待处理', '处理中', '已回复', '已关闭'];

router.get('/feedback', requirePerm('admin:feedback:manage'), wrap((req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.prepare('SELECT * FROM feedback ' + whereSql + ' ORDER BY created_at DESC LIMIT 200').all(...params);
  ok(res, { feedback: rows.map(require('./feedback').serialize) });
}));

router.patch('/feedback/:id', requirePerm('admin:feedback:manage'), wrap((req, res) => {
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '反馈不存在', 'NOT_FOUND');
  const body = req.body || {};
  const status = body.status !== undefined ? String(body.status) : row.status;
  if (FEEDBACK_STATUSES.indexOf(status) === -1) throw new ApiError(400, '反馈状态不合法', 'INVALID_STATUS');
  const reply = body.reply !== undefined ? String(body.reply).trim().slice(0, 500) : row.reply;
  if (body.reply !== undefined && body.reply !== '' && String(body.reply).trim().length < 2) {
    throw new ApiError(400, '回复内容至少 2 个字符', 'INVALID_REPLY');
  }

  tx(() => {
    db.prepare('UPDATE feedback SET status = ?, reply = ? WHERE id = ?').run(status, reply, row.id);
    if (row.user_id && reply && reply !== row.reply) {
      db.prepare('INSERT INTO messages (id, user_id, title, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)')
        .run(require('../db').uid('M'), row.user_id, '反馈回复通知', '你提交的反馈已收到回复：' + reply, now());
    }
    audit(req.user, 'feedback.reply', 'feedback', row.id, { status, reply });
  });
  const fresh = db.prepare('SELECT * FROM feedback WHERE id = ?').get(row.id);
  ok(res, { feedback: require('./feedback').serialize(fresh) }, '反馈已处理');
}));

/* ------------------------------ 审计日志 ------------------------------ */

function logRow(r) {
  return {
    id: r.id, actorId: r.actor_id, actorName: r.actor_name, actorRole: r.actor_role,
    action: r.action, targetType: r.target_type, targetId: r.target_id,
    detail: r.detail, date: r.created_at
  };
}

router.get('/logs', requirePerm('admin:logs:view'), wrap((req, res) => {
  const limit = intParam(req.query.limit, 50, 1, 200);
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?').all(limit);
  ok(res, { logs: rows.map(logRow) });
}));

module.exports = router;
