'use strict';
/** constants.js — 三类业务的分类、状态与默认状态（与前端 js/data.js 保持一致） */
const TYPES = ['lost', 'errand', 'idle'];

const CATEGORIES = {
  lost: ['证件卡类', '电子设备', '生活用品'],
  errand: ['取快递', '代买代购', '代办服务'],
  idle: ['教材书籍', '数码电子', '生活好物']
};

const STATUSES = {
  lost: ['待认领', '认领中', '已归还'],
  errand: ['待接单', '进行中', '已完成', '已取消'],
  idle: ['在售', '已售', '已下架']
};

const DEFAULT_STATUS = { lost: '待认领', errand: '待接单', idle: '在售' };

const ID_PREFIX = { lost: 'L', errand: 'E', idle: 'I' };

/**
 * 统一定价规范（与前端 js/data.js 的 pricing 保持一致）
 * 1 元 = 10 积分；平台手续费 0%（不抽成）；
 * 失物悬赏、跑腿酬劳在发布时预扣托管（escrow），结算给认领人/接单人，取消或删除退回。
 */
const PRICING = {
  POINTS_PER_YUAN: 10,
  IDLE_PRICE: { min: 1, max: 5000, default: 30 },
  DEDUCT_TIERS: [0.3, 0.5, 0.6],
  DEDUCT_DEFAULT: 0.5,
  ERRAND_REWARD: { min: 10, max: 500, default: 60 },
  LOST_REWARD: { min: 0, max: 1000, default: 60 },
  SIGNUP_BONUS: 70,
  ADMIN_DELTA_MAX: 5000,
  PLATFORM_FEE_RATE: 0
};

/**
 * 注册名单的身份类别（与前端 js/data.js 的 roster.kind 保持一致）
 * 身份类别（学生 / 校园员工 / 教职工·职能部门）与账号角色（普通用户 / 管理员）是两个独立维度，
 * 管理员新增名单时可分别选择。
 */
const ROSTER_KINDS = { student: '学生', staff: '校园员工', admin: '教职工 / 职能部门' };

module.exports = { TYPES, CATEGORIES, STATUSES, DEFAULT_STATUS, ID_PREFIX, PRICING, ROSTER_KINDS };
