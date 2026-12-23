/**
 * admin.js — 管理后台逻辑（独立于前台 app.js）
 * 全部数据来自后端 /api/admin/*，登录态为 localStorage 中的 JWT。
 * 权限点判断来自 /api/meta/permissions：普通管理员看不到角色变更与删除用户入口，
 * 超级管理员才有；真正的拦截仍在后端完成。
 */
(function (global) {
  'use strict';

  var doc = document;
  var API = global.CampusAPI;

  var state = {
    me: null,
    perms: [],
    meta: null,
    view: 'overview',
    users: { page: 1, limit: 10, q: '', role: '', identity: '', status: '' },
    renames: { status: 'pending' },
    roster: { q: '', kind: '', role: '', status: '' },
    items: { page: 1, limit: 10, type: '', status: '', q: '', anonymous: false },
    feedback: { status: '', from: '', to: '' },
    logs: { from: '', to: '' },
    modal: { onOk: null, trigger: null }
  };

  var VIEW_META = {
    overview: { title: '运营概览', eyebrow: 'OVERVIEW' },
    users: { title: '用户管理', eyebrow: 'USERS & ROLES' },
    renames: { title: '改名审批', eyebrow: 'RENAME REQUESTS' },
    roster: { title: '注册名单', eyebrow: 'REGISTER ROSTER' },
    items: { title: '内容审核', eyebrow: 'CONTENT REVIEW' },
    ratings: { title: '评价管理', eyebrow: 'CREDIT RATINGS' },
    feedback: { title: '反馈处理', eyebrow: 'FEEDBACK' },
    logs: { title: '操作日志', eyebrow: 'AUDIT LOG' },
    roles: { title: '权限说明', eyebrow: 'ROLE MATRIX' }
  };

  var ROLE_LABELS = { user: '普通用户', admin: '管理员', superadmin: '超级管理员' };
  var TYPE_LABELS = { lost: '失物招领', errand: '跑腿任务', idle: '校园闲置' };
  var ROSTER_KINDS = { student: '学生', staff: '校园员工', admin: '教职工 / 职能部门' };
  var IDENTITY_BADGE = { student: ['user', '学生'], staff: ['admin', '校园员工'], admin: ['super', '教职工 / 职能部门'] };
  var FB_STATUSES = ['待处理', '处理中', '已回复', '已关闭'];
  var ACTION_LABELS = {
    'item.status': '修改内容状态',
    'item.delete': '删除内容',
    'user.status': '封禁 / 解封用户',
    'user.role': '修改用户角色',
    'user.points': '调整用户积分',
    'user.delete': '删除用户',
    'roster.add': '新增注册名单',
    'roster.delete': '删除注册名单',
    'roster.import': '批量导入名单',
    'feedback.reply': '回复反馈',
    'rename.request': '提交改名申请',
    'rename.approve': '通过改名申请',
    'rename.reject': '拒绝改名申请'
  };

  var toastTimer = null;

  function el(id) { return doc.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fail(msg) { return Promise.reject(new Error(msg)); }

  function toast(msg, isError) {
    var t = el('admin-toast');
    if (!t) return;
    t.textContent = msg || '';
    t.classList.toggle('is-error', !!isError);
    t.classList.add('is-on');
    global.clearTimeout(toastTimer);
    toastTimer = global.setTimeout(function () { t.classList.remove('is-on'); }, 2800);
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /** 权限点判断：以后端返回的权限矩阵为准 */
  function can(key) {
    if (!state.me) return false;
    var p = null;
    for (var i = 0; i < state.perms.length; i += 1) {
      if (state.perms[i].key === key) { p = state.perms[i]; break; }
    }
    return !!p && p.roles.indexOf(state.me.role) !== -1;
  }

  function roleBadge(role) {
    var map = { user: ['user', '普通用户'], admin: ['admin', '管理员'], superadmin: ['super', '超级管理员'] };
    var m = map[role] || ['muted', role || '—'];
    return '<span class="badge badge--' + m[0] + '">' + m[1] + '</span>';
  }

  function itemStatusBadge(status) {
    var cls = 'muted';
    if (status === '待认领' || status === '待接单' || status === '在售') cls = 'warn';
    else if (status === '认领中' || status === '进行中') cls = 'admin';
    else if (status === '已归还' || status === '已完成' || status === '已售') cls = 'ok';
    return '<span class="badge badge--' + cls + '">' + esc(status || '—') + '</span>';
  }

  function userStatusBadge(status) {
    return status === 'active'
      ? '<span class="badge badge--active">正常</span>'
      : '<span class="badge badge--banned">已封禁</span>';
  }

  function fbStatusBadge(status) {
    var cls = { '待处理': 'warn', '处理中': 'admin', '已回复': 'ok', '已关闭': 'muted' }[status] || 'muted';
    return '<span class="badge badge--' + cls + '">' + esc(status) + '</span>';
  }

  /* ===================================================================== */
  /* 启动与门禁                                                            */
  /* ===================================================================== */

  function showGate(title, text, showLogin) {
    el('admin-shell').hidden = true;
    el('admin-gate').hidden = false;
    el('gate-title').textContent = title;
    el('gate-text').textContent = text;
    var loginBtn = el('gate-login');
    if (loginBtn) loginBtn.hidden = !showLogin;
  }

  function boot() {
    if (!API) { showGate('页面脚本未加载', '缺少 api.js，请刷新重试。', false); return; }
    if (!API.getToken()) {
      global.location.href = 'login.html?redirect=admin.html';
      return;
    }
    API.detect(function (online) {
      if (!online) {
        showGate('无法连接后端服务', '请确认后端已启动（在 backend 目录执行 npm start），然后刷新本页。', false);
        return;
      }
      Promise.all([API.get('/api/auth/me'), API.get('/api/meta/permissions')]).then(function (arr) {
        var meRes = arr[0];
        var metaRes = arr[1];
        if (!meRes.ok) {
          API.setToken('');
          showGate('登录状态已失效', '请重新登录后再进入管理后台。', true);
          return;
        }
        state.me = meRes.data.user;
        state.perms = (metaRes.ok && metaRes.data && metaRes.data.permissions) || [];
        state.meta = (metaRes.ok && metaRes.data) || null;

        if (['admin', 'superadmin'].indexOf(state.me.role) === -1) {
          showGate('没有管理权限', '当前账号「' + (state.me.username || '') + '」的角色是「' + (ROLE_LABELS[state.me.role] || state.me.role) + '」。管理后台仅对管理员和超级管理员开放。', false);
          return;
        }
        enter();
      });
    });
  }

  function enter() {
    el('admin-gate').hidden = true;
    el('admin-shell').hidden = false;
    el('admin-username').textContent = state.me.username;
    el('admin-role').textContent = ROLE_LABELS[state.me.role] || state.me.role;
    el('admin-avatar').textContent = (state.me.username || '管').slice(0, 1);

    el('admin-nav').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]');
      if (b) switchView(b.getAttribute('data-view'));
    });

    el('admin-logout').addEventListener('click', function () {
      API.post('/api/auth/logout').then(function () {
        API.setToken('');
        try { global.localStorage.removeItem('campusHub.session.v1'); } catch (err) { /* ignore */ }
        global.location.href = 'login.html';
      });
    });

    var view = el('admin-view');
    view.addEventListener('click', viewClick);
    view.addEventListener('change', viewChange);
    view.addEventListener('submit', viewSubmit);

    el('admin-modal-cancel').addEventListener('click', closeModal);
    el('admin-modal-ok').addEventListener('click', function () {
      var fn = state.modal.onOk;
      if (!fn) { closeModal(); return; }
      var btn = el('admin-modal-ok');
      btn.disabled = true;
      el('admin-modal-error').textContent = '';
      Promise.resolve()
        .then(function () { return fn(el('admin-modal-body')); })
        .then(function (res) {
          btn.disabled = false;
          if (res === false) return;
          closeModal();
        })
        .catch(function (err) {
          btn.disabled = false;
          el('admin-modal-error').textContent = (err && err.message) || '操作失败';
        });
    });

    refreshRenameBadge();
    switchView('overview');
  }

  /** 侧栏「改名审批」待审核数量徽标：count>0 显示数字，否则恢复纯文字 */
  function setRenameBadge(count) {
    var btn = doc.querySelector('#admin-nav button[data-view="renames"]');
    if (!btn) return;
    var n = parseInt(count, 10) || 0;
    if (n > 0) {
      btn.innerHTML = '改名审批<span class="nav-badge">' + n + '</span>';
      btn.setAttribute('aria-label', '改名审批，待审核 ' + n + ' 条');
    } else {
      btn.textContent = '改名审批';
      btn.removeAttribute('aria-label');
    }
  }

  /** 从运营统计接口刷新待审核改名数量（失败静默忽略，不打扰当前视图） */
  function refreshRenameBadge() {
    API.get('/api/admin/stats').then(function (res) {
      if (!res.ok || !res.data || !res.data.stats || !res.data.stats.renames) return;
      setRenameBadge(res.data.stats.renames.pending);
    }).catch(function () { /* 忽略 */ });
  }

  function switchView(name) {
    if (!VIEW_META[name]) name = 'overview';
    state.view = name;
    qsa('#admin-nav button').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-view') === name);
    });
    el('admin-view-eyebrow').textContent = VIEW_META[name].eyebrow;
    el('admin-view-title').textContent = VIEW_META[name].title;
    el('admin-view').innerHTML = '<div class="admin-loading">正在加载…</div>';
    if (name === 'overview') loadOverview();
    else if (name === 'users') loadUsers();
    else if (name === 'renames') loadRenames();
    else if (name === 'roster') loadRoster();
    else if (name === 'items') loadItems();
    else if (name === 'ratings') loadRatings();
    else if (name === 'feedback') loadFeedback();
    else if (name === 'logs') loadLogs();
    else if (name === 'roles') loadRoles();
  }

  function renderError(res) {
    var msg = (res && res.message) || '无法连接后端服务';
    if (res && (res.status === 401 || res.status === 403)) {
      API.setToken('');
      showGate('登录状态已失效或权限不足', msg, true);
      return;
    }
    el('admin-view').innerHTML = '<div class="admin-empty">加载失败：' + esc(msg) + '</div>';
  }

  /* ===================================================================== */
  /* 弹窗（含焦点陷阱 / Esc / 焦点还原）                                    */
  /* ===================================================================== */

  function adminFocusable(root) {
    if (!root) return [];
    var list = root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(list, function (node) {
      return node.getAttribute('aria-hidden') !== 'true' &&
        (node.offsetWidth > 0 || node.offsetHeight > 0 || node.getClientRects().length > 0);
    });
  }

  var modalKeyHandler = null;
  function openModal(title, bodyHtml, onOk) {
    var trigger = doc.activeElement;
    el('admin-modal-title').textContent = title;
    el('admin-modal-body').innerHTML = bodyHtml;
    el('admin-modal-error').textContent = '';
    state.modal.onOk = onOk;
    state.modal.trigger = trigger;
    el('admin-modal').hidden = false;
    if (!modalKeyHandler) {
      modalKeyHandler = function (e) {
        var box = el('admin-modal');
        if (!box || box.hidden) return;
        if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
        if (e.key !== 'Tab') return;
        var list = adminFocusable(box);
        if (!list.length) return;
        var first = list[0];
        var last = list[list.length - 1];
        if (e.shiftKey && (doc.activeElement === first || !box.contains(doc.activeElement))) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && (doc.activeElement === last || !box.contains(doc.activeElement))) {
          e.preventDefault(); first.focus();
        }
      };
      doc.addEventListener('keydown', modalKeyHandler);
    }
    var firstField = adminFocusable(el('admin-modal-body'))[0] || el('admin-modal-ok');
    if (firstField) global.setTimeout(function () { if (!el('admin-modal').hidden) firstField.focus(); }, 60);
  }

  function closeModal() {
    var trigger = state.modal.trigger;
    el('admin-modal').hidden = true;
    state.modal.onOk = null;
    state.modal.trigger = null;
    if (trigger && typeof trigger.focus === 'function' && doc.contains(trigger)) {
      global.setTimeout(function () { if (el('admin-modal').hidden) trigger.focus(); }, 0);
    }
  }

  /* ===================================================================== */
  /* 通用片段                                                              */
  /* ===================================================================== */

  function pager(total, page, limit) {
    var pages = Math.max(1, Math.ceil(total / limit));
    return '<div class="admin-pager">' +
      '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="page" data-target="' + state.view + '" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<span>第 ' + page + ' / ' + pages + ' 页 · 共 ' + total + ' 条</span>' +
      '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="page" data-target="' + state.view + '" data-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';
  }

  function statCard(label, value, note) {
    return '<div class="stat-card"><span>' + esc(label) + '</span><b>' + esc(value) + '</b><small>' + esc(note) + '</small></div>';
  }

  function logActionLabel(action) {
    return ACTION_LABELS[action] || action;
  }

  /** 概览信用评价统计卡片（兼容数值或对象结构） */
  function renderRatingStat(raw) {
    if (!raw) return '';
    var r = typeof raw === 'object' ? raw : { total: raw };
    var avg = (r.avgScore === null || r.avgScore === undefined || r.avgScore === '') ? null : Number(r.avgScore);
    return statCard('信用评价', r.total != null ? r.total : (r.count || 0),
      '平均 ' + (avg !== null && !isNaN(avg) ? avg.toFixed(1) : '—') + ' · 查看左侧「评价管理」');
  }

  /** 近 7 日趋势图：纯 CSS 分组柱状图，无第三方依赖 */
  function renderTrend(daily) {
    var rows = Array.isArray(daily) ? daily : [];
    if (!rows.length) return '<div class="admin-empty">暂无近 7 日趋势数据</div>';
    var series = [
      { key: 'items', label: '新增内容', cls: 'items' },
      { key: 'users', label: '新增用户', cls: 'users' },
      { key: 'feedback', label: '反馈', cls: 'feedback' },
      { key: 'ratings', label: '评价', cls: 'ratings' }
    ];
    var max = 1;
    rows.forEach(function (d) {
      series.forEach(function (s) { max = Math.max(max, Number(d[s.key]) || 0); });
    });
    var legend = series.map(function (s) {
      return '<span class="trend-legend-item"><i class="trend-dot trend-dot--' + s.cls + '" aria-hidden="true"></i>' + s.label + '</span>';
    }).join('');
    var cols = rows.map(function (d) {
      var bars = series.map(function (s) {
        var v = Number(d[s.key]) || 0;
        var h = Math.max(2, Math.round(v / max * 110));
        return '<span class="trend-bar trend-bar--' + s.cls + '" style="height:' + h + 'px" title="' + s.label + ' ' + v + '" aria-label="' + s.label + ' ' + v + '"></span>';
      }).join('');
      var nums = series.map(function (s) { return s.label.slice(-2) + ' ' + (Number(d[s.key]) || 0); }).join(' · ');
      return '<div class="trend-col" data-date="' + esc(d.date || '') + '">' +
        '<div class="trend-bars">' + bars + '</div>' +
        '<span class="trend-label">' + esc(String(d.date || '').slice(5)) + '</span>' +
        '<span class="trend-nums">' + esc(nums) + '</span></div>';
    }).join('');
    return '<div class="trend-legend">' + legend + '</div>' +
      '<div class="trend-chart" role="img" aria-label="近 7 日新增内容、用户、反馈与评价趋势">' + cols + '</div>';
  }

  /* ===================================================================== */
  /* 视图：运营概览                                                        */
  /* ===================================================================== */

  function loadOverview() {
    API.get('/api/admin/stats').then(function (res) {
      if (!res.ok) return renderError(res);
      var s = res.data.stats;
      // 概览已带 renames.pending，顺手同步侧栏徽标，避免另发请求
      if (s.renames) setRenameBadge(s.renames.pending);
      var recent = res.data.recent || { items: [], logs: [] };

      var html = '<section class="stat-grid">' +
        statCard('注册用户', s.users.total, '活跃 ' + s.users.active + ' · 封禁 ' + s.users.banned + ' · 7 天新增 ' + s.users.newIn7d) +
        statCard('内容总数', s.items.total, '失物 ' + (s.items.byType.lost || 0) + ' · 跑腿 ' + (s.items.byType.errand || 0) + ' · 闲置 ' + (s.items.byType.idle || 0)) +
        statCard('待处理反馈', s.feedback.pending, '反馈总数 ' + s.feedback.total + ' 条') +
        statCard('积分流水', s.points.transactions, '发放 ' + s.points.income + ' · 消耗 ' + s.points.outcome) +
        (s.roster ? statCard('注册名单', s.roster.total, '已注册 ' + s.roster.used + ' · 未注册 ' + s.roster.unused) : '') +
        (s.renames ? statCard('待审核改名', s.renames.pending, '点击左侧「改名审批」处理') : '') +
        renderRatingStat(s.ratings) +
        '</section>' +
        '<section class="admin-panel admin-trend" aria-label="近 7 日趋势">' +
          '<div class="panel-head"><div><h2>近 7 日趋势</h2><p>每日新增内容 / 用户 / 反馈 / 评价</p></div></div>' +
          renderTrend(s.daily) +
        '</section>';

      var itemRows = (recent.items || []).map(function (it) {
        var ownerCell = it.anonymous
          ? '<span class="badge badge--warn">匿名发布</span><span class="cell-sub">实际：' + esc(it.owner || '—') + '</span>'
          : esc(it.owner || '—');
        return '<tr><td><span class="cell-title">' + esc(it.title) + '</span><span class="cell-sub">' + esc(it.id) + ' · ' + TYPE_LABELS[it.type] + '</span></td>' +
          '<td>' + ownerCell + '</td>' +
          '<td>' + itemStatusBadge(it.status) + '</td>' +
          '<td>' + fmtDate(it.updatedAt) + '</td></tr>';
      }).join('');

      var logRows = (recent.logs || []).map(function (l) {
        return '<tr><td>' + esc(l.actorName || 'system') + ' <span class="badge badge--' + (l.actorRole === 'superadmin' ? 'super' : l.actorRole === 'admin' ? 'admin' : 'muted') + '">' + esc(ROLE_LABELS[l.actorRole] || l.actorRole || '系统') + '</span></td>' +
          '<td>' + esc(logActionLabel(l.action)) + '</td>' +
          '<td>' + fmtDate(l.date) + '</td></tr>';
      }).join('');

      html += '<div class="split">' +
        '<section class="admin-panel"><div class="panel-head"><div><h2>最近更新的内容</h2><p>按创建时间倒序，取前 5 条</p></div>' +
          '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="goto" data-view="items">去审核 →</button></div>' +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:480px"><thead><tr><th>内容</th><th>发布者</th><th>状态</th><th>更新时间</th></tr></thead><tbody>' +
          (itemRows || '<tr><td colspan="4">暂无内容</td></tr>') + '</tbody></table></div></section>' +
        '<section class="admin-panel"><div class="panel-head"><div><h2>最近操作</h2><p>管理员的每一次改动都会留痕</p></div>' +
          '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="goto" data-view="logs">全部日志 →</button></div>' +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:360px"><thead><tr><th>操作人</th><th>动作</th><th>时间</th></tr></thead><tbody>' +
          (logRows || '<tr><td colspan="3">暂无操作记录</td></tr>') + '</tbody></table></div></section>' +
        '</div>';

      el('admin-view').innerHTML = html;
    });
  }

  /* ===================================================================== */
  /* 视图：用户管理                                                        */
  /* ===================================================================== */

  function loadUsers() {
    var q = state.users;
    var url = '/api/admin/users?page=' + q.page + '&limit=' + q.limit;
    if (q.q) url += '&q=' + encodeURIComponent(q.q);
    if (q.role) url += '&role=' + encodeURIComponent(q.role);
    if (q.identity) url += '&identity=' + encodeURIComponent(q.identity);
    if (q.status) url += '&status=' + encodeURIComponent(q.status);

    API.get(url).then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var canRole = can('admin:role:manage');
      var canDelete = can('admin:user:delete');
      var rosterUnused = (d.roster && typeof d.roster.unused === 'number') ? d.roster.unused : 0;

      var rows = d.users.map(function (u) {
        var self = u.id === state.me.id;
        var roleCell;
        if (canRole && !self && u.role !== 'superadmin') {
          roleCell = '<select class="admin-inline-select" data-role-select="' + esc(u.id) + '" data-username="' + esc(u.username) + '" aria-label="修改角色">' +
            ['user', 'admin', 'superadmin'].map(function (r) {
              return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLE_LABELS[r] + '</option>';
            }).join('') + '</select>';
        } else {
          roleCell = roleBadge(u.role) + (self ? '<span class="cell-sub">当前登录</span>' : '');
        }

        // 身份列：身份类别（学生 / 校园员工 / 教职工·职能部门）+ 具体身份（如 快递员、辅导员）
        var ib = IDENTITY_BADGE[u.identity] || ['muted', u.identity || '—'];
        var identityCell = '<span class="badge badge--' + ib[0] + '">' + esc(ib[1]) + '</span>' +
          (u.identityLabel ? '<span class="cell-sub">' + esc(u.identityLabel) + '</span>' : '');

        var banBtn = '';
        if (!self && u.role !== 'superadmin') {
          banBtn = u.status === 'active'
            ? '<button type="button" class="abtn abtn--danger abtn--sm" data-act="ban" data-id="' + esc(u.id) + '" data-name="' + esc(u.username) + '">封禁</button>'
            : '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="unban" data-id="' + esc(u.id) + '" data-name="' + esc(u.username) + '">解封</button>';
        }
        var delBtn = (canDelete && !self && u.role !== 'superadmin')
          ? '<button type="button" class="abtn abtn--danger abtn--sm" data-act="delete-user" data-id="' + esc(u.id) + '" data-name="' + esc(u.username) + '">删除</button>'
          : '';

        return '<tr>' +
          '<td><span class="cell-title">' + esc(u.username) + '</span><span class="cell-sub">' + esc(u.studentId) + '</span></td>' +
          '<td>' + identityCell + '</td>' +
          '<td>' + roleCell + '</td>' +
          '<td>' + userStatusBadge(u.status) + '</td>' +
          '<td>' + esc(u.points) + '</td>' +
          '<td>' + esc(u.itemCount || 0) + '</td>' +
          '<td><div class="cell-actions">' +
            '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="points" data-id="' + esc(u.id) + '" data-name="' + esc(u.username) + '" data-points="' + esc(u.points) + '">调整积分</button>' +
            banBtn + delBtn +
          '</div></td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>用户列表</h2><p>共 ' + d.total + ' 位用户 · 支持按姓名 / 学号工号搜索，按身份与角色筛选</p></div>' +
            '<div class="panel-head-side">' +
              '<p class="panel-note">' + (rosterUnused > 0 ? '注册名单另有 ' + rosterUnused + ' 个名额待注册' : '名单已全部注册') + '</p>' +
              '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="goto" data-view="roster">查看注册名单</button>' +
            '</div>' +
          '</div>' +
          '<form class="admin-toolbar" id="user-filter">' +
            '<input name="q" placeholder="搜索姓名或学号 / 工号" value="' + esc(q.q) + '">' +
            '<select name="identity" aria-label="按身份筛选">' +
              '<option value="">全部身份</option>' +
              Object.keys(ROSTER_KINDS).map(function (k) {
                return '<option value="' + k + '"' + (q.identity === k ? ' selected' : '') + '>' + ROSTER_KINDS[k] + '</option>';
              }).join('') +
            '</select>' +
            '<select name="role" aria-label="按角色筛选">' +
              '<option value="">全部角色</option>' +
              ['user', 'admin', 'superadmin'].map(function (r) {
                return '<option value="' + r + '"' + (q.role === r ? ' selected' : '') + '>' + ROLE_LABELS[r] + '</option>';
              }).join('') +
            '</select>' +
            '<select name="status" aria-label="按状态筛选">' +
              '<option value="">全部状态</option>' +
              '<option value="active"' + (q.status === 'active' ? ' selected' : '') + '>正常</option>' +
              '<option value="banned"' + (q.status === 'banned' ? ' selected' : '') + '>已封禁</option>' +
            '</select>' +
            '<button type="submit" class="abtn abtn--primary abtn--sm">搜索</button>' +
            '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="reset-users">重置</button>' +
          '</form>' +
          '<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table" style="min-width:880px">' +
            '<thead><tr><th>用户</th><th>身份</th><th>角色</th><th>状态</th><th>积分</th><th>发布</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="7">没有符合条件的用户</td></tr>') + '</tbody>' +
          '</table></div>' +
          pager(d.total, q.page, q.limit) +
          (canRole
            ? '<p class="panel-note" style="margin-top:10px">超级管理员可在此任命 / 撤销管理员；不能修改自己的角色，也不能封禁或删除超级管理员。</p>'
            : '<p class="panel-note" style="margin-top:10px">当前账号是「管理员」：可以封禁 / 解封普通用户、调整积分；任命管理员与删除用户仅超级管理员可操作。</p>') +
        '</section>';
    });
  }

  function openPointsModal(btn) {
    var id = btn.getAttribute('data-id');
    var name = btn.getAttribute('data-name');
    var points = btn.getAttribute('data-points');
    openModal('调整积分 · ' + name,
      '<p class="panel-note">当前积分：<strong>' + esc(points) + '</strong>（正数为增加，负数为扣除，单次上限 5000）</p>' +
      '<label>变动值<input name="delta" type="number" step="1" placeholder="例如 50 或 -30"></label>' +
      '<label>原因说明<input name="reason" maxlength="60" placeholder="至少 2 个字，会写入积分流水与审计日志"></label>',
      function (body) {
        var delta = parseInt(body.querySelector('[name="delta"]').value, 10);
        var reason = body.querySelector('[name="reason"]').value.trim();
        if (!delta) return fail('请输入非零的积分变动值');
        if (reason.length < 2) return fail('请填写原因说明（至少 2 个字）');
        return API.post('/api/admin/users/' + encodeURIComponent(id) + '/points', { delta: delta, reason: reason }).then(function (res) {
          if (!res.ok) return fail(res.message || '调整失败');
          toast('积分已调整，当前余额 ' + res.data.balance);
          loadUsers();
        });
      });
  }

  /* ===================================================================== */
  /* 视图：改名审批                                                        */
  /* ===================================================================== */

  function renameStatusBadge(status, label) {
    var cls = { pending: 'warn', approved: 'ok', rejected: 'muted' }[status] || 'muted';
    return '<span class="badge badge--' + cls + '">' + esc(label || status || '—') + '</span>';
  }

  function loadRenames() {
    var st = state.renames.status;
    var url = '/api/admin/renames' + (st ? '?status=' + encodeURIComponent(st) : '');
    API.get(url).then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var list = d.renames || [];
      var pendingCount = typeof d.pending === 'number' ? d.pending : 0;
      setRenameBadge(pendingCount);

      var tabs = [
        ['pending', '待审核（' + pendingCount + '）'],
        ['approved', '已通过'],
        ['rejected', '已拒绝'],
        ['', '全部']
      ].map(function (t) {
        return '<button type="button" class="abtn ' + (st === t[0] ? 'abtn--primary' : 'abtn--ghost') + ' abtn--sm" data-act="rename-status" data-status="' + esc(t[0]) + '">' + esc(t[1]) + '</button>';
      }).join('');

      var rows = list.map(function (r) {
        var ib = IDENTITY_BADGE[r.identity] || ['muted', r.identity || '—'];
        var applicantCell = '<span class="cell-title">' + esc(r.username || '—') + '</span>' +
          '<span class="cell-sub">' + esc(r.studentId || '—') + '</span>' +
          '<span class="badge badge--' + ib[0] + '">' + esc(ib[1]) + '</span>' +
          (r.identityLabel && r.identityLabel !== ib[1] ? '<span class="cell-sub">' + esc(r.identityLabel) + '</span>' : '') +
          (r.userStatus === 'banned' ? '<span class="cell-sub">账号已封禁</span>' : '');

        var reviewCell = (r.reviewedByName || r.reviewedAt)
          ? '<span class="cell-title">' + esc(r.reviewedByName || '—') + '</span>' +
            '<span class="cell-sub">' + fmtDate(r.reviewedAt) + '</span>' +
            (r.reviewNote ? '<span class="cell-sub">备注：' + esc(r.reviewNote) + '</span>' : '')
          : '—';

        var actCell = r.status === 'pending'
          ? '<div class="cell-actions">' +
              '<button type="button" class="abtn abtn--primary abtn--sm" data-act="rename-approve" data-id="' + esc(r.id) + '" data-name="' + esc(r.oldName) + '" data-new="' + esc(r.newName) + '">通过</button>' +
              '<button type="button" class="abtn abtn--danger abtn--sm" data-act="rename-reject" data-id="' + esc(r.id) + '" data-name="' + esc(r.oldName) + '" data-new="' + esc(r.newName) + '">拒绝</button>' +
            '</div>'
          : '—';

        return '<tr>' +
          '<td>' + applicantCell + '</td>' +
          '<td>' + esc(r.oldName || '—') + ' → <strong>' + esc(r.newName || '—') + '</strong></td>' +
          '<td>' + esc(r.reason || '—') + '</td>' +
          '<td>' + fmtDate(r.createdAt) + '</td>' +
          '<td>' + renameStatusBadge(r.status, r.statusLabel) + '</td>' +
          '<td>' + reviewCell + '</td>' +
          '<td>' + actCell + '</td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>改名审批</h2><p>共 ' + d.total + ' 条 · 用户提交改名申请后需管理员审核通过，才会同步更新账号姓名、已发布条目展示名与注册名单</p></div>' +
            '<div class="admin-toolbar">' + tabs + '</div></div>' +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:1080px">' +
            '<thead><tr><th>申请人</th><th>改名</th><th>理由</th><th>申请时间</th><th>状态</th><th>审核信息</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="7">没有符合条件的改名申请</td></tr>') + '</tbody>' +
          '</table></div>' +
          '<p class="panel-note" style="margin-top:10px">通过前会再次校验注册名单 / 用户重名，冲突时需拒绝并让申请人更换姓名；审核结果会以站内消息通知申请人并写入操作日志。</p>' +
        '</section>';
    });
  }

  function openRenameRejectModal(btn) {
    var id = btn.getAttribute('data-id');
    var oldName = btn.getAttribute('data-name');
    var newName = btn.getAttribute('data-new');
    openModal('拒绝改名申请',
      '<p class="panel-note">申请人申请将姓名由「' + esc(oldName) + '」改为「' + esc(newName) + '」。拒绝后申请人可更换姓名重新提交。</p>' +
      '<label>拒绝原因（可选，最多 200 字）<textarea name="note" maxlength="200" rows="3" placeholder="例如：新姓名与注册名单中的其他人员重名，请更换姓名后重新提交"></textarea></label>',
      function (body) {
        var ta = body.querySelector('textarea');
        var note = ta ? ta.value.trim() : '';
        return API.patch('/api/admin/renames/' + encodeURIComponent(id), { action: 'reject', note: note }).then(function (res) {
          if (!res.ok) throw new Error(res.message || '操作失败');
          toast('已拒绝该改名申请');
          loadRenames();
        });
      });
  }

  /* ===================================================================== */
  /* 视图：注册名单                                                        */
  /* ===================================================================== */

  function rosterKindBadge(kind) {
    var map = { student: ['user', '学生'], staff: ['admin', '校园员工'], admin: ['super', '教职工 / 职能部门'] };
    var m = map[kind] || ['muted', kind || '—'];
    return '<span class="badge badge--' + m[0] + '">' + m[1] + '</span>';
  }

  /** 名单筛选条件 → 查询串（列表与 CSV 导出共用） */
  function rosterFilterQuery(q) {
    var params = [];
    if (q.q) params.push('q=' + encodeURIComponent(q.q));
    if (q.kind) params.push('kind=' + encodeURIComponent(q.kind));
    if (q.role) params.push('role=' + encodeURIComponent(q.role));
    if (q.status) params.push('status=' + encodeURIComponent(q.status));
    return params.length ? '?' + params.join('&') : '';
  }

  function loadRoster() {
    var q = state.roster;

    API.get('/api/admin/roster' + rosterFilterQuery(q)).then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var s = d.stats || { total: 0, used: 0, unused: 0 };
      var canManage = can('admin:roster:manage');

      var rows = (d.roster || []).map(function (r) {
        var statusCell = r.usedBy
          ? '<span class="badge badge--ok">已注册</span><span class="cell-sub">' + fmtDate(r.usedAt) + '</span>'
          : '<span class="badge badge--muted">未注册</span>';
        var action = r.usedBy
          ? '<span class="cell-sub">已绑定账号</span>'
          : '<button type="button" class="abtn abtn--danger abtn--sm" data-act="delete-roster" data-id="' + esc(r.id) + '" data-name="' + esc(r.name) + '" data-code="' + esc(r.code) + '">删除</button>';
        return '<tr>' +
          '<td><span class="cell-title">' + esc(r.name) + '</span><span class="cell-sub">' + esc(r.dept || '—') + '</span></td>' +
          '<td><span class="cell-id">' + esc(r.code) + '</span></td>' +
          '<td>' + rosterKindBadge(r.kind) + '</td>' +
          '<td>' + esc(r.title || '—') + '</td>' +
          '<td>' + roleBadge(r.role) + '</td>' +
          '<td>' + statusCell + '</td>' +
          '<td><div class="cell-actions">' + action + '</div></td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="stat-grid">' +
          statCard('名单总数', s.total, '预设名单 + 后台新增') +
          statCard('已注册', s.used, '已完成注册并绑定账号') +
          statCard('未注册', s.unused, '仍可作为注册凭证') +
        '</section>' +
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>注册名单</h2><p>共 ' + d.total + ' 条 · 姓名与 11 位学号 / 工号同时匹配才可注册</p></div>' +
            (canManage
              ? '<div class="panel-head-side">' +
                  '<button type="button" class="abtn abtn--primary abtn--sm" data-act="roster-add">＋ 新增名单</button>' +
                  '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="roster-import">批量导入</button>' +
                  '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="roster-export">导出 CSV</button>' +
                '</div>'
              : '') +
          '</div>' +
          '<form class="admin-toolbar" id="roster-filter">' +
            '<input name="q" placeholder="搜索姓名 / 学号工号 / 院系部门" value="' + esc(q.q) + '">' +
            '<select name="kind" aria-label="按身份类别筛选">' +
              '<option value="">全部身份类别</option>' +
              Object.keys(ROSTER_KINDS).map(function (k) {
                return '<option value="' + k + '"' + (q.kind === k ? ' selected' : '') + '>' + ROSTER_KINDS[k] + '</option>';
              }).join('') +
            '</select>' +
            '<select name="role" aria-label="按账号角色筛选">' +
              '<option value="">全部账号角色</option>' +
              ['user', 'admin', 'superadmin'].map(function (r) {
                return '<option value="' + r + '"' + (q.role === r ? ' selected' : '') + '>' + ROLE_LABELS[r] + '</option>';
              }).join('') +
            '</select>' +
            '<select name="status" aria-label="按注册状态筛选">' +
              '<option value="">全部状态</option>' +
              '<option value="unused"' + (q.status === 'unused' ? ' selected' : '') + '>未注册</option>' +
              '<option value="used"' + (q.status === 'used' ? ' selected' : '') + '>已注册</option>' +
            '</select>' +
            '<button type="submit" class="abtn abtn--primary abtn--sm">筛选</button>' +
            '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="reset-roster">重置</button>' +
          '</form>' +
          '<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table" style="min-width:840px">' +
            '<thead><tr><th>姓名 / 院系部门</th><th>学号 / 工号</th><th>身份类别</th><th>具体身份</th><th>注册角色</th><th>状态</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="7">没有符合条件的名单记录</td></tr>') + '</tbody>' +
          '</table></div>' +
          '<p class="panel-note" style="margin-top:10px">注册时必须「姓名 + 11 位学号 / 工号」同时命中名单。身份类别（学生 / 校园员工 / 教职工·职能部门）与账号角色（普通用户 / 管理员）分开设置：新增时可按类别给出默认角色，也可手动指定为管理员或普通用户；超级管理员仅由系统预设，不能通过名单新增。</p>' +
        '</section>';
    });
  }

  function openRosterModal() {
    var canRole = can('admin:role:manage');
    openModal('新增注册名单',
      '<label>姓名<input name="name" maxlength="20" placeholder="2–20 个字符，需与证件一致"></label>' +
      '<label>学号 / 工号<input name="code" inputmode="numeric" maxlength="11" placeholder="11 位数字"></label>' +
      '<label>身份类别<select name="kind">' +
        '<option value="student">学生</option>' +
        '<option value="staff">校园员工（快递员 / 保洁员 / 保安等）</option>' +
        '<option value="admin">教职工 / 职能部门（辅导员 / 学院教务 / 行政人员）</option>' +
      '</select></label>' +
      '<label>账号角色<select name="role"' + (canRole ? '' : ' disabled') + '>' +
        '<option value="user">普通用户（用户）</option>' +
        (canRole ? '<option value="admin">管理员</option>' : '') +
      '</select></label>' +
      (canRole ? '' : '<p class="panel-note">只有超级管理员可新增管理员名单，当前新增账号默认角色为普通用户。</p>') +
      '<label>具体身份<input name="title" maxlength="20" placeholder="如 学生 / 快递员 / 辅导员，留空按类别自动填写"></label>' +
      '<label>院系 / 部门<input name="dept" maxlength="30" placeholder="如 计算机学院 / 后勤保障部，可留空"></label>',
      function (body) {
        var name = body.querySelector('[name="name"]').value.trim();
        var code = body.querySelector('[name="code"]').value.trim();
        var kind = body.querySelector('[name="kind"]').value;
        var role = canRole ? body.querySelector('[name="role"]').value : 'user';
        var title = body.querySelector('[name="title"]').value.trim();
        var dept = body.querySelector('[name="dept"]').value.trim();
        if (name.length < 2 || name.length > 20) return fail('姓名长度需为 2–20 个字符');
        if (!/^\d{11}$/.test(code)) return fail('学号 / 工号需为 11 位数字');
        if (['user', 'admin'].indexOf(role) === -1) return fail('账号角色仅支持普通用户或管理员');
        if (title.length > 20) return fail('具体身份不能超过 20 个字符');
        if (dept.length > 30) return fail('院系 / 部门不能超过 30 个字符');
        return API.post('/api/admin/roster', { name: name, code: code, kind: kind, role: role, title: title, dept: dept }).then(function (res) {
          if (!res.ok) return fail(res.message || '新增失败');
          toast('已加入注册名单：' + name + '（' + ROLE_LABELS[role] + '）');
          loadRoster();
        });
      });
    // 身份类别切换时给账号角色一个默认值：学生 / 校园员工 → 普通用户；教职工 / 职能部门 → 管理员（仅超管可选，仍可手动改）
    var mbody = el('admin-modal-body');
    var kindSel = mbody && mbody.querySelector('[name="kind"]');
    var roleSel = mbody && mbody.querySelector('[name="role"]');
    if (kindSel && roleSel) {
      kindSel.addEventListener('change', function () {
        roleSel.value = canRole && kindSel.value === 'admin' ? 'admin' : 'user';
      });
    }
  }

  /* ---------- 注册名单：批量导入 / CSV 导出 ---------- */

  var KIND_ALIASES = {
    '学生': 'student', 'student': 'student',
    '校园员工': 'staff', '员工': 'staff', 'staff': 'staff',
    '教职工': 'admin', '职能部门': 'admin', 'admin': 'admin',
    '教职工 / 职能部门': 'admin', '教职工/职能部门': 'admin',
    '职能部门 / 教职工': 'admin', '教职工·职能部门': 'admin'
  };
  var ROLE_ALIASES = {
    '普通用户': 'user', '用户': 'user', 'user': 'user',
    '管理员': 'admin', '管理': 'admin', 'admin': 'admin'
  };

  /** 批量导入文本解析：每行 2–6 列（逗号兼容中英文或 Tab）；返回 { rows, badLine } */
  function parseRosterRows(raw) {
    var lines = String(raw || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var rows = [];
    var badLine = null;
    for (var i = 0; i < lines.length; i += 1) {
      var cols = lines[i].split(/\t|,|，/).map(function (s) { return s.trim(); });
      if (cols.length < 2 || cols.length > 6) { badLine = i + 1; break; }
      var kindRaw = cols[2] || '';
      var roleRaw = cols[5] || '';
      rows.push({
        name: cols[0] || '',
        code: cols[1] || '',
        kind: kindRaw ? (KIND_ALIASES[kindRaw] || kindRaw) : '',
        title: cols[3] || '',
        dept: cols[4] || '',
        role: roleRaw ? (ROLE_ALIASES[roleRaw] || roleRaw) : ''
      });
    }
    return { rows: rows, badLine: badLine };
  }

  function openRosterImportModal() {
    openModal('批量导入注册名单',
      '<p class="panel-note">每行一条，列之间用逗号（中英文均可）或 Tab 分隔：姓名,学号/工号,身份类别,具体身份,院系部门,账号角色；后 4 列可省略。</p>' +
      '<label>名单数据<textarea name="rows" rows="10" placeholder="每行：姓名,学号/工号,身份类别,具体身份,院系部门,账号角色（如：周予安,20260000002,学生,学生,计算机学院,普通用户）"></textarea></label>' +
      '<p class="panel-note">身份类别：学生 / 校园员工 / 教职工（职能部门）；账号角色：普通用户 / 管理员（留空按身份类别默认）。单次最多 500 行，不合法的行会被跳过并在结果中列出。</p>',
      function (body) {
        var parsed = parseRosterRows(body.querySelector('[name="rows"]').value);
        if (parsed.badLine) return fail('第 ' + parsed.badLine + ' 行格式不正确：每行需 2–6 列（姓名,学号/工号,身份类别,具体身份,院系部门,账号角色）');
        if (!parsed.rows.length) return fail('请至少填写一行名单数据');
        if (parsed.rows.length > 500) return fail('单次最多导入 500 行，请分批提交');
        return API.post('/api/admin/roster/import', { rows: parsed.rows }).then(function (res) {
          if (!res.ok) return fail(res.message || '导入失败');
          var d = res.data || {};
          var skipped = d.skipped || [];
          var created = d.created || 0;
          toast('导入完成：成功 ' + created + ' 条' + (skipped.length ? '，跳过 ' + skipped.length + ' 条' : ''));
          loadRoster();
          if (skipped.length) {
            var html = '<p class="panel-note">成功导入 ' + created + ' 条，跳过 ' + skipped.length + ' 条' +
              (skipped.length > 50 ? '（仅列出前 50 条）' : '') + '：</p>' +
              '<ul class="import-skipped">' + skipped.slice(0, 50).map(function (s) {
                return '<li>第 ' + esc(s.index) + ' 行 ' + esc(s.name || '（无姓名）') + ' ' + esc(s.code || '（无编码）') + '：' + esc(s.reason) + '</li>';
              }).join('') + '</ul>';
            // 等当前弹窗关闭后再弹出结果明细
            global.setTimeout(function () { openModal('批量导入结果', html); }, 0);
          }
        });
      });
  }

  function csvCell(v) {
    var s = String(v === null || v === undefined ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** 按当前筛选条件导出注册名单 CSV（UTF-8 BOM，Excel 直接打开不乱码） */
  function exportRosterCsv() {
    API.get('/api/admin/roster' + rosterFilterQuery(state.roster)).then(function (res) {
      if (!res.ok) { toast(res.message || '导出失败', true); return; }
      var list = (res.data && res.data.roster) || [];
      var header = ['姓名', '学号/工号', '身份类别', '具体身份', '院系部门', '账号角色', '注册状态', '注册时间'];
      var lines = [header.map(csvCell).join(',')];
      list.forEach(function (r) {
        lines.push([
          r.name, r.code, r.kindLabel || r.kind, r.title || '', r.dept || '',
          ROLE_LABELS[r.role] || r.role, r.usedBy ? '已注册' : '未注册',
          r.usedBy ? fmtDate(r.usedAt) : ''
        ].map(csvCell).join(','));
      });
      var csv = '\ufeff' + lines.join('\r\n');
      var blob = new global.Blob([csv], { type: 'text/csv;charset=utf-8' });
      var url = global.URL.createObjectURL(blob);
      var d = new Date();
      var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
      var a = doc.createElement('a');
      a.href = url;
      a.download = '注册名单-' + stamp + '.csv';
      doc.body.appendChild(a);
      a.click();
      doc.body.removeChild(a);
      global.setTimeout(function () { global.URL.revokeObjectURL(url); }, 1500);
      toast('已导出 ' + list.length + ' 条注册名单');
    });
  }

  /* ===================================================================== */
  /* 视图：内容审核                                                        */
  /* ===================================================================== */

  function allStatuses() {
    var list = [];
    if (state.meta && state.meta.statuses) {
      Object.keys(state.meta.statuses).forEach(function (t) {
        state.meta.statuses[t].forEach(function (s) { if (list.indexOf(s) === -1) list.push(s); });
      });
    }
    return list;
  }

  function loadItems() {
    var q = state.items;
    var url = '/api/admin/items?page=' + q.page + '&limit=' + q.limit;
    if (q.type) url += '&type=' + encodeURIComponent(q.type);
    if (q.status) url += '&status=' + encodeURIComponent(q.status);
    if (q.q) url += '&q=' + encodeURIComponent(q.q);
    if (q.anonymous) url += '&anonymous=1';

    API.get(url).then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var statuses = (state.meta && state.meta.statuses) || {};

      var tabs = [['', '全部'], ['lost', '失物招领'], ['errand', '跑腿任务'], ['idle', '校园闲置']].map(function (t) {
        return '<button type="button" class="abtn ' + (q.type === t[0] ? 'abtn--primary' : 'abtn--ghost') + ' abtn--sm" data-act="item-type" data-type="' + t[0] + '">' + t[1] + '</button>';
      }).join('');

      var rows = d.items.map(function (it) {
        var opts = (statuses[it.type] || []).map(function (s) {
          return '<option value="' + esc(s) + '"' + (it.status === s ? ' selected' : '') + '>' + esc(s) + '</option>';
        }).join('');
        // 匿名发布：前台只见「匿名同学」，后台始终展示真实发布者、学号 / 工号与身份，便于审核追责
        var ownerCell = it.anonymous
          ? '<span class="badge badge--warn">匿名发布</span>' +
            '<span class="cell-sub">实际：' + esc(it.owner || '—') + '</span>' +
            '<span class="cell-sub">' + esc(it.ownerStudentId || '—') + (it.ownerIdentityLabel ? ' · ' + esc(it.ownerIdentityLabel) : '') + '</span>'
          : esc(it.owner || '—');
        return '<tr>' +
          '<td><span class="cell-id">' + esc(it.id) + '</span></td>' +
          '<td><a class="cell-title" href="detail.html?type=' + esc(it.type) + '&id=' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a>' +
            '<span class="cell-sub">' + esc(it.category || '') + ' · ' + esc(it.place || '校园内') + '</span></td>' +
          '<td>' + esc(TYPE_LABELS[it.type] || it.type) + '</td>' +
          '<td>' + ownerCell + '</td>' +
          '<td>' + itemStatusBadge(it.status) + '</td>' +
          '<td><div class="cell-actions">' +
            '<select class="admin-inline-select" data-item-status="' + esc(it.id) + '" aria-label="修改状态">' + opts + '</select>' +
            '<button type="button" class="abtn abtn--danger abtn--sm" data-act="delete-item" data-id="' + esc(it.id) + '" data-title="' + esc(it.title) + '">删除</button>' +
          '</div></td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>内容审核</h2><p>共 ' + d.total + ' 条 · 管理员可直接修改状态或删除违规内容</p></div>' +
            '<div class="admin-toolbar">' + tabs + '</div></div>' +
          '<form class="admin-toolbar" id="item-filter" style="margin-bottom:14px">' +
            '<input name="q" placeholder="搜索标题 / 发布者 / 编号" value="' + esc(q.q) + '">' +
            '<select name="status" aria-label="按状态筛选">' +
              '<option value="">全部状态</option>' +
              allStatuses().map(function (s) {
                return '<option value="' + esc(s) + '"' + (q.status === s ? ' selected' : '') + '>' + esc(s) + '</option>';
              }).join('') +
            '</select>' +
            '<label class="check-line"><input type="checkbox" name="anonymous"' + (q.anonymous ? ' checked' : '') + '><span>只看匿名发布</span></label>' +
            '<button type="submit" class="abtn abtn--primary abtn--sm">筛选</button>' +
            '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="reset-items">重置</button>' +
          '</form>' +
          '<div class="admin-table-wrap"><table class="admin-table">' +
            '<thead><tr><th>编号</th><th>标题</th><th>类型</th><th>发布者（含真实身份）</th><th>状态</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="6">没有符合条件的内容</td></tr>') + '</tbody>' +
          '</table></div>' +
          pager(d.total, q.page, q.limit) +
          '<p class="panel-note" style="margin-top:10px">后台直接改状态只做审核用途（例如下架违规内容），不会触发积分结算；积分结算请由发布者在详情页完成。匿名发布的内容仅管理后台可见真实发布者与学号 / 工号，前台只显示「匿名同学」。</p>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：评价管理                                                        */
  /* ===================================================================== */

  function loadRatings() {
    API.get('/api/admin/ratings').then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data || {};
      var list = d.ratings || [];
      var rows = list.map(function (r) {
        var score = Number(r.score) || 0;
        return '<tr>' +
          '<td>' + fmtDate(r.createdAt) + '</td>' +
          '<td><span class="cell-title">' + esc(r.itemTitle || r.itemId || '—') + '</span>' +
            '<span class="cell-sub">' + esc(r.itemId || '') + '</span></td>' +
          '<td>' + esc(r.fromName || '—') + (r.fromStudentId ? '<span class="cell-sub">' + esc(r.fromStudentId) + '</span>' : '') + '</td>' +
          '<td>' + esc(r.toName || '—') + (r.toStudentId ? '<span class="cell-sub">' + esc(r.toStudentId) + '</span>' : '') + '</td>' +
          '<td><span class="badge badge--' + (score >= 4 ? 'ok' : 'warn') + '">' + score.toFixed(1) + ' 星</span></td>' +
          '<td>' + esc(r.comment || '—') + '</td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>评价管理</h2><p>共 ' + (d.total != null ? d.total : list.length) +
            ' 条 · 展示真实评价双方姓名，便于核实交易与信用纠纷</p></div></div>' +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:780px">' +
            '<thead><tr><th>时间</th><th>条目</th><th>评价人</th><th>被评价人</th><th>评分</th><th>评语</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="6">暂无信用评价</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：反馈处理                                                        */
  /* ===================================================================== */

  function loadFeedback() {
    var qs = [];
    if (state.feedback.status) qs.push('status=' + encodeURIComponent(state.feedback.status));
    if (state.feedback.from) qs.push('from=' + encodeURIComponent(state.feedback.from));
    if (state.feedback.to) qs.push('to=' + encodeURIComponent(state.feedback.to));
    var url = '/api/admin/feedback' + (qs.length ? '?' + qs.join('&') : '');    API.get(url).then(function (res) {
      if (!res.ok) return renderError(res);
      var list = res.data.feedback || [];

      var tabs = [''].concat(FB_STATUSES).map(function (s) {
        var label = s || '全部';
        return '<button type="button" class="abtn ' + (state.feedback.status === s ? 'abtn--primary' : 'abtn--ghost') + ' abtn--sm" data-act="fb-status" data-status="' + esc(s) + '">' + esc(label) + '</button>';
      }).join('');

      var cards = list.map(function (f) {
        var opts = FB_STATUSES.map(function (s) {
          return '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + s + '</option>';
        }).join('');
        return '<article class="fb-card">' +
          '<div class="fb-head">' +
            '<div class="fb-who"><strong>' + esc(f.name || '匿名同学') + '</strong>' +
              ' · ' + esc(f.type || '其他') +
              (f.contact ? ' · ' + esc(f.contact) : '') +
              '<br>' + fmtDate(f.date) + '</div>' +
            fbStatusBadge(f.status) +
          '</div>' +
          '<p class="fb-content">' + esc(f.content) + '</p>' +
          '<div class="fb-reply-box">' +
            '<textarea data-fb-reply placeholder="填写回复内容，保存后会通知提交者…">' + esc(f.reply || '') + '</textarea>' +
            '<div class="fb-actions">' +
              '<select class="admin-inline-select" data-fb-status aria-label="反馈状态">' + opts + '</select>' +
              '<button type="button" class="abtn abtn--primary abtn--sm" data-act="save-feedback" data-id="' + esc(f.id) + '">保存处理</button>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>反馈处理</h2><p>共 ' + list.length + ' 条 · 回复后会自动向提交者发送站内消息</p></div>' +
            '<div class="admin-toolbar">' + tabs + '</div></div>' +
          dateFilterForm('feedback-filter', state.feedback) +
          '<div class="fb-list">' + (cards || '<div class="admin-empty">这里还没有反馈</div>') + '</div>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：操作日志                                                        */
  /* ===================================================================== */

  /** 反馈 / 日志共用的起止日期筛选栏 */
  function dateFilterForm(id, range) {
    return '<form class="admin-toolbar" id="' + id + '" style="margin-bottom:14px">' +
      '<label class="admin-field">起始日期<input type="date" name="from" value="' + esc(range.from || '') + '" aria-label="起始日期"></label>' +
      '<label class="admin-field">结束日期<input type="date" name="to" value="' + esc(range.to || '') + '" aria-label="结束日期"></label>' +
      '<button type="submit" class="abtn abtn--primary abtn--sm">筛选</button>' +
      '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="reset-' + id.replace('-filter', '') + '">重置</button>' +
      '</form>';
  }

  function loadLogs() {
    var qs = ['limit=100'];
    if (state.logs.from) qs.push('from=' + encodeURIComponent(state.logs.from));
    if (state.logs.to) qs.push('to=' + encodeURIComponent(state.logs.to));
    API.get('/api/admin/logs?' + qs.join('&')).then(function (res) {
      if (!res.ok) return renderError(res);
      var logs = res.data.logs || [];
      var rows = logs.map(function (l) {
        var detail = '';
        if (l.detail) {
          try {
            var obj = JSON.parse(l.detail);
            detail = Object.keys(obj).map(function (k) { return k + ': ' + (typeof obj[k] === 'object' ? JSON.stringify(obj[k]) : obj[k]); }).join(' · ');
          } catch (e) { detail = String(l.detail); }
        }
        return '<tr>' +
          '<td>' + fmtDate(l.date) + '</td>' +
          '<td>' + esc(l.actorName || 'system') + ' ' + roleBadge(l.actorRole === 'system' ? 'user' : l.actorRole) + '</td>' +
          '<td>' + esc(logActionLabel(l.action)) + '</td>' +
          '<td><span class="cell-id">' + esc(l.targetType || '—') + ' / ' + esc(l.targetId || '—') + '</span></td>' +
          '<td>' + esc(detail || '—') + '</td>' +
          '</tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>操作日志</h2><p>最近 100 条 · 仅管理员可见</p></div></div>' +
          dateFilterForm('logs-filter', state.logs) +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:760px">' +
            '<thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>对象</th><th>详情</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="5">暂无操作记录</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：权限说明                                                        */
  /* ===================================================================== */

  function loadRoles() {
    API.get('/api/meta/permissions').then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var perm = d.permissions || [];

      var cards =
        '<div class="role-card"><h3>' + roleBadge('user') + '</h3><p>浏览、搜索；发布失物 / 跑腿 / 闲置；认领、接单、购买、收藏；查看积分流水；提交反馈。</p></div>' +
        '<div class="role-card"><h3>' + roleBadge('admin') + '</h3><p>包含普通用户全部能力，另可：审核并下架 / 恢复任意内容、封禁或解封普通用户、调整积分、处理反馈、维护注册名单（学号 / 工号）、查看运营统计与操作日志。</p></div>' +
        '<div class="role-card"><h3>' + roleBadge('superadmin') + '</h3><p>包含管理员全部能力，另可：任命 / 撤销管理员、修改用户角色、删除用户。不能修改自己的角色、封禁或删除超级管理员。</p></div>';

      var rows = perm.map(function (p) {
        var chips = p.roles.map(function (r) { return roleBadge(r); }).join('');
        return '<tr><td><span class="cell-title">' + esc(p.label) + '</span><span class="cell-sub">' + esc(p.key) + '</span></td>' +
          '<td><div class="perm-allow">' + chips + '</div></td></tr>';
      }).join('');

      el('admin-view').innerHTML =
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>三级角色</h2><p>所有权限均在后端中间件二次校验，前端隐藏按钮只是体验优化</p></div></div>' +
          '<div class="role-grid">' + cards + '</div>' +
        '</section>' +
        '<section class="admin-panel">' +
          '<div class="panel-head"><div><h2>权限矩阵</h2><p>接口：GET /api/meta/permissions</p></div></div>' +
          '<div class="admin-table-wrap"><table class="admin-table" style="min-width:520px">' +
            '<thead><tr><th>权限</th><th>允许的角色</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table></div>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 事件处理                                                              */
  /* ===================================================================== */

  function viewClick(e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');

    if (act === 'goto') { switchView(t.getAttribute('data-view')); return; }

    if (act === 'page') {
      var target = t.getAttribute('data-target');
      var page = parseInt(t.getAttribute('data-page'), 10);
      if (!state[target] || !(page >= 1)) return;
      state[target].page = page;
      if (target === 'users') loadUsers(); else loadItems();
      return;
    }

    if (act === 'reset-users') {
      state.users = { page: 1, limit: 10, q: '', role: '', identity: '', status: '' };
      loadUsers();
      return;
    }

    if (act === 'reset-items') {
      state.items = { page: 1, limit: 10, type: '', status: '', q: '', anonymous: false };
      loadItems();
      return;
    }

    if (act === 'roster-add') { openRosterModal(); return; }

    if (act === 'roster-import') { openRosterImportModal(); return; }

    if (act === 'roster-export') { exportRosterCsv(); return; }

    if (act === 'reset-roster') {
      state.roster = { q: '', kind: '', role: '', status: '' };
      loadRoster();
      return;
    }

    if (act === 'delete-roster') {
      var rname = t.getAttribute('data-name');
      var rcode = t.getAttribute('data-code');
      if (!global.confirm('确认从注册名单中删除「' + rname + '（' + rcode + '）」？删除后该姓名与学号 / 工号将无法注册。')) return;
      API.del('/api/admin/roster/' + encodeURIComponent(t.getAttribute('data-id'))).then(function (res) {
        toast(res.ok ? '已从注册名单移除' : (res.message || '删除失败'), !res.ok);
        if (res.ok) loadRoster();
      });
      return;
    }

    if (act === 'item-type') {
      state.items.type = t.getAttribute('data-type') || '';
      state.items.status = '';
      state.items.page = 1;
      loadItems();
      return;
    }

    if (act === 'ban' || act === 'unban') {
      var next = act === 'unban' ? 'active' : 'banned';
      var uname = t.getAttribute('data-name');
      var msg = next === 'banned'
        ? '确认封禁「' + uname + '」？封禁后该用户将立即无法登录和进行任何操作。'
        : '确认解封「' + uname + '」？解封后该用户可以重新登录。';
      if (!global.confirm(msg)) return;
      API.patch('/api/admin/users/' + encodeURIComponent(t.getAttribute('data-id')), { status: next }).then(function (res) {
        toast(res.ok ? (next === 'banned' ? '已封禁该用户' : '已解封该用户') : (res.message || '操作失败'), !res.ok);
        if (res.ok) loadUsers();
      });
      return;
    }

    if (act === 'delete-user') {
      var dname = t.getAttribute('data-name');
      if (!global.confirm('确认删除用户「' + dname + '」？该操作不可恢复，其发布的内容会保留但不再归属任何人。')) return;
      API.del('/api/admin/users/' + encodeURIComponent(t.getAttribute('data-id'))).then(function (res) {
        toast(res.ok ? '用户已删除' : (res.message || '删除失败'), !res.ok);
        if (res.ok) loadUsers();
      });
      return;
    }

    if (act === 'points') { openPointsModal(t); return; }

    if (act === 'delete-item') {
      if (!global.confirm('确认删除内容「' + t.getAttribute('data-title') + '」？该操作不可恢复。')) return;
      API.del('/api/admin/items/' + encodeURIComponent(t.getAttribute('data-id'))).then(function (res) {
        toast(res.ok ? '内容已删除' : (res.message || '删除失败'), !res.ok);
        if (res.ok) loadItems();
      });
      return;
    }

    if (act === 'rename-status') {
      state.renames.status = t.getAttribute('data-status') || '';
      loadRenames();
      return;
    }

    if (act === 'rename-approve') {
      var rid = t.getAttribute('data-id');
      var oldName = t.getAttribute('data-name');
      var newName = t.getAttribute('data-new');
      if (!global.confirm('确认通过「' + oldName + '」的改名申请？通过后姓名将更新为「' + newName + '」，并同步已发布内容与注册名单。')) return;
      API.patch('/api/admin/renames/' + encodeURIComponent(rid), { action: 'approve' }).then(function (res) {
        toast(res.ok ? '已通过改名申请，用户姓名已更新' : (res.message || '操作失败'), !res.ok);
        if (res.ok) loadRenames();
      });
      return;
    }

    if (act === 'rename-reject') { openRenameRejectModal(t); return; }

    if (act === 'fb-status') {
      state.feedback.status = t.getAttribute('data-status') || '';
      loadFeedback();
      return;
    }

    if (act === 'reset-feedback') {
      state.feedback = { status: '', from: '', to: '' };
      loadFeedback();
      return;
    }

    if (act === 'reset-logs') {
      state.logs = { from: '', to: '' };
      loadLogs();
      return;
    }

    if (act === 'save-feedback') {
      var card = t.closest('.fb-card');
      if (!card) return;
      var reply = card.querySelector('[data-fb-reply]').value.trim();
      var status = card.querySelector('[data-fb-status]').value;
      if (status === '已回复' && reply.length < 2) { toast('标记为已回复时请填写回复内容', true); return; }
      if (reply.length === 1) { toast('回复内容至少 2 个字符', true); return; }
      API.patch('/api/admin/feedback/' + encodeURIComponent(t.getAttribute('data-id')), { status: status, reply: reply }).then(function (res) {
        toast(res.ok ? '反馈已保存' : (res.message || '保存失败'), !res.ok);
        if (res.ok) loadFeedback();
      });
    }
  }

  function viewChange(e) {
    var t = e.target;

    if (t.matches && t.matches('[data-role-select]')) {
      var id = t.getAttribute('data-role-select');
      var name = t.getAttribute('data-username');
      var role = t.value;
      if (!global.confirm('确认将「' + name + '」的角色修改为「' + (ROLE_LABELS[role] || role) + '」？')) { loadUsers(); return; }
      API.patch('/api/admin/users/' + encodeURIComponent(id), { role: role }).then(function (res) {
        toast(res.ok ? '角色已更新' : (res.message || '修改失败'), !res.ok);
        loadUsers();
      });
      return;
    }

    if (t.matches && t.matches('[data-item-status]')) {
      var itemId = t.getAttribute('data-item-status');
      API.patch('/api/admin/items/' + encodeURIComponent(itemId), { status: t.value }).then(function (res) {
        toast(res.ok ? '状态已更新' : (res.message || '修改失败'), !res.ok);
        if (res.ok) loadItems();
      });
    }
  }

  function viewSubmit(e) {
    var form = e.target;
    if (form.id === 'user-filter') {
      e.preventDefault();
      state.users.q = form.elements.q.value.trim();
      state.users.identity = form.elements.identity.value;
      state.users.role = form.elements.role.value;
      state.users.status = form.elements.status.value;
      state.users.page = 1;
      loadUsers();
      return;
    }
    if (form.id === 'item-filter') {
      e.preventDefault();
      state.items.q = form.elements.q.value.trim();
      state.items.status = form.elements.status.value;
      state.items.anonymous = !!(form.elements.anonymous && form.elements.anonymous.checked);
      state.items.page = 1;
      loadItems();
      return;
    }
    if (form.id === 'roster-filter') {
      e.preventDefault();
      state.roster.q = form.elements.q.value.trim();
      state.roster.kind = form.elements.kind.value;
      state.roster.role = form.elements.role.value;
      state.roster.status = form.elements.status.value;
      loadRoster();
      return;
    }
    if (form.id === 'feedback-filter') {
      e.preventDefault();
      state.feedback.from = form.elements.from.value;
      state.feedback.to = form.elements.to.value;
      loadFeedback();
      return;
    }
    if (form.id === 'logs-filter') {
      e.preventDefault();
      state.logs.from = form.elements.from.value;
      state.logs.to = form.elements.to.value;
      loadLogs();
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
