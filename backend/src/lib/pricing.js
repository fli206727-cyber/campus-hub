'use strict';
/**
 * pricing.js — 定价换算与积分托管
 * 口径：
 *   1 元 = 10 积分；平台手续费 0%
 *   闲置抵扣积分 = round(price × deduct × 10)，成交时由买家转给卖家，其余线下结清
 *   失物悬赏 / 跑腿酬劳在发布时从发布者余额预扣托管（extra.escrow），
 *   归还 / 完成时转给认领人 / 接单人；跑腿取消、条目删除退回发布者；失物取消认领不退。
 */
const { db, now } = require('../db');
const { PRICING } = require('./constants');
const { addLedger } = require('./tx');

/** 闲置抵扣积分（买家需支付的积分 = 卖家收到的积分） */
function pointsForPrice(price, deduct) {
  const p = Number(price) || 0;
  const d = Number(deduct) || 0;
  return Math.round(p * d * PRICING.POINTS_PER_YUAN);
}

/** 折旧后需线下支付的现金（元，保留两位小数） */
function cashForPrice(price, deduct) {
  const p = Number(price) || 0;
  const d = Number(deduct) || 0;
  return Math.round(p * (1 - d) * 100) / 100;
}

/** 解析 items.extra，异常时返回空对象 */
function parseExtra(row) {
  try {
    const parsed = JSON.parse(row.extra || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

/**
 * 当前仍处于托管中的积分：
 *   新数据以 extra.escrow 为准；历史数据（无 escrow 字段）按尚未结算的 reward 视为托管中
 */
function escrowHeld(row, extra) {
  if (extra && extra.escrow !== undefined) {
    return Math.max(0, parseInt(extra.escrow, 10) || 0);
  }
  return Math.max(0, parseInt(row.reward, 10) || 0);
}

/** 发布托管：从发布者余额预扣 amount 积分（须在事务内调用） */
function holdEscrow(ownerId, amount, title, ref) {
  const value = Math.max(0, parseInt(amount, 10) || 0);
  if (!ownerId || value <= 0) return 0;
  addLedger(ownerId, -value, '发布托管 · ' + title, 'escrow', ref);
  return value;
}

/** 结算托管：把托管积分发放给获得者（须在事务内调用），返回实际发放金额 */
function payoutEscrow(toUserId, amount, title, type, ref) {
  const value = Math.max(0, parseInt(amount, 10) || 0);
  if (!toUserId || value <= 0) return 0;
  addLedger(toUserId, value, title, type, ref);
  return value;
}

/** 退回托管：把未结算的托管积分退回发布者（须在事务内调用），返回实际退回金额 */
function refundEscrow(row, amount, title, ref) {
  const value = Math.max(0, parseInt(amount, 10) || 0);
  if (!row.owner_id || value <= 0) return 0;
  addLedger(row.owner_id, value, title, 'refund', ref);
  return value;
}

/** 调整托管金额（发布者修改悬赏/酬劳时）：diff > 0 追加扣款，diff < 0 退回差额（须在事务内调用） */
function adjustEscrow(ownerId, diff, title, ref) {
  if (!ownerId || !diff) return 0;
  if (diff > 0) {
    addLedger(ownerId, -diff, '追加托管 · ' + title, 'escrow', ref);
  } else {
    addLedger(ownerId, -diff, '调低退回 · ' + title, 'refund', ref);
  }
  return diff;
}

function stamp() {
  return now();
}

module.exports = {
  pointsForPrice,
  cashForPrice,
  parseExtra,
  escrowHeld,
  holdEscrow,
  payoutEscrow,
  refundEscrow,
  adjustEscrow,
  stamp
};
