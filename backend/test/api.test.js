'use strict';
/**
 * test/api.test.js — 后端接口与权限回归测试
 * 运行：npm test（使用独立测试库 data/test-api.db 与端口 3012，不影响正式数据）
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3012;
const BASE = 'http://127.0.0.1:' + PORT;
const DB_FILE = path.join(__dirname, '..', 'data', 'test-api.db');

function cleanTestDb() {
  ['', '-wal', '-shm'].forEach((suffix) => {
    try { fs.unlinkSync(DB_FILE + suffix); } catch (e) { /* ignore */ }
  });
}

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) {
    passed += 1;
    console.log('  [PASS] ' + name);
  } else {
    failed += 1;
    failures.push(name);
    console.log('  [FAIL] ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  }
}

async function api(method, p, opts) {
  const o = opts || {};
  const headers = {};
  if (o.token) headers.Authorization = 'Bearer ' + o.token;
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, {
    method,
    headers,
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, body: json, ok: !!(json && json.ok) };
}

async function waitForServer(child) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return true;
    } catch (e) { /* not ready */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('服务启动超时');
}

async function run() {
  console.log('\n=== 1. 公开接口与游客权限 ===');
  const health = await api('GET', '/api/health');
  check('健康检查返回 online 模式', health.status === 200 && health.body.data.mode === 'online');

  const lostList = await api('GET', '/api/items?type=lost&limit=100');
  check('失物列表共 15 条', lostList.body.data.total === 15, lostList.body.data.total);
  const errandList = await api('GET', '/api/items?type=errand&limit=100');
  check('跑腿列表共 15 条', errandList.body.data.total === 15, errandList.body.data.total);
  const idleList = await api('GET', '/api/items?type=idle&limit=100');
  check('闲置列表共 15 条', idleList.body.data.total === 15, idleList.body.data.total);
  const search = await api('GET', '/api/items?q=' + encodeURIComponent('一卡通'));
  check('关键词搜索可用', search.body.data.total >= 1, search.body.data.total);
  check('失物条目保留 kind（拾物/寻物）', ['拾物', '寻物'].indexOf(lostList.body.data.items[0].kind) !== -1);
  check('条目不含密码等敏感字段', !('password' in lostList.body.data.items[0]) && !('password_hash' in lostList.body.data.items[0]));

  const guestPost = await api('POST', '/api/items', { body: { type: 'lost', category: '证件卡类', title: '游客发帖', desc: '应该被拦截的游客发帖' } });
  check('游客发布条目被拦截 401', guestPost.status === 401, guestPost.status);

  const guestAdmin = await api('GET', '/api/admin/users');
  check('游客访问管理接口被拦截 401', guestAdmin.status === 401, guestAdmin.status);

  const meta = await api('GET', '/api/meta/permissions');
  check('权限矩阵接口可读且含三级角色', meta.body.data.permissions.length >= 10 && meta.body.data.roles.length === 4);

  console.log('\n=== 2. 登录与注册 ===');
  const badLogin = await api('POST', '/api/auth/login', { body: { username: '李婕', password: 'wrong-password' } });
  check('错误密码登录返回 401', badLogin.status === 401, badLogin.status);

  const loginOwner = await api('POST', '/api/auth/login', { body: { username: '李婕', password: '20260001' } });
  check('超级管理员李婕登录成功', loginOwner.status === 200 && loginOwner.body.data.user.role === 'superadmin');
  const tokenSuper = loginOwner.body.data.token;

  const loginAdmin = await api('POST', '/api/auth/login', { body: { username: '管理员', password: 'admin123456' } });
  check('管理员登录成功', loginAdmin.status === 200 && loginAdmin.body.data.user.role === 'admin');
  const tokenAdmin = loginAdmin.body.data.token;

  const loginUser = await api('POST', '/api/auth/login', { body: { username: '5224210101', password: '5224210101' } });
  check('普通用户可用学号登录', loginUser.status === 200 && loginUser.body.data.user.role === 'user');
  const tokenUser = loginUser.body.data.token;
  const userLin = loginUser.body.data.user;

  const me = await api('GET', '/api/auth/me', { token: tokenUser });
  check('携带 token 可获取当前用户', me.status === 200 && me.body.data.user.studentId === '5224210101');

  const reg = await api('POST', '/api/auth/register', { body: { username: '测试同学', studentId: '5224219999' } });
  check('新用户注册成功并赠送 70 积分', reg.status === 200 && reg.body.data.user.points === 70 && reg.body.data.user.role === 'user' && reg.body.message.indexOf('70') !== -1, reg.body);
  const tokenNew = reg.body.data.token;
  const newUser = reg.body.data.user;

  const regDup = await api('POST', '/api/auth/register', { body: { username: '测试同学', studentId: '5224219999' } });
  check('重复学号注册返回 409', regDup.status === 409, regDup.status);

  const regBad = await api('POST', '/api/auth/register', { body: { username: '张三', studentId: 'abc' } });
  check('非法学号注册返回 400', regBad.status === 400, regBad.status);

  console.log('\n=== 3. 普通用户越权防护 ===');
  const postOther = await api('POST', '/api/items', {
    token: tokenNew,
    body: { type: 'lost', category: '证件卡类', title: '测试同学丢失的校园卡', desc: '这是一条用于测试权限的失物信息', place: '一教', reward: 30, question: '卡面颜色？', answer: '蓝色', tags: ['测试'] }
  });
  check('普通用户发布条目成功', postOther.status === 200 && postOther.body.data.item.status === '待认领' && postOther.body.data.item.ownerId === newUser.id, postOther.body);
  const newItemId = postOther.body.data.item.id;
  check('发布悬赏 30 时预扣托管（余额 70 → 40）', postOther.body.data.points === 40 && postOther.body.data.item.escrow === 30, postOther.body.data);
  const meAfterPost = await api('GET', '/api/auth/me', { token: tokenNew });
  check('发布后账户余额为 40 积分', meAfterPost.body.data.user.points === 40, meAfterPost.body.data.user.points);

  const forgedStatus = await api('POST', '/api/items', {
    token: tokenNew,
    body: { type: 'idle', category: '数码电子', title: '测试伪造状态', desc: '试图直接指定状态为已售', price: 10, status: '已售' }
  });
  check('发布时忽略客户端传入的状态（服务端定状态）', forgedStatus.status === 200 && forgedStatus.body.data.item.status === '在售', forgedStatus.body.data && forgedStatus.body.data.item.status);

  const patchOther = await api('PATCH', '/api/items/L01', { token: tokenNew, body: { title: '篡改别人的条目' } });
  check('普通用户修改他人条目返回 403', patchOther.status === 403, patchOther.status);

  const deleteOther = await api('DELETE', '/api/items/L01', { token: tokenNew });
  check('普通用户删除他人条目返回 403', deleteOther.status === 403, deleteOther.status);

  const patchOwnStatus = await api('PATCH', '/api/items/' + newItemId, { token: tokenNew, body: { title: '测试同学丢失的校园卡（已编辑）' } });
  check('普通用户可编辑自己的条目', patchOwnStatus.status === 200 && patchOwnStatus.body.data.item.title.indexOf('已编辑') !== -1);

  const patchOwnForgeStatus = await api('PATCH', '/api/items/' + newItemId, { token: tokenNew, body: { status: '已归还' } });
  check('普通用户不能直接改状态（应走状态机）', patchOwnForgeStatus.status === 403, patchOwnForgeStatus.status);

  const userAdmin = await api('GET', '/api/admin/users', { token: tokenUser });
  check('普通用户访问用户管理返回 403', userAdmin.status === 403, userAdmin.status);
  const userAdmin2 = await api('GET', '/api/admin/stats', { token: tokenUser });
  check('普通用户访问统计返回 403', userAdmin2.status === 403, userAdmin2.status);
  const userDelete = await api('DELETE', '/api/items/L01', { token: tokenUser });
  check('普通用户无法删除他人条目', userDelete.status === 403);

  console.log('\n=== 4. 管理员权限边界 ===');
  const adminUsers = await api('GET', '/api/admin/users', { token: tokenAdmin });
  check('管理员可查看用户列表', adminUsers.status === 200 && adminUsers.body.data.total >= 3, adminUsers.body && adminUsers.body.data && adminUsers.body.data.total);
  check('用户列表不泄露密码哈希', adminUsers.body.data.users.every((u) => !('password_hash' in u) && !('password' in u)));

  const adminStats = await api('GET', '/api/admin/stats', { token: tokenAdmin });
  check('管理员可查看统计', adminStats.status === 200 && adminStats.body.data.stats.items.total === 47, adminStats.body.data && adminStats.body.data.stats.items);

  const adminSetRole = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenAdmin, body: { role: 'admin' } });
  check('管理员不能任命角色（仅超管）返回 403', adminSetRole.status === 403, adminSetRole.status);

  const adminBanSelf = await api('PATCH', '/api/admin/users/' + loginAdmin.body.data.user.id, { token: tokenAdmin, body: { status: 'banned' } });
  check('管理员不能封禁自己返回 400', adminBanSelf.status === 400, adminBanSelf.status);

  const adminBanSuper = await api('PATCH', '/api/admin/users/' + loginOwner.body.data.user.id, { token: tokenAdmin, body: { status: 'banned' } });
  check('管理员不能封禁超级管理员返回 403', adminBanSuper.status === 403, adminBanSuper.status);

  const adminBan = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenAdmin, body: { status: 'banned' } });
  check('管理员封禁普通用户成功', adminBan.status === 200 && adminBan.body.data.user.status === 'banned', adminBan.body);

  const bannedMe = await api('GET', '/api/auth/me', { token: tokenNew });
  check('被封禁用户的旧 token 立即失效（403）', bannedMe.status === 403 && bannedMe.body.code === 'ACCOUNT_BANNED', bannedMe.status + '/' + (bannedMe.body && bannedMe.body.code));

  const bannedLogin = await api('POST', '/api/auth/login', { body: { username: '测试同学', password: '5224219999' } });
  check('被封禁用户不能登录（403）', bannedLogin.status === 403, bannedLogin.status);

  const adminUnban = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenAdmin, body: { status: 'active' } });
  check('管理员解封成功', adminUnban.status === 200 && adminUnban.body.data.user.status === 'active');

  const reLogin = await api('POST', '/api/auth/login', { body: { username: '测试同学', password: '5224219999' } });
  check('解封后可重新登录', reLogin.status === 200);
  const tokenNew2 = reLogin.body.data.token;

  console.log('\n=== 5. 超级管理员专属权限 ===');
  const superSetRole = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenSuper, body: { role: 'admin' } });
  check('超管可任命管理员', superSetRole.status === 200 && superSetRole.body.data.user.role === 'admin');

  const promotedAdmin = await api('GET', '/api/admin/users', { token: tokenNew2 });
  check('角色变更即时生效（新管理员可访问后台）', promotedAdmin.status === 200, promotedAdmin.status);

  const superSelfRole = await api('PATCH', '/api/admin/users/' + loginOwner.body.data.user.id, { token: tokenSuper, body: { role: 'user' } });
  check('超管不能修改自己的角色（防锁死）', superSelfRole.status === 400, superSelfRole.status);

  const adminDelete = await api('DELETE', '/api/admin/users/' + newUser.id, { token: tokenAdmin });
  check('管理员不能删除用户（仅超管）返回 403', adminDelete.status === 403, adminDelete.status);

  const superDemote = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenSuper, body: { role: 'user' } });
  check('超管可撤销管理员角色', superDemote.status === 200 && superDemote.body.data.user.role === 'user');

  console.log('\n=== 6. 失物招领状态机与悬赏 ===');
  const beforeLost = await api('GET', '/api/auth/me', { token: tokenNew2 });
  const wrongAnswer = await api('POST', '/api/items/L01/actions', { token: tokenNew2, body: { action: 'claim', answer: '红枫叶' } });
  check('认领回答错误返回 400', wrongAnswer.status === 400 && wrongAnswer.body.code === 'WRONG_ANSWER', wrongAnswer.body);

  const rightAnswer = await api('POST', '/api/items/L01/actions', { token: tokenNew2, body: { action: 'claim', answer: '银杏叶' } });
  check('回答正确进入「认领中」', rightAnswer.status === 200 && rightAnswer.body.data.item.status === '认领中' && rightAnswer.body.data.item.claimedById === newUser.id, rightAnswer.body);

  const claimAgain = await api('POST', '/api/items/L01/actions', { token: tokenUser, body: { action: 'claim', answer: '银杏叶' } });
  check('已被认领的失物不能重复认领（409）', claimAgain.status === 409, claimAgain.status);

  const selfClaim = await api('POST', '/api/items/' + newItemId + '/actions', { token: tokenNew2, body: { action: 'claim', answer: '蓝色' } });
  check('不能认领自己发布的失物（400）', selfClaim.status === 400 && selfClaim.body.code === 'OWN_ITEM', selfClaim.body);

  const returnByOther = await api('POST', '/api/items/L01/actions', { token: tokenUser, body: { action: 'return' } });
  check('非发布者/管理员不能确认归还（403）', returnByOther.status === 403, returnByOther.status);

  const returnByAdmin = await api('POST', '/api/items/L01/actions', { token: tokenAdmin, body: { action: 'return' } });
  check('管理员确认归还成功', returnByAdmin.status === 200 && returnByAdmin.body.data.item.status === '已归还', returnByAdmin.body);

  const afterLost = await api('GET', '/api/auth/me', { token: tokenNew2 });
  check('归还后认领者获得 80 悬赏积分', afterLost.body.data.user.points === beforeLost.body.data.user.points + 80, [beforeLost.body.data.user.points, afterLost.body.data.user.points]);
  const ledgerHit = await api('GET', '/api/users/me/ledger', { token: tokenNew2 });
  check('悬赏入账写入积分流水', ledgerHit.body.data.ledger.some((l) => l.title.indexOf('悬赏入账') === 0 && l.delta === 80));

  const claimClosed = await api('POST', '/api/items/L04/actions', { token: tokenNew2, body: { action: 'claim', answer: '桂花' } });
  check('已归还的失物不能再认领（409）', claimClosed.status === 409, claimClosed.status);

  console.log('\n=== 7. 跑腿任务状态机与报酬 ===');
  const beforeErrand = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user;
  const accept = await api('POST', '/api/items/E01/actions', { token: tokenUser, body: { action: 'accept' } });
  check('普通用户接单成功', accept.status === 200 && accept.body.data.item.status === '进行中' && accept.body.data.item.acceptedById === userLin.id, accept.body);

  const acceptAgain = await api('POST', '/api/items/E01/actions', { token: tokenNew2, body: { action: 'accept' } });
  check('进行中的任务不能再接单（409）', acceptAgain.status === 409, acceptAgain.status);

  const completeByStranger = await api('POST', '/api/items/E01/actions', { token: tokenNew2, body: { action: 'complete' } });
  check('无关用户不能确认完成（403）', completeByStranger.status === 403, completeByStranger.status);

  const complete = await api('POST', '/api/items/E01/actions', { token: tokenAdmin, body: { action: 'complete' } });
  check('管理员确认任务完成', complete.status === 200 && complete.body.data.item.status === '已完成', complete.body);

  const afterErrand = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user;
  check('接单者获得 60 积分报酬', afterErrand.points === beforeErrand.points + 60, [beforeErrand.points, afterErrand.points]);
  check('接单者完成任务数 +1', afterErrand.tasksDone === beforeErrand.tasksDone + 1, [beforeErrand.tasksDone, afterErrand.tasksDone]);

  const cancelDone = await api('POST', '/api/items/E01/actions', { token: tokenUser, body: { action: 'cancel' } });
  check('已完成任务不能取消（409）', cancelDone.status === 409, cancelDone.status);

  console.log('\n=== 8. 闲置交易与积分抵扣 ===');
  const beforeBuy = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user;
  // I01 标价 ¥28 × 50% × 10 = 140 积分
  const buy = await api('POST', '/api/items/I01/actions', { token: tokenUser, body: { action: 'buy', usePoints: 140 } });
  check('购买闲置成功进入「已售」', buy.status === 200 && buy.body.data.item.status === '已售' && buy.body.data.item.buyerId === userLin.id, buy.body);
  check('抵扣积分按 ¥28 × 50% × 10 = 140 计算并记录剩余现金 ¥14', buy.body.data.item.pointsUsed === 140 && buy.body.data.item.cashDue === 14, buy.body.data.item);
  const afterBuy = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user;
  check('买家扣除 140 积分抵扣', afterBuy.points === beforeBuy.points - 140, [beforeBuy.points, afterBuy.points]);

  const buyOwn = await api('POST', '/api/items/I04/actions', { token: tokenSuper, body: { action: 'buy' } });
  check('不能购买自己的闲置（L04 属李婕）', buyOwn.status === 400 && buyOwn.body.code === 'OWN_ITEM', buyOwn.body);

  const buyPoor = await api('POST', '/api/items/I06/actions', { token: tokenUser, body: { action: 'buy', usePoints: 3540 } });
  check('积分不足购买返回 400', buyPoor.status === 400 && buyPoor.body.code === 'INSUFFICIENT_POINTS', buyPoor.body);

  const offItem = await api('POST', '/api/items/' + newItemId.replace(/^L/, 'I') + '/actions', { token: tokenNew2, body: { action: 'off' } });
  check('不存在的条目操作返回 404', offItem.status === 404, offItem.status);

  const offOwn = await api('POST', '/api/items/I04/actions', { token: tokenSuper, body: { action: 'off' } });
  check('发布者可下架自己的闲置', offOwn.status === 200 && offOwn.body.data.item.status === '已下架', offOwn.body);
  const onOwn = await api('POST', '/api/items/I04/actions', { token: tokenSuper, body: { action: 'on' } });
  check('发布者可重新上架', onOwn.status === 200 && onOwn.body.data.item.status === '在售');

  const fav = await api('POST', '/api/users/me/favorites/I01', { token: tokenUser });
  check('收藏接口可用', fav.status === 200 && fav.body.data.favorited === true);
  const favs = await api('GET', '/api/users/me/favorites', { token: tokenUser });
  check('收藏列表包含刚收藏的条目', favs.body.data.favorites.some((i) => i.id === 'I01'));
  const unfav = await api('POST', '/api/users/me/favorites/I01', { token: tokenUser });
  check('再次调用取消收藏', unfav.status === 200 && unfav.body.data.favorited === false);

  console.log('\n=== 9. 管理员内容审核 / 反馈 / 审计 ===');
  const adminItems = await api('GET', '/api/admin/items?type=idle&limit=5', { token: tokenAdmin });
  check('管理员可查看全部内容', adminItems.status === 200 && adminItems.body.data.total === 16, adminItems.body.data && adminItems.body.data.total);

  const forceStatus = await api('PATCH', '/api/admin/items/I02', { token: tokenAdmin, body: { status: '已下架' } });
  check('管理员可强制下架内容', forceStatus.status === 200 && forceStatus.body.data.item.status === '已下架', forceStatus.body);
  const badForce = await api('PATCH', '/api/admin/items/I02', { token: tokenAdmin, body: { status: '不存在状态' } });
  check('管理员设置非法状态返回 400', badForce.status === 400, badForce.status);
  const restore = await api('PATCH', '/api/admin/items/I02', { token: tokenAdmin, body: { status: '在售' } });
  check('管理员可恢复内容状态', restore.status === 200 && restore.body.data.item.status === '在售');

  const fbList = await api('GET', '/api/admin/feedback', { token: tokenAdmin });
  check('管理员可查看反馈列表', fbList.status === 200 && fbList.body.data.feedback.length >= 2, fbList.body.data && fbList.body.data.feedback.length);
  const targetFb = fbList.body.data.feedback.find((f) => f.status === '待处理' && f.userId === 'u-linzhixia');

  const reply = await api('PATCH', '/api/admin/feedback/' + targetFb.id, { token: tokenAdmin, body: { status: '已回复', reply: '已排期，下个版本支持按截止时间排序。' } });
  check('管理员回复反馈成功', reply.status === 200 && reply.body.data.feedback.status === '已回复', reply.body);

  const msgs = await api('GET', '/api/users/me/messages', { token: tokenUser });
  check('反馈回复后用户收到站内消息', msgs.status === 200 && msgs.body.data.messages.some((m) => m.title === '反馈回复通知'), msgs.body);

  const userLogs = await api('GET', '/api/admin/logs', { token: tokenUser });
  check('普通用户不能查看审计日志（403）', userLogs.status === 403, userLogs.status);

  const logs = await api('GET', '/api/admin/logs?limit=100', { token: tokenSuper });
  check('超管可查看审计日志', logs.status === 200 && logs.body.data.logs.length >= 5);
  const actions = logs.body.data.logs.map((l) => l.action);
  check('审计日志记录了角色变更与内容审核', actions.indexOf('user.role') !== -1 && actions.indexOf('item.status') !== -1 && actions.indexOf('feedback.reply') !== -1, actions);

  const adjust = await api('POST', '/api/admin/users/' + newUser.id + '/points', { token: tokenAdmin, body: { delta: 50, reason: '活动奖励补发' } });
  check('管理员可调整积分并记流水', adjust.status === 200 && adjust.body.data.balance === afterLost.body.data.user.points + 50, adjust.body);
  const adjustBad = await api('POST', '/api/admin/users/' + newUser.id + '/points', { token: tokenAdmin, body: { delta: 0, reason: '' } });
  check('非法积分调整返回 400', adjustBad.status === 400, adjustBad.status);

  const adjustNeg = await api('POST', '/api/admin/users/' + newUser.id + '/points', { token: tokenAdmin, body: { delta: -5000, reason: '测试扣成负值' } });
  check('扣成负积分返回 400', adjustNeg.status === 400 && adjustNeg.body.code === 'INSUFFICIENT_POINTS', adjustNeg.body);

  console.log('\n=== 10. 反馈提交与静态资源保护 ===');
  const guestFeedback = await api('POST', '/api/feedback', { body: { name: '路人甲', contact: 'none', type: '建议', content: '游客反馈：希望增加夜间模式开关。' } });
  check('游客可以提交反馈', guestFeedback.status === 200 && guestFeedback.body.data.feedback.status === '待处理', guestFeedback.body);
  const shortFeedback = await api('POST', '/api/feedback', { body: { content: '短' } });
  check('过短的反馈被拒（400）', shortFeedback.status === 400, shortFeedback.status);

  const pageHome = await fetch(BASE + '/index.html');
  check('同源托管前端首页 200', pageHome.status === 200);
  const pageAdmin = await fetch(BASE + '/admin.html');
  check('管理后台页面可访问（200）', pageAdmin.status === 200, pageAdmin.status);
  const blockedDb = await fetch(BASE + '/backend/data/campus.db');
  check('数据库文件不可通过 HTTP 访问（404）', blockedDb.status === 404, blockedDb.status);
  const blockedSrc = await fetch(BASE + '/backend/src/server.js');
  check('后端源码不可通过 HTTP 访问（404）', blockedSrc.status === 404, blockedSrc.status);

  console.log('\n=== 11. 定价规范与积分托管 ===');
  const badErrandMin = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '取快递', title: '酬劳过低的跑腿', desc: '低于下限的跑腿任务测试', place: '一教', reward: 5 } });
  check('跑腿酬劳低于 10 积分被拒（400）', badErrandMin.status === 400 && badErrandMin.body.code === 'INVALID_REWARD', badErrandMin.body);
  const badErrandMax = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '取快递', title: '酬劳过高的跑腿', desc: '高于上限的跑腿任务测试', place: '一教', reward: 501 } });
  check('跑腿酬劳高于 500 积分被拒（400）', badErrandMax.status === 400 && badErrandMax.body.code === 'INVALID_REWARD', badErrandMax.body);
  const badLostMax = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'lost', category: '生活用品', title: '悬赏超限的寻物', desc: '高于上限的失物悬赏测试', place: '一教', reward: 1001 } });
  check('失物悬赏高于 1000 积分被拒（400）', badLostMax.status === 400 && badLostMax.body.code === 'INVALID_REWARD', badLostMax.body);
  const badIdlePrice = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'idle', category: '生活好物', title: '标价超限的闲置', desc: '高于上限的闲置标价测试', place: 'C7 宿舍', price: 5001, deduct: 0.5 } });
  check('闲置标价高于 5000 元被拒（400）', badIdlePrice.status === 400 && badIdlePrice.body.code === 'INVALID_PRICE', badIdlePrice.body);
  const badIdleZero = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'idle', category: '生活好物', title: '标价为零的闲置', desc: '低于下限的闲置标价测试', place: 'C7 宿舍', price: 0, deduct: 0.5 } });
  check('闲置标价低于 1 元被拒（400）', badIdleZero.status === 400 && badIdleZero.body.code === 'INVALID_PRICE', badIdleZero.body);
  const badDeduct = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'idle', category: '生活好物', title: '抵扣比例不合规的闲置', desc: '抵扣比例不是三档之一的测试', place: 'C7 宿舍', price: 30, deduct: 0.4 } });
  check('抵扣比例不在 30/50/60 三档被拒（400）', badDeduct.status === 400 && badDeduct.body.code === 'INVALID_DEDUCT', badDeduct.body);

  const poorErrand = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '取快递', title: '余额不足的跑腿', desc: '余额不足时发布应当被拒绝的测试', place: '一教', reward: 200 } });
  check('积分不足无法发布托管任务（400）', poorErrand.status === 400 && poorErrand.body.code === 'INSUFFICIENT_POINTS', poorErrand.body);

  const escrowErrand = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '取快递', title: '托管测试跑腿', desc: '用于验证发布预扣与完成结算的跑腿任务', place: '一教 → C7', reward: 60 } });
  check('发布跑腿预扣 60 积分托管（余额 170 → 110）', escrowErrand.status === 200 && escrowErrand.body.data.points === 110 && escrowErrand.body.data.item.escrow === 60, escrowErrand.body);
  const escrowErrandId = escrowErrand.body.data.item.id;
  const linBefore = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user.points;
  const acceptEscrow = await api('POST', '/api/items/' + escrowErrandId + '/actions', { token: tokenUser, body: { action: 'accept' } });
  check('用户接下托管跑腿', acceptEscrow.status === 200 && acceptEscrow.body.data.item.status === '进行中', acceptEscrow.body);
  const completeEscrow = await api('POST', '/api/items/' + escrowErrandId + '/actions', { token: tokenNew2, body: { action: 'complete' } });
  check('完成跑腿后托管清零并结算给接单人', completeEscrow.status === 200 && completeEscrow.body.data.item.escrow === 0, completeEscrow.body);
  const linAfter = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user.points;
  check('接单人收到托管的 60 积分', linAfter === linBefore + 60, [linBefore, linAfter]);
  const newAfterComplete = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('发布者余额保持扣托管后的 110（不重复扣款）', newAfterComplete === 110, newAfterComplete);

  const escrowErrand2 = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '取快递', title: '取消退托管跑腿', desc: '用于验证取消后退回托管的跑腿任务', place: '一教 → C7', reward: 30 } });
  check('再发布跑腿再扣 30 托管（110 → 80）', escrowErrand2.status === 200 && escrowErrand2.body.data.points === 80, escrowErrand2.body);
  const cancelEscrow = await api('POST', '/api/items/' + escrowErrand2.body.data.item.id + '/actions', { token: tokenNew2, body: { action: 'cancel' } });
  check('发布者取消跑腿后退回托管', cancelEscrow.status === 200 && cancelEscrow.body.data.item.status === '已取消' && cancelEscrow.body.data.item.escrow === 0, cancelEscrow.body);
  const newAfterCancel = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('取消退回后余额恢复为 110', newAfterCancel === 110, newAfterCancel);

  const escrowLost = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'lost', category: '生活用品', title: '取消认领不退托管的失物', desc: '用于验证取消认领不退托管、删除才退回', place: '二饭', reward: 20, question: '颜色？', answer: '红色' } });
  check('发布悬赏 20 的失物并托管（110 → 90）', escrowLost.status === 200 && escrowLost.body.data.points === 90 && escrowLost.body.data.item.escrow === 20, escrowLost.body);
  const lostClaim = await api('POST', '/api/items/' + escrowLost.body.data.item.id + '/actions', { token: tokenUser, body: { action: 'claim', answer: '红色' } });
  check('认领托管失物成功进入认领中', lostClaim.status === 200 && lostClaim.body.data.item.status === '认领中', lostClaim.body);
  const lostCancel = await api('POST', '/api/items/' + escrowLost.body.data.item.id + '/actions', { token: tokenNew2, body: { action: 'cancel' } });
  check('取消认领不退回悬赏（仍为托管）', lostCancel.status === 200 && lostCancel.body.data.item.status === '待认领' && lostCancel.body.data.item.escrow === 20, lostCancel.body);
  const newAfterLostCancel = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('取消认领后发布者余额仍为 90', newAfterLostCancel === 90, newAfterLostCancel);
  const delLost = await api('DELETE', '/api/items/' + escrowLost.body.data.item.id, { token: tokenNew2 });
  check('删除失物退回托管 20 积分', delLost.status === 200 && delLost.body.data.refunded === 20, delLost.body);
  const newAfterDel = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('删除退回后余额恢复为 110', newAfterDel === 110, newAfterDel);

  const adminEscrow = await api('POST', '/api/items', { token: tokenNew2, body: { type: 'errand', category: '代办服务', title: '管理员强制状态不结算测试', desc: '验证管理员改状态不触发结算、删除退回托管', place: '一教', reward: 20 } });
  check('发布 20 积分跑腿用于管理员测试（110 → 90）', adminEscrow.status === 200 && adminEscrow.body.data.points === 90, adminEscrow.body);
  const adminEscrowId = adminEscrow.body.data.item.id;
  const adminForce = await api('PATCH', '/api/admin/items/' + adminEscrowId, { token: tokenAdmin, body: { status: '已完成' } });
  check('管理员强制改状态成功', adminForce.status === 200 && adminForce.body.data.item.status === '已完成', adminForce.body);
  const newAfterForce = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('管理员强制完成不发放托管（发布者仍为 90）', newAfterForce === 90, newAfterForce);
  const adminDel = await api('DELETE', '/api/admin/items/' + adminEscrowId, { token: tokenAdmin });
  check('管理员删除条目退回未结算托管', adminDel.status === 200 && adminDel.body.data.refunded === 20, adminDel.body);
  const newAfterAdminDel = (await api('GET', '/api/auth/me', { token: tokenNew2 })).body.data.user.points;
  check('管理员删除后托管 20 退回（90 → 110）', newAfterAdminDel === 110, newAfterAdminDel);

  const superBefore = (await api('GET', '/api/auth/me', { token: tokenSuper })).body.data.user.points;
  const linBeforeBuy = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user.points;
  const buyTransfer = await api('POST', '/api/items/I04/actions', { token: tokenUser, body: { action: 'buy', usePoints: 252 } });
  check('按 标价 × 比例 × 10 抵扣（¥42 × 60% = 252 积分，剩余现金 ¥16.8）', buyTransfer.status === 200 && buyTransfer.body.data.item.pointsUsed === 252 && buyTransfer.body.data.item.cashDue === 16.8, buyTransfer.body);
  const linAfterBuy = (await api('GET', '/api/auth/me', { token: tokenUser })).body.data.user.points;
  const superAfter = (await api('GET', '/api/auth/me', { token: tokenSuper })).body.data.user.points;
  check('买家扣除 252 积分', linAfterBuy === linBeforeBuy - 252, [linBeforeBuy, linAfterBuy]);
  check('抵扣积分同额转给卖家（卖家 +252）', superAfter === superBefore + 252, [superBefore, superAfter]);
  const wrongUse = await api('POST', '/api/items/I02/actions', { token: tokenUser, body: { action: 'buy', usePoints: 10 } });
  check('客户端篡改抵扣积分被拒（400）', wrongUse.status === 400 && wrongUse.body.code === 'POINTS_MISMATCH', wrongUse.body);

  console.log('\n=== 12. 用户删除（仅超管） ===');
  const delByAdmin = await api('DELETE', '/api/admin/users/' + newUser.id, { token: tokenAdmin });
  check('管理员删除用户被拒 403', delByAdmin.status === 403, delByAdmin.status);
  const delSelf = await api('DELETE', '/api/admin/users/' + loginOwner.body.data.user.id, { token: tokenSuper });
  check('超管不能删除自己 400', delSelf.status === 400, delSelf.status);
  const delOk = await api('DELETE', '/api/admin/users/' + newUser.id, { token: tokenSuper });
  check('超管删除普通用户成功', delOk.status === 200, delOk.body);
  const delAfter = await api('GET', '/api/auth/me', { token: tokenNew2 });
  check('被删除用户的 token 立即失效', delAfter.status === 401, delAfter.status);

  console.log('\n========================================');
  console.log('测试完成：通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed) console.log('失败项：\n  - ' + failures.join('\n  - '));
  return failed === 0;
}

(async () => {
  cleanTestDb();
  const child = spawn(process.execPath, ['--no-warnings', 'src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', CAMPUS_DB: DB_FILE }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', (d) => { serverLog += d.toString(); });
  child.stderr.on('data', (d) => { serverLog += d.toString(); });

  let success = false;
  try {
    await waitForServer(child);
    success = await run();
  } catch (err) {
    console.error('\n测试执行异常：', err.message);
    console.error('--- 服务日志 ---\n' + serverLog.slice(-3000));
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 400));
    cleanTestDb();
  }
  process.exit(success ? 0 : 1);
})();
