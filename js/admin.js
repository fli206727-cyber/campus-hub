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
    users: { page: 1, limit: 10, q: '', role: '', status: '' },
    items: { page: 1, limit: 10, type: '', status: '', q: '' },
    feedback: { status: '' },
    modal: { onOk: null }
  };

  var VIEW_META = {
    overview: { title: '运营概览', eyebrow: 'OVERVIEW' },
    users: { title: '用户管理', eyebrow: 'USERS & ROLES' },
    items: { title: '内容审核', eyebrow: 'CONTENT REVIEW' },
    feedback: { title: '反馈处理', eyebrow: 'FEEDBACK' },
    logs: { title: '操作日志', eyebrow: 'AUDIT LOG' },
    roles: { title: '权限说明', eyebrow: 'ROLE MATRIX' }
  };

  var ROLE_LABELS = { user: '普通用户', admin: '管理员', superadmin: '超级管理员' };
  var TYPE_LABELS = { lost: '失物招领', errand: '跑腿任务', idle: '校园闲置' };
  var FB_STATUSES = ['待处理', '处理中', '已回复', '已关闭'];
  var ACTION_LABELS = {
    'item.status': '修改内容状态',
    'item.delete': '删除内容',
    'user.status': '封禁 / 解封用户',
    'user.role': '修改用户角色',
    'user.points': '调整用户积分',
    'user.delete': '删除用户',
    'feedback.reply': '回复反馈'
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

    switchView('overview');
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
    else if (name === 'items') loadItems();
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
  /* 弹窗                                                                  */
  /* ===================================================================== */

  function openModal(title, bodyHtml, onOk) {
    el('admin-modal-title').textContent = title;
    el('admin-modal-body').innerHTML = bodyHtml;
    el('admin-modal-error').textContent = '';
    state.modal.onOk = onOk;
    el('admin-modal').hidden = false;
  }

  function closeModal() {
    el('admin-modal').hidden = true;
    state.modal.onOk = null;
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

  /* ===================================================================== */
  /* 视图：运营概览                                                        */
  /* ===================================================================== */

  function loadOverview() {
    API.get('/api/admin/stats').then(function (res) {
      if (!res.ok) return renderError(res);
      var s = res.data.stats;
      var recent = res.data.recent || { items: [], logs: [] };

      var html = '<section class="stat-grid">' +
        statCard('注册用户', s.users.total, '活跃 ' + s.users.active + ' · 封禁 ' + s.users.banned + ' · 7 天新增 ' + s.users.newIn7d) +
        statCard('内容总数', s.items.total, '失物 ' + (s.items.byType.lost || 0) + ' · 跑腿 ' + (s.items.byType.errand || 0) + ' · 闲置 ' + (s.items.byType.idle || 0)) +
        statCard('待处理反馈', s.feedback.pending, '反馈总数 ' + s.feedback.total + ' 条') +
        statCard('积分流水', s.points.transactions, '发放 ' + s.points.income + ' · 消耗 ' + s.points.outcome) +
        '</section>';

      var itemRows = (recent.items || []).map(function (it) {
        return '<tr><td><span class="cell-title">' + esc(it.title) + '</span><span class="cell-sub">' + esc(it.id) + ' · ' + TYPE_LABELS[it.type] + '</span></td>' +
          '<td>' + esc(it.owner || '—') + '</td>' +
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
    if (q.status) url += '&status=' + encodeURIComponent(q.status);

    API.get(url).then(function (res) {
      if (!res.ok) return renderError(res);
      var d = res.data;
      var canRole = can('admin:role:manage');
      var canDelete = can('admin:user:delete');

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
          '<div class="panel-head"><div><h2>用户列表</h2><p>共 ' + d.total + ' 位用户 · 支持按姓名 / 学号搜索</p></div></div>' +
          '<form class="admin-toolbar" id="user-filter">' +
            '<input name="q" placeholder="搜索姓名或学号" value="' + esc(q.q) + '">' +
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
          '<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table">' +
            '<thead><tr><th>用户</th><th>角色</th><th>状态</th><th>积分</th><th>发布</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="6">没有符合条件的用户</td></tr>') + '</tbody>' +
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
        return '<tr>' +
          '<td><span class="cell-id">' + esc(it.id) + '</span></td>' +
          '<td><a class="cell-title" href="detail.html?type=' + esc(it.type) + '&id=' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a>' +
            '<span class="cell-sub">' + esc(it.category || '') + ' · ' + esc(it.place || '校园内') + '</span></td>' +
          '<td>' + esc(TYPE_LABELS[it.type] || it.type) + '</td>' +
          '<td>' + esc(it.owner || '—') + '</td>' +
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
            '<button type="submit" class="abtn abtn--primary abtn--sm">筛选</button>' +
            '<button type="button" class="abtn abtn--ghost abtn--sm" data-act="reset-items">重置</button>' +
          '</form>' +
          '<div class="admin-table-wrap"><table class="admin-table">' +
            '<thead><tr><th>编号</th><th>标题</th><th>类型</th><th>发布者</th><th>状态</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rows || '<tr><td colspan="6">没有符合条件的内容</td></tr>') + '</tbody>' +
          '</table></div>' +
          pager(d.total, q.page, q.limit) +
          '<p class="panel-note" style="margin-top:10px">后台直接改状态只做审核用途（例如下架违规内容），不会触发积分结算；积分结算请由发布者在详情页完成。</p>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：反馈处理                                                        */
  /* ===================================================================== */

  function loadFeedback() {
    var url = '/api/admin/feedback' + (state.feedback.status ? '?status=' + encodeURIComponent(state.feedback.status) : '');
    API.get(url).then(function (res) {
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
          '<div class="fb-list">' + (cards || '<div class="admin-empty">这里还没有反馈</div>') + '</div>' +
        '</section>';
    });
  }

  /* ===================================================================== */
  /* 视图：操作日志                                                        */
  /* ===================================================================== */

  function loadLogs() {
    API.get('/api/admin/logs?limit=100').then(function (res) {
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
        '<div class="role-card"><h3>' + roleBadge('admin') + '</h3><p>包含普通用户全部能力，另可：审核并下架 / 恢复任意内容、封禁或解封普通用户、调整积分、处理反馈、查看运营统计与操作日志。</p></div>' +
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
      state.users = { page: 1, limit: 10, q: '', role: '', status: '' };
      loadUsers();
      return;
    }

    if (act === 'reset-items') {
      state.items = { page: 1, limit: 10, type: '', status: '', q: '' };
      loadItems();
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

    if (act === 'fb-status') {
      state.feedback.status = t.getAttribute('data-status') || '';
      loadFeedback();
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
      state.items.page = 1;
      loadItems();
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
