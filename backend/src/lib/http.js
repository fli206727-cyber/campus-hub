'use strict';
/** http.js — 统一响应与错误类型 */

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'ERROR';
  }
}

function ok(res, data, message) {
  return res.json({ ok: true, data: data === undefined ? null : data, message: message || '' });
}

function fail(res, status, message, code) {
  return res.status(status).json({ ok: false, message: message || '请求失败', code: code || 'ERROR' });
}

/** 包装路由，统一把异常交给全局错误处理 */
function wrap(fn) {
  return (req, res, next) => {
    try {
      const ret = fn(req, res, next);
      if (ret && typeof ret.catch === 'function') ret.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

function intParam(value, fallback, min, max) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

module.exports = { ApiError, ok, fail, wrap, intParam };
