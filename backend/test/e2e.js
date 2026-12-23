'use strict';
/**
 * test/e2e.js — 真实浏览器端到端验证（需先启动后端：PORT=3001 npm start）
 * 覆盖：在线模式探测、管理员/超管/普通用户的登录跳转与后台权限差异、
 *       在线发布、在线接单、权限拦截、离线回退。
 * 运行：node test/e2e.js
 */
const path = require('node:path');
const fs = require('node:fs');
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
    check('在线数据为后端 45 条', online1.total === 45, online1.total);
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
    await shot(p2.page, 'admin-overview.png');

    await p2.page.click('#admin-nav button[data-view="users"]');
    await p2.page.waitForSelector('.admin-table tbody tr', { timeout: 8000 });
    await sleep(500);
    const adminUsers = await p2.page.evaluate(() => ({
      roleSelects: document.querySelectorAll('[data-role-select]').length,
      delBtns: document.querySelectorAll('[data-act="delete-user"]').length,
      banBtns: document.querySelectorAll('[data-act="ban"]').length,
      rows: document.querySelectorAll('.admin-table tbody tr').length
    }));
    check('管理员：可查看用户列表', adminUsers.rows >= 3, adminUsers.rows);
    check('管理员：看不到角色任命下拉（仅超管）', adminUsers.roleSelects === 0, adminUsers.roleSelects);
    check('管理员：看不到删除用户按钮（仅超管）', adminUsers.delBtns === 0, adminUsers.delBtns);
    check('管理员：可封禁普通用户（按钮存在）', adminUsers.banBtns >= 1, adminUsers.banBtns);
    await shot(p2.page, 'admin-users-admin.png');

    await p2.page.click('#admin-nav button[data-view="roles"]');
    await p2.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('权限矩阵') !== -1, { timeout: 8000 });
    await sleep(300);
    await shot(p2.page, 'admin-roles.png');

    /* ------------------------------ 3. 超级管理员 ------------------------------ */
    console.log('\n=== 3. 超级管理员（李婕）后台 ===');
    const p3 = await newPage(browser);
    await login(p3.page, '李婕', '20260001');
    check('超管登录后进入 admin.html', p3.page.url().indexOf('admin.html') !== -1, p3.page.url());
    await p3.page.waitForSelector('#admin-shell:not([hidden])', { timeout: 10000 });
    await sleep(600);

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
    await shot(p3.page, 'admin-items.png');

    await p3.page.click('#admin-nav button[data-view="feedback"]');
    await p3.page.waitForSelector('.fb-card', { timeout: 8000 });
    await sleep(400);
    const fbCount = await p3.page.evaluate(() => document.querySelectorAll('.fb-card').length);
    check('反馈列表有种子反馈', fbCount >= 2, fbCount);
    await shot(p3.page, 'admin-feedback.png');

    const auditOk = await p3.page.evaluate(async () => {
      const r = await window.CampusAPI.patch('/api/admin/items/I08', { status: '已下架' });
      return !!(r && r.ok);
    });
    check('超管调用内容状态接口成功（写审计）', auditOk === true);
    await p3.page.click('#admin-nav button[data-view="logs"]');
    await p3.page.waitForFunction(() => document.getElementById('admin-view').innerText.indexOf('修改内容状态') !== -1, { timeout: 8000 });
    await sleep(300);
    await shot(p3.page, 'admin-logs.png');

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
    await login(p4.page, '林知夏', '5224210101');
    check('普通用户登录后回到前台', p4.page.url().indexOf('index.html') !== -1 || p4.page.url().indexOf('login.html') === -1, p4.page.url());

    await go(p4.page, BASE + '/admin.html', 2200);
    await p4.page.waitForSelector('#admin-gate:not([hidden])', { timeout: 8000 });
    const gateTitle = await p4.page.evaluate(() => document.getElementById('gate-title').textContent);
    check('普通用户访问后台被拦在权限页', gateTitle.indexOf('没有管理权限') !== -1, gateTitle);
    await shot(p4.page, 'admin-gate.png');

    await go(p4.page, BASE + '/profile.html', 2400);
    const userProfile = await p4.page.evaluate(() => ({
      role: (document.getElementById('profile-role') || {}).textContent || '',
      adminHidden: !!(document.getElementById('admin-entry') || {}).hidden
    }));
    check('普通用户个人中心显示角色徽标', userProfile.role === '普通用户', userProfile.role);
    check('普通用户个人中心不显示后台入口', userProfile.adminHidden === true, userProfile);

    // 在线发布失物
    await go(p4.page, BASE + '/lost.html', 1800);
    await p4.page.waitForSelector('#publish-lost', { timeout: 8000 });
    await p4.page.click('#publish-lost');
    await p4.page.waitForSelector('.modal-root #form-lost', { timeout: 5000 });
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

    // 在线接单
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
