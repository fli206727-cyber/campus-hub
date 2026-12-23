/**
 * api.js — 在线 / 离线双模式探测与请求层
 * 暴露单个全局：window.CampusAPI
 *
 * 工作方式：
 *   1) 页面加载后自动探测后端 /api/health（同源优先；file:// 打开时默认连 http://localhost:3001）
 *   2) 探测成功 → 进入「在线模式」：登录、发布、状态操作都走真实后端接口（JWT）
 *   3) 探测失败 → 自动回退「离线模式」：完全沿用原 localStorage 逻辑，原生版仍可独立运行
 *
 * 令牌保存在 localStorage 的 campusHub.token.v1，通过 Authorization: Bearer 发送，
 * 不使用 Cookie，避免 file:// 协议下 Cookie 不生效的问题。
 */
(function (global) {
  'use strict';

  var TOKEN_KEY = 'campusHub.token.v1';
  var BASE_KEY = 'campusHub.apiBase.v1';
  var DEFAULT_REMOTE = 'http://localhost:3001';

  var state = { online: false, checked: false, pending: null };

  function getToken() {
    try { return global.localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function setToken(token) {
    try {
      if (token) global.localStorage.setItem(TOKEN_KEY, token);
      else global.localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* 隐私模式忽略 */ }
  }

  /** 后端基地址：同源页面用相对路径；file:// 打开时连本机后端 */
  function base() {
    var loc = global.location || {};
    if (loc.protocol === 'http:' || loc.protocol === 'https:') return '';
    try {
      var saved = global.localStorage.getItem(BASE_KEY);
      if (saved) return saved.replace(/\/+$/, '');
    } catch (e) { /* ignore */ }
    return DEFAULT_REMOTE;
  }

  function probe() {
    var ctrl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = global.setTimeout(function () { if (ctrl) ctrl.abort(); }, 1500);
    return global.fetch(base() + '/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      global.clearTimeout(timer);
      if (!res.ok) return false;
      return res.json().then(function (json) {
        return !!(json && json.ok && json.data && json.data.mode === 'online');
      }).catch(function () { return false; });
    }).catch(function () {
      global.clearTimeout(timer);
      return false;
    });
  }

  /** 探测后端，可传回调；重复调用复用同一次探测 */
  function detect(cb) {
    if (state.checked) {
      if (cb) cb(state.online);
      return Promise.resolve(state.online);
    }
    if (!state.pending) {
      state.pending = probe().then(function (online) {
        state.online = online;
        state.checked = true;
        state.pending = null;
        if (global.dispatchEvent && typeof global.CustomEvent === 'function') {
          global.dispatchEvent(new global.CustomEvent('campusapi:ready', { detail: { online: online } }));
        }
        return online;
      });
    }
    if (cb) state.pending.then(cb);
    return state.pending;
  }

  /** 统一请求：永不 reject，返回 { ok, status, data, message, code } */
  function request(method, path, body) {
    var headers = { Accept: 'application/json' };
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var ctrl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = global.setTimeout(function () { if (ctrl) ctrl.abort(); }, 10000);

    return global.fetch(base() + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      global.clearTimeout(timer);
      return res.json().catch(function () { return null; }).then(function (json) {
        var out = {
          ok: !!(json && json.ok),
          status: res.status,
          data: json && json.data !== undefined ? json.data : null,
          message: (json && json.message) || '',
          code: (json && json.code) || ''
        };
        if (res.status === 401) setToken('');
        return out;
      });
    }).catch(function () {
      global.clearTimeout(timer);
      return { ok: false, status: 0, data: null, message: '无法连接后端服务，已按本地模式处理', code: 'NETWORK_ERROR' };
    });
  }

  global.CampusAPI = {
    detect: detect,
    isOnline: function () { return state.online; },
    isChecked: function () { return state.checked; },
    base: base,
    getToken: getToken,
    setToken: setToken,
    request: request,
    get: function (p) { return request('GET', p); },
    post: function (p, b) { return request('POST', p, b); },
    patch: function (p, b) { return request('PATCH', p, b); },
    del: function (p) { return request('DELETE', p); }
  };

  // 页面加载即探测
  detect();
})(window);
