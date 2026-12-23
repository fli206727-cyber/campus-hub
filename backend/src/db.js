'use strict';
/**
 * db.js — SQLite 连接与建表
 * 使用 Node 22 内置 node:sqlite（无需编译原生模块），数据库文件位于 backend/data/campus.db
 */
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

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
      created_at TEXT NOT NULL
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

/** 把 SQLite 行转为前端口径的用户对象（不含密码哈希） */
function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    studentId: row.student_id,
    role: row.role,
    status: row.status,
    points: row.points,
    credit: row.credit,
    tasksDone: row.tasks_done,
    joined: row.joined,
    createdAt: row.created_at
  };
}

/** 把 SQLite 行转为前端口径的条目对象（与 js/data.js 字段保持一致） */
function toItem(row) {
  if (!row) return null;
  let extra = {};
  try { extra = JSON.parse(row.extra || '{}'); } catch (e) { extra = {}; }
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
    owner: row.owner_name,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  // 合并扩展字段（仅写入有效值，保持与种子数据一致的字段名）
  Object.keys(extra).forEach((k) => {
    if (extra[k] !== undefined && extra[k] !== null && extra[k] !== '') item[k] = extra[k];
  });
  if (item.tags === undefined) item.tags = [];
  return item;
}

module.exports = { db, DB_FILE, initSchema, now, uid, toUser, toItem };
