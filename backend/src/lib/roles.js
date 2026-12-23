'use strict';
/**
 * roles.js — 角色与权限矩阵（RBAC 单一事实来源）
 * 前端 admin.html 通过 GET /api/meta/permissions 读取，保证前后端对权限的理解一致。
 */
const ROLES = {
  GUEST: 'guest',
  USER: 'user',
  ADMIN: 'admin',
  SUPERADMIN: 'superadmin'
};

const ROLE_LABELS = {
  guest: '游客',
  user: '普通用户',
  admin: '管理员',
  superadmin: '超级管理员'
};

/**
 * 权限矩阵：key / 说明 / 允许的角色
 * 后端中间件只认这里的定义，避免各处手写字符串判断漏配。
 */
const PERMISSIONS = [
  { key: 'item:browse', label: '浏览 / 搜索 / 查看详情', roles: ['guest', 'user', 'admin', 'superadmin'] },
  { key: 'item:create', label: '发布失物、跑腿、闲置', roles: ['user', 'admin', 'superadmin'] },
  { key: 'item:own', label: '编辑 / 下架自己的条目', roles: ['user', 'admin', 'superadmin'] },
  { key: 'item:operate', label: '认领 / 接单 / 购买 / 收藏', roles: ['user', 'admin', 'superadmin'] },
  { key: 'feedback:submit', label: '提交反馈', roles: ['guest', 'user', 'admin', 'superadmin'] },
  { key: 'admin:moderate', label: '审核 / 下架 / 恢复任意内容', roles: ['admin', 'superadmin'] },
  { key: 'admin:user:manage', label: '查看用户、封禁 / 解封', roles: ['admin', 'superadmin'] },
  { key: 'admin:roster:manage', label: '维护注册名单（学号 / 工号）', roles: ['admin', 'superadmin'] },
  { key: 'admin:feedback:manage', label: '处理反馈并回复', roles: ['admin', 'superadmin'] },
  { key: 'admin:stats:view', label: '查看运营统计', roles: ['admin', 'superadmin'] },
  { key: 'admin:logs:view', label: '查看操作审计日志', roles: ['admin', 'superadmin'] },
  { key: 'admin:role:manage', label: '任命 / 撤销管理员、修改角色', roles: ['superadmin'] },
  { key: 'admin:user:delete', label: '删除用户', roles: ['superadmin'] }
];

function can(role, permissionKey) {
  const perm = PERMISSIONS.find((p) => p.key === permissionKey);
  if (!perm) return false;
  return perm.roles.indexOf(role || ROLES.GUEST) !== -1;
}

module.exports = { ROLES, ROLE_LABELS, PERMISSIONS, can };
