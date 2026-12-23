'use strict';
/** routes/messages.js — 当前用户站内消息（可按 itemId 过滤） */
const express = require('express');
const { userMessages } = require('../db');
const { ok, wrap } = require('../lib/http');
const { authRequired } = require('../middleware/auth');

const router = express.Router();
router.use(authRequired);

router.get('/', wrap((req, res) => {
  const itemId = String(req.query.itemId || '').trim();
  ok(res, { messages: userMessages(req.user.id, { itemId }) });
}));

module.exports = router;
