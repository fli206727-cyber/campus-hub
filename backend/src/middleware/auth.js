'use strict';
/**
 * auth.js — JWT 签发与校验中间件
 * 权限检查永远以数据库里的最新用户为准，封禁立即生效，不信任 token 里的角色快照。
 */
const jwt = require('jsonwebtoken');
const { db, toUser } = require('../db');
const { ROLES, ROLE_LABELS, can } = require('../lib/roles');
const { ApiError } = require('../lib/http');

const JWT_SECRET = process.env.JWT_SECRET || 'campus-hub-dev-secret-change-me';
const JWT_EXPIRES = '7d';

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, username: user.username },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.indexOf('Bearer ') === 0) return header.slice(7).trim();
  return null;
}

/** 解析 token（不强制登录），失败则视为游客 */
function attachUser(req, res, next) {
  req.user = null;
  const token = readToken(req);
  if (!token) return next();
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return next();
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!row) return next();
  // 被封禁的账号仍按游客处理公开接口；需要登录的接口会给出明确提示
  if (row.status !== 'active') { req.banned = true; return next(); }
  req.user = toUser(row);
  next();
}

/** 必须登录 */
function authRequired(req, res, next) {
  if (req.banned) return next(new ApiError(403, '账号已被封禁，请联系管理员', 'ACCOUNT_BANNED'));
  if (!req.user) return next(new ApiError(401, '请先登录', 'UNAUTHORIZED'));
  next();
}

/** 需要某个权限点（权限矩阵定义见 lib/roles.js） */
function requirePerm(permKey) {
  return (req, res, next) => {
    if (req.banned) return next(new ApiError(403, '账号已被封禁，请联系管理员', 'ACCOUNT_BANNED'));
    if (!req.user) return next(new ApiError(401, '请先登录', 'UNAUTHORIZED'));
    if (!can(req.user.role, permKey)) {
      return next(new ApiError(403, '权限不足：' + permKey, 'FORBIDDEN'));
    }
    next();
  };
}

/** 需要指定角色之一 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, '请先登录', 'UNAUTHORIZED'));
    if (roles.indexOf(req.user.role) === -1) {
      return next(new ApiError(403, '权限不足，需要角色：' + roles.map((r) => ROLE_LABELS[r] || r).join(' / '), 'FORBIDDEN'));
    }
    next();
  };
}

function isAdmin(user) {
  return !!user && (user.role === ROLES.ADMIN || user.role === ROLES.SUPERADMIN);
}

module.exports = { signToken, attachUser, authRequired, requirePerm, requireRole, isAdmin, JWT_SECRET, JWT_EXPIRES };
