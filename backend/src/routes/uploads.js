'use strict';
/** routes/uploads.js — 图片上传落盘（base64 dataURL → backend/data/uploads/） */
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { UPLOADS_DIR, uid } = require('../db');
const { ok, wrap, ApiError } = require('../lib/http');
const { authRequired } = require('../middleware/auth');
const rateLimit = require('../lib/rateLimit');

const router = express.Router();
const MAX_BYTES = 2 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/;
const EXT = { png: 'png', jpeg: 'jpg', jpg: 'jpg', webp: 'webp', gif: 'gif' };

router.post('/',
  authRequired,
  rateLimit.limitMiddleware('uploads', 30, rateLimit.WINDOW_MS, (req) => rateLimit.ipOf(req) + '|' + req.user.id),
  wrap((req, res) => {
    const raw = String((req.body || {}).dataUrl || '');
    const m = DATA_URL_RE.exec(raw);
    if (!m) {
      throw new ApiError(400, '图片格式不合法，仅支持 png / jpeg / jpg / webp / gif 的 base64 dataURL', 'INVALID_IMAGE');
    }
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > MAX_BYTES) {
      throw new ApiError(413, '图片体积不能超过 2MB', 'IMAGE_TOO_LARGE');
    }
    if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const name = uid('IMG') + '.' + EXT[m[1].toLowerCase()];
    fs.writeFileSync(path.join(UPLOADS_DIR, name), buf);
    ok(res, { url: '/uploads/' + name, size: buf.length }, '上传成功');
  }));

module.exports = router;
