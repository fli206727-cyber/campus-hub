'use strict';
/**
 * seed.js — 初始化数据库
 * 1) 账号：李婕(superadmin) / 管理员(admin) / 林知夏(user)，学号 / 工号统一 11 位
 * 2) 内容：通过 vm 直接加载前端 js/data.js，保证与前端 45 条种子数据完全一致
 * 3) 注册名单：同样读取 js/data.js 的 CampusData.roster（单一事实来源），种子账号对应行标记为已注册
 * 4) 积分流水：与前端 seedLedger 一致
 * 用法：node src/seed.js            （表为空时才写入）
 *       node src/seed.js --reset    （清空业务表后重建，谨慎）
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const bcrypt = require('bcryptjs');
const { db, initSchema, now, uid } = require('./db');

const SEED_USERS = [
  {
    id: 'u-lijie', username: '李婕', studentId: '20260000001', password: '20260000001',
    role: 'superadmin', identity: 'admin', identityLabel: '超级管理员',
    points: 1280, credit: 4.9, tasksDone: 12, joined: '2024-09-01'
  },
  {
    id: 'u-admin', username: '管理员', studentId: '90000000001', password: 'admin123456',
    role: 'admin', identity: 'admin', identityLabel: '系统管理员',
    points: 100, credit: 5.0, tasksDone: 0, joined: '2024-09-01'
  },
  {
    id: 'u-linzhixia', username: '林知夏', studentId: '52242101001', password: '52242101001',
    role: 'user', identity: 'student', identityLabel: '学生',
    points: 360, credit: 4.7, tasksDone: 3, joined: '2024-09-01'
  }
];

/** 加载前端 data.js 中的 CampusData（不依赖浏览器） */
function loadFrontendData() {
  const file = path.join(__dirname, '..', '..', 'js', 'data.js');
  const code = fs.readFileSync(file, 'utf8');
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(code, sandbox, { filename: 'js/data.js' });
  const data = sandbox.window.CampusData;
  if (!data) throw new Error('无法从前端 js/data.js 读取 CampusData');
  return data;
}

function seedUsers() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return 0;
  const insert = db.prepare(`
    INSERT INTO users (id, username, student_id, password_hash, role, identity, identity_label, status, points, credit, tasks_done, joined, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
  `);
  const ts = now();
  SEED_USERS.forEach((u) => {
    insert.run(
      u.id, u.username, u.studentId,
      bcrypt.hashSync(u.password, 10),
      u.role, u.identity || 'student', u.identityLabel || '',
      u.points, u.credit, u.tasksDone, u.joined, ts
    );
  });
  return SEED_USERS.length;
}

/**
 * 注册名单：数据来自前端 js/data.js 的 CampusData.roster（单一事实来源）
 * 表为空时写入；三个种子账号对应的名单行标记为已注册（used_by / used_at）
 */
function seedRoster(data) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM roster').get().n;
  if (count > 0) return 0;
  const list = (data && data.roster) || [];
  if (!list.length) return 0;
  const insert = db.prepare(`
    INSERT INTO roster (id, name, code, kind, title, dept, role, used_by, used_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ts = now();
  let n = 0;
  list.forEach((r) => {
    const owner = SEED_USERS.filter((u) => u.username === r.name && u.studentId === r.code)[0] || null;
    insert.run(
      uid('R'), r.name, r.code, r.kind || 'student',
      r.title || '', r.dept || '',
      r.role || (r.kind === 'admin' ? 'admin' : 'user'),
      owner ? owner.id : null, owner ? ts : null, ts
    );
    n += 1;
  });
  return n;
}

function seedItems(data) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
  if (count > 0) return 0;
  const insert = db.prepare(`
    INSERT INTO items (id, type, category, title, description, place, status, owner_id, owner_name, reward, price, image, extra, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ts = now();
  const groups = [
    ['lost', data.lost, 'lost'],
    ['errand', data.errands, 'errand'],
    ['idle', data.idle, 'idle']
  ];
  let n = 0;
  // 种子数据视为「发布时已完成托管」：尚未结算的条目（待认领/认领中/待接单/进行中）带 escrow = reward，
  // 已终结的条目（已归还/已完成/已取消）escrow = 0，避免删除时误退。
  const OPEN_STATUSES = {
    lost: ['待认领', '认领中'],
    errand: ['待接单', '进行中']
  };
  groups.forEach(([type, list, hydrateType]) => {
    list.forEach((raw) => {
      const item = data.hydrate(hydrateType, raw);
      const extra = {};
      const columnKeys = ['type', 'category', 'title', 'desc', 'place', 'status', 'reward', 'price', 'image', 'owner'];
      Object.keys(item).forEach((k) => {
        if (columnKeys.indexOf(k) === -1) extra[k] = item[k];
      });
      if (type !== 'idle') {
        const reward = Number(item.reward) || 0;
        const open = OPEN_STATUSES[type].indexOf(item.status) !== -1;
        extra.escrow = open ? reward : 0;
        if (!open) extra.settled = true;
      }
      const ownerId = item.owner === '李婕' ? 'u-lijie' : (item.owner === '林知夏' ? 'u-linzhixia' : null);
      insert.run(
        item.id, type, item.category || null, item.title, item.desc || null, item.place || null,
        item.status || null, ownerId, item.owner || null,
        item.reward || 0, item.price || 0, item.image || null,
        JSON.stringify(extra), ts, ts
      );
      n += 1;
    });
  });
  return n;
}

function seedLedger() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM ledger').get().n;
  if (count > 0) return 0;
  const rows = [
    { delta: 500, title: '新同学报到礼', type: 'bonus' },
    { delta: 180, title: '完成跑腿 · 代买早餐豆浆油条', type: 'errand' },
    { delta: -60, title: '闲置抵扣 · 宿舍小台灯', type: 'idle' },
    { delta: 260, title: '完成跑腿 · 晚课代取生鲜', type: 'errand' },
    { delta: -90, title: '闲置抵扣 · 复古手账本', type: 'idle' },
    { delta: 490, title: '悬赏入账 · 找回一卡通', type: 'lost' }
  ];
  const insert = db.prepare(
    'INSERT INTO ledger (id, user_id, delta, title, type, balance, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  let balance = 0;
  rows.forEach((row, i) => {
    balance += row.delta;
    const ts = new Date(Date.now() - (rows.length - i) * 86400000).toISOString();
    insert.run('TX' + String(i + 1).padStart(3, '0'), 'u-lijie', row.delta, row.title, row.type, balance, null, ts);
  });
  return rows.length;
}

function seedFeedback() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM feedback').get().n;
  if (count > 0) return 0;
  const ts = now();
  const insert = db.prepare(
    'INSERT INTO feedback (id, user_id, name, contact, type, content, status, reply, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insert.run(uid('F'), 'u-linzhixia', '林知夏', 'linzhixia@example.com', '功能建议',
    '希望跑腿任务可以按截止时间排序，快到期的排在前面。', '待处理', null, ts);
  insert.run(uid('F'), 'u-lijie', '李婕', 'lijie@example.com', '内容纠错',
    '图书馆三楼自习室的失物地点描述可以再具体一点。', '已回复', '已补充具体座位区域说明，感谢反馈。', ts);
  return 2;
}

function clearBusinessTables() {
  ['items', 'ledger', 'favorites', 'feedback', 'messages', 'ratings', 'audit_logs', 'roster', 'rename_requests', 'users'].forEach((t) => {
    db.exec('DELETE FROM ' + t);
  });
}

function seedAll(options) {
  initSchema();
  const opts = options || {};
  if (opts.reset) clearBusinessTables();
  const data = loadFrontendData();
  const users = seedUsers();
  const roster = seedRoster(data);
  const items = seedItems(data);
  const ledger = seedLedger();
  const feedback = seedFeedback();
  return { users, roster, items, ledger, feedback, dbFile: db ? require('./db').DB_FILE : '' };
}

if (require.main === module) {
  const reset = process.argv.indexOf('--reset') !== -1;
  const result = seedAll({ reset });
  console.log('[seed] 完成：', JSON.stringify(result));
  if (result.items === 0 && result.users === 0) {
    console.log('[seed] 数据表已有数据，跳过（如需重建请加 --reset）');
  } else {
    console.log('[seed] 默认账号：李婕/20260000001（超级管理员）、管理员/admin123456（工号 90000000001，管理员）、林知夏/52242101001（普通用户）');
  }
}

module.exports = { seedAll, loadFrontendData, SEED_USERS };
