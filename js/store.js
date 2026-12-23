/**
 * store.js — localStorage 统一读写封装 / 登录态 / 积分钱包
 * 暴露单个全局：window.CampusStore
 * 所有键名集中在本文件顶部的 KEYS，避免各处硬编码导致不一致。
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
    theme: 'campusHub.theme.v1'
  };

  var DEFAULT_USER = {
    id: 'u-lijie',
    username: '李婕',
    studentId: '20260001',
    password: '20260001', // 默认密码即学号
    points: 1280,
    credit: 4.9,
    joined: '2024-09-01',
    tasksDone: 12
  };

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
    return changed;
  }

  function addItem(type, item) {
    var list = getList(type);
    var record = Object.assign({ id: uid(type.slice(0, 1).toUpperCase()), createdAt: new Date().toISOString() }, item);
    list.unshift(record);
    saveList(type, list);
    return record;
  }

  /* ------------------------------ 用户与登录 ------------------------------ */
  function users() { return read(KEYS.users, []); }

  function saveUsers(list) { write(KEYS.users, list); }

  function currentUser() { return read(KEYS.session, null); }

  function userById(id) {
    return users().filter(function (u) { return u.id === id; })[0] || null;
  }

  function login(username, password) {
    var name = String(username || '').trim();
    var list = users();
    var matched = list.filter(function (u) {
      return (u.username === name || u.studentId === name) && u.password === String(password || '').trim();
    })[0];
    if (!matched) return { ok: false, message: '姓名 / 学号或密码不正确，请重试' };
    // 每次登录从用户表读取最新积分，避免会话快照过期
    var fresh = userById(matched.id) || matched;
    write(KEYS.session, fresh);
    return { ok: true, user: fresh };
  }

  function register(payload) {
    var name = String(payload.username || '').trim();
    var sid = String(payload.studentId || '').trim();
    if (!name || !sid) return { ok: false, message: '请填写姓名与学号' };
    var list = users();
    if (list.some(function (u) { return u.username === name || u.studentId === sid; })) {
      return { ok: false, message: '该姓名或学号已注册，请直接登录' };
    }
    var created = {
      id: uid('u'), username: name, studentId: sid, password: sid,
      points: 200, credit: 5.0, joined: new Date().toISOString().slice(0, 10), tasksDone: 0
    };
    list.push(created);
    saveUsers(list);
    write(KEYS.session, created);
    addPoints(200, '新同学报到礼', 'bonus');
    return { ok: true, user: created };
  }

  function logout() {
    write(KEYS.session, null);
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

  /* ------------------------------ 积分钱包 ------------------------------ */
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

  /* ------------------------------ 收藏与互动 ------------------------------ */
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

  function feedback() { return read(KEYS.feedback, []); }
  function addFeedback(payload) {
    var list = feedback();
    var row = Object.assign({ id: uid('F'), date: new Date().toISOString(), status: '已收到' }, payload);
    list.unshift(row);
    write(KEYS.feedback, list);
    return row;
  }

  function messages() { return read(KEYS.messages, []); }
  function addMessage(payload) {
    var list = messages();
    var row = Object.assign({ id: uid('M'), date: new Date().toISOString() }, payload);
    list.unshift(row);
    write(KEYS.messages, list);
    return row;
  }

  /* ------------------------------ 主题 ------------------------------ */
  function getTheme() { return read(KEYS.theme, 'light') === 'dark' ? 'dark' : 'light'; }
  function setTheme(theme) { write(KEYS.theme, theme === 'dark' ? 'dark' : 'light'); }

  /* ------------------------------ 统计 ------------------------------ */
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

  global.CampusStore = {
    KEYS: KEYS, init: init,
    getList: getList, saveList: saveList, getItem: getItem,
    updateItem: updateItem, addItem: addItem,
    currentUser: currentUser, login: login, register: register, logout: logout,
    requireAuth: requireAuth, users: users, userById: userById,
    ledger: ledger, addPoints: addPoints, spendPoints: spendPoints, creditUser: creditUser,
    favorites: favorites, isFavorite: isFavorite, toggleFavorite: toggleFavorite,
    feedback: feedback, addFeedback: addFeedback,
    messages: messages, addMessage: addMessage,
    getTheme: getTheme, setTheme: setTheme,
    stats: stats, search: search, uid: uid
  };
})(window);
