'use strict';
/**
 * server.js — 校园生活志后端服务入口
 * 启动：npm start（默认 http://localhost:3001）
 * 同时托管前端静态页面，访问 http://localhost:3001/ 即可使用在线模式；
 * 也可以直接双击打开 index.html（file://），此时 api.js 会自动回退 localStorage 离线模式。
 */
const path = require('node:path');
const express = require('express');
const { db, initSchema, UPLOADS_DIR } = require('./db');
const { seedAll } = require('./seed');
const { attachUser } = require('./middleware/auth');
const { ApiError, ok } = require('./lib/http');
const { ROLES, ROLE_LABELS, PERMISSIONS } = require('./lib/roles');
const { TYPES, CATEGORIES, STATUSES, DEFAULT_STATUS } = require('./lib/constants');

const PORT = parseInt(process.env.PORT, 10) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, '..', '..'); // campus-hub 根目录

// 生产环境必须显式设置 JWT_SECRET（缺失则拒绝启动，避免误用开发默认密钥；开发环境仅打印 [安全提示]）
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  console.error('[启动失败] 生产环境（NODE_ENV=production）必须设置 JWT_SECRET 环境变量；当前未设置，已拒绝启动。');
  process.exit(1);
}

// 1. 初始化数据库；空库自动写入 45 条种子数据与三个演示账号
initSchema();
const empty = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
if (empty) {
  const res = seedAll();
  console.log('[boot] 首次启动，已写入种子数据：', JSON.stringify(res));
}

const app = express();
app.disable('x-powered-by');

// 2. 请求体解析（图片以压缩后的 dataURL 提交，上限 6MB）
app.use(express.json({ limit: '6mb' }));

// 3. 开发期请求日志（API 限定，便于调试权限问题）
app.use('/api', (req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    console.log(`[api] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started}ms)`);
  });
  next();
});

// 4. 允许 file:// 直接打开前端时跨域调用（Bearer Token，不依赖 Cookie）
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// 5. 解析登录态（公开接口不强制登录，需要时由路由中间件拦截）
app.use('/api', attachUser);

// 6. 健康检查：前端 api.js 通过它判断是否处于「在线模式」
app.get('/api/health', (req, res) => {
  ok(res, {
    name: 'campus-hub-backend',
    version: '1.0.0',
    mode: 'online',
    auth: 'jwt-bearer',
    database: 'sqlite',
    time: new Date().toISOString()
  });
});

// 7. 元信息：角色、权限矩阵、分类、状态机（前后端共用同一份定义）
app.get('/api/meta/permissions', (req, res) => {
  ok(res, {
    roles: Object.keys(ROLE_LABELS).map((key) => ({ key, label: ROLE_LABELS[key] })),
    permissions: PERMISSIONS,
    types: TYPES,
    categories: CATEGORIES,
    statuses: STATUSES,
    defaultStatus: DEFAULT_STATUS
  });
});

// 8. 业务路由
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/uploads', require('./routes/uploads'));
app.use('/api/items', require('./routes/items'));
app.use('/api/ratings', require('./routes/ratings'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/admin', require('./routes/admin'));

// 9. API 404
app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, message: '接口不存在：' + req.method + ' ' + req.originalUrl, code: 'NOT_FOUND' });
});

// 10. 禁止通过静态服务访问后端源码与数据库文件
app.use('/backend', (req, res) => {
  res.status(404).json({ ok: false, message: 'Not Found', code: 'NOT_FOUND' });
});

// 11. 上传图片静态服务（缓存 7 天，缺失文件直接 404）
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d', fallthrough: false }));

// 12. 同源托管前端页面（原生版 + 管理后台），http://localhost:3001/ 直接可用
app.use(express.static(ROOT, { index: 'index.html', extensions: ['html'] }));

// 13. 统一错误处理
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof ApiError) {
    return res.status(err.status).json({ ok: false, message: err.message, code: err.code });
  }
  if (err && (err.status === 404 || err.statusCode === 404)) {
    return res.status(404).json({ ok: false, message: '图片不存在或已被删除', code: 'NOT_FOUND' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, message: '提交内容过大（上限 6MB），请压缩图片后重试', code: 'PAYLOAD_TOO_LARGE' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, message: '请求体不是合法的 JSON', code: 'BAD_JSON' });
  }
  console.error('[error]', err);
  res.status(500).json({ ok: false, message: '服务器内部错误，请稍后重试', code: 'INTERNAL' });
});

const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  校园生活志后端已启动');
  console.log('  → 网站前台：http://localhost:' + PORT + '/');
  console.log('  → 管理后台：http://localhost:' + PORT + '/admin.html');
  console.log('  → 接口地址：http://localhost:' + PORT + '/api/health');
  console.log('  演示账号：');
  console.log('    超级管理员  李婕 / 20260000001');
  console.log('    管理员      管理员 / admin123456（工号 90000000001）');
  console.log('    普通用户    林知夏 / 52242101001');
  if (!process.env.JWT_SECRET) {
    console.log('  [安全提示] 未设置 JWT_SECRET，当前使用开发默认密钥；生产部署请通过环境变量设置 JWT_SECRET');
  }
  console.log('');
});

function shutdown() {
  server.close(() => {
    try { db.close(); } catch (e) { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
