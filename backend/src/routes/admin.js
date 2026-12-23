'use strict';
/**
 * routes/admin.js — 管理后台接口
 * 权限分层：
 *   admin      → 内容审核、用户封禁/解封、积分调整、反馈处理、统计、日志
 *   superadmin → 额外可任命/撤销管理员、删除用户
 * 所有写操作都会写入 audit_logs 审计日志。
 */
const express = require('express');
const { db, now, uid, toUser, toItem } = require('../db');
const { ok, wrap, ApiError, intParam } = require('../lib/http');
const { authRequired, requirePerm, isAdmin } = require('../middleware/auth');
const { ROLES, ROLE_LABELS, can } = require('../lib/roles');
const { TYPES, STATUSES, PRICING, ROSTER_KINDS } = require('../lib/constants');
const pricing = require('../lib/pricing');
const { serializeRating } = require('../lib/ratings');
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
      },
      roster: rosterStats(),
      renames: {
        pending: db.prepare("SELECT COUNT(*) AS n FROM rename_requests WHERE status = 'pending'").get().n
      },
      ratings: (function () {
        const r = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(score), 0) AS s FROM ratings').get();
        return { total: r.n, avgScore: r.n ? Number((r.s / r.n).toFixed(1)) : null };
      })(),
      daily: (function () {
        const days = [];
        for (let i = 6; i >= 0; i -= 1) {
          days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
        }
        const cnt = (table, d) => db.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE created_at LIKE ?').get(d + '%').n;
        return days.map((d) => ({
          date: d,
          items: cnt('items', d),
          users: cnt('users', d),
          feedback: cnt('feedback', d),
          ratings: cnt('ratings', d)
        }));
      })()
    },
    recent: {
      // 管理后台可见匿名条目的真实发布者，便于审核与追责
      items: db.prepare('SELECT * FROM items ORDER BY created_at DESC LIMIT 5').all().map((r) => toItem(r, { reveal: true })),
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
  const identity = String(req.query.identity || '').trim();
  if (identity) {
    if (ROSTER_KIND_LIST.indexOf(identity) === -1) throw new ApiError(400, '身份筛选仅支持 student / staff / admin', 'INVALID_IDENTITY');
    where.push('identity = ?'); params.push(identity);
  }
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
  ok(res, { users, total, page, limit, roster: rosterStats() });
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
    db.prepare('DELETE FROM rename_requests WHERE user_id = ?').run(row.id);
    // 释放该用户占用的注册名单名额：原姓名 + 学号 / 工号可重新注册，管理员也可删除该名单行
    db.prepare('UPDATE roster SET used_by = NULL, used_at = NULL WHERE used_by = ?').run(row.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(row.id);
    audit(req.user, 'user.delete', 'user', row.id, { username: row.username, studentId: row.student_id });
  });
  ok(res, { id: row.id }, '用户已删除');
}));

/* ------------------------------ 注册名单（白名单） ------------------------------ */

const ROSTER_KIND_LIST = Object.keys(ROSTER_KINDS);

function toRosterEntry(r) {
  return {
    id: r.id,
    name: r.name,
    code: r.code,
    kind: r.kind,
    kindLabel: ROSTER_KINDS[r.kind] || r.kind,
    title: r.title || '',
    dept: r.dept || '',
    role: r.role,
    usedBy: r.used_by || null,
    usedAt: r.used_at || null,
    createdAt: r.created_at
  };
}

function rosterStats() {
  const total = db.prepare('SELECT COUNT(*) AS n FROM roster').get().n;
  const used = db.prepare('SELECT COUNT(*) AS n FROM roster WHERE used_by IS NOT NULL').get().n;
  return { total, used, unused: total - used };
}

router.get('/roster', requirePerm('admin:roster:manage'), wrap((req, res) => {
  const where = [];
  const params = [];
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(name LIKE ? OR code LIKE ? OR dept LIKE ?)');
    const like = '%' + q.slice(0, 40) + '%';
    params.push(like, like, like);
  }
  const kind = String(req.query.kind || '').trim();
  if (kind) {
    if (ROSTER_KIND_LIST.indexOf(kind) === -1) throw new ApiError(400, '未知的身份类别', 'INVALID_KIND');
    where.push('kind = ?'); params.push(kind);
  }
  const status = String(req.query.status || '').trim();
  if (status === 'used') where.push('used_by IS NOT NULL');
  else if (status === 'unused') where.push('used_by IS NULL');
  else if (status) throw new ApiError(400, '状态仅支持 used / unused', 'INVALID_STATUS');
  const role = String(req.query.role || '').trim();
  if (role) {
    if (['user', 'admin', 'superadmin'].indexOf(role) === -1) throw new ApiError(400, '账号角色筛选仅支持 user / admin / superadmin', 'INVALID_ROLE');
    where.push('role = ?'); params.push(role);
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare('SELECT COUNT(*) AS n FROM roster ' + whereSql).get(...params).n;
  const rows = db.prepare(
    'SELECT * FROM roster ' + whereSql + ' ORDER BY created_at DESC, code ASC LIMIT 500'
  ).all(...params);
  ok(res, { roster: rows.map(toRosterEntry), total, stats: rosterStats() });
}));

router.post('/roster', requirePerm('admin:roster:manage'), wrap((req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const code = String(body.code || '').trim();
  const kind = String(body.kind || 'student').trim();
  if (name.length < 2 || name.length > 20) throw new ApiError(400, '姓名长度需为 2–20 个字符', 'INVALID_NAME');
  if (!/^\d{11}$/.test(code)) throw new ApiError(400, '学号 / 工号需为 11 位数字', 'INVALID_STUDENT_ID');
  if (ROSTER_KIND_LIST.indexOf(kind) === -1) throw new ApiError(400, '身份类别仅支持 student / staff / admin', 'INVALID_KIND');
  const title = String(body.title || '').trim() || ROSTER_KINDS[kind];
  if (title.length > 20) throw new ApiError(400, '具体身份长度不能超过 20 个字符', 'INVALID_TITLE');
  const dept = String(body.dept || '').trim();
  if (dept.length > 30) throw new ApiError(400, '院系 / 部门长度不能超过 30 个字符', 'INVALID_DEPT');
  // 身份类别（学生 / 校园员工 / 教职工·职能部门）与账号角色（普通用户 / 管理员）分开选择：
  // 未显式传入时按类别给默认角色（学生、校园员工 → 普通用户；教职工 / 职能部门 → 管理员）
  const role = String(body.role || (kind === 'admin' ? ROLES.ADMIN : ROLES.USER)).trim();
  if ([ROLES.USER, ROLES.ADMIN].indexOf(role) === -1) {
    throw new ApiError(400, '账号角色仅支持普通用户（user）或管理员（admin）', 'INVALID_ROLE');
  }
  // 权限收口：普通管理员只能新增普通用户名单，管理员名单（含 kind=admin 的默认角色）仅超级管理员可加
  if (role === ROLES.ADMIN && !can(req.user.role, 'admin:role:manage')) {
    throw new ApiError(403, '只有超级管理员可以新增管理员名单；如仅需普通用户账号，请选择账号角色为普通用户', 'FORBIDDEN');
  }

  if (db.prepare('SELECT id FROM roster WHERE code = ?').get(code)) {
    throw new ApiError(409, '该学号 / 工号已在名单中', 'ALREADY_EXISTS');
  }
  if (db.prepare('SELECT id FROM roster WHERE name = ?').get(name)) {
    throw new ApiError(409, '该姓名已在名单中', 'ALREADY_EXISTS');
  }

  const id = uid('R');
  const ts = now();
  tx(() => {
    db.prepare(
      'INSERT INTO roster (id, name, code, kind, title, dept, role, used_by, used_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)'
    ).run(id, name, code, kind, title, dept, role, ts);
    audit(req.user, 'roster.add', 'roster', id, { name, code, kind, title, dept, role });
  });
  const row = db.prepare('SELECT * FROM roster WHERE id = ?').get(id);
  ok(res, { entry: toRosterEntry(row) }, '已加入注册名单');
}));

const IMPORT_MAX_ROWS = 500;

/** 批量导入逐行校验（与单条新增同规则；不抛错，返回 { ok, reason } 供跳过明细使用） */
function normalizeImportRow(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, name: '', code: '', reason: '行格式不正确（应为对象）' };
  const name = String(raw.name || '').trim();
  const code = String(raw.code || '').trim();
  if (name.length < 2 || name.length > 20) return { ok: false, name, code, reason: '姓名长度需为 2–20 个字符' };
  if (!/^\d{11}$/.test(code)) return { ok: false, name, code, reason: '学号 / 工号需为 11 位数字' };
  const kind = String(raw.kind || 'student').trim();
  if (ROSTER_KIND_LIST.indexOf(kind) === -1) return { ok: false, name, code, reason: '身份类别仅支持 student / staff / admin' };
  const title = String(raw.title || '').trim() || ROSTER_KINDS[kind];
  if (title.length > 20) return { ok: false, name, code, reason: '具体身份长度不能超过 20 个字符' };
  const dept = String(raw.dept || '').trim();
  if (dept.length > 30) return { ok: false, name, code, reason: '院系 / 部门长度不能超过 30 个字符' };
  const role = String(raw.role || (kind === 'admin' ? ROLES.ADMIN : ROLES.USER)).trim();
  if ([ROLES.USER, ROLES.ADMIN].indexOf(role) === -1) {
    return { ok: false, name, code, reason: '账号角色仅支持普通用户（user）或管理员（admin）' };
  }
  return { ok: true, name, code, kind, title, dept, role };
}

/** 批量导入注册名单：单事务逐行处理，不合法行记入 skipped 不影响其余行 */
router.post('/roster/import', requirePerm('admin:roster:manage'), wrap((req, res) => {
  const body = req.body || {};
  if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > IMPORT_MAX_ROWS) {
    throw new ApiError(400, 'rows 需为 1–' + IMPORT_MAX_ROWS + ' 项的数组', 'INVALID_ROWS');
  }
  const skipped = [];
  const createdIds = [];
  const ts = now();
  tx(() => {
    body.rows.forEach((raw, i) => {
      const index = i + 1;
      const checked = normalizeImportRow(raw);
      const pushSkip = (reason) => skipped.push({
        index,
        name: checked.name || '',
        code: checked.code || '',
        reason
      });
      if (!checked.ok) { pushSkip(checked.reason); return; }
      const row = checked;
      if (row.role === ROLES.ADMIN && !can(req.user.role, 'admin:role:manage')) {
        pushSkip('只有超级管理员可以新增管理员名单');
        return;
      }
      if (db.prepare('SELECT id FROM roster WHERE code = ?').get(row.code)) {
        pushSkip('该学号 / 工号已在名单中');
        return;
      }
      if (db.prepare('SELECT id FROM roster WHERE name = ?').get(row.name)) {
        pushSkip('该姓名已在名单中');
        return;
      }
      const id = uid('R');
      db.prepare(
        'INSERT INTO roster (id, name, code, kind, title, dept, role, used_by, used_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)'
      ).run(id, row.name, row.code, row.kind, row.title, row.dept, row.role, ts);
      createdIds.push(id);
    });
    audit(req.user, 'roster.import', 'roster', null, { created: createdIds.length, skipped: skipped.length });
  });
  const entries = createdIds.map((id) => toRosterEntry(db.prepare('SELECT * FROM roster WHERE id = ?').get(id)));
  ok(res, { created: entries.length, skipped, entries }, '导入完成：成功 ' + entries.length + ' 条，跳过 ' + skipped.length + ' 条');
}));

router.delete('/roster/:id', requirePerm('admin:roster:manage'), wrap((req, res) => {
  const row = db.prepare('SELECT * FROM roster WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '名单记录不存在', 'ROSTER_NOT_FOUND');
  if (row.used_by) {
    throw new ApiError(409, '该名单已完成注册，不能删除；如需限制登录请封禁对应用户', 'ROSTER_USED');
  }
  tx(() => {
    db.prepare('DELETE FROM roster WHERE id = ?').run(row.id);
    audit(req.user, 'roster.delete', 'roster', row.id, { name: row.name, code: row.code });
  });
  ok(res, { id: row.id }, '已从注册名单移除');
}));

/* ------------------------------ 改名审批 ------------------------------ */

const RENAME_STATUSES = ['pending', 'approved', 'rejected'];
const RENAME_STATUS_LABELS = { pending: '待审核', approved: '已通过', rejected: '已拒绝' };

function serializeRename(r) {
  const user = r.user_id ? db.prepare('SELECT id, username, student_id, identity, identity_label, status FROM users WHERE id = ?').get(r.user_id) : null;
  const reviewer = r.reviewed_by ? db.prepare('SELECT username FROM users WHERE id = ?').get(r.reviewed_by) : null;
  return {
    id: r.id,
    userId: r.user_id,
    username: user ? user.username : r.old_name,
    studentId: user ? user.student_id : '',
    identity: user ? (user.identity || 'student') : '',
    identityLabel: user ? (user.identity_label || '') : '',
    userStatus: user ? user.status : '',
    oldName: r.old_name,
    newName: r.new_name,
    reason: r.reason || '',
    status: r.status,
    statusLabel: RENAME_STATUS_LABELS[r.status] || r.status,
    reviewNote: r.review_note || '',
    reviewedBy: r.reviewed_by || null,
    reviewedByName: reviewer ? reviewer.username : '',
    reviewedAt: r.reviewed_at || null,
    createdAt: r.created_at
  };
}

router.get('/renames', requirePerm('admin:user:manage'), wrap((req, res) => {
  const where = [];
  const params = [];
  const status = String(req.query.status || '').trim();
  if (status) {
    if (RENAME_STATUSES.indexOf(status) === -1) throw new ApiError(400, '状态仅支持 pending / approved / rejected', 'INVALID_STATUS');
    where.push('status = ?'); params.push(status);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare('SELECT COUNT(*) AS n FROM rename_requests ' + whereSql).get(...params).n;
  const rows = db.prepare(
    'SELECT * FROM rename_requests ' + whereSql + " ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC, id DESC LIMIT 200"
  ).all(...params);
  const pending = db.prepare("SELECT COUNT(*) AS n FROM rename_requests WHERE status = 'pending'").get().n;
  ok(res, { renames: rows.map(serializeRename), total, pending });
}));

/** 审核改名申请：action = approve（通过并同步更新 users / items / roster）| reject（拒绝） */
router.patch('/renames/:id', requirePerm('admin:user:manage'), wrap((req, res) => {
  const row = db.prepare('SELECT * FROM rename_requests WHERE id = ?').get(String(req.params.id));
  if (!row) throw new ApiError(404, '改名申请不存在', 'RENAME_NOT_FOUND');
  if (row.status !== 'pending') throw new ApiError(409, '该申请已处理，不能重复审核', 'RENAME_NOT_PENDING');
  const body = req.body || {};
  const action = String(body.action || '').trim();
  if (action !== 'approve' && action !== 'reject') {
    throw new ApiError(400, 'action 仅支持 approve / reject', 'INVALID_ACTION');
  }
  const note = String(body.note || '').trim().slice(0, 200);
  const ts = now();

  if (action === 'approve') {
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!target) throw new ApiError(404, '申请人账号已不存在', 'USER_NOT_FOUND');
    // 审核时再次校验重名与名单冲突（申请提交后可能已有他人注册 / 改名）
    const rosterDup = db.prepare('SELECT id FROM roster WHERE name = ? AND (used_by IS NULL OR used_by != ?)').get(row.new_name, row.user_id);
    if (rosterDup) throw new ApiError(409, '新姓名与注册名单中的其他人员冲突，无法通过；可拒绝并请申请人更换姓名', 'DUPLICATE_ROSTER_NAME');
    const dup = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(row.new_name, row.user_id);
    if (dup) throw new ApiError(409, '新姓名已被其他用户使用，无法通过；可拒绝并请申请人更换姓名', 'DUPLICATE_USERNAME');
    tx(() => {
      db.prepare('UPDATE users SET username = ? WHERE id = ?').run(row.new_name, row.user_id);
      db.prepare('UPDATE items SET owner_name = ? WHERE owner_id = ?').run(row.new_name, row.user_id);
      db.prepare('UPDATE roster SET name = ? WHERE used_by = ?').run(row.new_name, row.user_id);
      db.prepare("UPDATE rename_requests SET status = 'approved', review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?")
        .run(note, req.user.id, ts, row.id);
      db.prepare('INSERT INTO messages (id, user_id, title, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)')
        .run(uid('M'), row.user_id, '改名申请已通过',
          '你的改名申请已通过审核，姓名已由「' + row.old_name + '」更新为「' + row.new_name + '」，之后请使用新姓名登录。' + (note ? '管理员备注：' + note : ''), ts);
      audit(req.user, 'rename.approve', 'rename', row.id, { userId: row.user_id, from: row.old_name, to: row.new_name, note });
    });
    ok(res, {
      request: serializeRename(db.prepare('SELECT * FROM rename_requests WHERE id = ?').get(row.id)),
      user: toUser(getUserRow(row.user_id))
    }, '已通过改名申请，用户姓名已更新');
    return;
  }

  tx(() => {
    db.prepare("UPDATE rename_requests SET status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?")
      .run(note, req.user.id, ts, row.id);
    db.prepare('INSERT INTO messages (id, user_id, title, body, read, created_at) VALUES (?, ?, ?, ?, 0, ?)')
      .run(uid('M'), row.user_id, '改名申请未通过',
        '你的改名申请（「' + row.old_name + '」→「' + row.new_name + '」）未通过审核' + (note ? '：' + note : '，请核对后重新提交。'), ts);
    audit(req.user, 'rename.reject', 'rename', row.id, { userId: row.user_id, from: row.old_name, to: row.new_name, note });
  });
  ok(res, { request: serializeRename(db.prepare('SELECT * FROM rename_requests WHERE id = ?').get(row.id)) }, '已拒绝该改名申请');
}));

/* ------------------------------ 内容审核 ------------------------------ */

// 后台内容列表：返回全部条目的真实发布者（含匿名发布者），匿名条目附带发布者学号 / 工号便于核实身份
router.get('/items', requirePerm('admin:moderate'), wrap((req, res) => {
  const where = [];
  const params = [];
  const type = String(req.query.type || '').trim();
  if (type) {
    if (TYPES.indexOf(type) === -1) throw new ApiError(400, '未知的条目类型', 'INVALID_TYPE');
    where.push('type = ?'); params.push(type);
  }
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  // 只看匿名发布的内容（仅认 anonymous=1，其他值忽略）
  if (String(req.query.anonymous || '') === '1') where.push('anonymous = 1');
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
  const items = rows.map((row) => {
    const item = toItem(row, { reveal: true });
    if (row.owner_id) {
      const owner = db.prepare('SELECT student_id, identity, identity_label FROM users WHERE id = ?').get(row.owner_id);
      if (owner) {
        item.ownerStudentId = owner.student_id;
        item.ownerIdentity = owner.identity || 'student';
        item.ownerIdentityLabel = owner.identity_label || '';
      }
    }
    return item;
  });
  ok(res, { items, total, page, limit });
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
  ok(res, { item: toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(row.id), { reveal: true }) }, '状态已更新');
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

/** 通用日期区间过滤（from / to 均为 YYYY-MM-DD，按 created_at 闭区间过滤） */
function dateRangeWhere(query, column) {
  const where = [];
  const params = [];
  [['from', '>='], ['to', '<=']].forEach((pair) => {
    const key = pair[0];
    const value = String(query[key] || '').trim();
    if (!value) return;
    const parsed = Date.parse(value + 'T00:00:00.000Z');
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed) &&
      new Date(parsed).toISOString().slice(0, 10) === value;
    if (!valid) throw new ApiError(400, key + ' 需为 YYYY-MM-DD 格式', 'INVALID_DATE');
    where.push(column + ' ' + pair[1] + ' ?');
    params.push(pair[1] === '>=' ? value + 'T00:00:00.000Z' : value + 'T23:59:59.999Z');
  });
  return { where, params };
}

const FEEDBACK_STATUSES = ['待处理', '处理中', '已回复', '已关闭'];

router.get('/feedback', requirePerm('admin:feedback:manage'), wrap((req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  const range = dateRangeWhere(req.query, 'created_at');
  where.push(...range.where);
  params.push(...range.params);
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

/* ------------------------------ 评价审核 ------------------------------ */

router.get('/ratings', requirePerm('admin:moderate'), wrap((req, res) => {
  const total = db.prepare('SELECT COUNT(*) AS n FROM ratings').get().n;
  const rows = db.prepare('SELECT * FROM ratings ORDER BY created_at DESC, id DESC LIMIT 200').all();
  ok(res, { ratings: rows.map((r) => serializeRating(r, { includeTo: true })), total });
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
  const range = dateRangeWhere(req.query, 'created_at');
  const whereSql = range.where.length ? 'WHERE ' + range.where.join(' AND ') : '';
  const rows = db.prepare('SELECT * FROM audit_logs ' + whereSql + ' ORDER BY created_at DESC LIMIT ?').all(...range.params, limit);
  ok(res, { logs: rows.map(logRow) });
}));

module.exports = router;
