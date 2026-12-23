'use strict';
/**
 * scripts/backup.js — SQLite 在线备份（一致性快照）
 * 使用 node:sqlite 的 `VACUUM INTO`：不阻塞正在运行的服务，生成独立、已整理的 .db 文件。
 * 用法：npm run backup  →  backend/data/backups/campus-YYYYMMDD-HHmmss.db
 * 可用环境变量：
 *   CAMPUS_DB           指定要备份的数据库文件（默认 backend/data/campus.db）
 *   CAMPUS_BACKUP_DIR   指定备份输出目录（默认 backend/data/backups）
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB_FILE = process.env.CAMPUS_DB
  ? path.resolve(process.env.CAMPUS_DB)
  : path.join(__dirname, '..', 'data', 'campus.db');
const BACKUP_DIR = process.env.CAMPUS_BACKUP_DIR
  ? path.resolve(process.env.CAMPUS_BACKUP_DIR)
  : path.join(__dirname, '..', 'data', 'backups');

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

if (!fs.existsSync(DB_FILE)) {
  console.error('[backup] 数据库文件不存在：' + DB_FILE + '（请先启动服务完成初始化，或用 CAMPUS_DB 指定数据库）');
  process.exit(1);
}
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const target = path.join(BACKUP_DIR, 'campus-' + stamp(new Date()) + '.db');
if (fs.existsSync(target)) {
  console.error('[backup] 目标文件已存在（同一秒内重复执行）：' + target + '，请稍后重试');
  process.exit(1);
}

// SQLite 字符串字面量用单引号包裹，路径中的单引号需双写转义
let db = null;
try {
  db = new DatabaseSync(DB_FILE);
  db.exec("VACUUM INTO '" + target.replace(/'/g, "''") + "'");
} catch (err) {
  console.error('[backup] 备份失败：' + (err && err.message ? err.message : err));
  process.exitCode = 1;
  return;
} finally {
  if (db) {
    try { db.close(); } catch (e) { /* ignore */ }
  }
}

const size = fs.statSync(target).size;
console.log('[backup] 源数据库：' + DB_FILE);
console.log('[backup] 备份完成：' + target + '（' + (size / 1024).toFixed(1) + ' KB）');
