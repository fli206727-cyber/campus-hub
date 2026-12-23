'use strict';
/**
 * test/e2e.js — 真实浏览器端到端验证（需先启动后端：PORT=3001 npm start）
 * 覆盖：在线模式探测、管理员/超管/普通用户的登录跳转与后台权限差异、
 *       改名审批视图（待审核 / 拒绝弹窗 / 已拒绝筛选）、匿名条目后台可见真实发布者、
 *       在线发布、在线接单、权限拦截、离线回退。
 * 运行：node test/e2e.js
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const puppeteer = require('puppeteer-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:3001';
const SHOT_DIR = process.env.SHOT_DIR || path.join(__dirname, '..', '..', '..', 'lab_shots', 'online');
const FILE_URL = process.env.FILE_URL || 'file:///C:/Users/15proLi/WorkBuddy/2026-12-18-16-38-55/campus-hub/index.html';

fs.mkdirSync(SHOT_DIR, { recursive: true });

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(browser) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.__errors = errors;
  return { page, ctx };
}

async function go(page, url, settle) {
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => null);
  await sleep(settle || 1500);
}

async function login(page, username, password) {
  await page.goto(BASE + '/login.html', { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(700);
  await page.type('#form-login input[name="username"]', username);
  await page.type('#form-login input[name="password"]', password);
  await page.click('#form-login button[type="submit"]');
  await sleep(2600);
  // 等页面稳定（可能有一次同步刷新）
  await sleep(900);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: false });
  console.log('  [SHOT] ' + name);
}

/** 弹窗开合有过渡动画，确认按钮统一等动画稳定后点击，避免 hit-test 抖动 */
async function clickConfirm(page) {
  await page.waitForSelector('.modal-root [data-confirm]', { timeout: 5000 });
  await sleep(220);
  await page.evaluate(() => document.querySelector('.modal-root [data-confirm]').click());
}

/** 直接调用后端接口造数 / 清理（Node 20+ 内置 fetch） */
async function apiJson(pathname, opts) {
  const o = Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {});
  const res = await fetch(BASE + pathname, o);
  let body = null;
  try { body = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, body };
}

async function apiLogin(username, password) {
  const r = await apiJson('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  return r.body && r.body.data ? r.body.data.token : '';
}

function bearer(token) {
  return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };
}

/** v8 图片上传夹具：1×1 合法 PNG（压缩后为合法 JPEG dataURL） */
const UPLOAD_FIXTURE = path.join(os.tmpdir(), 'campus-e2e-upload.png');
fs.writeFileSync(UPLOAD_FIXTURE, Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAAMBAQBYw2mRAAAAABJRU5ErkJggg==',
  'base64'
));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });

  try {
    /* ------------------------------ 1. 在线首页 ------------------------------ */
    console.log('\n=== 1. 在线模式探测（首页） ===');
    const p1 = await newPage(browser);
    await go(p1.page, BASE + '/index.html', 2600);
    const online1 = await p1.page.evaluate(() => ({
      online: !!(window.CampusStore && window.CampusStore.isOnline()),
      chip: (document.getElementById('mode-chip') || {}).textContent || '',
      total: window.CampusStore ? window.CampusStore.stats().total : -1,
      hasData: document.body.innerText.indexOf('图书馆') !== -1 || document.body.innerText.indexOf('校园') !== -1
    }));
    check('首页检测到在线模式', online1.online === true, online1);
    check('页面出现在线模式指示', online1.chip.indexOf('在线模式') !== -1, online1.chip);
    check('在线数据不少于 45 条种子数据', online1.total >= 45, online1.total);
    check('首页内容渲染正常', online1.hasData === true);
    await shot(p1.page, 'online-home.png');

    /* ------------------------------ 2. 管理员 ------------------------------ */
    console.log('\n=== 2. 管理员（admin）后台 ===');
    const p2 = await newPage(browser);
    await login(p2.page, '管理员', 'admin123456');
    check('管理员登录后进入 admin.html', p2.page.url().indexOf('admin.html') !== -1, p2.page.url());
    await p2.page.waitForSelector('#admin-shell:not([hidden])', { timeout: 10000 });
    await sleep(900);
    const overview = await p2.page.evaluate(() => document.getElementById('admin-view').innerText);
    check('概览展示运营统计', overview.indexOf('注册用户') !== -1 && overview.indexOf('内容总数') !== -1);
    const v8OverviewUi = await p2.page.evaluate(() => ({
      cols: document.querySelectorAll('.admin-trend .trend-col').length,
      dates: Array.prototype.map.call(document.querySelectorAll('.admin-trend .trend-col'), function (c) { return c.getAttribute('data-date'); }),
      legend: (document.querySelector('.trend-legend') || {}).innerText || '',
      ratingCard: document.getElementById('admin-view').innerText.indexOf('信用评价') !== -1,
      ratingsNav: !!document.querySelector('#admin-nav button[data-view="ratings"]')
    }));
    const statsRes = await apiJson('/api/admin/stats', { headers: bearer(await apiLogin('管理员', 'admin123456')) });
    const daily = statsRes.body && statsRes.body.data && statsRes.body.data.stats ? statsRes.body.data.stats.daily : [];
    check('概览渲染近 7 日趋势图（列数与日期同 stats.daily，含内容/用户/反馈/评价图例）',
      daily.length === 7 && v8OverviewUi.cols === daily.length &&
      v8OverviewUi.dates.join(',') === daily.map(function (d) { return d.date; }).join(',') &&
      v8OverviewUi.legend.indexOf('新增内容') !== -1 && v8OverviewUi.legend.indexOf('新增用户') !== -1 &&
      v8OverviewUi.legend.indexOf('反馈') !== -1 && v8OverviewUi.legend.indexOf('评价') !== -1,
      { ui: v8OverviewUi, daily: daily.map(function (d) { return d.date; }) });
    check('概览新增「信用评价」统计卡片且侧栏提供「评价管理」入口',
      v8OverviewUi.ratingCard && v8OverviewUi.ratingsNav, v8OverviewUi);
    await shot(p2.page, 'admin-overview.png');

    /* —— 改名审批 + 后台可见匿名发布者：前置数据（通过接口造数，避免依赖历史状态） —— */
    const adminToken = await apiLogin('管理员', 'admin123456');
    const linToken = await apiLogin('林知夏', '52242101001');
    // 清理历史 E2E 残留条目与遗留待审核改名申请，保证重复运行结果稳定
    const priorItems = await apiJson('/api/admin/items?limit=100&q=' + encodeURIComponent('E2E'), { headers: bearer(adminToken) });
    let cleanedItems = 0;
    for (const it of ((priorItems.body && priorItems.body.data && priorItems.body.data.items) || [])) {
      const title = String(it.title || '');
      if (title.indexOf('E2E 测试') === 0 || title.indexOf('E2E 匿名测试') === 0) {
        const del = await apiJson('/api/admin/items/' + encodeURIComponent(it.id), { method: 'DELETE', headers: bearer(adminToken) });
        if (del.body && del.body.ok) cleanedItems += 1;
      }
    }
    const priorRenames = await apiJson('/api/admin/renames?status=pending', { headers: bearer(adminToken) });
    for (const r of ((priorRenames.body && priorRenames.body.data && priorRenames.body.data.renames) || [])) {
      if (r.oldName === '林知夏' && r.newName === '林知夏E2E') {
        await apiJson('/api/admin/renames/' + encodeURIComponent(r.id), { method: 'PATCH', headers: bearer(adminToken), body: JSON.stringify({ action: 'reject', note: 'E2E 前置清理' }) });
      }
    }
    const renameSubmit = await apiJson('/api/users/me', {
      method: 'PATCH', headers: bearer(linToken),
      body: JSON.stringify({ username: '林知夏E2E', reason: 'E2E 自动化测试：申请改名' })
    });
    check('用户提交改名申请成功（进入待审核，不改动当前姓名）', !!(renameSubmit.body && renameSubmit.body.ok), renameSubmit);
    const anonCreate = await apiJson('/api/items', {
      method: 'POST', headers: bearer(linToken),
      body: JSON.stringify({
        type: 'lost', category: '生活用品', title: 'E2E 匿名测试 · 捡到一张校园卡',
        desc: 'E2E 自动化测试用匿名条目：管理员后台应能看到真实发布者与学号。',
        place: '一教大厅', reward: 0, anonymous: true
      })
    });
    check('用户发布匿名条目成功（列表对前台匿名，对后台可见真实发布者）', !!(anonCreate.body && anonCreate.body.ok), anonCreate);

    // 重新加载概览：待审核改名统计卡片 + 最近内容匿名发布者
    await p2.page.click('#admin-nav button[data-view="overview"]');
    await p2.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('待审核改名') !== -1, { timeout: 8000 });
    await sleep(600);
    const overview2 = await p2.page.evaluate(() => ({
      text: document.getElementById('admin-view').innerText,
      anonBadge: Array.prototype.some.call(document.querySelectorAll('#admin-view .badge'), function (b) { return b.textContent === '匿名发布'; })
    }));
    check('概览新增「待审核改名」统计卡片并可跳转处理',
      overview2.text.indexOf('待审核改名') !== -1 && overview2.text.indexOf('点击左侧「改名审批」处理') !== -1, overview2.text.slice(0, 200));
    check('概览「最近更新的内容」匿名条目显示「匿名发布」与真实发布者',
      overview2.anonBadge && overview2.text.indexOf('实际：林知夏') !== -1, overview2.anonBadge);
    await shot(p2.page, 'admin-overview-renames.png');

    // 侧栏新增「改名审批」入口
    const navInfo = await p2.page.evaluate(() => {
      const b = document.querySelector('#admin-nav button[data-view="renames"]');
      const views = Array.prototype.map.call(document.querySelectorAll('#admin-nav button[data-view]'), function (x) { return x.getAttribute('data-view'); });
      return { exists: !!b, text: b ? b.textContent.trim() : '', views: views };
    });
    check('侧栏在「用户管理」后新增「改名审批」入口',
      navInfo.exists && navInfo.text.indexOf('改名审批') === 0 && navInfo.views.indexOf('renames') === navInfo.views.indexOf('users') + 1, navInfo);

    // 侧栏「改名审批」待审核数量徽标：与 /api/admin/renames 的 pending 一致
    const renamesPendingBeforeRes = await apiJson('/api/admin/renames', { headers: bearer(adminToken) });
    const pendingBefore = renamesPendingBeforeRes.body && renamesPendingBeforeRes.body.data ? renamesPendingBeforeRes.body.data.pending : -1;
    const badgeBefore = await p2.page.evaluate(() => {
      const b = document.querySelector('#admin-nav button[data-view="renames"] .nav-badge');
      return b ? b.textContent.trim() : '';
    });
    check('侧栏「改名审批」显示待审核数量徽标（与接口 pending 一致）',
      pendingBefore >= 1 && badgeBefore === String(pendingBefore), { pendingBefore, badgeBefore });

    await p2.page.click('#admin-nav button[data-view="renames"]');
    await p2.page.waitForFunction(() => {
      const rows = document.querySelectorAll('.admin-table tbody tr');
      return rows.length >= 1 && document.getElementById('admin-view').innerText.indexOf('林知夏E2E') !== -1;
    }, { timeout: 8000 });
    await sleep(500);
    const renameView = await p2.page.evaluate(() => ({
      title: document.getElementById('admin-view-title').textContent,
      eyebrow: document.getElementById('admin-view-eyebrow').textContent,
      text: document.getElementById('admin-view').innerText,
      rows: Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) { return tr.innerText; }),
      tabs: Array.prototype.map.call(document.querySelectorAll('[data-act="rename-status"]'), function (b) {
        return { status: b.getAttribute('data-status'), label: b.textContent.trim(), active: b.classList.contains('abtn--primary') };
      }),
      approve: document.querySelectorAll('[data-act="rename-approve"]').length,
      reject: document.querySelectorAll('[data-act="rename-reject"]').length
    }));
    check('改名审批视图：标题 / 眉标 / 说明与空态列数正确',
      renameView.title === '改名审批' && renameView.eyebrow === 'RENAME REQUESTS' &&
      renameView.text.indexOf('用户提交改名申请后需管理员审核通过') !== -1 &&
      renameView.text.indexOf('通过前会再次校验注册名单 / 用户重名') !== -1, renameView.text.slice(0, 160));
    check('改名审批：状态切换含「待审核（n）」「已通过」「已拒绝」「全部」，默认选中待审核',
      renameView.tabs.length === 4 &&
      /^待审核（\d+）$/.test(renameView.tabs[0].label) && renameView.tabs[0].status === 'pending' && renameView.tabs[0].active === true &&
      renameView.tabs[1].label === '已通过' && renameView.tabs[1].status === 'approved' && renameView.tabs[1].active === false &&
      renameView.tabs[2].label === '已拒绝' && renameView.tabs[2].status === 'rejected' &&
      renameView.tabs[3].label === '全部' && renameView.tabs[3].status === '',
      renameView.tabs);
    check('改名审批：待审核行展示申请人（学号 / 身份）、改名前后、理由、状态与通过 / 拒绝按钮',
      renameView.rows.length >= 1 &&
      renameView.rows[0].indexOf('林知夏') !== -1 && renameView.rows[0].indexOf('52242101001') !== -1 && renameView.rows[0].indexOf('学生') !== -1 &&
      renameView.rows[0].indexOf('林知夏 → 林知夏E2E') !== -1 && renameView.rows[0].indexOf('E2E 自动化测试：申请改名') !== -1 &&
      renameView.rows[0].indexOf('待审核') !== -1 && renameView.approve >= 1 && renameView.reject >= 1,
      { row: renameView.rows[0], approve: renameView.approve, reject: renameView.reject });
    await shot(p2.page, 'admin-renames.png');

    // 拒绝流程：弹窗填写原因 → 提交 → toast + 列表刷新
    await p2.page.click('[data-act="rename-reject"]');
    await p2.page.waitForSelector('#admin-modal:not([hidden]) #admin-modal-body textarea[name="note"]', { timeout: 5000 });
    const rejectModal = await p2.page.evaluate(() => ({
      title: document.getElementById('admin-modal-title').textContent,
      body: document.getElementById('admin-modal-body').innerText,
      hasTextarea: !!document.querySelector('#admin-modal-body textarea[name="note"]'),
      maxlength: (document.querySelector('#admin-modal-body textarea[name="note"]') || {}).maxLength
    }));
    check('拒绝改名弹窗：展示改名信息与拒绝原因输入框（最多 200 字）',
      rejectModal.title === '拒绝改名申请' && rejectModal.hasTextarea && rejectModal.maxlength === 200 &&
      rejectModal.body.indexOf('林知夏') !== -1 && rejectModal.body.indexOf('林知夏E2E') !== -1, rejectModal);
    await p2.page.evaluate(() => {
      const ta = document.querySelector('#admin-modal-body textarea[name="note"]');
      ta.value = 'E2E 自动化测试：新姓名暂不符合要求，请更换后重新提交';
    });
    await p2.page.click('#admin-modal-ok');
    await p2.page.waitForFunction(() => document.getElementById('admin-modal').hidden === true, { timeout: 8000 });
    await sleep(900);
    const afterReject = await p2.page.evaluate(() => ({
      toast: document.getElementById('admin-toast').textContent,
      text: document.getElementById('admin-view').innerText,
      rows: Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) { return tr.innerText; }),
      pendingTab: (document.querySelector('[data-act="rename-status"][data-status="pending"]') || {}).textContent || '',
      badge: (function () {
        const b = document.querySelector('#admin-nav button[data-view="renames"] .nav-badge');
        return b ? b.textContent.trim() : '';
      })()
    }));
    check('拒绝改名后提示「已拒绝该改名申请」并刷新待审核列表',
      afterReject.toast.indexOf('已拒绝该改名申请') !== -1 &&
      afterReject.text.indexOf('林知夏E2E') === -1 && /^待审核（\d+）$/.test(afterReject.pendingTab.trim()),
      { toast: afterReject.toast, pendingTab: afterReject.pendingTab.trim(), rows: afterReject.rows.length });
    const renamesPendingAfterRes = await apiJson('/api/admin/renames', { headers: bearer(adminToken) });
    const pendingAfter = renamesPendingAfterRes.body && renamesPendingAfterRes.body.data ? renamesPendingAfterRes.body.data.pending : -1;
    check('拒绝改名后侧栏「改名审批」徽标数量同步更新',
      pendingAfter === pendingBefore - 1 && afterReject.badge === (pendingAfter > 0 ? String(pendingAfter) : ''),
      { pendingBefore, pendingAfter, badge: afterReject.badge });

    // 已拒绝筛选：审核人 / 备注 / 状态 / 操作列为 —
    await p2.page.click('[data-act="rename-status"][data-status="rejected"]');
    await p2.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('林知夏E2E') !== -1, { timeout: 8000 });
    await sleep(500);
    const rejectedView = await p2.page.evaluate(() => ({
      rows: Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) { return tr.innerText; }),
      actCells: Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) {
        const tds = tr.querySelectorAll('td');
        return tds.length ? tds[tds.length - 1].innerText.trim() : '';
      }),
      activeTab: (function () {
        const act = document.querySelector('[data-act="rename-status"].abtn--primary');
        return act ? act.getAttribute('data-status') : '';
      })()
    }));
    check('已拒绝筛选：展示状态「已拒绝」、审核人、审核备注，操作列为 —',
      rejectedView.rows.length >= 1 && rejectedView.activeTab === 'rejected' &&
      rejectedView.rows[0].indexOf('林知夏 → 林知夏E2E') !== -1 && rejectedView.rows[0].indexOf('已拒绝') !== -1 &&
      rejectedView.rows[0].indexOf('管理员') !== -1 && rejectedView.rows[0].indexOf('E2E 自动化测试：新姓名暂不符合要求') !== -1 &&
      rejectedView.actCells[0] === '—',
      { row: rejectedView.rows[0], act: rejectedView.actCells[0], tab: rejectedView.activeTab });
    await shot(p2.page, 'admin-renames-rejected.png');

    await p2.page.click('#admin-nav button[data-view="users"]');
    await p2.page.waitForSelector('.admin-table tbody tr', { timeout: 8000 });
    await sleep(500);
    const adminUsers = await p2.page.evaluate(() => ({
      roleSelects: document.querySelectorAll('[data-role-select]').length,
      delBtns: document.querySelectorAll('[data-act="delete-user"]').length,
      banBtns: document.querySelectorAll('[data-act="ban"]').length,
      rows: document.querySelectorAll('.admin-table tbody tr').length,
      identityFilter: !!document.querySelector('#user-filter select[name="identity"]'),
      identityOptions: Array.prototype.map.call(document.querySelectorAll('#user-filter select[name="identity"] option'), function (o) { return o.textContent; }).join(',')
    }));
    check('管理员：可查看用户列表', adminUsers.rows >= 3, adminUsers.rows);
    check('管理员：看不到角色任命下拉（仅超管）', adminUsers.roleSelects === 0, adminUsers.roleSelects);
    check('管理员：看不到删除用户按钮（仅超管）', adminUsers.delBtns === 0, adminUsers.delBtns);
    check('管理员：可封禁普通用户（按钮存在）', adminUsers.banBtns >= 1, adminUsers.banBtns);
    check('用户管理：提供身份筛选（学生 / 校园员工 / 教职工·职能部门）',
      adminUsers.identityFilter && adminUsers.identityOptions.indexOf('学生') !== -1 &&
      adminUsers.identityOptions.indexOf('校园员工') !== -1 && adminUsers.identityOptions.indexOf('教职工 / 职能部门') !== -1,
      adminUsers.identityOptions);
    await shot(p2.page, 'admin-users-admin.png');

    await p2.page.click('#admin-nav button[data-view="roles"]');
    await p2.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('权限矩阵') !== -1, { timeout: 8000 });
    await sleep(300);
    await shot(p2.page, 'admin-roles.png');

    await p2.page.click('#admin-nav button[data-view="roster"]');
    await p2.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('名单总数') !== -1, { timeout: 8000 });
    await sleep(400);
    const rosterView = await p2.page.evaluate(() => ({
      hasStats: document.getElementById('admin-view').innerText.indexOf('已注册') !== -1,
      addBtn: document.querySelectorAll('[data-act="roster-add"]').length,
      rows: document.querySelectorAll('.admin-table tbody tr').length
    }));
    check('管理员：可打开注册名单视图（统计 + 新增按钮 + 名单行）', rosterView.hasStats && rosterView.addBtn === 1 && rosterView.rows >= 10, rosterView);
    await shot(p2.page, 'admin-roster.png');

    await p2.page.click('[data-act="roster-add"]');
    await sleep(250);
    const rosterModal = await p2.page.evaluate(() => {
      const sel = document.querySelector('#admin-modal-body select[name="role"]');
      return {
        kind: !!document.querySelector('#admin-modal-body select[name="kind"]'),
        roleOptions: sel ? Array.prototype.map.call(sel.options, function (o) { return o.textContent; }).join(',') : '',
        roleDisabled: !!(sel && sel.disabled),
        note: document.getElementById('admin-modal-body').textContent
      };
    });
    check('注册名单弹窗（普通管理员）：非超管只能新增普通用户角色、下拉禁用并提示',
      rosterModal.kind && rosterModal.roleOptions.indexOf('普通用户') !== -1 && rosterModal.roleOptions.indexOf('管理员') === -1 &&
      rosterModal.roleDisabled === true && rosterModal.note.indexOf('只有超级管理员') !== -1,
      rosterModal);
    await p2.page.click('#admin-modal-cancel');
    await sleep(200);

    /* ------------------------------ 3. 超级管理员 ------------------------------ */
    console.log('\n=== 3. 超级管理员（李婕）后台 ===');
    const p3 = await newPage(browser);
    await login(p3.page, '李婕', '20260000001');
    check('超管登录后进入 admin.html', p3.page.url().indexOf('admin.html') !== -1, p3.page.url());
    await p3.page.waitForSelector('#admin-shell:not([hidden])', { timeout: 10000 });
    await sleep(600);

    // v8 信用评价前置：创建一条李婕发布、林知夏购买的闲置并双向评价（每轮唯一标题，可重复运行）
    const superToken = await apiLogin('李婕', '20260000001');
    const v8Stamp = Date.now();
    const v8ItemRes = await apiJson('/api/items', {
      method: 'POST', headers: bearer(superToken),
      body: JSON.stringify({
        type: 'idle', category: '教材书籍', title: 'E2E 评价测试 · ' + v8Stamp,
        desc: 'E2E 自动化测试：用于验证信用评价与「我的信用」卡片。',
        place: '图书馆', price: 10, deduct: 0.3
      })
    });
    const v8ItemId = v8ItemRes.body && v8ItemRes.body.data && v8ItemRes.body.data.item ? v8ItemRes.body.data.item.id : '';
    const v8BuyRes = v8ItemId ? await apiJson('/api/items/' + encodeURIComponent(v8ItemId) + '/actions', {
      method: 'POST', headers: bearer(linToken), body: JSON.stringify({ action: 'buy', usePoints: 30 })
    }) : null;
    // 卖家（李婕）先评买家（林知夏）：让林知夏「我的信用」有真实收到的评价
    const v8RateToLin = v8ItemId ? await apiJson('/api/items/' + encodeURIComponent(v8ItemId) + '/rating', {
      method: 'POST', headers: bearer(superToken), body: JSON.stringify({ score: 4, comment: 'E2E 对方评价测试' })
    }) : null;
    check('v8 评价前置：终态条目创建、交易完成并生成真实评价',
      !!v8ItemId && !!(v8BuyRes && v8BuyRes.body && v8BuyRes.body.ok) &&
      !!(v8RateToLin && v8RateToLin.body && v8RateToLin.body.ok),
      { v8ItemId, buy: v8BuyRes, rate: v8RateToLin });

    await p3.page.click('#admin-nav button[data-view="users"]');
    await p3.page.waitForSelector('.admin-table tbody tr', { timeout: 8000 });
    await sleep(500);
    const superUsers = await p3.page.evaluate(() => ({
      roleSelects: document.querySelectorAll('[data-role-select]').length,
      delBtns: document.querySelectorAll('[data-act="delete-user"]').length,
      rows: document.querySelectorAll('.admin-table tbody tr').length
    }));
    check('超管：出现角色任命下拉', superUsers.roleSelects >= 1, superUsers.roleSelects);
    check('超管：出现删除用户按钮', superUsers.delBtns >= 1, superUsers.delBtns);
    check('超管：自己的角色不可改（无下拉）', superUsers.roleSelects === superUsers.rows - 1, superUsers);
    await shot(p3.page, 'admin-users-super.png');

    await p3.page.click('#admin-nav button[data-view="items"]');
    await p3.page.waitForSelector('.admin-table tbody tr', { timeout: 8000 });
    await sleep(600);
    const itemRows = await p3.page.evaluate(() => document.querySelectorAll('.admin-table tbody tr').length);
    check('内容审核列表有数据', itemRows >= 10, itemRows);
    const anonRow = await p3.page.evaluate(() => {
      const rows = Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) { return tr.innerText; });
      const idx = rows.findIndex(function (r) { return r.indexOf('E2E 匿名测试') !== -1; });
      const note = document.querySelector('#admin-view .panel-note');
      return {
        idx: idx,
        row: idx >= 0 ? rows[idx] : '',
        head: (document.querySelector('.admin-table thead') || {}).innerText || '',
        note: note ? note.innerText : ''
      };
    });
    check('内容审核：匿名条目对管理员展示「匿名发布」+ 真实发布者与学号 / 身份',
      anonRow.idx >= 0 && anonRow.row.indexOf('匿名发布') !== -1 && anonRow.row.indexOf('实际：林知夏') !== -1 &&
      anonRow.row.indexOf('52242101001') !== -1 && anonRow.row.indexOf('学生') !== -1, anonRow);
    check('内容审核：表头与说明提示匿名内容仅后台可见真实发布者',
      anonRow.head.indexOf('发布者（含真实身份）') !== -1 && anonRow.note.indexOf('仅管理后台可见真实发布者') !== -1,
      { head: anonRow.head, note: anonRow.note });
    await shot(p3.page, 'admin-items.png');

    // 内容审核：只看匿名发布筛选
    const anonFilterUi = await p3.page.evaluate(() => {
      const cb = document.querySelector('#item-filter input[name="anonymous"]');
      const rows = Array.prototype.slice.call(document.querySelectorAll('.admin-table tbody tr'));
      const hit = rows.filter(function (tr) { return tr.innerText.indexOf('匿名发布') === -1; })[0];
      return {
        exists: !!cb,
        type: cb ? cb.type : '',
        label: cb && cb.closest('label') ? cb.closest('label').innerText.trim() : '',
        nonAnonId: hit ? (((hit.querySelector('.cell-id') || {}).textContent) || '').trim() : ''
      };
    });
    check('内容审核：筛选栏提供「只看匿名发布」勾选项',
      anonFilterUi.exists && anonFilterUi.type === 'checkbox' && anonFilterUi.label.indexOf('只看匿名发布') !== -1, anonFilterUi);
    await p3.page.click('#item-filter input[name="anonymous"]');
    await p3.page.click('#item-filter button[type="submit"]');
    await p3.page.waitForFunction(() => {
      const rows = Array.prototype.slice.call(document.querySelectorAll('.admin-table tbody tr'));
      return rows.length >= 1 && rows.every(function (tr) { return tr.innerText.indexOf('匿名发布') !== -1; }) &&
        document.getElementById('admin-view').innerText.indexOf('E2E 匿名测试') !== -1;
    }, { timeout: 8000 }).catch(() => null);
    await sleep(500);
    const anonOnly = await p3.page.evaluate(() => {
      const rows = Array.prototype.slice.call(document.querySelectorAll('.admin-table tbody tr'));
      return {
        count: rows.length,
        rows: rows.map(function (tr) { return tr.innerText; }),
        ids: rows.map(function (tr) { return (((tr.querySelector('.cell-id') || {}).textContent) || '').trim(); }),
        checked: !!(document.querySelector('#item-filter input[name="anonymous"]') || {}).checked
      };
    });
    check('内容审核：勾选「只看匿名发布」后仅展示匿名条目（含 E2E 匿名测试，不含非匿名条目）',
      anonOnly.checked === true && anonOnly.count >= 1 &&
      anonOnly.rows.every(function (r) { return r.indexOf('匿名发布') !== -1; }) &&
      anonOnly.rows.some(function (r) { return r.indexOf('E2E 匿名测试') !== -1; }) &&
      (!anonFilterUi.nonAnonId || anonOnly.ids.indexOf(anonFilterUi.nonAnonId) === -1),
      { count: anonOnly.count, nonAnonId: anonFilterUi.nonAnonId, rows: anonOnly.rows.map(function (r) { return r.slice(0, 60); }) });
    await shot(p3.page, 'admin-items-anonymous.png');

    // 概览：信用评价统计卡片与近 7 日趋势图同步真实数据
    await p3.page.click('#admin-nav button[data-view="overview"]');
    await sleep(900);
    const v8SuperOverview = await p3.page.evaluate(() => {
      const cards = Array.prototype.map.call(document.querySelectorAll('#admin-view .stat-card'), function (c) {
        return { label: (c.querySelector('span') || {}).textContent || '', value: (c.querySelector('b') || {}).textContent || '' };
      });
      return {
        ratingCard: cards.filter(function (c) { return c.label === '信用评价'; })[0] || null,
        cols: document.querySelectorAll('.admin-trend .trend-col').length
      };
    });
    const v8StatsApi = await apiJson('/api/admin/stats', { headers: bearer(superToken) });
    const v8Stats = v8StatsApi.body && v8StatsApi.body.data ? v8StatsApi.body.data.stats : {};
    check('概览「信用评价」卡片与近 7 日趋势图同步 stats.ratings / stats.daily',
      !!v8Stats.ratings && v8Stats.ratings.total >= 1 &&
      !!v8SuperOverview.ratingCard && v8SuperOverview.ratingCard.value === String(v8Stats.ratings.total) &&
      v8SuperOverview.cols === (v8Stats.daily || []).length,
      { ui: v8SuperOverview, ratings: v8Stats.ratings, dailyLen: (v8Stats.daily || []).length });

    // 评价管理视图：展示真实双方姓名与评语
    await p3.page.click('#admin-nav button[data-view="ratings"]');
    await p3.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('E2E 对方评价测试') !== -1, { timeout: 8000 });
    await sleep(350);
    const ratingsView = await p3.page.evaluate(() => ({
      title: document.getElementById('admin-view-title').textContent,
      text: document.getElementById('admin-view').innerText,
      rows: Array.prototype.map.call(document.querySelectorAll('.admin-table tbody tr'), function (tr) { return tr.innerText; })
    }));
    const adminRatingsRes = await apiJson('/api/admin/ratings', { headers: bearer(superToken) });
    check('后台「评价管理」视图展示真实双方姓名、评分与评语（与 /api/admin/ratings 一致）',
      ratingsView.title === '评价管理' &&
      ratingsView.rows.some(function (r) { return r.indexOf('E2E 对方评价测试') !== -1 && r.indexOf('李婕') !== -1 && r.indexOf('林知夏') !== -1 && r.indexOf('4.0 星') !== -1; }) &&
      ratingsView.text.indexOf('共 ' + ((adminRatingsRes.body && adminRatingsRes.body.data && adminRatingsRes.body.data.total) || 0) + ' 条') !== -1,
      { title: ratingsView.title, rows: ratingsView.rows.slice(0, 3), total: adminRatingsRes.body && adminRatingsRes.body.data && adminRatingsRes.body.data.total });
    await shot(p3.page, 'admin-ratings.png');

    // 反馈管理：起止日期筛选（from / to）
    const today = (v8Stats.daily && v8Stats.daily.length) ? v8Stats.daily[v8Stats.daily.length - 1].date : new Date().toISOString().slice(0, 10);
    await p3.page.click('#admin-nav button[data-view="feedback"]');
    await p3.page.waitForSelector('.fb-card', { timeout: 8000 });
    await sleep(400);
    const fbCount = await p3.page.evaluate(() => document.querySelectorAll('.fb-card').length);
    check('反馈列表有种子反馈', fbCount >= 2, fbCount);
    const fbDateUi = await p3.page.evaluate(() => ({
      from: !!document.querySelector('#feedback-filter input[name="from"]'),
      to: !!document.querySelector('#feedback-filter input[name="to"]')
    }));
    check('反馈管理工具栏提供起始日期 / 结束日期筛选', fbDateUi.from && fbDateUi.to, fbDateUi);
    await p3.page.evaluate((d) => {
      const f = document.getElementById('feedback-filter');
      f.querySelector('[name="from"]').value = d;
      f.querySelector('[name="to"]').value = d;
    }, today);
    await p3.page.click('#feedback-filter button[type="submit"]');
    await sleep(700);
    const fbFiltered = await p3.page.evaluate(() => document.querySelectorAll('.fb-card').length);
    const fbApi = await apiJson('/api/admin/feedback?from=' + today + '&to=' + today, { headers: bearer(superToken) });
    const fbApiCount = fbApi.body && fbApi.body.data && fbApi.body.data.feedback ? fbApi.body.data.feedback.length : -1;
    check('反馈按 from/to 筛选后与接口结果一致', fbFiltered === fbApiCount && fbApiCount >= 2,
      { ui: fbFiltered, api: fbApiCount, today });
    await p3.page.evaluate(() => {
      const f = document.getElementById('feedback-filter');
      f.querySelector('[name="from"]').value = '2099-01-01';
      f.querySelector('[name="to"]').value = '2099-01-01';
    });
    await p3.page.click('#feedback-filter button[type="submit"]');
    await sleep(700);
    const fbEmpty = await p3.page.evaluate(() => ({
      cards: document.querySelectorAll('.fb-card').length,
      text: document.getElementById('admin-view').innerText
    }));
    check('反馈日期筛选无结果时展示空态', fbEmpty.cards === 0 && fbEmpty.text.indexOf('这里还没有反馈') !== -1, fbEmpty);
    await p3.page.click('#feedback-filter [data-act="reset-feedback"]');
    await sleep(600);
    await shot(p3.page, 'admin-feedback.png');

    const auditOk = await p3.page.evaluate(async () => {
      const r = await window.CampusAPI.patch('/api/admin/items/I08', { status: '已下架' });
      return !!(r && r.ok);
    });
    check('超管调用内容状态接口成功（写审计）', auditOk === true);
    await p3.page.click('#admin-nav button[data-view="logs"]');
    await p3.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('修改内容状态') !== -1, { timeout: 8000 });
    await sleep(300);
    const logsText = await p3.page.evaluate(() => document.getElementById('admin-view').innerText);
    check('操作日志把改名审批动作译为中文（拒绝改名申请）', logsText.indexOf('拒绝改名申请') !== -1, logsText.slice(0, 120));
    const logsDateUi = await p3.page.evaluate(() => ({
      from: !!document.querySelector('#logs-filter input[name="from"]'),
      to: !!document.querySelector('#logs-filter input[name="to"]')
    }));
    check('操作日志工具栏提供起始日期 / 结束日期筛选', logsDateUi.from && logsDateUi.to, logsDateUi);
    await p3.page.evaluate(() => {
      const f = document.getElementById('logs-filter');
      f.querySelector('[name="from"]').value = '2099-01-01';
      f.querySelector('[name="to"]').value = '2099-01-01';
    });
    await p3.page.click('#logs-filter button[type="submit"]');
    await sleep(700);
    const logsEmpty = await p3.page.evaluate(() => ({
      rows: document.querySelectorAll('.admin-table tbody tr').length,
      text: document.getElementById('admin-view').innerText
    }));
    check('操作日志按 from/to 筛选无结果时展示空态',
      (logsEmpty.rows === 0 || (logsEmpty.rows === 1 && logsEmpty.text.indexOf('暂无操作记录') !== -1)) &&
      logsEmpty.text.indexOf('暂无操作记录') !== -1, logsEmpty);
    await p3.page.click('#logs-filter [data-act="reset-logs"]');
    await sleep(600);
    await shot(p3.page, 'admin-logs.png');

    // 超管：注册名单弹窗可选管理员角色；名单页提供批量导入 / 导出 CSV
    await p3.page.click('#admin-nav button[data-view="roster"]');
    await p3.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('名单总数') !== -1, { timeout: 8000 });
    await sleep(300);
    const superRoster = await p3.page.evaluate(() => ({
      importBtn: document.querySelectorAll('[data-act="roster-import"]').length,
      exportBtn: document.querySelectorAll('[data-act="roster-export"]').length
    }));
    await p3.page.click('[data-act="roster-add"]');
    await sleep(250);
    const superRosterModal = await p3.page.evaluate(() => {
      const sel = document.querySelector('#admin-modal-body select[name="role"]');
      return {
        roleOptions: sel ? Array.prototype.map.call(sel.options, function (o) { return o.textContent; }).join(',') : '',
        roleDisabled: !!(sel && sel.disabled)
      };
    });
    check('超管注册名单弹窗可选管理员；名单页提供批量导入 / 导出 CSV',
      superRoster.importBtn === 1 && superRoster.exportBtn === 1 &&
      superRosterModal.roleOptions.indexOf('普通用户') !== -1 && superRosterModal.roleOptions.indexOf('管理员') !== -1 &&
      superRosterModal.roleDisabled === false,
      { superRoster, superRosterModal });
    await p3.page.click('#admin-modal-cancel');
    await sleep(200);

    // 个人中心：超管应看到角色徽标与后台入口
    await go(p3.page, BASE + '/profile.html', 2400);
    const superProfile = await p3.page.evaluate(() => ({
      role: (document.getElementById('profile-role') || {}).textContent || '',
      roleHidden: !!(document.getElementById('profile-role') || {}).hidden,
      adminHidden: !!(document.getElementById('admin-entry') || {}).hidden
    }));
    check('超管个人中心显示角色徽标', superProfile.role === '超级管理员' && superProfile.roleHidden === false, superProfile);
    check('超管个人中心显示「进入管理后台」入口', superProfile.adminHidden === false, superProfile);
    await shot(p3.page, 'online-profile-super.png');

    /* ------------------------------ 4. 普通用户 ------------------------------ */
    console.log('\n=== 4. 普通用户（林知夏）权限与在线操作 ===');
    const p4 = await newPage(browser);
    await login(p4.page, '林知夏', '52242101001');
    check('普通用户登录后回到前台', p4.page.url().indexOf('index.html') !== -1 || p4.page.url().indexOf('login.html') === -1, p4.page.url());

    await go(p4.page, BASE + '/admin.html', 2200);
    await p4.page.waitForSelector('#admin-gate:not([hidden])', { timeout: 8000 });
    const gateTitle = await p4.page.evaluate(() => document.getElementById('gate-title').textContent);
    check('普通用户访问后台被拦在权限页', gateTitle.indexOf('没有管理权限') !== -1, gateTitle);
    await shot(p4.page, 'admin-gate.png');

    await go(p4.page, BASE + '/profile.html', 2400);
    const userProfile = await p4.page.evaluate(() => ({
      role: (document.getElementById('profile-role') || {}).textContent || '',
      adminHidden: !!(document.getElementById('admin-entry') || {}).hidden,
      tabs: Array.prototype.map.call(document.querySelectorAll('[data-profile-tab]'), function (b) { return b.textContent; }).join(',')
    }));
    check('普通用户个人中心显示角色徽标', userProfile.role === '普通用户', userProfile.role);
    check('普通用户个人中心不显示后台入口', userProfile.adminHidden === true, userProfile);
    check('个人中心提供「消息通知」「账号安全」分区',
      userProfile.tabs.indexOf('消息通知') !== -1 && userProfile.tabs.indexOf('账号安全') !== -1, userProfile.tabs);

    // 个人中心 · 账号安全：改名申请表单与历史记录
    await p4.page.click('[data-profile-tab="security"]');
    await sleep(450);
    const securityView = await p4.page.evaluate(() => {
      const list = document.getElementById('profile-list');
      const c = list ? list.querySelector('#form-rename input[name="newName"]') : null;
      const btn = list ? list.querySelector('#form-rename button[type="submit"]') : null;
      return {
        hasForm: !!list.querySelector('#form-rename') && !!c,
        hasPassword: !!list.querySelector('#form-password'),
        btnText: btn ? btn.textContent.trim() : '',
        text: list ? list.innerText : ''
      };
    });
    check('账号安全提供「申请修改姓名」表单（说明需管理员审核，保留修改密码）',
      securityView.hasForm && securityView.hasPassword && securityView.text.indexOf('管理员审核') !== -1, securityView.text.slice(0, 120));
    check('「我的改名申请」展示申请记录与审核结果（林知夏 → 林知夏E2E 已拒绝）',
      securityView.text.indexOf('我的改名申请') !== -1 && securityView.text.indexOf('林知夏E2E') !== -1 && securityView.text.indexOf('已拒绝') !== -1,
      securityView.text.slice(0, 240));
    await shot(p4.page, 'online-profile-security.png');

    // 个人中心 · 我的信用：展示 credit 聚合与收到的评价列表
    await p4.page.click('[data-profile-tab="credit"]');
    await p4.page.waitForFunction(() => document.getElementById('profile-list').innerText.indexOf('MY CREDIT / 我的信用') !== -1, { timeout: 8000 });
    await sleep(400);
    const linMe = await apiJson('/api/auth/me', { headers: bearer(linToken) });
    const linId = linMe.body && linMe.body.data && linMe.body.data.user ? linMe.body.data.user.id : '';
    const linRatings = await apiJson('/api/ratings?userId=' + encodeURIComponent(linId), { headers: bearer(linToken) });
    const linCredit = linRatings.body && linRatings.body.data ? linRatings.body.data.credit : null;
    const creditView = await p4.page.evaluate(() => ({
      text: document.getElementById('profile-list').innerText,
      cards: document.querySelectorAll('#profile-list .rating-card').length
    }));
    check('个人中心「我的信用」卡片展示 avgScore / count / level 与收到的评价列表',
      !!linCredit && linCredit.count >= 1 &&
      creditView.text.indexOf('MY CREDIT / 我的信用') !== -1 &&
      creditView.text.indexOf(Number(linCredit.avgScore).toFixed(1)) !== -1 &&
      creditView.text.indexOf(linCredit.level) !== -1 &&
      creditView.text.indexOf('共 ' + linCredit.count + ' 条评价') !== -1 &&
      creditView.cards >= 1 && creditView.text.indexOf('E2E 对方评价测试') !== -1,
      { credit: linCredit, cards: creditView.cards, text: creditView.text.slice(0, 260) });
    await shot(p4.page, 'online-profile-credit.png');

    // 前台详情页：游客视角下匿名发布者只显示「匿名同学」
    const guestAnonList = await apiJson('/api/items?q=' + encodeURIComponent('E2E 匿名测试'));
    const guestAnonItem = guestAnonList.body && guestAnonList.body.data && guestAnonList.body.data.items
      ? guestAnonList.body.data.items[0] : null;
    if (guestAnonItem) {
      await go(p1.page, BASE + '/detail.html?type=' + guestAnonItem.type + '&id=' + encodeURIComponent(guestAnonItem.id), 2200);
      const guestAnonView = await p1.page.evaluate(() => {
        const text = document.body.innerText;
        return { masked: text.indexOf('匿名同学') !== -1, leaked: text.indexOf('林知夏') !== -1, text: text.slice(0, 400) };
      });
      check('前台详情页对游客隐藏匿名发布者（显示「匿名同学」且不出现真实姓名）',
        guestAnonView.masked && !guestAnonView.leaked, guestAnonView);
    } else {
      check('前台详情页对游客隐藏匿名发布者（显示「匿名同学」且不出现真实姓名）', false, '未找到 E2E 匿名测试条目');
    }

    // 在线发布失物
    await go(p4.page, BASE + '/lost.html', 1800);
    await p4.page.waitForSelector('#publish-lost', { timeout: 8000 });
    await p4.page.click('#publish-lost');
    await p4.page.waitForSelector('.modal-root #form-lost', { timeout: 5000 });
    const anonField = await p4.page.evaluate(() => {
      const c = document.querySelector('#form-lost input[name="anonymous"]');
      const label = c && c.closest('label') ? c.closest('label').innerText : '';
      return { exists: !!c, type: c ? c.type : '', label: label };
    });
    check('发布弹窗提供「匿名发布」勾选并提示管理员后台可见真实发布者',
      anonField.exists && anonField.type === 'checkbox' && anonField.label.indexOf('匿名发布') !== -1 &&
      anonField.label.indexOf('管理员') !== -1, anonField);

    // v8 图片上传：在线选择本地图片先 POST /api/uploads，拿到 /uploads/... 静态 URL
    const uploadPickerUi = await p4.page.evaluate(() => ({
      fileInput: !!document.querySelector('#form-lost .image-picker .picker-file'),
      dialogRole: (document.querySelector('.modal-root[role="dialog"]') || {}).getAttribute
        ? document.querySelector('.modal-root[role="dialog"]').getAttribute('aria-modal') : null
    }));
    check('发布弹窗提供本地图片上传入口且弹窗具备 dialog 无障碍语义',
      uploadPickerUi.fileInput && uploadPickerUi.dialogRole === 'true', uploadPickerUi);
    const fileInput = await p4.page.$('#form-lost .picker-file');
    await fileInput.uploadFile(UPLOAD_FIXTURE);
    await p4.page.waitForFunction(() => {
      const h = document.querySelector('#form-lost input[name="image"]');
      return !!(h && h.value.indexOf('/uploads/') === 0);
    }, { timeout: 10000 }).catch(() => null);
    const uploadedUrl = await p4.page.evaluate(() => {
      const picker = document.querySelector('#form-lost .image-picker');
      const hidden = document.querySelector('#form-lost input[name="image"]');
      return {
        value: hidden ? hidden.value : '',
        error: picker ? picker.getAttribute('data-upload-error') : null,
        pickerValue: (window.CampusUI && window.CampusUI.pickerValue) ? window.CampusUI.pickerValue(document.querySelector('#form-lost'), 'image') : ''
      };
    });
    check('在线选择本地图片后先上传并返回 /uploads/ 静态路径',
      uploadedUrl.value.indexOf('/uploads/') === 0 && uploadedUrl.error !== '1' &&
      uploadedUrl.pickerValue === uploadedUrl.value, uploadedUrl);
    const staticImage = await apiJson(uploadedUrl.value || '/uploads/__missing__');
    check('上传后的图片静态可达（GET /uploads/... 返回 200）', staticImage.status === 200, { url: uploadedUrl.value, status: staticImage.status });

    await p4.page.evaluate(() => {
      const f = document.querySelector('#form-lost');
      f.querySelector('[name="title"]').value = 'E2E 测试 · 丢失的蓝色水杯';
      f.querySelector('[name="category"]').value = '生活用品';
      f.querySelector('[name="place"]').value = '一教 201';
      f.querySelector('[name="desc"]').value = '蓝色保温杯，杯盖贴着一枚小海豚贴纸，落在 201 教室最后一排。';
      f.querySelector('[name="question"]').value = '杯盖贴纸是什么？';
      f.querySelector('[name="answer"]').value = '小海豚';
    });
    await p4.page.click('.modal-root [data-confirm]');
    await p4.page.waitForFunction(() => location.search.indexOf('type=lost') !== -1, { timeout: 12000 }).catch(() => null);
    await sleep(1500);
    const detailText = await p4.page.evaluate(() => document.body.innerText);
    check('在线发布失物成功并跳到详情页', detailText.indexOf('E2E 测试') !== -1, p4.page.url());
    const dbHit = await p4.page.evaluate(async () => {
      const r = await fetch('/api/items?q=' + encodeURIComponent('E2E 测试'));
      const j = await r.json();
      return j && j.data ? j.data.total : -1;
    });
    check('新发布条目已真正写入后端数据库', dbHit === 1, dbHit);
    const publishedApi = await apiJson('/api/items?q=' + encodeURIComponent('E2E 测试'));
    const publishedItem = publishedApi.body && publishedApi.body.data && publishedApi.body.data.items
      ? publishedApi.body.data.items[0] : null;
    const detailImgSrc = await p4.page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('img'), function (i) { return i.getAttribute('src') || ''; }));
    check('新发布条目 image 存为上传后的 /uploads/ 路径且详情页渲染该图',
      !!publishedItem && publishedItem.image === uploadedUrl.value &&
      detailImgSrc.some(function (s) { return s.indexOf(uploadedUrl.value) !== -1; }),
      { image: publishedItem ? publishedItem.image : null, expected: uploadedUrl.value, imgs: detailImgSrc.slice(0, 6) });

    // 发布者编辑已发布内容（含匿名开关）
    const editEntry = await p4.page.evaluate(() => {
      const btn = document.querySelector('#detail-actions [data-act="edit"]');
      return { exists: !!btn, text: btn ? btn.textContent.trim() : '' };
    });
    check('详情页发布者可见「编辑内容」按钮', editEntry.exists && editEntry.text === '编辑内容', editEntry);
    await p4.page.click('#detail-actions [data-act="edit"]');
    await p4.page.waitForSelector('.modal-root #form-edit', { timeout: 5000 });
    const editForm = await p4.page.evaluate(() => {
      const f = document.querySelector('#form-edit');
      const anon = f.querySelector('input[name="anonymous"]');
      const reward = f.querySelector('input[name="reward"]');
      const titleEl = f.querySelector('input[name="title"]');
      const descEl = f.querySelector('textarea[name="desc"]');
      const placeEl = f.querySelector('input[name="place"]');
      return {
        title: titleEl ? titleEl.value : '',
        desc: descEl ? descEl.value : '',
        place: placeEl ? placeEl.value : '',
        anonType: anon ? anon.type : '',
        anonChecked: anon ? anon.checked : null,
        anonLabel: anon && anon.closest('label') ? anon.closest('label').innerText : '',
        rewardExists: !!reward,
        rewardDisabled: reward ? reward.disabled : null,
        confirmText: (document.querySelector('.modal-root [data-confirm]') || {}).textContent || ''
      };
    });
    check('编辑弹窗：回填标题 / 描述 / 地点 / 悬赏，匿名勾选默认未勾选',
      editForm.title.indexOf('E2E 测试') !== -1 && editForm.desc.length >= 5 && editForm.place.length >= 1 &&
      editForm.anonType === 'checkbox' && editForm.anonChecked === false &&
      editForm.anonLabel.indexOf('匿名发布') !== -1 && editForm.anonLabel.indexOf('管理员') !== -1 &&
      editForm.rewardExists === true && editForm.rewardDisabled === false &&
      editForm.confirmText.trim() === '保存修改', editForm);
    await p4.page.evaluate(() => {
      const ta = document.querySelector('#form-edit textarea[name="desc"]');
      ta.value = ta.value + '（E2E 已编辑）';
    });
    await p4.page.click('.modal-root [data-confirm]');
    await sleep(2600);
    const editedId = await p4.page.evaluate(() => new URLSearchParams(location.search).get('id') || '');
    const editedApi = await apiJson('/api/items/' + encodeURIComponent(editedId));
    const editedItem = editedApi.body && editedApi.body.data ? editedApi.body.data.item : null;
    const editedPageText = await p4.page.evaluate(() => document.body.innerText);
    check('编辑已发布内容：保存后刷新详情并写入后端（描述含「E2E 已编辑」）',
      !!editedItem && String(editedItem.desc || '').indexOf('E2E 已编辑') !== -1 &&
      editedPageText.indexOf('E2E 已编辑') !== -1,
      { desc: editedItem ? editedItem.desc : editedApi, id: editedId });

    // 编辑为匿名发布：发布者本人仍可见编辑按钮，游客视角隐藏真实发布者
    await p4.page.click('#detail-actions [data-act="edit"]');
    await p4.page.waitForSelector('.modal-root #form-edit', { timeout: 5000 });
    await p4.page.click('#form-edit input[name="anonymous"]');
    const anonCheckedNow = await p4.page.evaluate(() => !!document.querySelector('#form-edit input[name="anonymous"]').checked);
    await clickConfirm(p4.page);
    await sleep(2600);
    const anonEditedApi = await apiJson('/api/items/' + encodeURIComponent(editedId));
    const anonEditedItem = anonEditedApi.body && anonEditedApi.body.data ? anonEditedApi.body.data.item : null;
    const ownerStillCanEdit = await p4.page.evaluate(() => !!document.querySelector('#detail-actions [data-act="edit"]'));
    check('编辑为匿名发布：后端 anonymous=true，发布者本人仍可见「编辑内容」',
      anonCheckedNow === true && !!anonEditedItem && anonEditedItem.anonymous === true && ownerStillCanEdit === true,
      { anonCheckedNow, anonymous: anonEditedItem ? anonEditedItem.anonymous : null, ownerStillCanEdit });
    await go(p1.page, BASE + '/detail.html?type=lost&id=' + encodeURIComponent(editedId), 2600);
    const guestEditedView = await p1.page.evaluate(() => {
      const text = document.body.innerText;
      return {
        masked: text.indexOf('匿名同学') !== -1,
        leaked: text.indexOf('林知夏') !== -1,
        hasEdit: !!document.querySelector('#detail-actions [data-act="edit"]')
      };
    });
    check('匿名化后的条目对游客隐藏真实发布者且不提供编辑入口',
      guestEditedView.masked && !guestEditedView.leaked && guestEditedView.hasEdit === false, guestEditedView);

    // v8 留言双向回复：另一用户先留言，发布者在详情页点击「回复」提交 parentId
    const firstMsgText = 'E2E 留言回复测试 · 请问找到了吗？';
    const replyText = 'E2E 留言回复测试 · 已经找到啦';
    const firstMsgRes = await apiJson('/api/items/' + encodeURIComponent(editedId) + '/messages', {
      method: 'POST', headers: bearer(superToken), body: JSON.stringify({ text: firstMsgText })
    });
    await go(p4.page, BASE + '/detail.html?type=lost&id=' + encodeURIComponent(editedId), 2300);
    await p4.page.waitForFunction(() => document.querySelectorAll('#detail-message-list .detail-msg').length >= 1, { timeout: 6000 }).catch(() => null);
    await sleep(300);
    const msgDiag = await p4.page.evaluate(async (id) => {
      const r = await window.CampusAPI.get('/api/messages?itemId=' + encodeURIComponent(id));
      return { ok: r.ok, status: r.status, count: r.data && r.data.messages ? r.data.messages.length : 0 };
    }, editedId);
    const msgSectionUi = await p4.page.evaluate(() => ({
      section: !!document.getElementById('detail-messages'),
      hostText: (document.getElementById('detail-message-list') || {}).innerText || '',
      list: Array.prototype.map.call(document.querySelectorAll('#detail-message-list .detail-msg'), function (n) { return n.innerText; }),
      replyBtns: document.querySelectorAll('#detail-message-list [data-msg-reply]').length,
      live: (document.getElementById('detail-message-list') || {}).getAttribute
        ? document.getElementById('detail-message-list').getAttribute('aria-live') : null
    }));
    check('详情页留言互动区展示留言者、内容与「回复」按钮',
      !!(firstMsgRes.body && firstMsgRes.body.ok) && msgSectionUi.section && msgSectionUi.replyBtns >= 1 &&
      msgSectionUi.live === 'polite' &&
      msgSectionUi.list.some(function (r) { return r.indexOf('李婕') !== -1 && r.indexOf(firstMsgText) !== -1; }),
      { msgRes: firstMsgRes.body, diag: msgDiag, ui: msgSectionUi, errors: p4.page.__errors.slice(-5) });

    if (msgSectionUi.replyBtns === 0) {
      check('留言回复弹窗与 parentId 写入后端', false, { diag: msgDiag, ui: msgSectionUi, errors: p4.page.__errors.slice(-5) });
    } else {
    await p4.page.click('#detail-message-list [data-msg-reply]');
    await p4.page.waitForSelector('.modal-root #form-message', { timeout: 5000 });
    const replyModal = await p4.page.evaluate(() => ({
      head: (document.querySelector('.modal-root .modal-head') || {}).innerText || '',
      dialog: !!document.querySelector('.modal-root[role="dialog"][aria-modal="true"][aria-label]'),
      errorLive: (document.getElementById('message-error') || {}).getAttribute
        ? document.getElementById('message-error').getAttribute('aria-live') : null
    }));
    check('回复弹窗展示回复上下文且具备无障碍 dialog / aria-live 语义',
      replyModal.head.indexOf('回复 李婕') !== -1 && replyModal.dialog && replyModal.errorLive === 'polite', replyModal);
    await p4.page.evaluate((t) => { document.querySelector('#form-message textarea[name="text"]').value = t; }, replyText);
    await clickConfirm(p4.page);
    await sleep(2600);
    const replyView = await p4.page.evaluate((t) => {
      const rows = Array.prototype.slice.call(document.querySelectorAll('#detail-message-list .detail-msg'));
      return {
        rows: rows.map(function (r) { return r.innerText; }),
        replyRows: rows.filter(function (r) { return r.innerText.indexOf(t) !== -1; }),
        isReply: rows.filter(function (r) { return r.classList.contains('is-reply'); }).length
      };
    }, replyText);
    const threadApi = await apiJson('/api/messages?itemId=' + encodeURIComponent(editedId), { headers: bearer(linToken) });
    const thread = threadApi.body && threadApi.body.data ? threadApi.body.data.messages : [];
    const replyRow = thread.filter(function (m) { return m.parentId && String(m.body || '').indexOf(replyText) !== -1; })[0];
    check('留言回复写入后端 parentId 且详情页展示「回复 李婕：」与层级样式（无重复展示）',
      !!replyRow && replyRow.replyToName === '李婕' &&
      replyView.replyRows.length === 1 && replyView.isReply >= 1 &&
      replyView.rows.some(function (r) { return r.indexOf('回复 李婕：') !== -1 && r.indexOf(replyText) !== -1; }) &&
      !replyView.rows.some(function (r) { return r.indexOf('林知夏：' + replyText) !== -1; }),
      { replyRow: replyRow, view: replyView });
    }

    // v8 信用评价：终态条目参与者在详情页评价对方，提交后变为「已评价」
    await go(p4.page, BASE + '/detail.html?type=idle&id=' + encodeURIComponent(v8ItemId), 2300);
    const rateEntry = await p4.page.evaluate(() => {
      const b = document.querySelector('#detail-actions [data-act="rate"]');
      return { exists: !!b, text: b ? b.textContent.trim() : '' };
    });
    check('终态条目参与者在详情页可见「评价对方」按钮', rateEntry.exists && rateEntry.text === '评价对方', rateEntry);
    await p4.page.click('#detail-actions [data-act="rate"]');
    await p4.page.waitForSelector('.modal-root #form-rating', { timeout: 5000 });
    const ratingModal = await p4.page.evaluate(() => {
      const f = document.querySelector('#form-rating');
      return {
        stars: f.querySelectorAll('input[type="radio"][name="score"]').length,
        commentMax: f.querySelector('textarea[name="comment"]').getAttribute('maxlength'),
        dialog: !!document.querySelector('.modal-root[role="dialog"][aria-modal="true"][aria-label]'),
        errorLive: (document.getElementById('rating-error') || {}).getAttribute
          ? document.getElementById('rating-error').getAttribute('aria-live') : null
      };
    });
    check('评价弹窗含 1–5 星单选与 ≤200 字评语，具备无障碍语义',
      ratingModal.stars === 5 && ratingModal.commentMax === '200' &&
      ratingModal.dialog && ratingModal.errorLive === 'polite', ratingModal);
    await p4.page.evaluate(() => {
      const f = document.querySelector('#form-rating');
      f.querySelector('input[name="score"][value="4"]').checked = true;
      f.querySelector('textarea[name="comment"]').value = 'E2E 前端评价测试';
    });
    await clickConfirm(p4.page);
    await sleep(2600);
    const ratedView = await p4.page.evaluate(() => ({
      actions: document.getElementById('detail-actions').innerText,
      hasBtn: !!document.querySelector('#detail-actions [data-act="rate"]')
    }));
    const ratedItemApi = await apiJson('/api/items/' + encodeURIComponent(v8ItemId), { headers: bearer(linToken) });
    const ratedMy = ratedItemApi.body && ratedItemApi.body.data && ratedItemApi.body.data.item
      ? ratedItemApi.body.data.item.myRating : null;
    check('提交评价后变为「已评价（4 星）」且条目 myRating 写入后端',
      !!ratedMy && ratedMy.score === 4 && ratedMy.comment === 'E2E 前端评价测试' &&
      ratedView.actions.indexOf('已评价（4 星）') !== -1 &&
      ratedView.actions.indexOf('E2E 前端评价测试') !== -1 && ratedView.hasBtn === false,
      { myRating: ratedMy, actions: ratedView.actions.slice(0, 200) });
    await shot(p4.page, 'online-detail-rated.png');

    // 在线接单（E01 若已被历史运行接单，则只校验状态，保证套件可重复运行）
    const e01Before = await apiJson('/api/items/E01');
    const e01Status = e01Before.body && e01Before.body.data && e01Before.body.data.item ? e01Before.body.data.item.status : '';
    if (e01Status === '待接单') {
      await go(p4.page, BASE + '/detail.html?type=errand&id=E01', 2200);
      await p4.page.waitForSelector('[data-act="accept"]', { timeout: 8000 });
      await p4.page.click('[data-act="accept"]');
      await p4.page.waitForSelector('.modal-root [data-confirm]', { timeout: 5000 });
      await p4.page.click('.modal-root [data-confirm]');
      await sleep(2000);
      const acceptedText = await p4.page.evaluate(() => document.body.innerText);
      check('在线接单后详情状态变为「进行中」', acceptedText.indexOf('进行中') !== -1);
      const dbStatus = await p4.page.evaluate(async () => {
        const r = await fetch('/api/items/E01');
        const j = await r.json();
        return j && j.data ? j.data.item.status : '';
      });
      check('后端 E01 状态为进行中', dbStatus === '进行中', dbStatus);
    } else {
      console.log('  [SKIP] E01 已被历史运行接单（当前状态：' + e01Status + '），跳过点击接单，仅校验状态');
      await go(p4.page, BASE + '/detail.html?type=errand&id=E01', 2200);
      const acceptedText = await p4.page.evaluate(() => document.body.innerText);
      check('在线接单后详情状态变为「进行中」', acceptedText.indexOf('进行中') !== -1, e01Status);
      check('后端 E01 状态为进行中', e01Status === '进行中', e01Status);
    }

    /* ------------------------------ 5. 离线回退 ------------------------------ */
    console.log('\n=== 5. 后端不可达时回退离线模式（file://） ===');
    const p5 = await newPage(browser);
    await p5.page.goto(FILE_URL, { waitUntil: 'load', timeout: 30000 });
    await sleep(1000);
    await p5.page.evaluate(() => { localStorage.setItem('campusHub.apiBase.v1', 'http://127.0.0.1:9'); });
    await p5.page.reload({ waitUntil: 'load' });
    await sleep(2400);
    const offline = await p5.page.evaluate(() => ({
      online: !!(window.CampusStore && window.CampusStore.isOnline()),
      total: window.CampusStore ? window.CampusStore.stats().total : -1,
      chip: !!document.getElementById('mode-chip'),
      hasData: document.body.innerText.indexOf('校园') !== -1
    }));
    check('后端不可达时自动进入离线模式', offline.online === false, offline.online);
    check('离线模式仍展示本地缓存数据', offline.total >= 45, offline.total);
    check('离线模式不显示在线指示', offline.chip === false);
    check('离线页面正常渲染', offline.hasData === true);

    /* ------------------------------ 错误汇总 ------------------------------ */
    const errs = [].concat(p1.page.__errors, p2.page.__errors, p3.page.__errors, p4.page.__errors, p5.page.__errors);
    const meaningful = errs.filter((e) => e.indexOf('images.unsplash.com') === -1 && e.indexOf('ERR_FILE_NOT_FOUND') === -1 && e.indexOf('favicon') === -1 && e.indexOf('127.0.0.1:9') === -1 && e.indexOf('localhost:3001') === -1 && e.indexOf('Failed to load resource') === -1);
    check('运行期间无 JS 运行时错误', meaningful.length === 0, meaningful.slice(0, 6));
  } catch (err) {
    failed += 1;
    failures.push('执行异常: ' + err.message);
    console.error('\nE2E 执行异常：', err);
  } finally {
    await browser.close();
  }

  console.log('\n========================================');
  console.log('E2E 完成：通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed) console.log('失败项：\n  - ' + failures.join('\n  - '));
  console.log('截图目录：' + SHOT_DIR);
  process.exit(failed ? 1 : 0);
})();
