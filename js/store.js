/**
 * store.js — localStorage 统一读写封装 / 登录态 / 积分钱包
 * 暴露单个全局：window.CampusStore
 *
 * 双模式：
 *   · 离线（默认，file:// 直接打开时）—— 所有数据读写 localStorage，保持离线版原样
 *   · 在线（检测到后端 /api/health 时）—— 登录、发布、状态操作走真实接口（CampusAPI），
 *     本地只作为缓存；每次页面加载从 /api/items 与 /api/users/me 拉取最新数据。
 */
(function (global) {
  'use strict';

  var KEYS = {
    seeded: 'campusHub.seeded.v1',
    lost: 'campusHub.lost.v1',
    errands: 'campusHub.errands.v1',
    idle: 'campusHub.idle.v1',
    users: 'campusHub.users.v1',
    session: 'campusHub.session.v1',
    ledger: 'campusHub.ledger.v1',
    favorites: 'campusHub.favorites.v1',
    feedback: 'campusHub.feedback.v1',
    messages: 'campusHub.messages.v1',
    renames: 'campusHub.renames.v1',
    theme: 'campusHub.theme.v1'
  };

  var DEFAULT_USER = {
    id: 'u-lijie',
    username: '李婕',
    studentId: '20260000001',
    password: '20260000001',
    identity: 'admin',
    identityLabel: '超级管理员',
    role: 'superadmin',
    points: 1280,
    credit: 4.9,
    joined: '2024-09-01',
    tasksDone: 12
  };

  var RELOAD_KEY = 'campusHub.syncReload.v1';

  /* ===================================================================== */
  /* 基础读写                                                              */
  /* ===================================================================== */

  function api() { return global.CampusAPI || null; }

  function isOnline() {
    var a = api();
    return !!(a && a.isOnline && a.isOnline());
  }

  /** 等待后端探测完成，返回是否在线 */
  function ensureReady() {
    var a = api();
    if (!a) return Promise.resolve(false);
    return a.detect();
  }

  /** 安全的读取：隐私模式 / 配额异常时返回 fallback，不抛错 */
  function read(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  /** 安全的写入：返回是否成功 */
  function write(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      if (global.CampusUI && global.CampusUI.toast) {
        global.CampusUI.toast('本地存储不可用，本次修改不会被保存', 'warn');
      }
      return false;
    }
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function seedLedger() {
    var rows = [
      { delta: 500, title: '新同学报到礼', type: 'bonus' },
      { delta: 180, title: '完成跑腿 · 代买早餐豆浆油条', type: 'errand' },
      { delta: -60, title: '闲置抵扣 · 宿舍小台灯', type: 'idle' },
      { delta: 260, title: '完成跑腿 · 晚课代取生鲜', type: 'errand' },
      { delta: -90, title: '闲置抵扣 · 复古手账本', type: 'idle' },
      { delta: 490, title: '悬赏入账 · 找回一卡通', type: 'lost' }
    ];
    var balance = 0;
    return rows.map(function (row, i) {
      balance += row.delta;
      return {
        id: 'TX' + String(i + 1).padStart(3, '0'),
        date: new Date(Date.now() - (rows.length - i) * 86400000).toISOString(),
        title: row.title,
        type: row.type,
        delta: row.delta,
        balance: balance
      };
    }).reverse();
  }

  /** 首次运行初始化；重复调用只做自愈补全，不覆盖用户数据 */
  function init() {
    var seeded = read(KEYS.seeded, false);
    if (!seeded) {
      var data = global.CampusData;
      write(KEYS.lost, data.lost.map(function (x) { return data.hydrate('lost', x); }));
      write(KEYS.errands, data.errands.map(function (x) { return data.hydrate('errand', x); }));
      write(KEYS.idle, data.idle.map(function (x) { return data.hydrate('idle', x); }));
      write(KEYS.users, [Object.assign({}, DEFAULT_USER)]);
      write(KEYS.session, null);
      write(KEYS.ledger, seedLedger());
      write(KEYS.favorites, []);
      write(KEYS.feedback, []);
      write(KEYS.messages, []);
      write(KEYS.theme, 'light');
      write(KEYS.seeded, true);
      return;
    }
    // 自愈：旧版本数据缺键时补齐
    if (read(KEYS.users, null) === null) write(KEYS.users, [Object.assign({}, DEFAULT_USER)]);
    if (read(KEYS.ledger, null) === null) write(KEYS.ledger, []);
    if (read(KEYS.favorites, null) === null) write(KEYS.favorites, []);
    if (read(KEYS.feedback, null) === null) write(KEYS.feedback, []);
    if (read(KEYS.messages, null) === null) write(KEYS.messages, []);
    if (read(KEYS.theme, null) === null) write(KEYS.theme, 'light');

    // 自愈：旧版默认账号为 8 位学号，升级为 11 位并补齐身份字段（保留积分等其余数据）
    var localUsers = read(KEYS.users, []);
    if (Array.isArray(localUsers)) {
      var migrated = false;
      localUsers.forEach(function (u) {
        if (u && u.id === DEFAULT_USER.id && u.studentId !== DEFAULT_USER.studentId) {
          u.studentId = DEFAULT_USER.studentId;
          u.password = DEFAULT_USER.password;
          u.identity = DEFAULT_USER.identity;
          u.identityLabel = DEFAULT_USER.identityLabel;
          u.role = DEFAULT_USER.role;
          migrated = true;
        }
      });
      if (migrated) write(KEYS.users, localUsers);
    }
    var localSession = read(KEYS.session, null);
    if (localSession && localSession.id === DEFAULT_USER.id && localSession.studentId !== DEFAULT_USER.studentId) {
      localSession.studentId = DEFAULT_USER.studentId;
      localSession.identity = DEFAULT_USER.identity;
      localSession.identityLabel = DEFAULT_USER.identityLabel;
      localSession.role = DEFAULT_USER.role;
      write(KEYS.session, localSession);
    }

    if (isOnline()) global.setTimeout(function () { syncFromServer(); }, 350);
  }

  /** type: lost | errand | idle → 对应 localStorage 键（errand 的键名为复数） */
  var LIST_KEYS = { lost: KEYS.lost, errand: KEYS.errands, idle: KEYS.idle };
  function listKey(type) {
    return LIST_KEYS[type] || KEYS.lost;
  }

  function getList(type) {
    var list = read(listKey(type), []);
    return Array.isArray(list) ? list : [];
  }

  function saveList(type, list) {
    return write(listKey(type), list);
  }

  function getItem(type, id) {
    var found = null;
    getList(type).some(function (item) {
      if (String(item.id) === String(id)) { found = item; return true; }
      return false;
    });
    return found;
  }

  function updateItem(type, id, patch) {
    var list = getList(type);
    var changed = false;
    list.forEach(function (item) {
      if (String(item.id) === String(id)) {
        Object.assign(item, patch, { updatedAt: new Date().toISOString() });
        changed = true;
      }
    });
    if (changed) saveList(type, list);
    if (changed && isOnline()) {
      // 在线时把内容类字段同步到服务端（状态变更请调用 action()）
      var clean = {};
      ['title', 'desc', 'category', 'place', 'image', 'tags', 'reward', 'price', 'question', 'answer', 'kind'].forEach(function (k) {
        if (patch[k] !== undefined) clean[k] = patch[k];
      });
      if (Object.keys(clean).length) {
        api().patch('/api/items/' + encodeURIComponent(id), clean).then(function (res) {
          if (!res.ok && res.status !== 0 && global.CampusUI && global.CampusUI.toast) {
            global.CampusUI.toast(res.message || '同步失败', 'error');
          }
        });
      }
    }
    return changed;
  }

  /**
   * 编辑已发布内容（标题 / 描述 / 地点 / 价格或悬赏 / 匿名开关等）
   * 在线走 PATCH /api/items/:id（本人或管理员），离线直接合并写回本地列表。
   * @returns Promise<{ok:boolean, item?:object, message?:string, code?:string}>
   */
  function editItem(type, id, patch) {
    return ensureReady().then(function (online) {
      if (!online) {
        updateItem(type, id, patch);
        return { ok: true, item: getItem(type, id), message: '已保存' };
      }
      return api().patch('/api/items/' + encodeURIComponent(id), patch).then(function (res) {
        if (res.status === 0) return { ok: false, message: '无法连接后端服务，请稍后重试' };
        if (!res.ok) return { ok: false, code: res.code || '', message: res.message || '保存失败' };
        var item = res.data && res.data.item;
        if (item) applyServerItem(item);
        return { ok: true, item: item, message: res.message || '已保存' };
      });
    });
  }

  /** 用服务端返回的条目覆盖本地缓存（按 type 归入对应列表） */
  function applyServerItem(item) {
    if (!item || !item.type) return;
    var list = getList(item.type);
    var idx = -1;
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i].id) === String(item.id)) { idx = i; break; }
    }
    if (idx === -1) list.unshift(item); else list[idx] = item;
    saveList(item.type, list);
  }

  function addItem(type, item) {
    var list = getList(type);
    var record = Object.assign({ id: uid(type.slice(0, 1).toUpperCase()), createdAt: new Date().toISOString() }, item);
    list.unshift(record);
    saveList(type, list);
    if (isOnline()) {
      var payload = Object.assign({}, record, { type: type });
      api().post('/api/items', payload).then(function (res) {
        if (res.ok && res.data && res.data.item) {
          applyServerItem(res.data.item);
        } else if (res.status !== 0) {
          var rollback = getList(type).filter(function (x) { return String(x.id) !== String(record.id); });
          saveList(type, rollback);
          if (global.CampusUI && global.CampusUI.toast) global.CampusUI.toast(res.message || '发布失败', 'error');
        }
      });
    }
    return record;
  }

  /**
   * 发布条目（在线时等待服务端结果，避免跳转后丢数据）
   * @returns Promise<{ok:boolean, item?:object, message?:string}>
   */
  function publish(type, payload) {
    return ensureReady().then(function (online) {
      if (!online) {
        // 离线演示同样遵守定价规则：失物悬赏 / 跑腿酬劳发布时预扣托管
        var copy = Object.assign({}, payload);
        if (type !== 'idle') {
          var reward = Math.max(0, parseInt(copy.reward, 10) || 0);
          if (reward > 0) {
            if (!spendPoints(reward, '发布托管 · ' + (copy.title || '条目'), 'escrow')) {
              var me = currentUser();
              return { ok: false, message: '积分不足：发布需托管 ' + reward + ' 积分，当前余额 ' + ((me && me.points) || 0) + '，请先接单赚取积分或降低金额' };
            }
          }
          copy.escrow = reward;
        }
        return { ok: true, item: addItem(type, copy) };
      }
      var body = Object.assign({}, payload, { type: type });
      delete body.status;
      return api().post('/api/items', body).then(function (res) {
        if (!res.ok) return { ok: false, message: res.message || '发布失败，请稍后重试' };
        applyServerItem(res.data.item);
        return { ok: true, item: res.data.item };
      });
    });
  }

  /**
   * 状态机动作（在线时调用后端 /actions，成功后把最新条目与积分写回本地缓存）
   * 离线模式返回 { ok:false, offline:true }，由调用方继续走原有本地逻辑。
   */
  function action(type, id, act, payload) {
    if (!isOnline()) return Promise.resolve({ ok: false, offline: true });
    var body = Object.assign({ action: act }, payload || {});
    return api().post('/api/items/' + encodeURIComponent(id) + '/actions', body).then(function (res) {
      if (res.ok && res.data) {
        if (res.data.item) applyServerItem(res.data.item);
        if (typeof res.data.points === 'number') {
          var u = currentUser();
          if (u) { u.points = res.data.points; write(KEYS.session, u); }
        }
      }
      return res;
    });
  }

  /* ===================================================================== */
  /* 在线同步                                                              */
  /* ===================================================================== */

  function signature() {
    var parts = [];
    ['lost', 'errand', 'idle'].forEach(function (t) {
      parts.push(getList(t).map(function (x) {
        return x.id + ':' + x.status + ':' + (x.updatedAt || x.createdAt || '');
      }).join(','));
    });
    var u = currentUser();
    parts.push(u ? (u.id + ':' + u.username + ':' + u.points + ':' + (u.role || '')) : 'guest');
    parts.push('L' + ledger().length + 'F' + favorites().length);
    return parts.join('|');
  }

  function reloadOnce() {
    try {
      var last = parseInt(global.sessionStorage.getItem(RELOAD_KEY), 10) || 0;
      if (Date.now() - last < 8000) return;
      global.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch (e) { /* 隐私模式：仍然刷新 */ }
    global.location.reload();
  }

  /**
   * 分页拉取全部条目：每页 200 条，按 total 继续翻页，最多 10 页 / 2000 条
   * @returns Promise<Array|null> 失败（首页未取到）返回 null
   */
  function fetchAllItems() {
    var PAGE_LIMIT = 200;
    var MAX_PAGES = 10;
    var collected = [];
    function fetchPage(page) {
      return api().get('/api/items?limit=' + PAGE_LIMIT + '&page=' + page).then(function (res) {
        if (!res.ok || !res.data || !res.data.items) return page === 1 ? null : collected;
        collected = collected.concat(res.data.items);
        var total = Number(res.data.total) || 0;
        if (res.data.items.length > 0 && collected.length < total && page < MAX_PAGES) {
          return fetchPage(page + 1);
        }
        return collected;
      });
    }
    return fetchPage(1);
  }

  /**
   * 从后端拉取最新数据写入本地缓存；若本地显示的数据与后端不一致则刷新页面一次
   * @returns Promise<boolean>
   */
  function syncFromServer() {
    if (!isOnline()) return Promise.resolve(false);
    var before = signature();
    var jobs = [fetchAllItems().then(function (items) {
      if (!items) return;
      var groups = { lost: [], errand: [], idle: [] };
      items.forEach(function (it) {
        if (groups[it.type]) groups[it.type].push(it);
      });
      write(KEYS.lost, groups.lost);
      write(KEYS.errands, groups.errand);
      write(KEYS.idle, groups.idle);
    })];

    if (api().getToken()) {
      jobs.push(api().get('/api/users/me').then(function (res) {
        if (res.ok && res.data && res.data.user) {
          write(KEYS.session, res.data.user);
          write(KEYS.ledger, res.data.ledger || []);
          write(KEYS.favorites, (res.data.favorites || []).map(function (f) { return f.id; }));
          write(KEYS.messages, res.data.messages || []);
          write(KEYS.renames, res.data.renameRequests || []);
        } else if (res.status === 401 || res.status === 403) {
          write(KEYS.session, null);
          api().setToken('');
        }
      }));
    } else if (currentUser()) {
      // 在线模式下没有令牌却存在本地会话：以服务器账号为准，需要重新登录
      write(KEYS.session, null);
    }

    return Promise.all(jobs).then(function () {
      if (before !== signature()) reloadOnce();
      return true;
    }).catch(function () { return false; });
  }

  /* ===================================================================== */
  /* 用户与登录                                                            */
  /* ===================================================================== */

  function users() { return read(KEYS.users, []); }

  function saveUsers(list) { write(KEYS.users, list); }

  function currentUser() { return read(KEYS.session, null); }

  function userById(id) {
    return users().filter(function (u) { return u.id === id; })[0] || null;
  }

  /* ---------- 注册名单（姓名 + 11 位学号 / 工号，唯一准入依据） ---------- */
  var ROSTER_MISS_MESSAGE = '姓名与学号 / 工号不匹配，未在注册名单中。请联系辅导员、所在学院或相关职能部门（管理员）核对后重试。';
  var IDENTITY_MISMATCH_MESSAGE = '该账号的姓名与学号 / 工号不在注册名单中，请联系辅导员或管理员核对。';

  function rosterList() {
    var list = global.CampusData && global.CampusData.roster;
    return Array.isArray(list) ? list : [];
  }

  /** 在预设名单中按「姓名 + 编码」精确配对，未命中返回 null */
  function rosterEntry(name, code) {
    var n = String(name || '').trim();
    var c = String(code || '').trim();
    return rosterList().filter(function (r) { return r.name === n && r.code === c; })[0] || null;
  }

  function loginLocal(username, password) {
    var name = String(username || '').trim();
    var list = users();
    var matched = list.filter(function (u) {
      return (u.username === name || u.studentId === name) && u.password === String(password || '').trim();
    })[0];
    if (!matched) return { ok: false, message: '姓名 / 学号 / 工号或密码不正确，请重试' };
    // 离线同样校验姓名 + 学号配对仍在名单中（默认账号李婕已在名单内）
    if (rosterList().length && !rosterEntry(matched.username, matched.studentId)) {
      return { ok: false, code: 'IDENTITY_MISMATCH', message: IDENTITY_MISMATCH_MESSAGE };
    }
    var fresh = userById(matched.id) || matched;
    write(KEYS.session, fresh);
    return { ok: true, user: fresh, role: fresh.role };
  }

  /** 登录：始终返回 Promise；在线走 /api/auth/login，离线走本地校验 */
  function login(username, password) {
    return ensureReady().then(function (online) {
      if (!online) return loginLocal(username, password);
      return api().post('/api/auth/login', {
        username: String(username || '').trim(),
        password: String(password || '').trim()
      }).then(function (res) {
        if (!res.ok) {
          if (res.status === 0) return loginLocal(username, password);
          return { ok: false, message: res.message || '登录失败' };
        }
        api().setToken(res.data.token);
        write(KEYS.session, res.data.user);
        return { ok: true, user: res.data.user, role: res.data.user.role };
      });
    });
  }

  function registerLocal(payload) {
    var name = String(payload.username || '').trim();
    var sid = String(payload.studentId || '').trim();
    if (!name || !sid) return { ok: false, message: '请填写姓名与学号 / 工号' };
    if (!/^\d{11}$/.test(sid)) return { ok: false, code: 'INVALID_STUDENT_ID', message: '学号 / 工号需为 11 位数字' };
    var list = users();
    if (list.some(function (u) { return u.username === name || u.studentId === sid; })) {
      return { ok: false, code: 'ALREADY_EXISTS', message: '该姓名或学号 / 工号已注册，请直接登录' };
    }
    // 注册名单唯一准入：姓名 + 11 位编码必须命中预设名单中的一条记录
    var entry = rosterEntry(name, sid);
    if (!entry) return { ok: false, code: 'NOT_IN_ROSTER', message: ROSTER_MISS_MESSAGE };
    var bonus = (global.CampusData && global.CampusData.pricing && global.CampusData.pricing.SIGNUP_BONUS) || 70;
    var created = {
      id: uid('u'), username: name, studentId: sid, password: sid,
      role: entry.role || (entry.kind === 'admin' ? 'admin' : 'user'),
      identity: entry.kind || 'student',
      identityLabel: entry.title || '',
      points: 0, credit: 5.0, joined: new Date().toISOString().slice(0, 10), tasksDone: 0
    };
    list.push(created);
    saveUsers(list);
    write(KEYS.session, created);
    addPoints(bonus, '新同学报到礼', 'bonus');
    return { ok: true, user: currentUser() || created, role: created.role };
  }

  /** 注册：始终返回 Promise；在线走 /api/auth/register */
  function register(payload) {
    return ensureReady().then(function (online) {
      if (!online) return registerLocal(payload);
      return api().post('/api/auth/register', {
        username: String(payload.username || '').trim(),
        studentId: String(payload.studentId || '').trim()
      }).then(function (res) {
        if (!res.ok) {
          if (res.status === 0) return registerLocal(payload);
          return { ok: false, code: res.code || '', message: res.message || '注册失败' };
        }
        api().setToken(res.data.token);
        write(KEYS.session, res.data.user);
        return { ok: true, user: res.data.user, role: res.data.user.role };
      });
    });
  }

  function logout() {
    if (isOnline() && api().getToken()) api().post('/api/auth/logout');
    if (api()) api().setToken('');
    write(KEYS.session, null);
  }

  /** 修改密码：在线走 /api/users/me/password，离线校验本地密码后更新；返回 Promise<{ok, message}> */
  function changePassword(oldPassword, newPassword) {
    var oldPwd = String(oldPassword || '').trim();
    var newPwd = String(newPassword || '').trim();
    function changeLocal() {
      var cur = currentUser();
      if (!cur) return { ok: false, message: '请先登录' };
      var all = users();
      var target = all.filter(function (u) { return u.id === cur.id; })[0] || cur;
      if (String(target.password || '') !== oldPwd) return { ok: false, message: '原密码不正确' };
      target.password = newPwd;
      saveUsers(all);
      cur.password = newPwd;
      write(KEYS.session, cur);
      return { ok: true, message: '密码已修改' };
    }
    return ensureReady().then(function (online) {
      if (!online) return changeLocal();
      return api().post('/api/users/me/password', { oldPassword: oldPwd, newPassword: newPwd }).then(function (res) {
        if (res.status === 0) return changeLocal();
        if (!res.ok) return { ok: false, message: res.message || '修改失败，请稍后重试' };
        return { ok: true, message: res.message || '密码已修改' };
      });
    });
  }

  /* ---------- 改名申请（提交后需管理员审核，通过前不生效） ---------- */
  function renameRequests() { return read(KEYS.renames, []); }

  function requestRename(newName, reason) {
    var name = String(newName || '').trim();
    var note = String(reason || '').trim();
    return ensureReady().then(function (online) {
      if (!online) {
        return { ok: false, code: 'OFFLINE', message: '离线演示模式不支持提交改名申请，请连接后端后重试' };
      }
      return api().patch('/api/users/me', { username: name, reason: note }).then(function (res) {
        if (res.status === 0) {
          return { ok: false, code: 'NETWORK_ERROR', message: '无法连接后端服务，请稍后重试' };
        }
        if (!res.ok) return { ok: false, code: res.code || '', message: res.message || '提交失败，请稍后重试' };
        var req = res.data && res.data.request;
        if (req) {
          var list = renameRequests().filter(function (r) { return r.id !== req.id; });
          list.unshift(req);
          write(KEYS.renames, list);
        }
        return { ok: true, request: req, message: res.message || '改名申请已提交，等待管理员审核' };
      });
    });
  }

  /** 匿名条目对访客隐藏真实发布者；发布者本人仍看到自己的姓名 */
  function ownerLabel(item) {
    if (!item) return '';
    if (!item.anonymous) return item.owner;
    var me = currentUser();
    if (me && item.ownerId && String(me.id) === String(item.ownerId)) return item.owner;
    return '匿名同学';
  }

  function isAdmin() {
    var u = currentUser();
    return !!(u && (u.role === 'admin' || u.role === 'superadmin'));
  }

  function roleLabel() {
    var u = currentUser();
    if (!u || !u.role) return '';
    return { user: '普通用户', admin: '管理员', superadmin: '超级管理员' }[u.role] || '';
  }

  /** 未登录拦截：提示并跳转登录页，redirect 带回当前页 */
  function requireAuth(action, redirect) {
    if (currentUser()) return true;
    var msg = action ? '登录后即可' + action : '请先登录';
    if (global.CampusUI && global.CampusUI.toast) global.CampusUI.toast(msg, 'warn');
    var back = redirect || (global.location.pathname.split('/').pop() || 'index.html') + global.location.search;
    global.setTimeout(function () {
      global.location.href = 'login.html?redirect=' + encodeURIComponent(back);
    }, 700);
    return false;
  }

  /* ===================================================================== */
  /* 积分钱包（离线引擎；在线时由服务端结算并同步）                          */
  /* ===================================================================== */

  function ledger() { return read(KEYS.ledger, []); }

  function addPoints(delta, title, type) {
    var user = currentUser();
    if (!user) return null;
    var fresh = userById(user.id) || user;
    var balance = fresh.points + delta;
    var all = users();
    all.forEach(function (u) { if (u.id === fresh.id) u.points = balance; });
    saveUsers(all);
    var entry = {
      id: uid('TX'),
      date: new Date().toISOString(),
      title: title || '积分变动',
      type: type || 'other',
      delta: delta,
      balance: balance
    };
    var rows = ledger();
    rows.unshift(entry);
    write(KEYS.ledger, rows);
    fresh.points = balance;
    write(KEYS.session, fresh);
    return entry;
  }

  /** 消费积分：余额不足返回 false，不产生流水 */
  function spendPoints(amount, title, type) {
    var user = currentUser();
    if (!user) return false;
    var fresh = userById(user.id) || user;
    if (fresh.points < amount) return false;
    addPoints(-amount, title, type);
    return true;
  }

  /** 给指定用户（非当前登录者）加积分，用于卖家售出结算 */
  function creditUser(userId, delta, title) {
    var all = users();
    var target = all.filter(function (u) { return u.id === userId; })[0];
    if (!target) return false;
    target.points += delta;
    saveUsers(all);
    if (currentUser() && currentUser().id === userId) write(KEYS.session, target);
    var rows = ledger();
    rows.unshift({
      id: uid('TX'), date: new Date().toISOString(), title: title,
      type: 'idle', delta: delta, balance: target.points
    });
    write(KEYS.ledger, rows);
    return true;
  }

  /* ===================================================================== */
  /* 收藏与互动                                                            */
  /* ===================================================================== */

  function favorites() { return read(KEYS.favorites, []); }
  function isFavorite(id) { return favorites().indexOf(String(id)) !== -1; }

  function toggleFavorite(id) {
    var list = favorites();
    var key = String(id);
    var pos = list.indexOf(key);
    if (pos === -1) list.push(key); else list.splice(pos, 1);
    write(KEYS.favorites, list);
    return pos === -1;
  }

  /** 在线/离线通用的收藏设置，返回 Promise<{ok, favorited}> */
  function setFavorite(id, on) {
    return ensureReady().then(function (online) {
      var key = String(id);
      if (!online) return { ok: true, favorited: toggleFavorite(key) };
      var currently = isFavorite(key);
      if (currently === on) return { ok: true, favorited: on };
      return api().post('/api/users/me/favorites/' + encodeURIComponent(key)).then(function (res) {
        if (!res.ok) return { ok: false, favorited: currently, message: res.message };
        toggleFavorite(key);
        return { ok: true, favorited: on };
      });
    });
  }

  function feedback() { return read(KEYS.feedback, []); }
  function addFeedback(payload) {
    var list = feedback();
    var row = Object.assign({ id: uid('F'), date: new Date().toISOString(), status: '已收到' }, payload);
    list.unshift(row);
    write(KEYS.feedback, list);
    return row;
  }

  /** 提交反馈：在线走 /api/feedback，离线写本地 */
  function submitFeedback(payload) {
    return ensureReady().then(function (online) {
      if (!online) {
        var row = addFeedback(payload);
        return { ok: true, feedback: row };
      }
      return api().post('/api/feedback', payload).then(function (res) {
        if (res.ok) addFeedback(payload);
        return res;
      });
    });
  }

  function messages() { return read(KEYS.messages, []); }

  /** 标记站内消息已读：本地缓存立即置已读；在线且有令牌时同步后端；返回 Promise<{ok}> */
  function markMessageRead(id) {
    var key = String(id);
    var list = messages();
    var changed = false;
    list.forEach(function (m) {
      if (String(m.id) === key && !m.read) { m.read = true; changed = true; }
    });
    if (changed) write(KEYS.messages, list);
    if (isOnline() && api().getToken()) {
      return api().post('/api/users/me/messages/' + encodeURIComponent(key) + '/read').then(function (res) {
        return { ok: !!res.ok };
      });
    }
    return Promise.resolve({ ok: true });
  }
  function addMessage(payload) {
    var list = messages();
    var row = Object.assign({ id: uid('M'), date: new Date().toISOString() }, payload);
    list.unshift(row);
    write(KEYS.messages, list);
    return row;
  }

  /** 离线缓存中取某个条目的留言串（在线时由 /api/messages?itemId= 获取） */
  function itemMessages(itemId) {
    var key = String(itemId);
    return messages().filter(function (m) { return String(m.itemId || '') === key; }).reverse();
  }

  /**
   * 给发布者留言 / 回复某条留言：在线走 /api/items/:id/messages，离线写本地
   * @param parentId 可选，回复的父留言 ID
   * @param replyToName 可选，被回复者姓名（离线上下文展示）
   */
  function leaveMessage(item, text, parentId, replyToName) {
    return ensureReady().then(function (online) {
      var me = currentUser() || {};
      var body = { text: text };
      if (parentId) body.parentId = parentId;
      var payload = {
        itemId: item.id, itemTitle: item.title, from: me.username || '同学',
        text: text, senderName: me.username || '同学'
      };
      if (parentId) {
        payload.parentId = parentId;
        payload.replyToName = replyToName || '';
      }
      if (!online) { addMessage(payload); return { ok: true }; }
      return api().post('/api/items/' + encodeURIComponent(item.id) + '/messages', body).then(function (res) {
        if (res.ok) addMessage(payload);
        return res;
      });
    });
  }

  /** 终态条目信用评价：在线提交 POST /api/items/:id/rating */
  function rateItem(itemId, score, comment) {
    return ensureReady().then(function (online) {
      if (!online) return { ok: false, message: '离线演示模式暂不支持信用评价，请连接后端后重试' };
      var body = { score: Number(score) };
      var note = String(comment || '').trim();
      if (note) body.comment = note;
      return api().post('/api/items/' + encodeURIComponent(itemId) + '/rating', body).then(function (res) {
        if (res.status === 0) return { ok: false, message: '无法连接后端服务，请稍后重试' };
        if (!res.ok) return { ok: false, code: res.code || '', message: res.message || '评价提交失败' };
        // 回写本地缓存的 myRating，保证随后页面刷新时立即显示「已评价」
        return api().get('/api/items/' + encodeURIComponent(itemId)).then(function (fresh) {
          if (fresh && fresh.ok && fresh.data && fresh.data.item) applyServerItem(fresh.data.item);
          return {
            ok: true,
            rating: res.data && res.data.rating,
            credit: res.data && res.data.credit,
            message: res.message || '评价已提交'
          };
        });
      });
    });
  }

  /* ===================================================================== */
  /* 主题与统计                                                            */
  /* ===================================================================== */

  function getTheme() { return read(KEYS.theme, 'light') === 'dark' ? 'dark' : 'light'; }
  function setTheme(theme) { write(KEYS.theme, theme === 'dark' ? 'dark' : 'light'); }

  function stats() {
    var lost = getList('lost');
    var errands = getList('errand');
    var idle = getList('idle');
    var rows = ledger();
    var totalIn = rows.reduce(function (sum, r) { return sum + Math.max(0, r.delta); }, 0);
    return {
      lost: lost.length,
      errand: errands.length,
      idle: idle.length,
      total: lost.length + errands.length + idle.length,
      pendingLost: lost.filter(function (x) { return x.status === '待认领'; }).length,
      openErrand: errands.filter(function (x) { return x.status === '待接单'; }).length,
      onSale: idle.filter(function (x) { return x.status === '在售'; }).length,
      pointsFlow: totalIn,
      transactions: rows.length
    };
  }

  /** 跨模块搜索 */
  function search(keyword) {
    var q = String(keyword || '').trim().toLowerCase();
    if (!q) return [];
    var map = [['lost', '失物招领'], ['errand', '跑腿任务'], ['idle', '校园闲置']];
    var out = [];
    map.forEach(function (pair) {
      getList(pair[0]).forEach(function (item) {
        var hay = [item.title, item.desc, item.category, item.place, (item.tags || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) !== -1) {
          out.push({ type: pair[0], label: pair[1], item: item });
        }
      });
    });
    return out;
  }

  /* 后端探测完成后自动同步一次（api.js 会派发 campusapi:ready） */
  if (global.addEventListener) {
    global.addEventListener('campusapi:ready', function (e) {
      if (e.detail && e.detail.online) {
        global.setTimeout(function () { syncFromServer(); }, 400);
      }
    });
  }

  global.CampusStore = {
    KEYS: KEYS, init: init,
    getList: getList, saveList: saveList, getItem: getItem,
    updateItem: updateItem, editItem: editItem, addItem: addItem, publish: publish, action: action,
    applyServerItem: applyServerItem,
    currentUser: currentUser, login: login, register: register, logout: logout,
    changePassword: changePassword, requestRename: requestRename, renameRequests: renameRequests, ownerLabel: ownerLabel,
    requireAuth: requireAuth, users: users, userById: userById,
    isAdmin: isAdmin, roleLabel: roleLabel, rosterList: rosterList, rosterEntry: rosterEntry,
    ledger: ledger, addPoints: addPoints, spendPoints: spendPoints, creditUser: creditUser,
    favorites: favorites, isFavorite: isFavorite, toggleFavorite: toggleFavorite, setFavorite: setFavorite,
    feedback: feedback, addFeedback: addFeedback, submitFeedback: submitFeedback,
    messages: messages, addMessage: addMessage, itemMessages: itemMessages, leaveMessage: leaveMessage, markMessageRead: markMessageRead,
    rateItem: rateItem,
    getTheme: getTheme, setTheme: setTheme,
    stats: stats, search: search, uid: uid,
    isOnline: isOnline, ensureReady: ensureReady, syncFromServer: syncFromServer
  };
})(window);
