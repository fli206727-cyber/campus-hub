'use strict';
/**
 * db.js — SQLite 连接与建表
 * 使用 Node 22 内置 node:sqlite（无需编译原生模块），数据库文件位于 backend/data/campus.db
 */
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { ApiError } = require('./lib/http');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_FILE = process.env.CAMPUS_DB || path.join(DATA_DIR, 'campus.db');
const db = new DatabaseSync(DB_FILE);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      student_id TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      points INTEGER NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 5.0,
      tasks_done INTEGER NOT NULL DEFAULT 0,
      joined TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      category TEXT,
      title TEXT NOT NULL,
      description TEXT,
      place TEXT,
      status TEXT,
      owner_id TEXT,
      owner_name TEXT,
      reward INTEGER DEFAULT 0,
      price INTEGER DEFAULT 0,
      image TEXT,
      extra TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_items_type ON items(type);
    CREATE INDEX IF NOT EXISTS idx_items_owner ON items(owner_id);

    CREATE TABLE IF NOT EXISTS ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      title TEXT NOT NULL,
      type TEXT,
      balance INTEGER NOT NULL,
      ref TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id);

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      name TEXT,
      contact TEXT,
      type TEXT,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '待处理',
      reply TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT,
      body TEXT,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      parent_id TEXT,
      item_id TEXT,
      sender_id TEXT,
      sender_name TEXT,
      reply_to_name TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

    -- 注册名单（白名单）：注册 / 登录时按「姓名 + 11 位学号 / 工号」精确配对
    -- kind: student 学生 | staff 校园员工 | admin 教职工 / 职能部门
    -- role: 注册成功后写入 users.role（user / admin / superadmin），与 kind 独立设置
    CREATE TABLE IF NOT EXISTS roster (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL DEFAULT 'student',
      title TEXT,
      dept TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      used_by TEXT,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_roster_code ON roster(code);
    CREATE INDEX IF NOT EXISTS idx_roster_name ON roster(name);

    -- 改名申请：用户提交新姓名 → 管理员审核通过后才真正更新（users / items / roster 同步）
    -- status: pending 待审核 | approved 已通过 | rejected 已拒绝
    CREATE TABLE IF NOT EXISTS rename_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      old_name TEXT NOT NULL,
      new_name TEXT NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      review_note TEXT,
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rename_user ON rename_requests(user_id);
    CREATE INDEX IF NOT EXISTS idx_rename_status ON rename_requests(status);

    -- 信用评价：每条已完成交易双方各可评价一次（UNIQUE(item_id, from_user_id)）
    CREATE TABLE IF NOT EXISTS ratings (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL,
      from_user_id TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(item_id, from_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ratings_to ON ratings(to_user_id);
  `);

  // 兼容已有数据库：users 表补 identity（身份类别）与 identity_label（具体身份）两列
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (userCols.indexOf('identity') === -1) {
    db.exec("ALTER TABLE users ADD COLUMN identity TEXT DEFAULT 'student'");
  }
  if (userCols.indexOf('identity_label') === -1) {
    db.exec("ALTER TABLE users ADD COLUMN identity_label TEXT DEFAULT ''");
  }
  // 兼容已有数据库：items 表补 anonymous（匿名发布标记，1 = 前台隐藏真实发布者、后台可见）
  const itemCols = db.prepare('PRAGMA table_info(items)').all().map((c) => c.name);
  if (itemCols.indexOf('anonymous') === -1) {
    db.exec('ALTER TABLE items ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0');
  }
  // 兼容已有数据库：messages 表补留言双向回复相关列
  const msgCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  [
    ['parent_id', 'TEXT'],
    ['item_id', 'TEXT'],
    ['sender_id', 'TEXT'],
    ['sender_name', 'TEXT'],
    ['reply_to_name', 'TEXT']
  ].forEach((pair) => {
    if (msgCols.indexOf(pair[0]) === -1) {
      db.exec('ALTER TABLE messages ADD COLUMN ' + pair[0] + ' ' + pair[1]);
    }
  });
  // 索引需在新列补齐后创建，兼容旧库平滑迁移
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_parent ON messages(parent_id);
    CREATE INDEX IF NOT EXISTS idx_messages_item ON messages(item_id);
  `);
}

function now() {
  return new Date().toISOString();
}

let seq = 0;
function uid(prefix) {
  seq = (seq + 1) % 1296;
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
    Math.random().toString(36).slice(2, 7) + seq.toString(36);
}

/** 信用聚合：按评价表统计均分、条数与等级（无评价时 avgScore = null） */
function creditOf(userId) {
  const r = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(score), 0) AS s FROM ratings WHERE to_user_id = ?').get(userId);
  const count = r.n;
  const avgScore = count ? Number((r.s / count).toFixed(1)) : null;
  let level = '暂无评价';
  if (count > 0) {
    if (avgScore >= 4.5) level = '优秀';
    else if (avgScore >= 3.5) level = '良好';
    else if (avgScore >= 2.5) level = '一般';
    else level = '待提升';
  }
  return { avgScore, count, level };
}

/** 已完成条目的双方参与者：lost 已归还 / errand 已完成 / idle 已售；未终态返回 null */
function completedParticipants(row) {
  if (!row) return null;
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }
  if (row.type === 'lost' && row.status === '已归还') return [row.owner_id, extra.claimedById];
  if (row.type === 'errand' && row.status === '已完成') return [row.owner_id, extra.acceptedById];
  if (row.type === 'idle' && row.status === '已售') return [row.owner_id, extra.buyerId];
  return null;
}

/** 校验图片地址：允许上传落盘的 /uploads/<文件名>，兼容既有 dataURL / http(s) / images / screenshots */
function cleanImage(value) {
  if (!value) return '';
  const s = String(value);
  if (s.length > 2 * 1024 * 1024) throw new ApiError(413, '图片体积过大，请压缩后再上传', 'IMAGE_TOO_LARGE');
  if (!/^(https?:\/\/|data:image\/|images\/|\.?\/?screenshots\/|\/uploads\/[A-Za-z0-9._-]+$)/i.test(s)) {
    throw new ApiError(400, '图片地址格式不合法', 'INVALID_IMAGE');
  }
  return s;
}

/** 用户站内消息（含留言双向回复字段；opts.itemId 可按条目过滤） */
function userMessages(userId, opts) {
  opts = opts || {};
  const sql = 'SELECT * FROM messages WHERE user_id = ?' + (opts.itemId ? ' AND item_id = ?' : '') + ' ORDER BY created_at DESC LIMIT 100';
  const rows = opts.itemId ? db.prepare(sql).all(userId, String(opts.itemId)) : db.prepare(sql).all(userId);
  return rows.map((m) => {
    const parent = m.parent_id ? db.prepare('SELECT sender_name FROM messages WHERE id = ?').get(m.parent_id) : null;
    return {
      id: m.id, title: m.title, body: m.body, read: !!m.read, date: m.created_at,
      parentId: m.parent_id || null, itemId: m.item_id || null,
      senderId: m.sender_id || null, senderName: m.sender_name || '',
      replyToName: m.reply_to_name || '',
      parentSenderName: (parent && parent.sender_name) || m.reply_to_name || ''
    };
  });
}

/** 把 SQLite 行转为前端口径的用户对象（不含密码哈希） */
function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    studentId: row.student_id,
    role: row.role,
    identity: row.identity || 'student',
    identityLabel: row.identity_label || '',
    status: row.status,
    points: row.points,
    credit: creditOf(row.id),
    tasksDone: row.tasks_done,
    joined: row.joined,
    createdAt: row.created_at
  };
}

/**
 * 把 SQLite 行转为前端口径的条目对象（与 js/data.js 字段保持一致）
 * 匿名发布：默认对外隐藏真实发布者（owner 显示「匿名同学」、ownerId 置空）；
 * 传入 { reveal: true } 时返回真实发布者（本人 / 管理员后台）。
 */
function toItem(row, opts) {
  if (!row) return null;
  opts = opts || {};
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }
  const anonymous = !!row.anonymous || extra.anonymous === true;
  const hidden = anonymous && !opts.reveal;
  const item = {
    id: row.id,
    type: row.type,
    category: row.category,
    title: row.title,
    desc: row.description,
    place: row.place,
    status: row.status,
    reward: row.reward || 0,
    price: row.price || 0,
    image: row.image,
    anonymous: anonymous,
    owner: hidden ? '匿名同学' : row.owner_name,
    ownerId: hidden ? null : row.owner_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  // 合并扩展字段（仅写入有效值，保持与种子数据一致的字段名）
  Object.keys(extra).forEach((k) => {
    if (extra[k] !== undefined && extra[k] !== null && extra[k] !== '') item[k] = extra[k];
  });
  if (item.tags === undefined) item.tags = [];
  // 当前登录用户对该条目的评价（仅本人可见，不泄露他人评分明细）
  item.myRating = opts.viewerId
    ? (db.prepare('SELECT score, comment FROM ratings WHERE item_id = ? AND from_user_id = ?').get(row.id, opts.viewerId) || null)
    : null;
  return item;
}

module.exports = {
  db, DB_FILE, UPLOADS_DIR, initSchema, now, uid,
  toUser, toItem, creditOf, completedParticipants, cleanImage, userMessages
};
