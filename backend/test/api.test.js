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
  return { status: res.status, body: json, ok: !!(json && json.ok), headers: res.headers };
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

  const loginOwner = await api('POST', '/api/auth/login', { body: { username: '李婕', password: '20260000001' } });
  check('超级管理员李婕登录成功', loginOwner.status === 200 && loginOwner.body.data.user.role === 'superadmin');
  const tokenSuper = loginOwner.body.data.token;

  const loginAdmin = await api('POST', '/api/auth/login', { body: { username: '管理员', password: 'admin123456' } });
  check('管理员登录成功', loginAdmin.status === 200 && loginAdmin.body.data.user.role === 'admin');
  const tokenAdmin = loginAdmin.body.data.token;

  const loginUser = await api('POST', '/api/auth/login', { body: { username: '52242101001', password: '52242101001' } });
  check('普通用户可用学号登录', loginUser.status === 200 && loginUser.body.data.user.role === 'user');
  const tokenUser = loginUser.body.data.token;
  const userLin = loginUser.body.data.user;

  const me = await api('GET', '/api/auth/me', { token: tokenUser });
  check('携带 token 可获取当前用户', me.status === 200 && me.body.data.user.studentId === '52242101001');
  check('种子用户带身份字段（identity / identityLabel）', me.body.data.user.identity === 'student' && me.body.data.user.identityLabel === '学生', me.body.data.user);

  // 注册名额来自注册名单：先由管理员新增一条名单，再用它注册
  const rosterSeed = await api('POST', '/api/admin/roster', {
    token: tokenAdmin,
    body: { name: '测试同学', code: '52242199999', kind: 'student', title: '学生', dept: '计算机学院' }
  });
  check('管理员可新增注册名单（student → role=user）', rosterSeed.status === 200 && rosterSeed.body.data.entry.role === 'user' && rosterSeed.body.data.entry.code === '52242199999', rosterSeed.body);

  const reg = await api('POST', '/api/auth/register', { body: { username: '测试同学', studentId: '52242199999' } });
  check('名单内新用户注册成功并赠送 70 积分',
    reg.status === 200 && reg.body.data.user.points === 70 && reg.body.data.user.role === 'user' &&
    reg.body.data.user.identity === 'student' && reg.body.data.user.identityLabel === '学生' &&
    reg.body.message.indexOf('70') !== -1, reg.body);
  const tokenNew = reg.body.data.token;
  const newUser = reg.body.data.user;

  const regDup = await api('POST', '/api/auth/register', { body: { username: '测试同学', studentId: '52242199999' } });
  check('重复学号注册返回 409', regDup.status === 409, regDup.status);

  const regBad = await api('POST', '/api/auth/register', { body: { username: '张三', studentId: 'abc' } });
  check('非法学号注册返回 400', regBad.status === 400, regBad.status);
  const regBadShort = await api('POST', '/api/auth/register', { body: { username: '张三', studentId: '12345' } });
  check('学号 / 工号非 11 位被拒（400，提示 11 位）', regBadShort.status === 400 && regBadShort.body.code === 'INVALID_STUDENT_ID' && regBadShort.body.message.indexOf('11 位') !== -1, regBadShort.body);
  const regBadLong = await api('POST', '/api/auth/register', { body: { username: '张三', studentId: '123456789012' } });
  check('学号 / 工号 12 位被拒（400）', regBadLong.status === 400 && regBadLong.body.code === 'INVALID_STUDENT_ID', regBadLong.body);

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

  const bannedLogin = await api('POST', '/api/auth/login', { body: { username: '测试同学', password: '52242199999' } });
  check('被封禁用户不能登录（403）', bannedLogin.status === 403, bannedLogin.status);

  const adminUnban = await api('PATCH', '/api/admin/users/' + newUser.id, { token: tokenAdmin, body: { status: 'active' } });
  check('管理员解封成功', adminUnban.status === 200 && adminUnban.body.data.user.status === 'active');

  const reLogin = await api('POST', '/api/auth/login', { body: { username: '测试同学', password: '52242199999' } });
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

  console.log('\n=== 13. 注册名单与身份角色 ===');
  const rosterByUser = await api('GET', '/api/admin/roster', { token: tokenUser });
  check('普通用户访问注册名单返回 403', rosterByUser.status === 403, rosterByUser.status);

  const rosterAll = await api('GET', '/api/admin/roster', { token: tokenAdmin });
  check('管理员可查看注册名单（带统计）',
    rosterAll.status === 200 && rosterAll.body.data.roster.length >= 14 &&
    rosterAll.body.data.stats.total >= 14 && rosterAll.body.data.stats.used >= 3 &&
    rosterAll.body.data.stats.unused === rosterAll.body.data.stats.total - rosterAll.body.data.stats.used,
    rosterAll.body.data && rosterAll.body.data.stats);
  check('名单条目为 camelCase 且不含敏感字段',
    rosterAll.body.data.roster.every((r) => 'kindLabel' in r && 'usedBy' in r && 'createdAt' in r && !('password' in r) && /^\d{11}$/.test(r.code)));
  check('名单覆盖三类身份（学生 / 校园员工 / 职能部门）',
    ['student', 'staff', 'admin'].every((k) => rosterAll.body.data.roster.some((r) => r.kind === k)));
  const rosterLijie = rosterAll.body.data.roster.filter((r) => r.code === '20260000001')[0];
  check('种子名单：李婕为超级管理员且已标记 usedBy', !!rosterLijie && rosterLijie.role === 'superadmin' && rosterLijie.usedBy === 'u-lijie' && !!rosterLijie.usedAt, rosterLijie);
  const rosterJia = rosterAll.body.data.roster.filter((r) => r.code === '20260000002')[0];
  check('预设未注册学生仍在名单中（周予安）', !!rosterJia && rosterJia.usedBy === null && rosterJia.kind === 'student', rosterJia);

  const rosterStaffList = await api('GET', '/api/admin/roster?kind=staff', { token: tokenAdmin });
  check('名单可按身份类别筛选（校园员工）',
    rosterStaffList.status === 200 && rosterStaffList.body.data.total >= 3 && rosterStaffList.body.data.roster.every((r) => r.kind === 'staff'),
    rosterStaffList.body.data && rosterStaffList.body.data.total);
  const rosterUnusedList = await api('GET', '/api/admin/roster?status=unused', { token: tokenAdmin });
  check('名单可按未注册状态筛选',
    rosterUnusedList.status === 200 && rosterUnusedList.body.data.roster.length >= 1 && rosterUnusedList.body.data.roster.every((r) => !r.usedBy));
  const rosterSearch = await api('GET', '/api/admin/roster?q=' + encodeURIComponent('王大力'), { token: tokenAdmin });
  check('名单支持关键词搜索（姓名 / 编码 / 部门）',
    rosterSearch.status === 200 && rosterSearch.body.data.total === 1 && rosterSearch.body.data.roster[0].code === '86000000001',
    rosterSearch.body.data && rosterSearch.body.data.total);

  // 未列入名单 / 姓名与学号不匹配
  const regStranger = await api('POST', '/api/auth/register', { body: { username: '未入册同学', studentId: '20261234567' } });
  check('未列入名单被拒（400 NOT_IN_ROSTER，提示联系辅导员）',
    regStranger.status === 400 && regStranger.body.code === 'NOT_IN_ROSTER' && regStranger.body.message.indexOf('联系辅导员') !== -1,
    regStranger.body);
  const regMismatch = await api('POST', '/api/auth/register', { body: { username: '周予安', studentId: '20260000009' } });
  check('姓名与学号不匹配被拒（400 NOT_IN_ROSTER）',
    regMismatch.status === 400 && regMismatch.body.code === 'NOT_IN_ROSTER', regMismatch.body);
  const regBorrow = await api('POST', '/api/auth/register', { body: { username: '周予安', studentId: '20260000003' } });
  check('借用他人学号注册被拒（400 NOT_IN_ROSTER）',
    regBorrow.status === 400 && regBorrow.body.code === 'NOT_IN_ROSTER', regBorrow.body);

  // 名单内学生注册
  const regZhou = await api('POST', '/api/auth/register', { body: { username: '周予安', studentId: '20260000002' } });
  check('名单内学生注册成功：role=user / identity=student / identityLabel=学生 / 赠送 70 积分',
    regZhou.status === 200 && regZhou.body.data.user.role === 'user' &&
    regZhou.body.data.user.identity === 'student' && regZhou.body.data.user.identityLabel === '学生' &&
    regZhou.body.data.user.points === 70 && regZhou.body.message.indexOf('70') !== -1,
    regZhou.body && regZhou.body.data && regZhou.body.data.user);
  const zhouLedger = await api('GET', '/api/users/me/ledger', { token: regZhou.body.data.token });
  check('注册赠送流水标题保持「新同学报到礼」',
    zhouLedger.status === 200 && zhouLedger.body.data.ledger.some((l) => l.title === '新同学报到礼' && l.delta === 70), zhouLedger.body);

  const rosterAfterZhou = await api('GET', '/api/admin/roster?q=' + encodeURIComponent('周予安'), { token: tokenAdmin });
  const zhouEntry = rosterAfterZhou.body.data.roster[0];
  check('注册成功后名单行写入 usedBy / usedAt',
    !!zhouEntry && zhouEntry.usedBy === regZhou.body.data.user.id && !!zhouEntry.usedAt, zhouEntry);

  const regZhouAgain = await api('POST', '/api/auth/register', { body: { username: '周予安', studentId: '20260000002' } });
  check('同一名单重复注册返回 409',
    regZhouAgain.status === 409 && regZhouAgain.body.code === 'ALREADY_EXISTS', regZhouAgain.body);

  // 名单内校园员工（使用工号）
  const regStaff = await api('POST', '/api/auth/register', { body: { username: '王大力', studentId: '86000000001' } });
  check('名单内员工注册成功：identity=staff / identityLabel=快递员 / role=user',
    regStaff.status === 200 && regStaff.body.data.user.identity === 'staff' &&
    regStaff.body.data.user.identityLabel === '快递员' && regStaff.body.data.user.role === 'user',
    regStaff.body && regStaff.body.data && regStaff.body.data.user);
  const loginStaff = await api('POST', '/api/auth/login', { body: { username: '王大力', password: '86000000001' } });
  check('员工可用姓名 + 工号登录', loginStaff.status === 200 && loginStaff.body.data.user.identity === 'staff', loginStaff.body);
  const loginStaffByCode = await api('POST', '/api/auth/login', { body: { username: '86000000001', password: '86000000001' } });
  check('员工可用工号登录', loginStaffByCode.status === 200 && loginStaffByCode.body.data.user.identityLabel === '快递员');

  // 改名需管理员审批：提交申请后不立即生效，管理员通过后同步 users / items / roster
  const staffItem = await api('POST', '/api/items', { token: regStaff.body.data.token, body: { type: 'idle', category: '生活好物', title: '员工发布的闲置测试', desc: '用于验证改名后发布者展示名是否同步', place: '快递站', price: 20, deduct: 0.5 } });
  check('员工发布闲置成功（用于后续改名同步校验）', staffItem.status === 200 && staffItem.body.data.item.owner === '王大力', staffItem.body);
  const staffItemId = staffItem.body.data.item.id;
  const renameSubmit = await api('PATCH', '/api/users/me', { token: regStaff.body.data.token, body: { username: '王大力改', reason: '登记姓名有误' } });
  check('提交改名申请返回待审核（不直接改名，提示等待管理员审核）',
    renameSubmit.status === 200 && renameSubmit.body.data.pending === true &&
    renameSubmit.body.data.request.status === 'pending' && renameSubmit.body.data.request.newName === '王大力改' &&
    renameSubmit.body.message.indexOf('等待管理员审核') !== -1, renameSubmit.body);
  const staffNotYet = await api('GET', '/api/auth/me', { token: regStaff.body.data.token });
  check('待审核期间姓名仍为原名', staffNotYet.status === 200 && staffNotYet.body.data.user.username === '王大力', staffNotYet.body);
  const meRenames = await api('GET', '/api/users/me', { token: regStaff.body.data.token });
  check('/api/users/me 返回我的改名申请记录（待审核）',
    Array.isArray(meRenames.body.data.renameRequests) && meRenames.body.data.renameRequests.length === 1 &&
    meRenames.body.data.renameRequests[0].status === 'pending' && meRenames.body.data.renameRequests[0].statusLabel === '待审核', meRenames.body && meRenames.body.data && meRenames.body.data.renameRequests);
  const loginBeforeApprove = await api('POST', '/api/auth/login', { body: { username: '王大力改', password: '86000000001' } });
  check('管理员通过前新姓名不能登录（401）', loginBeforeApprove.status === 401 && loginBeforeApprove.body.code === 'BAD_CREDENTIALS', loginBeforeApprove.body);
  const renamePendingDup = await api('PATCH', '/api/users/me', { token: regStaff.body.data.token, body: { username: '王大力二改' } });
  check('已有待审核申请时再次提交返回 409 PENDING_RENAME_EXISTS',
    renamePendingDup.status === 409 && renamePendingDup.body.code === 'PENDING_RENAME_EXISTS', renamePendingDup.body);
  const renameSame = await api('PATCH', '/api/users/me', { token: regZhou.body.data.token, body: { username: '周予安' } });
  check('改成当前相同姓名返回 400 SAME_USERNAME', renameSame.status === 400 && renameSame.body.code === 'SAME_USERNAME', renameSame.body);
  const renameConflict = await api('PATCH', '/api/users/me', { token: regStaff.body.data.token, body: { username: '周予安' } });
  check('改名为名单内他人姓名返回 409 DUPLICATE_ROSTER_NAME',
    renameConflict.status === 409 && renameConflict.body.code === 'DUPLICATE_ROSTER_NAME' &&
    renameConflict.body.message.indexOf('冲突') !== -1, renameConflict.body);
  const userRenames = await api('GET', '/api/admin/renames', { token: regStaff.body.data.token });
  check('普通用户不能访问管理员改名审批接口（403）', userRenames.status === 403 && userRenames.body.code === 'FORBIDDEN', userRenames.body);
  const adminRenames = await api('GET', '/api/admin/renames?status=pending', { token: tokenAdmin });
  const pendingRename = (adminRenames.body.data && adminRenames.body.data.renames || []).filter((r) => r.newName === '王大力改')[0];
  check('管理员可查看待审核改名申请（含申请人学号工号与身份）',
    adminRenames.status === 200 && !!pendingRename && pendingRename.username === '王大力' &&
    pendingRename.studentId === '86000000001' && pendingRename.oldName === '王大力' && pendingRename.reason === '登记姓名有误' &&
    typeof adminRenames.body.data.pending === 'number' && adminRenames.body.data.pending >= 1,
    adminRenames.body && adminRenames.body.data);
  const adminStatsRenames = await api('GET', '/api/admin/stats', { token: tokenAdmin });
  check('运营统计包含待审核改名数量', adminStatsRenames.status === 200 && !!adminStatsRenames.body.data.stats.renames && adminStatsRenames.body.data.stats.renames.pending >= 1, adminStatsRenames.body && adminStatsRenames.body.data && adminStatsRenames.body.data.stats);
  const approveRename = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(pendingRename ? pendingRename.id : 'RN-missing'), { token: tokenAdmin, body: { action: 'approve' } });
  check('管理员通过改名申请（200）', approveRename.status === 200 && approveRename.body.data.request.status === 'approved' && approveRename.body.data.user.username === '王大力改', approveRename.body);
  const rosterRenamed = await api('GET', '/api/admin/roster?kind=staff', { token: tokenAdmin });
  const renamedRow = rosterRenamed.body.data.roster.filter((r) => r.code === '86000000001')[0];
  check('改名通过后绑定的名单行 name 同步更新为「王大力改」',
    !!renamedRow && renamedRow.name === '王大力改' && renamedRow.usedBy === regStaff.body.data.user.id, renamedRow);
  const renamedItem = await api('GET', '/api/items/' + encodeURIComponent(staffItemId));
  check('改名通过后已发布条目的发布者展示名同步更新为「王大力改」',
    renamedItem.status === 200 && renamedItem.body.data.item.owner === '王大力改', renamedItem.body && renamedItem.body.data && renamedItem.body.data.item);
  const loginRenamed = await api('POST', '/api/auth/login', { body: { username: '王大力改', password: '86000000001' } });
  check('改名通过后可用新姓名 + 工号登录（200）',
    loginRenamed.status === 200 && loginRenamed.body.data.user.username === '王大力改' && loginRenamed.body.data.user.identity === 'staff',
    loginRenamed.body);
  const loginRenamedByCode = await api('POST', '/api/auth/login', { body: { username: '86000000001', password: '86000000001' } });
  check('改名通过后仍可用工号登录（200）', loginRenamedByCode.status === 200 && loginRenamedByCode.body.data.user.username === '王大力改', loginRenamedByCode.status);
  const loginOldName = await api('POST', '/api/auth/login', { body: { username: '王大力', password: '86000000001' } });
  check('改名通过后旧姓名登录失败（401）', loginOldName.status === 401 && loginOldName.body.code === 'BAD_CREDENTIALS', loginOldName.body);
  const approveAgain = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(pendingRename ? pendingRename.id : 'RN-missing'), { token: tokenAdmin, body: { action: 'approve' } });
  check('已处理的改名申请不能重复审核（409 RENAME_NOT_PENDING）', approveAgain.status === 409 && approveAgain.body.code === 'RENAME_NOT_PENDING', approveAgain.body);
  const staffMsgsAfterApprove = await api('GET', '/api/users/me/messages', { token: regStaff.body.data.token });
  check('改名通过后申请人收到站内通知',
    (staffMsgsAfterApprove.body.data.messages || []).some((m) => m.title === '改名申请已通过' && m.body.indexOf('王大力改') !== -1), staffMsgsAfterApprove.body);

  // 拒绝流程：填写备注 → 申请被拒 → 姓名不变 → 可重新提交
  const renameSubmit2 = await api('PATCH', '/api/users/me', { token: regStaff.body.data.token, body: { username: '王大力再改', reason: '想换个名字' } });
  check('通过后可再次提交新的改名申请', renameSubmit2.status === 200 && renameSubmit2.body.data.request.status === 'pending', renameSubmit2.body);
  const renameId2 = renameSubmit2.body.data.request.id;
  const badAction = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(renameId2), { token: tokenAdmin, body: { action: 'whatever' } });
  check('审核动作不合法返回 400 INVALID_ACTION', badAction.status === 400 && badAction.body.code === 'INVALID_ACTION', badAction.body);
  const rejectRename = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(renameId2), { token: tokenAdmin, body: { action: 'reject', note: '新姓名需与证件一致' } });
  check('管理员拒绝改名申请（200，记录拒绝原因）',
    rejectRename.status === 200 && rejectRename.body.data.request.status === 'rejected' && rejectRename.body.data.request.reviewNote === '新姓名需与证件一致', rejectRename.body);
  const staffAfterReject = await api('GET', '/api/auth/me', { token: regStaff.body.data.token });
  check('申请被拒后姓名保持「王大力改」不变', staffAfterReject.status === 200 && staffAfterReject.body.data.user.username === '王大力改', staffAfterReject.body);
  const staffMsgsAfterReject = await api('GET', '/api/users/me/messages', { token: regStaff.body.data.token });
  check('改名被拒后收到含原因的通知',
    (staffMsgsAfterReject.body.data.messages || []).some((m) => m.title === '改名申请未通过' && m.body.indexOf('新姓名需与证件一致') !== -1), staffMsgsAfterReject.body);

  // 审核时二次冲突校验：申请提交后名单新增了同名人员 → 通过时被拒（409），避免绕过名单唯一性
  const renameSubmit3 = await api('PATCH', '/api/users/me', { token: regStaff.body.data.token, body: { username: '王大力终改' } });
  const renameId3 = renameSubmit3.body.data.request.id;
  const addRosterConflict = await api('POST', '/api/admin/roster', { token: tokenAdmin, body: { name: '王大力终改', code: '86000000999', kind: 'staff', title: '快递员', dept: '后勤集团' } });
  check('管理员新增同名名单条目成功（用于冲突测试）', addRosterConflict.status === 200, addRosterConflict.body);
  const approveConflict = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(renameId3), { token: tokenAdmin, body: { action: 'approve' } });
  check('审核通过时若与名单他人重名返回 409 DUPLICATE_ROSTER_NAME',
    approveConflict.status === 409 && approveConflict.body.code === 'DUPLICATE_ROSTER_NAME', approveConflict.body);
  const staffStill = await api('GET', '/api/auth/me', { token: regStaff.body.data.token });
  check('审核冲突被拒后原姓名保持不变且申请仍为待审核',
    staffStill.status === 200 && staffStill.body.data.user.username === '王大力改' &&
    (await api('GET', '/api/users/me', { token: regStaff.body.data.token })).body.data.renameRequests.filter((r) => r.id === renameId3)[0].status === 'pending', staffStill.body);
  const rejectConflict = await api('PATCH', '/api/admin/renames/' + encodeURIComponent(renameId3), { token: tokenAdmin, body: { action: 'reject', note: '姓名与新增名单冲突，请更换' } });
  check('冲突申请可由管理员拒绝', rejectConflict.status === 200 && rejectConflict.body.data.request.status === 'rejected', rejectConflict.body);
  const loginWrongCode = await api('POST', '/api/auth/login', { body: { username: '周予安', password: '20260009999' } });
  check('登录时姓名 + 错误密码被拒（401）', loginWrongCode.status === 401, loginWrongCode.status);

  // 名单内职能部门 / 管理员
  const regDept = await api('POST', '/api/auth/register', { body: { username: '张明', studentId: '91000000001' } });
  check('名单内职能部门注册后 role=admin / identity=admin / identityLabel=辅导员',
    regDept.status === 200 && regDept.body.data.user.role === 'admin' &&
    regDept.body.data.user.identity === 'admin' && regDept.body.data.user.identityLabel === '辅导员',
    regDept.body && regDept.body.data && regDept.body.data.user);
  const zhangStats = await api('GET', '/api/admin/stats', { token: regDept.body.data.token });
  check('注册为管理员后可访问 /api/admin/stats（含名单统计）',
    zhangStats.status === 200 && !!zhangStats.body.data.stats.roster &&
    typeof zhangStats.body.data.stats.roster.used === 'number', zhangStats.body);

  // 管理员后台维护名单
  const addRosterNew = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '测试同学二', code: '52242199998', kind: 'student', title: '学生', dept: '计算机学院' }
  });
  check('管理员新增名单成功（student → role=user，未注册）',
    addRosterNew.status === 200 && addRosterNew.body.data.entry.role === 'user' && addRosterNew.body.data.entry.usedBy === null,
    addRosterNew.body);
  const regRosterNew = await api('POST', '/api/auth/register', { body: { username: '测试同学二', studentId: '52242199998' } });
  check('后台新增的名单可完成注册', regRosterNew.status === 200 && regRosterNew.body.data.user.studentId === '52242199998', regRosterNew.body);

  const addAdminByAdmin = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '李教务', code: '91000000009', kind: 'admin', title: '教务员', dept: '教务处' }
  });
  check('普通管理员不能新增管理员名单（403 FORBIDDEN）',
    addAdminByAdmin.status === 403 && addAdminByAdmin.body.code === 'FORBIDDEN' &&
    addAdminByAdmin.body.message.indexOf('超级管理员') !== -1, addAdminByAdmin.body);
  const addRosterAdmin = await api('POST', '/api/admin/roster', {
    token: tokenSuper, body: { name: '李教务', code: '91000000009', kind: 'admin', title: '教务员', dept: '教务处' }
  });
  check('超级管理员可新增职能部门名单：role=admin 且带 kindLabel',
    addRosterAdmin.status === 200 && addRosterAdmin.body.data.entry.role === 'admin' && addRosterAdmin.body.data.entry.kindLabel === '教职工 / 职能部门',
    addRosterAdmin.body);
  const addDupCode = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '另一姓名', code: '91000000009', kind: 'student', title: '学生', dept: '' }
  });
  check('新增名单重复学号 / 工号返回 409',
    addDupCode.status === 409 && addDupCode.body.code === 'ALREADY_EXISTS' && addDupCode.body.message.indexOf('学号 / 工号') !== -1, addDupCode.body);
  const addDupName = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '李教务', code: '91000000010', kind: 'student', title: '学生', dept: '' }
  });
  check('新增名单重复姓名返回 409',
    addDupName.status === 409 && addDupName.body.code === 'ALREADY_EXISTS' && addDupName.body.message.indexOf('姓名') !== -1, addDupName.body);
  const addBadCode = await api('POST', '/api/admin/roster', { token: tokenAdmin, body: { name: '名单非法编码', code: '12345', kind: 'student' } });
  check('新增名单编码非 11 位返回 400', addBadCode.status === 400 && addBadCode.body.code === 'INVALID_STUDENT_ID', addBadCode.body);
  const addBadKind = await api('POST', '/api/admin/roster', { token: tokenAdmin, body: { name: '名单非法类别', code: '91000000011', kind: 'guest' } });
  check('新增名单身份类别不合法返回 400', addBadKind.status === 400 && addBadKind.body.code === 'INVALID_KIND', addBadKind.body);
  const addNoTitle = await api('POST', '/api/admin/roster', { token: tokenAdmin, body: { name: '默认身份同学', code: '91000000012', kind: 'staff' } });
  check('新增名单缺省具体身份时按类别补齐',
    addNoTitle.status === 200 && addNoTitle.body.data.entry.title === '校园员工', addNoTitle.body);

  // 身份类别与账号角色分开选择
  const addStudentAdminByAdmin = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '学生干部小陈', code: '20260000021', kind: 'student', role: 'admin', title: '学生', dept: '计算机学院' }
  });
  check('普通管理员显式指定 role=admin 也被拒（403）',
    addStudentAdminByAdmin.status === 403 && addStudentAdminByAdmin.body.code === 'FORBIDDEN', addStudentAdminByAdmin.body);
  const addStudentAsAdmin = await api('POST', '/api/admin/roster', {
    token: tokenSuper, body: { name: '学生干部小陈', code: '20260000021', kind: 'student', role: 'admin', title: '学生', dept: '计算机学院' }
  });
  check('超管可将学生身份单独指定为管理员（kind=student / role=admin）',
    addStudentAsAdmin.status === 200 && addStudentAsAdmin.body.data.entry.kind === 'student' &&
    addStudentAsAdmin.body.data.entry.role === 'admin',
    addStudentAsAdmin.body);
  const regStudentAdmin = await api('POST', '/api/auth/register', { body: { username: '学生干部小陈', studentId: '20260000021' } });
  check('指定为管理员的学生注册后 role=admin 且可访问后台',
    regStudentAdmin.status === 200 && regStudentAdmin.body.data.user.role === 'admin' &&
    regStudentAdmin.body.data.user.identity === 'student', regStudentAdmin.body);
  const addDeptAsUser = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '行政助理小周', code: '91000000021', kind: 'admin', role: 'user', title: '行政助理', dept: '后勤保障部' }
  });
  check('教职工 / 职能身份可单独指定为普通用户（kind=admin / role=user）',
    addDeptAsUser.status === 200 && addDeptAsUser.body.data.entry.kind === 'admin' &&
    addDeptAsUser.body.data.entry.role === 'user',
    addDeptAsUser.body);
  const addBadRole = await api('POST', '/api/admin/roster', {
    token: tokenAdmin, body: { name: '越权角色', code: '91000000022', kind: 'admin', role: 'superadmin' }
  });
  check('新增名单不允许指定超级管理员（400 INVALID_ROLE）',
    addBadRole.status === 400 && addBadRole.body.code === 'INVALID_ROLE', addBadRole.body);
  const rosterAdminOnly = await api('GET', '/api/admin/roster?role=admin', { token: tokenAdmin });
  check('名单可按账号角色筛选（管理员）',
    rosterAdminOnly.status === 200 && rosterAdminOnly.body.data.total >= 1 &&
    rosterAdminOnly.body.data.roster.every((r) => r.role === 'admin'),
    rosterAdminOnly.body.data && rosterAdminOnly.body.data.total);
  const rosterUserOnly = await api('GET', '/api/admin/roster?role=user', { token: tokenAdmin });
  check('名单可按账号角色筛选（普通用户）',
    rosterUserOnly.status === 200 && rosterUserOnly.body.data.total >= 1 &&
    rosterUserOnly.body.data.roster.every((r) => r.role === 'user'));
  const rosterBadRole = await api('GET', '/api/admin/roster?role=guest', { token: tokenAdmin });
  check('名单角色筛选非法值返回 400', rosterBadRole.status === 400 && rosterBadRole.body.code === 'INVALID_ROLE', rosterBadRole.status);

  // 用户管理按身份筛选（学生 / 校园员工 / 教职工·职能部门）
  const usersStaff = await api('GET', '/api/admin/users?identity=staff', { token: tokenAdmin });
  check('用户管理可按身份筛选校园员工',
    usersStaff.status === 200 && usersStaff.body.data.total >= 1 &&
    usersStaff.body.data.users.every((u) => u.identity === 'staff') &&
    usersStaff.body.data.users.some((u) => u.studentId === '86000000001'),
    usersStaff.body.data && usersStaff.body.data.total);
  const usersStudent = await api('GET', '/api/admin/users?identity=student', { token: tokenAdmin });
  check('用户管理可按身份筛选学生',
    usersStudent.status === 200 && usersStudent.body.data.total >= 1 &&
    usersStudent.body.data.users.every((u) => u.identity === 'student') &&
    usersStudent.body.data.users.some((u) => u.studentId === '52242101001'),
    usersStudent.body.data && usersStudent.body.data.total);
  const usersAdminIdentity = await api('GET', '/api/admin/users?identity=admin', { token: tokenAdmin });
  check('用户管理可按身份筛选教职工 / 职能部门',
    usersAdminIdentity.status === 200 && usersAdminIdentity.body.data.total >= 1 &&
    usersAdminIdentity.body.data.users.every((u) => u.identity === 'admin') &&
    usersAdminIdentity.body.data.users.some((u) => u.studentId === '91000000001'),
    usersAdminIdentity.body.data && usersAdminIdentity.body.data.total);
  const usersIdentityRole = await api('GET', '/api/admin/users?identity=student&role=admin', { token: tokenAdmin });
  check('用户管理支持身份 + 角色组合筛选',
    usersIdentityRole.status === 200 &&
    usersIdentityRole.body.data.users.every((u) => u.identity === 'student' && u.role === 'admin') &&
    usersIdentityRole.body.data.users.some((u) => u.studentId === '20260000021'),
    usersIdentityRole.body.data && usersIdentityRole.body.data.total);
  const usersBadIdentity = await api('GET', '/api/admin/users?identity=guest', { token: tokenAdmin });
  check('用户身份筛选非法值返回 400', usersBadIdentity.status === 400 && usersBadIdentity.body.code === 'INVALID_IDENTITY', usersBadIdentity.status);

  // 删除名单
  const delRosterOk = await api('DELETE', '/api/admin/roster/' + addRosterAdmin.body.data.entry.id, { token: tokenAdmin });
  check('管理员可删除未注册名单', delRosterOk.status === 200 && delRosterOk.body.data.id === addRosterAdmin.body.data.entry.id, delRosterOk.body);
  const delRosterUsed = await api('DELETE', '/api/admin/roster/' + zhouEntry.id, { token: tokenAdmin });
  check('删除已注册名单返回 409 ROSTER_USED',
    delRosterUsed.status === 409 && delRosterUsed.body.code === 'ROSTER_USED' && delRosterUsed.body.message.indexOf('封禁') !== -1, delRosterUsed.body);
  const delRosterMissing = await api('DELETE', '/api/admin/roster/not-exist-id', { token: tokenAdmin });
  check('删除不存在的名单返回 404', delRosterMissing.status === 404, delRosterMissing.status);

  const rosterLogs = await api('GET', '/api/admin/logs?limit=100', { token: tokenSuper });
  check('名单增删写入审计日志',
    rosterLogs.status === 200 && rosterLogs.body.data.logs.some((l) => l.action === 'roster.add') && rosterLogs.body.data.logs.some((l) => l.action === 'roster.delete'),
    rosterLogs.body.data && rosterLogs.body.data.logs.map((l) => l.action).filter((a) => a.indexOf('roster') === 0));

  console.log('\n=== 14. 登录失败限流 ===');
  let limitLastStatus = 0;
  let limitLastBody = null;
  for (let i = 0; i < 10; i += 1) {
    const r = await api('POST', '/api/auth/login', { body: { username: '限流测试', password: 'wrong-password' } });
    limitLastStatus = r.status;
    limitLastBody = r.body;
  }
  check('连续 10 次错误登录均返回 401', limitLastStatus === 401 && limitLastBody && limitLastBody.code === 'BAD_CREDENTIALS', limitLastStatus + ' / ' + (limitLastBody && limitLastBody.code));
  const blockedLogin = await api('POST', '/api/auth/login', { body: { username: '限流测试', password: 'wrong-password' } });
  check('第 11 次登录返回 429 TOO_MANY_ATTEMPTS（提示 10 分钟）',
    blockedLogin.status === 429 && blockedLogin.body.code === 'TOO_MANY_ATTEMPTS' && blockedLogin.body.message.indexOf('10 分钟') !== -1,
    blockedLogin.body);
  const adminAfterLimit = await api('POST', '/api/auth/login', { body: { username: '管理员', password: 'admin123456' } });
  check('限流按账号隔离：其他账号登录仍返回 200',
    adminAfterLimit.status === 200 && adminAfterLimit.body.data.user.role === 'admin', adminAfterLimit.status);

  console.log('\n=== 15. 注册名单批量导入与用户列表名单统计 ===');
  const importEmpty = await api('POST', '/api/admin/roster/import', { token: tokenAdmin, body: { rows: [] } });
  check('批量导入空 rows 返回 400 INVALID_ROWS', importEmpty.status === 400 && importEmpty.body.code === 'INVALID_ROWS', importEmpty.body);
  const importNotArray = await api('POST', '/api/admin/roster/import', { token: tokenAdmin, body: { rows: 'abc' } });
  check('批量导入非数组返回 400 INVALID_ROWS', importNotArray.status === 400 && importNotArray.body.code === 'INVALID_ROWS', importNotArray.body);
  const importTooMany = await api('POST', '/api/admin/roster/import', {
    token: tokenAdmin,
    body: { rows: Array.from({ length: 501 }, () => ({ name: '超量导入', code: '20260000999', kind: 'student' })) }
  });
  check('批量导入超过 500 行返回 400 INVALID_ROWS', importTooMany.status === 400 && importTooMany.body.code === 'INVALID_ROWS', importTooMany.status);
  const importByUser = await api('POST', '/api/admin/roster/import', {
    token: tokenUser, body: { rows: [{ name: '越权导入', code: '20260000901', kind: 'student' }] }
  });
  check('普通用户不能批量导入名单（403）', importByUser.status === 403, importByUser.status);

  const importRes = await api('POST', '/api/admin/roster/import', {
    token: tokenAdmin,
    body: {
      rows: [
        { name: '导入同学甲', code: '20260000301', kind: 'student', dept: '计算机学院' },
        { name: '导入同学乙', code: '20260000302', kind: 'student', title: '学生' },
        { name: '导入同学丙', code: '20260000301', kind: 'student' },
        { name: '导入同学丁', code: '12345', kind: 'student' },
        { name: '李婕', code: '20260000303', kind: 'student' }
      ]
    }
  });
  const importCreated = importRes.body.data ? importRes.body.data.created : -1;
  const importSkipped = importRes.body.data ? importRes.body.data.skipped : [];
  check('批量导入：2 条合法成功、3 条跳过', importRes.status === 200 && importCreated === 2 && importSkipped.length === 3, importRes.body);
  check('跳过明细含 1 起序号与原因（批内重复编码 / 非法编码 / 重复姓名）',
    importSkipped[0] && importSkipped[0].index === 3 && importSkipped[0].reason.indexOf('学号 / 工号') !== -1 &&
    importSkipped[1] && importSkipped[1].index === 4 && importSkipped[1].reason.indexOf('11 位') !== -1 &&
    importSkipped[2] && importSkipped[2].index === 5 && importSkipped[2].reason.indexOf('姓名') !== -1, importSkipped);
  check('批量导入返回 entries 与成功 / 跳过文案',
    importRes.body.data.entries.length === 2 && importRes.body.message.indexOf('成功 2 条') !== -1 && importRes.body.message.indexOf('跳过 3 条') !== -1,
    importRes.body.message);
  check('批量导入条目按规则绑定角色（学生 → user）且缺省具体身份补齐',
    importRes.body.data.entries.every((e) => e.role === 'user' && e.kind === 'student' && e.title === '学生'),
    importRes.body.data.entries);
  const regImported = await api('POST', '/api/auth/register', { body: { username: '导入同学甲', studentId: '20260000301' } });
  check('批量导入的名额可完成注册', regImported.status === 200 && regImported.body.data.user.identity === 'student', regImported.body);

  const importAdminByAdmin = await api('POST', '/api/admin/roster/import', {
    token: tokenAdmin,
    body: {
      rows: [
        { name: '导入老师甲', code: '91000000301', kind: 'admin', dept: '教务处' },
        { name: '导入员工乙', code: '86000000302', kind: 'staff', title: '保洁员' }
      ]
    }
  });
  check('普通管理员导入含管理员行：管理员行跳过、普通行成功',
    importAdminByAdmin.status === 200 && importAdminByAdmin.body.data.created === 1 &&
    importAdminByAdmin.body.data.entries[0].code === '86000000302' && importAdminByAdmin.body.data.entries[0].role === 'user' &&
    importAdminByAdmin.body.data.skipped.length === 1 && importAdminByAdmin.body.data.skipped[0].index === 1 &&
    importAdminByAdmin.body.data.skipped[0].reason.indexOf('超级管理员') !== -1, importAdminByAdmin.body);

  const importAdminBySuper = await api('POST', '/api/admin/roster/import', {
    token: tokenSuper,
    body: {
      rows: [
        { name: '导入老师甲', code: '91000000301', kind: 'admin', title: '教务员', dept: '教务处' },
        { name: '导入学生干部', code: '20260000303', kind: 'student', role: 'admin', title: '学生' }
      ]
    }
  });
  check('超级管理员可批量导入管理员名单（kind=admin 默认 + 显式 role=admin）',
    importAdminBySuper.status === 200 && importAdminBySuper.body.data.created === 2 &&
    importAdminBySuper.body.data.skipped.length === 0 && importAdminBySuper.body.data.entries.every((e) => e.role === 'admin'),
    importAdminBySuper.body);

  const importDupName = await api('POST', '/api/admin/roster/import', {
    token: tokenAdmin,
    body: {
      rows: [
        { name: '重名测试甲', code: '20260000311', kind: 'student' },
        { name: '重名测试甲', code: '20260000312', kind: 'student' }
      ]
    }
  });
  check('批量导入重复姓名行被跳过（批内重复）',
    importDupName.status === 200 && importDupName.body.data.created === 1 &&
    importDupName.body.data.skipped.length === 1 && importDupName.body.data.skipped[0].index === 2 &&
    importDupName.body.data.skipped[0].reason.indexOf('姓名') !== -1, importDupName.body);

  const importLogs = await api('GET', '/api/admin/logs?limit=200', { token: tokenSuper });
  check('批量导入写入审计日志 roster.import',
    importLogs.status === 200 && importLogs.body.data.logs.some((l) => l.action === 'roster.import'), importLogs.status);

  const usersWithRoster = await api('GET', '/api/admin/users?limit=5', { token: tokenAdmin });
  check('用户列表返回注册名单统计 roster（total / used / unused）',
    usersWithRoster.status === 200 && !!usersWithRoster.body.data.roster &&
    typeof usersWithRoster.body.data.roster.total === 'number' &&
    usersWithRoster.body.data.roster.used + usersWithRoster.body.data.roster.unused === usersWithRoster.body.data.roster.total,
    usersWithRoster.body.data && usersWithRoster.body.data.roster);

  console.log('\n=== 16. 个人中心：修改密码与消息已读 ===');
  const pwdBadOld = await api('POST', '/api/users/me/password', {
    token: regZhou.body.data.token, body: { oldPassword: 'wrong-old', newPassword: 'zhou-new-pass' }
  });
  check('原密码错误返回 400 BAD_PASSWORD', pwdBadOld.status === 400 && pwdBadOld.body.code === 'BAD_PASSWORD', pwdBadOld.body);
  const pwdShort = await api('POST', '/api/users/me/password', {
    token: regZhou.body.data.token, body: { oldPassword: '20260000002', newPassword: '123' }
  });
  check('新密码过短返回 400 INVALID_PASSWORD', pwdShort.status === 400 && pwdShort.body.code === 'INVALID_PASSWORD', pwdShort.body);
  const pwdChange = await api('POST', '/api/users/me/password', {
    token: regZhou.body.data.token, body: { oldPassword: '20260000002', newPassword: 'zhou-new-pass' }
  });
  check('修改密码成功（200 密码已修改）', pwdChange.status === 200 && pwdChange.body.message.indexOf('密码已修改') !== -1, pwdChange.body);
  const loginOldPwd = await api('POST', '/api/auth/login', { body: { username: '周予安', password: '20260000002' } });
  check('修改后旧密码登录失败（401）', loginOldPwd.status === 401, loginOldPwd.status);
  const loginNewPwd = await api('POST', '/api/auth/login', { body: { username: '周予安', password: 'zhou-new-pass' } });
  check('修改后新密码登录成功（200）', loginNewPwd.status === 200 && loginNewPwd.body.data.user.username === '周予安', loginNewPwd.status);

  const linMsgs = await api('GET', '/api/users/me/messages', { token: tokenUser });
  const linMsg = (linMsgs.body.data.messages || []).filter((m) => !m.read)[0] || (linMsgs.body.data.messages || [])[0] || null;
  check('用户消息列表含反馈回复通知', !!linMsg && linMsg.title === '反馈回复通知', linMsgs.body && linMsgs.body.data && linMsgs.body.data.messages);
  const msgId = linMsg ? linMsg.id : 'M-not-exist';
  const readOwnMsg = await api('POST', '/api/users/me/messages/' + msgId + '/read', { token: tokenUser });
  check('本人可将消息标为已读（200）', readOwnMsg.status === 200, readOwnMsg.status);
  const readOtherMsg = await api('POST', '/api/users/me/messages/' + msgId + '/read', { token: regZhou.body.data.token });
  check('不能把他人的消息标为已读（404）', readOtherMsg.status === 404, readOtherMsg.status);

  console.log('\n=== 17. 匿名发布：前台隐藏真实发布者、后台可见 ===');
  const zhouToken = regZhou.body.data.token;
  const zhouId = regZhou.body.data.user.id;
  const anonItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: '匿名上架的旧教材', desc: '不想让同学知道是谁在卖这本旧书', place: '图书馆', price: 25, deduct: 0.5, anonymous: true }
  });
  check('匿名发布成功：本人返回真实发布者并标记 anonymous=true',
    anonItem.status === 200 && anonItem.body.data.item.anonymous === true &&
    anonItem.body.data.item.owner === '周予安' && anonItem.body.data.item.ownerId === zhouId, anonItem.body);
  const anonId = anonItem.body.data.item.id;
  const guestAnonDetail = await api('GET', '/api/items/' + encodeURIComponent(anonId));
  check('游客查看匿名条目：显示「匿名同学」，不泄露 ownerId 与真实姓名',
    guestAnonDetail.status === 200 && guestAnonDetail.body.data.item.anonymous === true &&
    guestAnonDetail.body.data.item.owner === '匿名同学' && guestAnonDetail.body.data.item.ownerId === null &&
    JSON.stringify(guestAnonDetail.body).indexOf('周予安') === -1, guestAnonDetail.body);
  const otherAnonDetail = await api('GET', '/api/items/' + encodeURIComponent(anonId), { token: tokenUser });
  check('其他登录用户查看匿名条目同样看不到真实发布者',
    otherAnonDetail.status === 200 && otherAnonDetail.body.data.item.owner === '匿名同学' &&
    otherAnonDetail.body.data.item.ownerId === null, otherAnonDetail.body && otherAnonDetail.body.data && otherAnonDetail.body.data.item);
  const ownerAnonDetail = await api('GET', '/api/items/' + encodeURIComponent(anonId), { token: zhouToken });
  check('发布者本人查看自己的匿名条目可见真实信息（便于管理）',
    ownerAnonDetail.status === 200 && ownerAnonDetail.body.data.item.owner === '周予安' &&
    ownerAnonDetail.body.data.item.ownerId === zhouId && ownerAnonDetail.body.data.item.anonymous === true, ownerAnonDetail.body && ownerAnonDetail.body.data && ownerAnonDetail.body.data.item);
  const adminAnonDetail = await api('GET', '/api/items/' + encodeURIComponent(anonId), { token: tokenAdmin });
  check('管理员查看匿名条目可见真实发布者',
    adminAnonDetail.status === 200 && adminAnonDetail.body.data.item.owner === '周予安' &&
    adminAnonDetail.body.data.item.ownerId === zhouId, adminAnonDetail.body && adminAnonDetail.body.data && adminAnonDetail.body.data.item);
  const publicList = await api('GET', '/api/items?limit=200');
  const publicAnon = (publicList.body.data.items || []).filter((x) => x.id === anonId)[0];
  check('公开列表中的匿名条目隐藏真实发布者',
    !!publicAnon && publicAnon.owner === '匿名同学' && publicAnon.ownerId === null && publicAnon.anonymous === true,
    publicAnon);
  const searchRealName = await api('GET', '/api/items?q=' + encodeURIComponent('周予安') + '&limit=200');
  check('公开搜索不能按真实姓名反查匿名条目',
    searchRealName.status === 200 && !(searchRealName.body.data.items || []).some((x) => x.id === anonId), searchRealName.body && searchRealName.body.data && searchRealName.body.data.items.map((x) => x.id));
  const searchPlace = await api('GET', '/api/items?q=' + encodeURIComponent('不想让同学知道') + '&limit=200');
  check('公开搜索仍可按标题 / 描述命中匿名条目（且隐藏发布者）',
    searchPlace.status === 200 && (searchPlace.body.data.items || []).some((x) => x.id === anonId && x.owner === '匿名同学' && x.ownerId === null), searchPlace.body && searchPlace.body.data && searchPlace.body.data.items.length);
  const anonControlItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: '实名上架的旧教材', desc: '这一条是实名发布的对照条目', place: '图书馆', price: 26, deduct: 0.5 }
  });
  check('普通发布（不勾选匿名）anonymous=false', anonControlItem.status === 200 && anonControlItem.body.data.item.anonymous === false && anonControlItem.body.data.item.owner === '周予安', anonControlItem.body);
  const normalGuest = await api('GET', '/api/items/' + encodeURIComponent(anonControlItem.body.data.item.id));
  check('非匿名条目对游客正常显示真实发布者', normalGuest.status === 200 && normalGuest.body.data.item.owner === '周予安' && normalGuest.body.data.item.anonymous === false, normalGuest.body && normalGuest.body.data && normalGuest.body.data.item);
  const adminAnonItems = await api('GET', '/api/admin/items?q=' + encodeURIComponent('匿名上架') + '&limit=50', { token: tokenAdmin });
  const adminAnonRow = (adminAnonItems.body.data.items || []).filter((x) => x.id === anonId)[0];
  check('后台内容审核可见匿名条目的真实发布者与学号工号',
    adminAnonItems.status === 200 && !!adminAnonRow && adminAnonRow.anonymous === true && adminAnonRow.owner === '周予安' &&
    adminAnonRow.ownerId === zhouId && adminAnonRow.ownerStudentId === '20260000002', adminAnonRow);
  const userAdminItems = await api('GET', '/api/admin/items', { token: tokenUser });
  check('普通用户不能访问后台内容列表查看匿名发布者（403）', userAdminItems.status === 403 && userAdminItems.body.code === 'FORBIDDEN', userAdminItems.body);
  const adminSearchAnon = await api('GET', '/api/admin/items?q=' + encodeURIComponent('周予安') + '&limit=100', { token: tokenAdmin });
  check('后台可按真实发布者姓名搜索到匿名条目',
    adminSearchAnon.status === 200 && (adminSearchAnon.body.data.items || []).some((x) => x.id === anonId), adminSearchAnon.body && adminSearchAnon.body.data && adminSearchAnon.body.data.items.length);
  const toggleOff = await api('PATCH', '/api/items/' + encodeURIComponent(anonId), { token: zhouToken, body: { anonymous: false } });
  check('发布者可取消匿名（PATCH anonymous=false）', toggleOff.status === 200 && toggleOff.body.data.item.anonymous === false, toggleOff.body);
  const publicAfterOff = await api('GET', '/api/items/' + encodeURIComponent(anonId));
  check('取消匿名后公开详情显示真实发布者', publicAfterOff.status === 200 && publicAfterOff.body.data.item.owner === '周予安' && publicAfterOff.body.data.item.anonymous === false, publicAfterOff.body && publicAfterOff.body.data && publicAfterOff.body.data.item);
  const toggleOn = await api('PATCH', '/api/items/' + encodeURIComponent(anonId), { token: zhouToken, body: { anonymous: true } });
  check('发布者可重新开启匿名', toggleOn.status === 200 && toggleOn.body.data.item.anonymous === true, toggleOn.body);
  const otherPatchAnon = await api('PATCH', '/api/items/' + encodeURIComponent(anonId), { token: tokenUser, body: { anonymous: false } });
  check('其他用户不能修改匿名设置（403）', otherPatchAnon.status === 403, otherPatchAnon.body);
  // 匿名失物被认领：动作返回值对认领人仍隐藏发布者
  const anonLost = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'lost', category: '生活用品', title: '匿名发布的失物启事', desc: '匿名发布的失物，认领人不应看到发布者姓名', place: '二饭', reward: 0, question: '颜色？', answer: '白色', anonymous: true }
  });
  const anonLostId = anonLost.body.data.item.id;
  const claimAnon = await api('POST', '/api/items/' + encodeURIComponent(anonLostId) + '/actions', { token: tokenUser, body: { action: 'claim', answer: '白色' } });
  check('认领匿名失物后动作返回仍隐藏发布者（认领人只见匿名同学）',
    claimAnon.status === 200 && claimAnon.body.data.item.owner === '匿名同学' && claimAnon.body.data.item.ownerId === null &&
    claimAnon.body.data.item.claimedBy === '林知夏', claimAnon.body && claimAnon.body.data && claimAnon.body.data.item);
  const ownerReturnAnon = await api('POST', '/api/items/' + encodeURIComponent(anonLostId) + '/actions', { token: zhouToken, body: { action: 'return' } });
  check('匿名发布者本人仍可确认归还自己的失物', ownerReturnAnon.status === 200 && ownerReturnAnon.body.data.item.status === '已归还' && ownerReturnAnon.body.data.item.owner === '周予安', ownerReturnAnon.body);
  const anonFav = await api('POST', '/api/users/me/favorites/' + encodeURIComponent(anonId), { token: tokenUser });
  const meFavs = await api('GET', '/api/users/me', { token: tokenUser });
  const favAnon = (meFavs.body.data.favorites || []).filter((x) => x.id === anonId)[0];
  check('收藏夹接口中的匿名条目也隐藏真实发布者',
    anonFav.status === 200 && !!favAnon && favAnon.owner === '匿名同学' && favAnon.ownerId === null, favAnon);
  const cleanupAnon = await api('DELETE', '/api/items/' + encodeURIComponent(anonId), { token: zhouToken });
  const cleanupAnon2 = await api('DELETE', '/api/items/' + encodeURIComponent(anonControlItem.body.data.item.id), { token: zhouToken });
  check('发布者可删除自己的匿名 / 实名条目', cleanupAnon.status === 200 && cleanupAnon2.status === 200, [cleanupAnon.status, cleanupAnon2.status]);

  console.log('\n=== 18. v7.1 加固：ownerId 防反查 / 删除用户释放名单 / 匿名筛选 / 通用限流 ===');

  // —— 18.1 ownerId 过滤防反查：匿名条目不可被游客 / 其他用户按 ownerId 枚举 ——
  const ownerAnonA = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: '匿名反查测试甲', desc: '用于验证 ownerId 过滤不会泄露匿名条目', place: '图书馆', price: 20, deduct: 0.5, anonymous: true }
  });
  const ownerAnonB = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: '匿名反查测试乙', desc: '第二条匿名条目，用于验证 ownerId 过滤', place: '图书馆', price: 21, deduct: 0.5, anonymous: true }
  });
  const ownerPublic = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: '实名反查对照条目', desc: '实名发布的对照条目，按 ownerId 应可查到', place: '图书馆', price: 22, deduct: 0.5 }
  });
  const ownerAnonIds = [ownerAnonA, ownerAnonB].map((r) => r.body.data.item.id);
  const ownerPublicId = ownerPublic.body.data.item.id;
  check('ownerId 反查测试数据准备完成（2 条匿名 + 1 条实名）',
    ownerAnonA.status === 200 && ownerAnonB.status === 200 && ownerPublic.status === 200 &&
    ownerAnonA.body.data.item.anonymous === true && ownerAnonB.body.data.item.anonymous === true && ownerPublic.body.data.item.anonymous === false,
    [ownerAnonA.status, ownerAnonB.status, ownerPublic.status]);

  const guestByOwner = await api('GET', '/api/items?ownerId=' + encodeURIComponent(zhouId) + '&limit=200');
  const guestOwnerIds = (guestByOwner.body.data.items || []).map((x) => x.id);
  check('游客按 ownerId 查询：只返回实名条目，不含匿名条目',
    guestByOwner.status === 200 && guestOwnerIds.indexOf(ownerPublicId) !== -1 &&
    ownerAnonIds.every((id) => guestOwnerIds.indexOf(id) === -1), guestOwnerIds);

  const otherByOwner = await api('GET', '/api/items?ownerId=' + encodeURIComponent(zhouId) + '&limit=200', { token: tokenUser });
  const otherOwnerIds = (otherByOwner.body.data.items || []).map((x) => x.id);
  check('其他登录用户按 ownerId 查询：同样不含匿名条目',
    otherByOwner.status === 200 && otherOwnerIds.indexOf(ownerPublicId) !== -1 &&
    ownerAnonIds.every((id) => otherOwnerIds.indexOf(id) === -1), otherOwnerIds);

  const selfByOwner = await api('GET', '/api/items?ownerId=' + encodeURIComponent(zhouId) + '&limit=200', { token: zhouToken });
  const selfOwnerItems = selfByOwner.body.data.items || [];
  const selfOwnerIds = selfOwnerItems.map((x) => x.id);
  check('发布者本人按 ownerId 查询：包含自己的匿名条目且返回真实发布者',
    selfByOwner.status === 200 && ownerAnonIds.every((id) => selfOwnerIds.indexOf(id) !== -1) &&
    selfOwnerIds.indexOf(ownerPublicId) !== -1 &&
    selfOwnerItems.filter((x) => ownerAnonIds.indexOf(x.id) !== -1).every((x) => x.owner === '周予安' && x.ownerId === zhouId && x.anonymous === true),
    selfOwnerItems.map((x) => [x.id, x.anonymous]));

  const adminByOwner = await api('GET', '/api/items?ownerId=' + encodeURIComponent(zhouId) + '&limit=200', { token: tokenAdmin });
  const adminOwnerIds = (adminByOwner.body.data.items || []).map((x) => x.id);
  check('管理员按 ownerId 查询：可见该用户全部匿名与实名条目',
    adminByOwner.status === 200 && ownerAnonIds.every((id) => adminOwnerIds.indexOf(id) !== -1) &&
    adminOwnerIds.indexOf(ownerPublicId) !== -1, adminOwnerIds);

  // —— 18.2 后台内容审核「只看匿名」筛选（anonymous=1） ——
  const adminAnonFilter = await api('GET', '/api/admin/items?anonymous=1&limit=100', { token: tokenAdmin });
  const adminAnonList = adminAnonFilter.body.data ? adminAnonFilter.body.data.items || [] : [];
  check('后台内容审核 anonymous=1 仅返回匿名条目（含刚发布的 2 条，不含实名对照条目）',
    adminAnonFilter.status === 200 && adminAnonList.length >= 2 && adminAnonList.every((x) => x.anonymous === true) &&
    ownerAnonIds.every((id) => adminAnonList.some((x) => x.id === id)) &&
    !adminAnonList.some((x) => x.id === ownerPublicId),
    { total: adminAnonFilter.body.data && adminAnonFilter.body.data.total, ids: adminAnonList.map((x) => [x.id, x.anonymous]) });
  const adminAnonTruthy = await api('GET', '/api/admin/items?anonymous=true&limit=100', { token: tokenAdmin });
  const adminAnonAll = await api('GET', '/api/admin/items?limit=100', { token: tokenAdmin });
  check('anonymous 参数只认 1：anonymous=true 不启用筛选（总数与不带参数一致且含实名条目）',
    adminAnonTruthy.status === 200 && adminAnonAll.status === 200 &&
    adminAnonTruthy.body.data.total === adminAnonAll.body.data.total &&
    adminAnonTruthy.body.data.items.some((x) => x.anonymous === false),
    [adminAnonTruthy.body.data && adminAnonTruthy.body.data.total, adminAnonAll.body.data && adminAnonAll.body.data.total]);
  const userAnonFilter = await api('GET', '/api/admin/items?anonymous=1', { token: tokenUser });
  check('普通用户访问后台匿名筛选仍被拦截（403 FORBIDDEN）',
    userAnonFilter.status === 403 && userAnonFilter.body.code === 'FORBIDDEN', userAnonFilter.body);

  // 清理 18.1 / 18.2 造出的条目
  const cleanupOwner = [];
  for (const iid of ownerAnonIds.concat([ownerPublicId])) {
    cleanupOwner.push(await api('DELETE', '/api/items/' + encodeURIComponent(iid), { token: zhouToken }));
  }
  check('清理 ownerId / 匿名筛选测试条目成功', cleanupOwner.every((r) => r.status === 200), cleanupOwner.map((r) => r.status));

  // —— 18.3 删除用户释放其注册名单名额 ——
  const regSu = await api('POST', '/api/auth/register', { body: { username: '苏晚', studentId: '20260000003' } });
  check('删除用户前：名单内学生「苏晚」可注册（200）',
    regSu.status === 200 && regSu.body.data.user.username === '苏晚' && regSu.body.data.user.studentId === '20260000003', regSu.body);
  const suId = regSu.body.data.user.id;
  const delSu = await api('DELETE', '/api/admin/users/' + encodeURIComponent(suId), { token: tokenSuper });
  check('超管可删除刚注册的用户（200）', delSu.status === 200 && delSu.body.ok === true, delSu.body);
  const rosterSuAfter = await api('GET', '/api/admin/roster?q=' + encodeURIComponent('苏晚'), { token: tokenAdmin });
  const suEntry = (rosterSuAfter.body.data.roster || []).filter((r) => r.code === '20260000003')[0];
  check('删除用户后其注册名单名额被释放（usedBy / usedAt 为空）',
    rosterSuAfter.status === 200 && !!suEntry && suEntry.usedBy === null && suEntry.usedAt === null, suEntry);
  const regSuAgain = await api('POST', '/api/auth/register', { body: { username: '苏晚', studentId: '20260000003' } });
  check('释放后的名单名额可重新注册（200）',
    regSuAgain.status === 200 && regSuAgain.body.data.user.username === '苏晚', regSuAgain.body);
  const loginSu = await api('POST', '/api/auth/login', { body: { username: '苏晚', password: '20260000003' } });
  check('重新注册的账号可正常登录（200）', loginSu.status === 200 && loginSu.body.data.user.username === '苏晚', loginSu.status);

  // —— 18.4 通用接口频率限制（放在最后，避免影响前面需要同 IP 调这些接口的用例） ——
  // 反馈：按 IP 15 次 / 10 分钟（本用例之前已提交 2 次成功反馈，继续提交直到出现 429）
  let fbOk = 0;
  let fb429 = null;
  for (let i = 0; i < 20; i += 1) {
    const r = await api('POST', '/api/feedback', { body: { name: '限流测试', contact: '13800000000', type: '其他', content: '限流测试反馈内容-' + i } });
    if (r.status === 200) fbOk += 1;
    else if (r.status === 429) { fb429 = r; break; }
  }
  const fbRetry = fb429 && fb429.headers ? String(fb429.headers.get('retry-after') || '') : '';
  check('反馈提交触发频率限制（429 TOO_MANY_REQUESTS，此前有成功提交）',
    fbOk >= 1 && !!fb429 && fb429.body.code === 'TOO_MANY_REQUESTS', { fbOk, body: fb429 && fb429.body });
  check('反馈限流响应带可解析的 Retry-After 头（1–600 秒）',
    /^\d+$/.test(fbRetry) && Number(fbRetry) > 0 && Number(fbRetry) <= 600, fbRetry);

  // 给发布者留言：按 IP|用户 40 次 / 10 分钟
  let msgOk = 0;
  let msg429 = null;
  for (let i = 0; i < 45; i += 1) {
    const r = await api('POST', '/api/items/I01/messages', { token: tokenUser, body: { text: '限流测试留言-' + i } });
    if (r.status === 200) msgOk += 1;
    else if (r.status === 429) { msg429 = r; break; }
  }
  const msgRetry = msg429 && msg429.headers ? String(msg429.headers.get('retry-after') || '') : '';
  check('给发布者留言触发频率限制（429 TOO_MANY_REQUESTS，此前有成功留言）',
    msgOk >= 1 && !!msg429 && msg429.body.code === 'TOO_MANY_REQUESTS', { msgOk, body: msg429 && msg429.body });
  check('留言限流响应带可解析的 Retry-After 头', /^\d+$/.test(msgRetry) && Number(msgRetry) > 0, msgRetry);

  // 注册：按 IP 20 次 / 10 分钟（请求进入即计数，校验失败也计；本用例之前已调用 17 次注册）
  let regHits = 0;
  let reg429 = null;
  for (let i = 0; i < 25; i += 1) {
    const r = await api('POST', '/api/auth/register', { body: { username: 'x', studentId: '1' } });
    regHits += 1;
    if (r.status === 429) { reg429 = r; break; }
  }
  const regRetry = reg429 && reg429.headers ? String(reg429.headers.get('retry-after') || '') : '';
  check('注册接口触发频率限制（429 TOO_MANY_REQUESTS，校验失败的请求同样计数）',
    !!reg429 && reg429.body.code === 'TOO_MANY_REQUESTS' && regHits >= 1 && regHits < 25, { regHits, body: reg429 && reg429.body });
  check('注册限流响应带可解析的 Retry-After 头', /^\d+$/.test(regRetry) && Number(regRetry) > 0, regRetry);
  check('通用限流错误文案为「操作过于频繁，请稍后重试」', !!reg429 && reg429.body.message === '操作过于频繁，请稍后重试', reg429 && reg429.body);

  console.log('\n=== 19. v8：图片上传落盘 / 信用评价 / 留言双向回复 / 后台趋势与时间筛选 ===');
  const fs = require('node:fs');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const uploadsDir = path.join(__dirname, '..', 'data', 'uploads');
  const createdUploads = [];
  const createdV8Items = [];

  /* ---- A. 图片上传落盘 ---- */
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const guestUpload = await api('POST', '/api/uploads', { body: { dataUrl: tinyPng } });
  check('游客上传图片被拦截（401）', guestUpload.status === 401, guestUpload.status);

  const upOk = await api('POST', '/api/uploads', { token: tokenUser, body: { dataUrl: tinyPng } });
  const upUrl = upOk.body && upOk.body.data ? upOk.body.data.url : '';
  const upName = upUrl.replace(/^\/uploads\//, '');
  if (upName && upName !== upUrl) createdUploads.push(upName);
  check('上传合法 PNG dataURL 落盘并返回 /uploads/<id>.png 与 size',
    upOk.status === 200 && /^\/uploads\/[A-Za-z0-9._-]+\.png$/.test(upUrl) && upOk.body.data.size > 0 &&
    fs.existsSync(path.join(uploadsDir, upName)), upOk.body);
  const upFetch = await fetch(BASE + upUrl);
  const upBytes = Buffer.from(await upFetch.arrayBuffer());
  check('上传后的图片可通过静态服务 /uploads 访问且字节一致',
    upFetch.status === 200 && upBytes.length === upOk.body.data.size && upBytes[0] === 0x89, upFetch.status);
  const upMissing = await api('GET', '/uploads/not-exists-v8.png');
  check('访问不存在的 /uploads 图片返回 404 JSON', upMissing.status === 404 && upMissing.body.code === 'NOT_FOUND', upMissing.body);

  const upBadFmt = await api('POST', '/api/uploads', { token: tokenUser, body: { dataUrl: 'data:text/plain;base64,aGVsbG8=' } });
  check('非法图片格式返回 400 INVALID_IMAGE', upBadFmt.status === 400 && upBadFmt.body.code === 'INVALID_IMAGE', upBadFmt.body);
  const upEmpty = await api('POST', '/api/uploads', { token: tokenUser, body: {} });
  check('缺少 dataUrl 返回 400 INVALID_IMAGE', upEmpty.status === 400 && upEmpty.body.code === 'INVALID_IMAGE', upEmpty.body);
  const bigDataUrl = 'data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024 + 1, 1).toString('base64');
  const upTooLarge = await api('POST', '/api/uploads', { token: tokenUser, body: { dataUrl: bigDataUrl } });
  check('解码后超过 2MB 返回 413 IMAGE_TOO_LARGE', upTooLarge.status === 413 && upTooLarge.body.code === 'IMAGE_TOO_LARGE', upTooLarge.body);

  let upLimited = null;
  for (let i = 0; i < 31; i += 1) {
    const r = await api('POST', '/api/uploads', { token: tokenAdmin, body: { dataUrl: 'bad' } });
    if (r.status === 429) { upLimited = r; break; }
  }
  check('上传接口限流：同一用户 30 次 / 10 分钟后返回 429 TOO_MANY_REQUESTS',
    !!upLimited && upLimited.body.code === 'TOO_MANY_REQUESTS', upLimited && upLimited.body);

  const upUseItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: 'v8 上传图片引用测试', desc: '条目图片使用上传后的 /uploads 路径', place: '图书馆', price: 15, deduct: 0.5, image: upUrl }
  });
  if (upUseItem.body && upUseItem.body.data && upUseItem.body.data.item) createdV8Items.push(upUseItem.body.data.item.id);
  check('条目 image 允许使用上传落盘的 /uploads/<文件名> 路径',
    upUseItem.status === 200 && upUseItem.body.data.item.image === upUrl,
    upUseItem.body && upUseItem.body.data && upUseItem.body.data.item);
  const upTraversal = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: 'v8 非法图片路径测试', desc: '上传路径含目录穿越应被拒绝', place: '图书馆', price: 15, deduct: 0.5, image: '/uploads/../campus.db' }
  });
  check('条目 image 拒绝 /uploads 目录穿越路径（400 INVALID_IMAGE）',
    upTraversal.status === 400 && upTraversal.body.code === 'INVALID_IMAGE', upTraversal.body);

  /* ---- B. 信用评价 ---- */
  const v8Item = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: 'v8 匿名信用评价测试闲置', desc: '匿名发布的测试闲置，用于校验评价与匿名保护', place: '图书馆', price: 10, deduct: 0.3, anonymous: true }
  });
  const v8ItemId = v8Item.body.data.item.id;
  createdV8Items.push(v8ItemId);
  const v8Buy = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/actions', {
    token: tokenUser, body: { action: 'buy', usePoints: 30 }
  });
  check('v8 评价前置：匿名闲置完成交易（已售，买家为林知夏）',
    v8Item.status === 200 && v8Buy.status === 200 && v8Buy.body.data.item.status === '已售' &&
    v8Buy.body.data.item.buyerId === userLin.id, v8Buy.body && v8Buy.body.data && v8Buy.body.data.item);

  const rateNonParticipant = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', { token: tokenAdmin, body: { score: 5 } });
  check('非交易参与者评价返回 403 NOT_PARTICIPANT',
    rateNonParticipant.status === 403 && rateNonParticipant.body.code === 'NOT_PARTICIPANT', rateNonParticipant.body);
  const rateBadScore = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', { token: tokenUser, body: { score: 6 } });
  const rateStrScore = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', { token: tokenUser, body: { score: '5' } });
  check('评分非 1–5 整数返回 400 INVALID_SCORE',
    rateBadScore.status === 400 && rateBadScore.body.code === 'INVALID_SCORE' &&
    rateStrScore.status === 400 && rateStrScore.body.code === 'INVALID_SCORE', [rateBadScore.body, rateStrScore.body]);
  const rateLongComment = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', {
    token: tokenUser, body: { score: 5, comment: '长'.repeat(201) }
  });
  check('评价内容超过 200 字返回 400 INVALID_COMMENT',
    rateLongComment.status === 400 && rateLongComment.body.code === 'INVALID_COMMENT', rateLongComment.body);

  const myBefore = await api('GET', '/api/items/' + encodeURIComponent(v8ItemId), { token: tokenUser });
  check('未评价时条目 myRating 为 null', myBefore.status === 200 && myBefore.body.data.item.myRating === null, myBefore.body && myBefore.body.data && myBefore.body.data.item.myRating);

  const rateByLin = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', {
    token: tokenUser, body: { score: 5, comment: '交易很顺利，物品完好' }
  });
  check('买家评价卖家成功（返回 rating 含 fromId/toId 与更新后的 credit）',
    rateByLin.status === 200 && rateByLin.body.data.rating.score === 5 &&
    rateByLin.body.data.rating.fromId === userLin.id && rateByLin.body.data.rating.toId === zhouId &&
    rateByLin.body.data.rating.comment === '交易很顺利，物品完好' &&
    rateByLin.body.data.credit.avgScore === 5 && rateByLin.body.data.credit.count === 1 && rateByLin.body.data.credit.level === '优秀',
    rateByLin.body);
  const rateDup = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', { token: tokenUser, body: { score: 4 } });
  check('重复评价同一条目返回 409 ALREADY_RATED', rateDup.status === 409 && rateDup.body.code === 'ALREADY_RATED', rateDup.body);
  const rateByZhou = await api('POST', '/api/items/' + encodeURIComponent(v8ItemId) + '/rating', {
    token: zhouToken, body: { score: 4, comment: '买家很爽快' }
  });
  check('卖家评价买家成功（信用聚合 count=1, avgScore=4, level=良好）',
    rateByZhou.status === 200 && rateByZhou.body.data.rating.score === 4 &&
    rateByZhou.body.data.credit.avgScore === 4 && rateByZhou.body.data.credit.count === 1 &&
    rateByZhou.body.data.credit.level === '良好', rateByZhou.body);

  const myAfter = await api('GET', '/api/items/' + encodeURIComponent(v8ItemId), { token: tokenUser });
  const myGuest = await api('GET', '/api/items/' + encodeURIComponent(v8ItemId));
  const listMyRating = await api('GET', '/api/items?limit=200', { token: tokenUser });
  const listMyRow = (listMyRating.body.data.items || []).filter((x) => x.id === v8ItemId)[0];
  check('条目详情与公开列表为当前登录用户返回 myRating（游客为 null，不泄露他人评分）',
    myAfter.status === 200 && myAfter.body.data.item.myRating.score === 5 && myAfter.body.data.item.myRating.comment === '交易很顺利，物品完好' &&
    myGuest.status === 200 && myGuest.body.data.item.myRating === null &&
    !!listMyRow && !!listMyRow.myRating && listMyRow.myRating.score === 5,
    { detail: myAfter.body.data.item.myRating, guest: myGuest.body.data.item.myRating, list: listMyRow && listMyRow.myRating });

  const zhouMe = await api('GET', '/api/auth/me', { token: zhouToken });
  const adminMe = await api('GET', '/api/auth/me', { token: tokenAdmin });
  check('toUser().credit 输出信用聚合对象（有评价 / 暂无评价）',
    zhouMe.body.data.user.credit.avgScore === 5 && zhouMe.body.data.user.credit.count === 1 && zhouMe.body.data.user.credit.level === '优秀' &&
    adminMe.body.data.user.credit.avgScore === null && adminMe.body.data.user.credit.count === 0 && adminMe.body.data.user.credit.level === '暂无评价',
    { zhou: zhouMe.body.data.user.credit, admin: adminMe.body.data.user.credit });

  const notCompletedItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: 'v8 未完成评价测试闲置', desc: '尚未售出的条目不能评价', place: '图书馆', price: 12, deduct: 0.5 }
  });
  if (notCompletedItem.body && notCompletedItem.body.data && notCompletedItem.body.data.item) createdV8Items.push(notCompletedItem.body.data.item.id);
  const rateTooEarly = await api('POST', '/api/items/' + encodeURIComponent(notCompletedItem.body.data.item.id) + '/rating', { token: tokenUser, body: { score: 5 } });
  check('未终态条目评价返回 409 NOT_COMPLETED', rateTooEarly.status === 409 && rateTooEarly.body.code === 'NOT_COMPLETED', rateTooEarly.body);

  // 直接写入一条「买卖双方为同一人」的已售条目，用于触发 CANNOT_RATE_SELF
  const probeDb = new DatabaseSync(DB_FILE);
  const probeTs = new Date().toISOString();
  probeDb.prepare(
    'INSERT INTO items (id, type, category, title, description, place, status, owner_id, owner_name, reward, price, image, extra, anonymous, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('V8-SELF', 'idle', '教材书籍', 'v8 自评校验专用', '用于校验双方同一人返回 CANNOT_RATE_SELF', '图书馆', '已售', zhouId, '周予安', 0, 10, '', JSON.stringify({ buyerId: zhouId }), 0, probeTs, probeTs);
  probeDb.close();
  createdV8Items.push('V8-SELF');
  const rateSelf = await api('POST', '/api/items/V8-SELF/rating', { token: zhouToken, body: { score: 5 } });
  check('交易双方为同一人时评价返回 400 CANNOT_RATE_SELF', rateSelf.status === 400 && rateSelf.body.code === 'CANNOT_RATE_SELF', rateSelf.body);

  const guestRatings = await api('GET', '/api/ratings?userId=' + encodeURIComponent(zhouId));
  const guestRatingRow = (guestRatings.body.data.ratings || []).filter((r) => r.itemId === v8ItemId)[0];
  check('匿名条目的评价对游客隐藏评价者姓名（「匿名同学」），含 fromId/toId 与 credit',
    guestRatings.status === 200 && !!guestRatingRow && guestRatingRow.fromName === '匿名同学' &&
    guestRatingRow.fromId === userLin.id && guestRatingRow.toId === zhouId && guestRatingRow.score === 5 &&
    guestRatings.body.data.credit.avgScore === 5 && guestRatings.body.data.credit.count === 1, guestRatingRow);
  const linRatings = await api('GET', '/api/ratings?userId=' + encodeURIComponent(zhouId), { token: tokenUser });
  const adminRatingsPublic = await api('GET', '/api/ratings?userId=' + encodeURIComponent(zhouId), { token: tokenAdmin });
  check('匿名条目的参与者与管理员查看评价时可见真实评价者姓名',
    linRatings.status === 200 && (linRatings.body.data.ratings || []).some((r) => r.itemId === v8ItemId && r.fromName === '林知夏') &&
    adminRatingsPublic.status === 200 && (adminRatingsPublic.body.data.ratings || []).some((r) => r.itemId === v8ItemId && r.fromName === '林知夏'),
    { lin: linRatings.body.data.ratings.length, admin: adminRatingsPublic.body.data.ratings.length });
  const comboRatings = await api('GET', '/api/ratings?itemId=' + encodeURIComponent(v8ItemId) + '&fromUserId=' + encodeURIComponent(userLin.id));
  const allRatings = await api('GET', '/api/ratings');
  check('GET /api/ratings 支持 userId / itemId / fromUserId 组合过滤，不传 userId 返回全部',
    comboRatings.status === 200 && comboRatings.body.data.ratings.length === 1 &&
    comboRatings.body.data.ratings[0].fromId === userLin.id &&
    allRatings.status === 200 && allRatings.body.data.ratings.length >= 2,
    { combo: comboRatings.body.data.ratings.length, all: allRatings.body.data.ratings.length });

  const adminRatings = await api('GET', '/api/admin/ratings', { token: tokenAdmin });
  check('后台评价列表返回真实双方姓名与 total（匿名条目不隐藏）',
    adminRatings.status === 200 && adminRatings.body.data.total >= 2 &&
    (adminRatings.body.data.ratings || []).some((r) => r.itemId === v8ItemId && r.fromName === '林知夏' && r.toName === '周予安'),
    adminRatings.body && adminRatings.body.data && adminRatings.body.data.total);
  const userAdminRatings = await api('GET', '/api/admin/ratings', { token: tokenUser });
  check('普通用户访问后台评价列表被拦截（403）', userAdminRatings.status === 403 && userAdminRatings.body.code === 'FORBIDDEN', userAdminRatings.body);

  /* ---- C. 留言双向回复 ---- */
  const msgItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'idle', category: '教材书籍', title: 'v8 留言回复测试条目', desc: '用于测试发布者与留言者的双向回复', place: '图书馆', price: 25, deduct: 0.5 }
  });
  const msgItemId = msgItem.body.data.item.id;
  createdV8Items.push(msgItemId);
  const firstMsg = await api('POST', '/api/items/' + encodeURIComponent(msgItemId) + '/messages', {
    token: tokenAdmin, body: { text: '请问这本书还在吗？' }
  });
  const zhouMsgs = await api('GET', '/api/messages', { token: zhouToken });
  const parentMsg = (zhouMsgs.body.data.messages || []).filter((m) => m.itemId === msgItemId)[0];
  check('普通留言写入 item_id / sender_id / sender_name，GET /api/messages 返回完整字段',
    firstMsg.status === 200 && firstMsg.body.data.delivered === true && !!parentMsg &&
    parentMsg.itemId === msgItemId && parentMsg.senderId === loginAdmin.body.data.user.id &&
    parentMsg.senderName === '管理员' && parentMsg.parentId === null && parentMsg.replyToName === '' && parentMsg.parentSenderName === '',
    parentMsg);
  const msgByItem = await api('GET', '/api/messages?itemId=' + encodeURIComponent(msgItemId), { token: zhouToken });
  check('GET /api/messages?itemId= 仅返回该条目关联留言',
    msgByItem.status === 200 && (msgByItem.body.data.messages || []).length === 1 &&
    msgByItem.body.data.messages[0].id === parentMsg.id, msgByItem.body && msgByItem.body.data && msgByItem.body.data.messages.length);

  const badParent = await api('POST', '/api/items/' + encodeURIComponent(msgItemId) + '/messages', {
    token: zhouToken, body: { text: '回复不存在留言', parentId: 'M-not-exist' }
  });
  check('回复不存在的 parentId 返回 400 INVALID_PARENT', badParent.status === 400 && badParent.body.code === 'INVALID_PARENT', badParent.body);
  const suReplyForbidden = await api('POST', '/api/items/' + encodeURIComponent(msgItemId) + '/messages', {
    token: loginSu.body.data.token, body: { text: '无关用户尝试回复', parentId: parentMsg.id }
  });
  check('无关用户回复留言返回 403 REPLY_FORBIDDEN',
    suReplyForbidden.status === 403 && suReplyForbidden.body.code === 'REPLY_FORBIDDEN', suReplyForbidden.body);
  const ownerReply = await api('POST', '/api/items/' + encodeURIComponent(msgItemId) + '/messages', {
    token: zhouToken, body: { text: '还在的，欢迎购买', parentId: parentMsg.id }
  });
  check('条目发布者回复留言成功（delivered=true 且 parentId 正确）',
    ownerReply.status === 200 && ownerReply.body.data.delivered === true && ownerReply.body.data.parentId === parentMsg.id, ownerReply.body);
  const afterReply = await api('GET', '/api/messages?itemId=' + encodeURIComponent(msgItemId), { token: zhouToken });
  const replyRow = (afterReply.body.data.messages || []).filter((m) => m.parentId === parentMsg.id)[0];
  check('回复消息 title / body / senderName / senderId / replyToName / parentSenderName 正确',
    !!replyRow && replyRow.title === '回复 · ' + msgItem.body.data.item.title &&
    replyRow.body === '周予安：还在的，欢迎购买' && replyRow.senderName === '周予安' &&
    replyRow.senderId === zhouId && replyRow.replyToName === '管理员' && replyRow.parentSenderName === '管理员', replyRow);
  const adminReply = await api('POST', '/api/items/' + encodeURIComponent(msgItemId) + '/messages', {
    token: tokenAdmin, body: { text: '管理员补充说明', parentId: parentMsg.id }
  });
  check('管理员可回复条目下的留言（200）', adminReply.status === 200 && adminReply.body.data.delivered === true, adminReply.body);

  // 已完成方参与者（claimedById）可回复该条目下的留言
  const claimItem = await api('POST', '/api/items', {
    token: zhouToken,
    body: { type: 'lost', category: '生活用品', title: 'v8 留言完成方测试失物', desc: '用于测试已完成参与者的留言回复权限', place: '一教', reward: 0, question: '颜色？', answer: '白色' }
  });
  const claimItemId = claimItem.body.data.item.id;
  createdV8Items.push(claimItemId);
  const suClaim = await api('POST', '/api/items/' + encodeURIComponent(claimItemId) + '/actions', {
    token: loginSu.body.data.token, body: { action: 'claim', answer: '白色' }
  });
  const suReturn = await api('POST', '/api/items/' + encodeURIComponent(claimItemId) + '/actions', {
    token: zhouToken, body: { action: 'return' }
  });
  const adminMsgOnClaim = await api('POST', '/api/items/' + encodeURIComponent(claimItemId) + '/messages', {
    token: tokenAdmin, body: { text: '归还手续请问怎么办理？' }
  });
  const zhouClaimMsgs = await api('GET', '/api/messages?itemId=' + encodeURIComponent(claimItemId), { token: zhouToken });
  const claimParent = (zhouClaimMsgs.body.data.messages || []).filter((m) => m.senderName === '管理员')[0];
  const counterpartReply = await api('POST', '/api/items/' + encodeURIComponent(claimItemId) + '/messages', {
    token: loginSu.body.data.token, body: { text: '已归还，谢谢', parentId: claimParent ? claimParent.id : 'M-none' }
  });
  check('已完成方参与者（claimedById）可回复该条目下的留言',
    suClaim.status === 200 && suReturn.status === 200 && adminMsgOnClaim.status === 200 &&
    !!claimParent && counterpartReply.status === 200 && counterpartReply.body.data.delivered === true,
    { suClaim: suClaim.status, suReturn: suReturn.status, reply: counterpartReply.body });

  /* ---- 后台趋势与时间筛选 ---- */
  const statsV8 = await api('GET', '/api/admin/stats', { token: tokenAdmin });
  const st = statsV8.body.data.stats;
  check('运营统计新增 ratings 聚合与近 7 天 daily 趋势（含今日评价数）',
    statsV8.status === 200 && st.ratings.total >= 2 && st.ratings.avgScore >= 1 && st.ratings.avgScore <= 5 &&
    Array.isArray(st.daily) && st.daily.length === 7 &&
    st.daily.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
      ['items', 'users', 'feedback', 'ratings'].every((k) => typeof d[k] === 'number' && d[k] >= 0)) &&
    st.daily[6].ratings >= 2,
    { ratings: st.ratings, today: st.daily[6] });

  const todayStr = new Date().toISOString().slice(0, 10);
  const fbToday = await api('GET', '/api/admin/feedback?from=' + todayStr + '&to=' + todayStr, { token: tokenAdmin });
  const fbOld = await api('GET', '/api/admin/feedback?from=2020-01-01&to=2020-01-02', { token: tokenAdmin });
  const fbBad = await api('GET', '/api/admin/feedback?from=2026/01/01', { token: tokenAdmin });
  const fbBadRange = await api('GET', '/api/admin/feedback?to=2026-02-31', { token: tokenAdmin });
  check('GET /api/admin/feedback 支持 from/to 日期筛选与非法日期 400 INVALID_DATE',
    fbToday.status === 200 && fbToday.body.data.feedback.length >= 1 &&
    fbOld.status === 200 && fbOld.body.data.feedback.length === 0 &&
    fbBad.status === 400 && fbBad.body.code === 'INVALID_DATE' &&
    fbBadRange.status === 400 && fbBadRange.body.code === 'INVALID_DATE',
    { today: fbToday.body.data.feedback.length, old: fbOld.body.data.feedback.length, bad: fbBad.body.code, badRange: fbBadRange.body.code });
  const logsToday = await api('GET', '/api/admin/logs?from=' + todayStr + '&to=' + todayStr + '&limit=200', { token: tokenAdmin });
  const logsOld = await api('GET', '/api/admin/logs?from=2020-01-01&to=2020-01-02', { token: tokenAdmin });
  const logsBad = await api('GET', '/api/admin/logs?from=not-a-date', { token: tokenAdmin });
  check('GET /api/admin/logs 支持 from/to 日期筛选与非法日期 400 INVALID_DATE',
    logsToday.status === 200 && logsToday.body.data.logs.length >= 1 &&
    logsToday.body.data.logs.some((l) => l.action === 'rating.create') &&
    logsOld.status === 200 && logsOld.body.data.logs.length === 0 &&
    logsBad.status === 400 && logsBad.body.code === 'INVALID_DATE',
    { today: logsToday.body.data.logs.length, old: logsOld.body.data.logs.length, bad: logsBad.body.code });

  // 清理本轮测试产生的上传文件与条目，避免污染 data/uploads 目录
  for (const name of createdUploads) {
    try { fs.unlinkSync(path.join(uploadsDir, name)); } catch (e) { /* ignore */ }
  }
  for (const iid of createdV8Items) {
    try { await api('DELETE', '/api/items/' + encodeURIComponent(iid), { token: tokenAdmin }); } catch (e) { /* ignore */ }
  }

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
