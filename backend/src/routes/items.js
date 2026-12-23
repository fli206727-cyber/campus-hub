'use strict';
/**
 * routes/items.js — 三类业务条目：查询 / 发布 / 编辑 / 删除 / 状态机动作
 * 权限：发布、操作需登录；编辑删除需本人或管理员；状态流转由 actions 统一校验
 */
const express = require('express');
const { db, now, uid, toItem, cleanImage, completedParticipants } = require('../db');
const { ok, wrap, ApiError, intParam } = require('../lib/http');
const { authRequired, requirePerm, isAdmin } = require('../middleware/auth');
const { TYPES, CATEGORIES, STATUSES, DEFAULT_STATUS, ID_PREFIX, PRICING } = require('../lib/constants');
const { tx, addLedger, audit } = require('../lib/tx');
const pricing = require('../lib/pricing');
const rateLimit = require('../lib/rateLimit');
const { createRating } = require('../lib/ratings');

const router = express.Router();

function getRow(id) {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(String(id));
  if (!row) throw new ApiError(404, '条目不存在或已被删除', 'NOT_FOUND');
  return row;
}

/**
 * 匿名发布条目对谁展示真实发布者：
 * 非匿名条目所有人可见；匿名条目仅发布者本人与管理员可见。
 */
function revealFor(row, user) {
  if (!row.anonymous) return true;
  if (!user) return false;
  return user.id === row.owner_id || isAdmin(user);
}

/** 按访问者身份序列化条目（匿名条目对普通访客隐藏 owner / ownerId，附带当前用户 myRating） */
function itemFor(row, user) {
  return toItem(row, { reveal: revealFor(row, user), viewerId: user ? user.id : null });
}

function cleanText(v, max) {
  if (v == null) return '';
  return String(v).trim().slice(0, max || 500);
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((t) => cleanText(t, 12))
    .filter(Boolean)
    .slice(0, 6);
}

/** 失物悬赏 0–1000 / 跑腿酬劳 10–500（整数积分） */
function parseReward(raw, type) {
  const range = type === 'errand' ? PRICING.ERRAND_REWARD : PRICING.LOST_REWARD;
  const label = type === 'errand' ? '跑腿酬劳' : '失物悬赏';
  const value = raw === undefined || raw === null || raw === '' ? range.default : Number(raw);
  if (!Number.isFinite(value) || Math.floor(value) !== value) {
    throw new ApiError(400, label + '必须为整数积分', 'INVALID_REWARD');
  }
  if (value < range.min || value > range.max) {
    throw new ApiError(400, label + '需在 ' + range.min + '–' + range.max + ' 积分之间', 'INVALID_REWARD');
  }
  return value;
}

/** 闲置标价 1–5000 元整数 */
function parsePrice(raw) {
  const range = PRICING.IDLE_PRICE;
  const value = raw === undefined || raw === null || raw === '' ? range.default : Number(raw);
  if (!Number.isFinite(value) || Math.floor(value) !== value) {
    throw new ApiError(400, '闲置标价必须为整数（元）', 'INVALID_PRICE');
  }
  if (value < range.min || value > range.max) {
    throw new ApiError(400, '闲置标价需在 ' + range.min + '–' + range.max + ' 元之间', 'INVALID_PRICE');
  }
  return value;
}

/** 抵扣比例只允许 30% / 50% / 60% */
function parseDeduct(raw) {
  if (raw === undefined || raw === null || raw === '') return PRICING.DEDUCT_DEFAULT;
  const value = Number(raw);
  if (PRICING.DEDUCT_TIERS.indexOf(value) === -1) {
    throw new ApiError(400, '抵扣比例仅支持 30% / 50% / 60% 三档', 'INVALID_DEDUCT');
  }
  return value;
}

/** 从请求体提取可写字段（extra 字段白名单） */
function buildExtra(body, type) {
  const extra = {};
  if (type === 'lost') {
    extra.kind = body.kind === '寻物' ? '寻物' : '拾物';
    extra.reward = parseReward(body.reward, 'lost');
    if (body.question) extra.question = cleanText(body.question, 80);
    if (body.answer) extra.answer = cleanText(body.answer, 80);
    if (body.date) extra.date = cleanText(body.date, 20);
  }
  if (type === 'errand') {
    extra.reward = parseReward(body.reward, 'errand');
    extra.deadlineHours = Math.max(1, Math.min(168, parseFloat(body.deadlineHours) || 6));
    extra.deadline = body.deadline || new Date(Date.now() + extra.deadlineHours * 3600000).toISOString();
    extra.credit = Number.isFinite(Number(body.credit)) ? Number(body.credit) : undefined;
  }
  if (type === 'idle') {
    extra.deduct = parseDeduct(body.deduct);
    extra.credit = Number.isFinite(Number(body.credit)) ? Number(body.credit) : undefined;
  }
  if (body.tags) extra.tags = cleanTags(body.tags);
  return extra;
}

function validateCategory(type, category) {
  if (CATEGORIES[type].indexOf(category) === -1) {
    throw new ApiError(400, '分类不合法，' + type + ' 仅支持：' + CATEGORIES[type].join('、'), 'INVALID_CATEGORY');
  }
}

/* ------------------------------ 列表与详情 ------------------------------ */

router.get('/', wrap((req, res) => {
  const where = [];
  const params = [];
  const type = String(req.query.type || '').trim();
  if (type) {
    if (TYPES.indexOf(type) === -1) throw new ApiError(400, '未知的条目类型', 'INVALID_TYPE');
    where.push('type = ?');
    params.push(type);
  }
  if (req.query.category) { where.push('category = ?'); params.push(String(req.query.category)); }
  if (req.query.status) { where.push('status = ?'); params.push(String(req.query.status)); }
  if (req.query.ownerId) {
    // 防反查：按发布者过滤时，只有发布者本人或管理员可列出其匿名条目；
    // 游客与其他用户只能看到该发布者的非匿名条目，不能借 ownerId 枚举匿名内容
    const ownerId = String(req.query.ownerId);
    if (req.user && (req.user.id === ownerId || isAdmin(req.user))) {
      where.push('owner_id = ?'); params.push(ownerId);
    } else {
      where.push('owner_id = ? AND anonymous = 0'); params.push(ownerId);
    }
  }
  if (req.query.q) {
    // 匿名发布的内容不参与「按发布者姓名」搜索，避免通过搜索反查真实发布者
    where.push('(title LIKE ? OR description LIKE ? OR place LIKE ? OR (anonymous = 0 AND owner_name LIKE ?))');
    const like = '%' + String(req.query.q).trim().slice(0, 40) + '%';
    params.push(like, like, like, like);
  }
  const page = intParam(req.query.page, 1, 1, 10000);
  const limit = intParam(req.query.limit, 50, 1, 200);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare('SELECT COUNT(*) AS n FROM items ' + whereSql).get(...params).n;
  const rows = db.prepare(
    'SELECT * FROM items ' + whereSql + ' ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?'
  ).all(...params, limit, (page - 1) * limit);
  ok(res, { items: rows.map((row) => itemFor(row, req.user)), total, page, limit });
}));

router.get('/:id', wrap((req, res) => {
  const row = getRow(req.params.id);
  const item = itemFor(row, req.user);
  let favorited = false;
  if (req.user) {
    favorited = !!db.prepare('SELECT 1 AS x FROM favorites WHERE user_id = ? AND item_id = ?').get(req.user.id, item.id);
  }
  ok(res, { item, favorited });
}));

/* ------------------------------ 发布 / 编辑 / 删除 ------------------------------ */

router.post('/', authRequired, requirePerm('item:create'), wrap((req, res) => {
  const body = req.body || {};
  const type = String(body.type || '');
  if (TYPES.indexOf(type) === -1) throw new ApiError(400, '条目类型必须为 lost / errand / idle', 'INVALID_TYPE');

  const title = cleanText(body.title, 60);
  if (title.length < 2) throw new ApiError(400, '标题至少需要 2 个字符', 'INVALID_TITLE');
  const category = cleanText(body.category, 20);
  validateCategory(type, category);

  const desc = cleanText(body.desc, 800);
  if (desc.length < 5) throw new ApiError(400, '描述至少需要 5 个字符', 'INVALID_DESC');
  const place = cleanText(body.place, 60);

  // 客户端可传入自定义 id（便于前端乐观写入后与服务端对齐），格式与唯一性需校验
  let id = cleanText(body.id, 40);
  if (id) {
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(id)) throw new ApiError(400, '条目编号格式不合法', 'INVALID_ID');
    if (db.prepare('SELECT 1 AS x FROM items WHERE id = ?').get(id)) {
      throw new ApiError(409, '条目编号已存在', 'ID_CONFLICT');
    }
  } else {
    id = uid(ID_PREFIX[type]);
  }

  const extra = buildExtra(body, type);
  const reward = type === 'idle' ? 0 : (extra.reward || 0);
  const price = type === 'idle' ? parsePrice(body.price) : 0;
  const ts = now();

  // 失物悬赏 / 跑腿酬劳：发布时从发布者余额预扣托管，结算或退回见状态机
  if (type !== 'idle') {
    extra.escrow = reward;
    if (reward > 0) {
      const me = db.prepare('SELECT points FROM users WHERE id = ?').get(req.user.id);
      const balance = me ? me.points : 0;
      if (balance < reward) {
        throw new ApiError(400, '积分不足：发布需托管 ' + reward + ' 积分，当前余额 ' + balance + '，请先接单赚取积分或降低金额', 'INSUFFICIENT_POINTS');
      }
    }
  }

  tx(() => {
    if (type !== 'idle' && reward > 0) pricing.holdEscrow(req.user.id, reward, title, id);
    db.prepare(`
      INSERT INTO items (id, type, category, title, description, place, status, owner_id, owner_name, reward, price, image, extra, anonymous, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, type, category, title, desc, place, DEFAULT_STATUS[type],
      req.user.id, req.user.username, reward, price,
      cleanImage(body.image), JSON.stringify(extra), body.anonymous === true ? 1 : 0, ts, ts
    );
  });
  // 发布者本人可见真实发布者信息（便于在个人中心与详情页管理自己的匿名内容）
  ok(res, { item: toItem(getRow(id), { reveal: true }), points: db.prepare('SELECT points FROM users WHERE id = ?').get(req.user.id).points },
    type === 'idle' ? '发布成功' : (reward > 0 ? '发布成功，已托管 ' + reward + ' 积分' : '发布成功'));
}));

router.patch('/:id', authRequired, wrap((req, res) => {
  const row = getRow(req.params.id);
  const owner = row.owner_id === req.user.id;
  const admin = isAdmin(req.user);
  if (!owner && !admin) throw new ApiError(403, '只能编辑自己发布的内容', 'FORBIDDEN');

  const body = req.body || {};
  const type = row.type;
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }

  const sets = [];
  const params = [];

  if (body.title !== undefined) {
    const title = cleanText(body.title, 60);
    if (title.length < 2) throw new ApiError(400, '标题至少需要 2 个字符', 'INVALID_TITLE');
    sets.push('title = ?'); params.push(title);
  }
  if (body.desc !== undefined) {
    const desc = cleanText(body.desc, 800);
    if (desc.length < 5) throw new ApiError(400, '描述至少需要 5 个字符', 'INVALID_DESC');
    sets.push('description = ?'); params.push(desc);
  }
  if (body.place !== undefined) { sets.push('place = ?'); params.push(cleanText(body.place, 60)); }
  if (body.category !== undefined) {
    const category = cleanText(body.category, 20);
    validateCategory(type, category);
    sets.push('category = ?'); params.push(category);
  }
  if (body.image !== undefined) { sets.push('image = ?'); params.push(cleanImage(body.image)); }
  if (body.anonymous !== undefined) { sets.push('anonymous = ?'); params.push(body.anonymous === true ? 1 : 0); }

  let escrowDiff = 0;
  if (type === 'idle' && body.price !== undefined) {
    const price = parsePrice(body.price);
    sets.push('price = ?'); params.push(price);
  }
  if (type !== 'idle' && body.reward !== undefined) {
    // 悬赏 / 酬劳仅在尚未被认领 / 接单时可调，并同步调整托管积分
    const openStatus = type === 'lost' ? '待认领' : '待接单';
    if (row.status !== openStatus) {
      throw new ApiError(400, '当前状态为「' + row.status + '」，不能再修改' + (type === 'lost' ? '悬赏' : '酬劳'), 'REWARD_LOCKED');
    }
    const reward = parseReward(body.reward, type);
    const oldReward = row.reward || 0;
    const held = pricing.escrowHeld(row, extra);
    escrowDiff = reward - oldReward;
    if (escrowDiff > 0 && row.owner_id) {
      const owner = db.prepare('SELECT points FROM users WHERE id = ?').get(row.owner_id);
      if (!owner || owner.points < escrowDiff) {
        throw new ApiError(400, '积分不足：调整' + (type === 'lost' ? '悬赏' : '酬劳') + '需补托管 ' + escrowDiff + ' 积分', 'INSUFFICIENT_POINTS');
      }
    }
    extra.escrow = Math.max(0, held + escrowDiff);
    sets.push('reward = ?'); params.push(reward);
  }
  if (body.tags !== undefined) extra.tags = cleanTags(body.tags);
  if (type === 'lost') {
    if (body.kind !== undefined) extra.kind = body.kind === '寻物' ? '寻物' : '拾物';
    if (body.question !== undefined) extra.question = cleanText(body.question, 80);
    if (body.answer !== undefined) extra.answer = cleanText(body.answer, 80);
  }
  if (body.status !== undefined) {
    // 状态必须由管理员修改；普通用户请走 /actions 状态机
    if (!admin) throw new ApiError(403, '普通用户不能直接修改条目状态', 'FORBIDDEN');
    if (STATUSES[type].indexOf(body.status) === -1) throw new ApiError(400, '状态不合法', 'INVALID_STATUS');
    sets.push('status = ?'); params.push(body.status);
    audit(req.user, 'item.status', 'item', row.id, { from: row.status, to: body.status });
  }

  sets.push('extra = ?'); params.push(JSON.stringify(extra));
  sets.push('updated_at = ?'); params.push(now());
  params.push(row.id);
  tx(() => {
    if (escrowDiff !== 0 && row.owner_id) pricing.adjustEscrow(row.owner_id, escrowDiff, row.title, row.id);
    db.prepare('UPDATE items SET ' + sets.join(', ') + ' WHERE id = ?').run(...params);
  });
  ok(res, { item: toItem(getRow(row.id), { reveal: true }) }, '已保存');
}));

router.delete('/:id', authRequired, wrap((req, res) => {
  const row = getRow(req.params.id);
  const owner = row.owner_id === req.user.id;
  const admin = isAdmin(req.user);
  if (!owner && !admin) throw new ApiError(403, '只能删除自己发布的内容', 'FORBIDDEN');
  const extra = pricing.parseExtra(row);
  let refunded = 0;
  tx(() => {
    if (row.type !== 'idle') {
      refunded = pricing.refundEscrow(row, pricing.escrowHeld(row, extra), '条目删除退回', row.id);
    }
    db.prepare('DELETE FROM items WHERE id = ?').run(row.id);
    db.prepare('DELETE FROM favorites WHERE item_id = ?').run(row.id);
    if (admin && !owner) {
      audit(req.user, 'item.delete', 'item', row.id, { title: row.title, owner: row.owner_name, refunded });
    }
  });
  ok(res, { id: row.id, refunded }, refunded > 0 ? '已删除，托管积分 ' + refunded + ' 已退回发布者' : '已删除');
}));

/* ------------------------------ 给发布者留言 / 双向回复 ------------------------------ */

// 给发布者留言：同一 IP + 用户 10 分钟最多 40 次（防刷站内消息）
router.post('/:id/messages',
  authRequired,
  rateLimit.limitMiddleware('messages', 40, rateLimit.WINDOW_MS, (req) => rateLimit.ipOf(req) + '|' + (req.user ? req.user.id : 'guest')),
  wrap((req, res) => {
    const row = getRow(req.params.id);
    const body = req.body || {};
    const text = cleanText(body.text, 300);
    if (text.length < 2) throw new ApiError(400, '留言至少需要 2 个字符', 'EMPTY_MESSAGE');
    const parentId = body.parentId ? String(body.parentId) : '';
    const ts = now();

    if (parentId) {
      const parent = db.prepare('SELECT * FROM messages WHERE id = ?').get(parentId);
      if (!parent || parent.item_id !== row.id) {
        throw new ApiError(400, '回复的留言不存在或不属于该条目', 'INVALID_PARENT');
      }
      let extra = {};
      try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }
      const counterpartIds = [extra.claimedById, extra.acceptedById, extra.buyerId].filter(Boolean);
      const allowed = req.user.id === parent.user_id || req.user.id === row.owner_id ||
        counterpartIds.indexOf(req.user.id) !== -1 || isAdmin(req.user);
      if (!allowed) throw new ApiError(403, '没有权限回复这条留言', 'REPLY_FORBIDDEN');
      db.prepare(
        'INSERT INTO messages (id, user_id, title, body, read, created_at, parent_id, item_id, sender_id, sender_name, reply_to_name) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)'
      ).run(uid('M'), row.owner_id, '回复 · ' + row.title, req.user.username + '：' + text,
        ts, parentId, row.id, req.user.id, req.user.username, parent.sender_name || '');
      ok(res, { delivered: true, parentId }, '回复已送达');
      return;
    }

    const delivered = !!(row.owner_id && row.owner_id !== req.user.id);
    if (delivered) {
      db.prepare(
        'INSERT INTO messages (id, user_id, title, body, read, created_at, item_id, sender_id, sender_name) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)'
      ).run(uid('M'), row.owner_id, '新留言 · ' + row.title, req.user.username + '：' + text,
        ts, row.id, req.user.id, req.user.username);
    }
    ok(res, { delivered }, delivered ? '留言已送达发布者' : '留言已记录（发布者暂无在线账号，可稍后线下联系）');
  }));

/* ------------------------------ 信用评价 ------------------------------ */

router.post('/:id/rating', authRequired, wrap(createRating));

/* ------------------------------ 状态机动作 ------------------------------ */

function setStatus(id, status, extraPatch) {
  const row = getRow(id);
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }
  Object.assign(extra, extraPatch || {});
  db.prepare('UPDATE items SET status = ?, extra = ?, updated_at = ? WHERE id = ?')
    .run(status, JSON.stringify(extra), now(), id);
}

/**
 * 状态机：
 * lost:   待认领 --claim--> 认领中 --return--> 已归还；认领中 --cancel--> 待认领
 * errand: 待接单 --accept--> 进行中 --complete--> 已完成；待接单/进行中 --cancel--> 已取消
 * idle:   在售 --buy--> 已售；在售 --off--> 已下架；已下架 --on--> 在售
 */
router.post('/:id/actions', authRequired, requirePerm('item:operate'), wrap((req, res) => {
  const body = req.body || {};
  const action = String(body.action || '');
  const row = getRow(req.params.id);
  const viewer = req.user;
  const admin = isAdmin(viewer);
  const owner = row.owner_id === viewer.id;
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }

  const result = tx(() => {
    if (row.type === 'lost') {
      if (action === 'claim') {
        if (row.status !== '待认领') throw new ApiError(409, '该失物当前状态为「' + row.status + '」，无法认领', 'BAD_STATUS');
        if (owner) throw new ApiError(400, '不能认领自己发布的失物', 'OWN_ITEM');
        if (extra.answer) {
          const given = cleanText(body.answer, 80).toLowerCase();
          if (!given) throw new ApiError(400, '请先回答问题再认领', 'ANSWER_REQUIRED');
          if (given !== String(extra.answer).trim().toLowerCase()) {
            throw new ApiError(400, '回答不正确，请核对物品细节后再试', 'WRONG_ANSWER');
          }
        }
        setStatus(row.id, '认领中', { claimedBy: viewer.username, claimedById: viewer.id, claimedAt: now() });
        return { message: '认领成功，请等待归还确认' };
      }
      if (action === 'return') {
        if (row.status !== '认领中') throw new ApiError(409, '只有「认领中」的失物才能确认归还', 'BAD_STATUS');
        if (!owner && !admin) throw new ApiError(403, '只有发布者或管理员可以确认归还', 'FORBIDDEN');
        const held = pricing.escrowHeld(row, extra);
        const paid = pricing.payoutEscrow(extra.claimedById, held, '悬赏入账 · ' + row.title, 'lost', row.id);
        setStatus(row.id, '已归还', { returnedAt: now(), escrow: 0, settledAt: now() });
        return { message: paid > 0 ? '已确认归还，悬赏 ' + paid + ' 积分已发放' : '已确认归还' };
      }
      if (action === 'cancel') {
        if (row.status !== '认领中') throw new ApiError(409, '只有「认领中」的失物才能取消认领', 'BAD_STATUS');
        if (!owner && extra.claimedById !== viewer.id && !admin) {
          throw new ApiError(403, '只有发布者、认领人或管理员可以取消认领', 'FORBIDDEN');
        }
        setStatus(row.id, '待认领', { claimedBy: null, claimedById: null, claimedAt: null });
        return { message: '已取消认领' };
      }
      throw new ApiError(400, '该条目不支持动作：' + action, 'UNKNOWN_ACTION');
    }

    if (row.type === 'errand') {
      if (action === 'accept') {
        if (row.status !== '待接单') throw new ApiError(409, '该任务当前状态为「' + row.status + '」，无法接单', 'BAD_STATUS');
        if (owner) throw new ApiError(400, '不能接自己发布的任务', 'OWN_ITEM');
        setStatus(row.id, '进行中', { acceptedBy: viewer.username, acceptedById: viewer.id, acceptedAt: now() });
        return { message: '接单成功，记得按时完成' };
      }
      if (action === 'complete') {
        if (row.status !== '进行中') throw new ApiError(409, '只有「进行中」的任务才能确认完成', 'BAD_STATUS');
        if (!owner && extra.acceptedById !== viewer.id && !admin) {
          throw new ApiError(403, '只有发布者、接单人（或管理员）可以确认完成', 'FORBIDDEN');
        }
        const held = pricing.escrowHeld(row, extra);
        const paid = pricing.payoutEscrow(extra.acceptedById, held, '完成跑腿 · ' + row.title, 'errand', row.id);
        if (extra.acceptedById) {
          db.prepare('UPDATE users SET tasks_done = tasks_done + 1 WHERE id = ?').run(extra.acceptedById);
        }
        setStatus(row.id, '已完成', { finishedAt: now(), escrow: 0, settledAt: now() });
        return { message: paid > 0 ? '任务已完成，报酬 ' + paid + ' 积分已发放' : '任务已完成' };
      }
      if (action === 'cancel') {
        if (row.status !== '待接单' && row.status !== '进行中') {
          throw new ApiError(409, '当前状态「' + row.status + '」不可取消', 'BAD_STATUS');
        }
        if (!owner && extra.acceptedById !== viewer.id && !admin) {
          throw new ApiError(403, '只有发布者、接单人或管理员可以取消任务', 'FORBIDDEN');
        }
        const held = pricing.escrowHeld(row, extra);
        const refunded = pricing.refundEscrow(row, held, '任务取消退回', row.id);
        setStatus(row.id, '已取消', { cancelledAt: now(), escrow: 0, refundedAt: now() });
        return { message: refunded > 0 ? '任务已取消，托管报酬 ' + refunded + ' 积分已退回发布者' : '任务已取消' };
      }
      throw new ApiError(400, '该条目不支持动作：' + action, 'UNKNOWN_ACTION');
    }

    if (row.type === 'idle') {
      if (action === 'buy') {
        if (row.status !== '在售') throw new ApiError(409, '该闲置当前状态为「' + row.status + '」，无法购买', 'BAD_STATUS');
        if (owner) throw new ApiError(400, '不能购买自己上架的闲置', 'OWN_ITEM');
        const price = row.price || 0;
        const deduct = PRICING.DEDUCT_TIERS.indexOf(Number(extra.deduct)) !== -1 ? Number(extra.deduct) : PRICING.DEDUCT_DEFAULT;
        // 抵扣积分由服务端按标价 × 抵扣比例 × 10 计算，不信任客户端数值
        const pointsDue = pricing.pointsForPrice(price, deduct);
        if (body.usePoints !== undefined && body.usePoints !== null && body.usePoints !== '') {
          if (!Number.isFinite(Number(body.usePoints)) || Number(body.usePoints) !== pointsDue) {
            throw new ApiError(400, '抵扣积分应为 ' + pointsDue + '（标价 ¥' + price + ' × 抵扣 ' + Math.round(deduct * 100) + '%），请刷新后重试', 'POINTS_MISMATCH');
          }
        }
        const cashDue = pricing.cashForPrice(price, deduct);
        if (pointsDue > 0) {
          // 买家抵扣的积分同额转给卖家；平台不抽成
          addLedger(viewer.id, -pointsDue, '闲置抵扣 · ' + row.title, 'idle', row.id);
          if (row.owner_id) addLedger(row.owner_id, pointsDue, '旧物售出 · ' + row.title, 'idle', row.id);
        }
        setStatus(row.id, '已售', {
          buyer: viewer.username, buyerId: viewer.id, soldAt: now(),
          pointsUsed: pointsDue, cashDue: cashDue, platformFee: 0
        });
        return {
          message: '购买成功' + (pointsDue > 0 ? '，已抵扣 ' + pointsDue + ' 积分（≈¥' + (pointsDue / PRICING.POINTS_PER_YUAN) + '），剩余 ¥' + cashDue + ' 线下结清' : ''),
          pointsUsed: pointsDue
        };
      }
      if (action === 'off' || action === 'on') {
        const expect = action === 'off' ? '在售' : '已下架';
        const next = action === 'off' ? '已下架' : '在售';
        if (row.status !== expect) throw new ApiError(409, '当前状态「' + row.status + '」不能执行该操作', 'BAD_STATUS');
        if (!owner && !admin) throw new ApiError(403, '只有发布者或管理员可以上下架', 'FORBIDDEN');
        setStatus(row.id, next, {});
        return { message: action === 'off' ? '已下架' : '已重新上架' };
      }
      throw new ApiError(400, '该条目不支持动作：' + action, 'UNKNOWN_ACTION');
    }

    throw new ApiError(400, '未知的条目类型', 'INVALID_TYPE');
  });

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(viewer.id);
  ok(res, {
    item: itemFor(getRow(row.id), viewer),
    points: freshUser ? freshUser.points : undefined
  }, result.message || '操作成功');
}));

module.exports = router;
