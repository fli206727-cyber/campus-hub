/**
 * api.js — Vue 进阶版在线 / 离线双模式请求层
 *
 * 工作方式：
 *   1) 加载即探测 /api/health（同源优先；file:// 打开默认连 http://localhost:3001）
 *   2) 探测成功 → 在线模式：登录、发布、动作、留言、评价、上传走真实后端 API（JWT）
 *   3) 探测失败 → 自动回退离线模式：完整沿用 localStorage 演示数据，不报错不白屏
 *
 * 令牌保存在 localStorage.campusHub.token.v1，通过 Authorization: Bearer 发送，
 * 不使用 Cookie，以兼容 file:// 直接打开的离线演示场景。
 */
const TOKEN_KEY = 'campusHub.token.v1'
const BASE_KEYS = ['campusHub.apiBase.v1', 'campusHub.apiBase']
const DEFAULT_REMOTE = 'http://localhost:3001'

const state = { online: false, checked: false, pending: null }
const readyListeners = new Set()

function lsGet(key) {
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
function lsSet(key, value) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch { /* 隐私模式忽略 */ }
}

export function getToken() { return lsGet(TOKEN_KEY) }
export function setToken(token) {
  lsSet(TOKEN_KEY, token || '')
  if (!token) state.checked = false
}

/** 后端基地址：自定义 apiBase 优先；同源页面用相对路径；file:// 用本机 3001 */
export function base() {
  for (const key of BASE_KEYS) {
    const saved = lsGet(key)
    if (saved) return saved.replace(/\/+$/, '')
  }
  const loc = typeof location !== 'undefined' ? location : {}
  if (loc.protocol === 'http:' || loc.protocol === 'https:') return ''
  return DEFAULT_REMOTE
}

export function isOnline() { return state.online }
export function isChecked() { return state.checked }

function probe() {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = setTimeout(() => { if (ctrl) ctrl.abort() }, 1800)
  return fetch(base() + '/api/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: ctrl ? ctrl.signal : undefined
  }).then((res) => {
    clearTimeout(timer)
    if (!res.ok) return false
    return res.json().then((json) => !!(json && json.ok && json.data && json.data.mode === 'online'))
      .catch(() => false)
  }).catch(() => {
    clearTimeout(timer)
    return false
  })
}

/** 探测后端，重复调用复用同一次探测；结果通过 campusapi:ready 事件广播 */
export function detect() {
  if (state.checked) return Promise.resolve(state.online)
  if (!state.pending) {
    state.pending = probe().then((online) => {
      state.online = online
      state.checked = true
      state.pending = null
      readyListeners.forEach((fn) => { try { fn(online) } catch { /* ignore */ } })
      if (typeof dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        dispatchEvent(new CustomEvent('campusapi:ready', { detail: { online } }))
      }
      return online
    })
  }
  return state.pending
}

export function onReady(fn) {
  readyListeners.add(fn)
  if (state.checked) fn(state.online)
  return () => readyListeners.delete(fn)
}

/** 统一请求：永不 reject，返回 { ok, status, data, message, code } */
export function request(method, path, body) {
  const headers = { Accept: 'application/json' }
  const token = getToken()
  if (token) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = setTimeout(() => { if (ctrl) ctrl.abort() }, 12000)

  return fetch(base() + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: ctrl ? ctrl.signal : undefined
  }).then((res) => {
    clearTimeout(timer)
    return res.json().catch(() => null).then((json) => {
      const out = {
        ok: !!(json && json.ok),
        status: res.status,
        data: json && json.data !== undefined ? json.data : null,
        message: (json && json.message) || '',
        code: (json && json.code) || ''
      }
      if (res.status === 401) setToken('')
      return out
    })
  }).catch(() => {
    clearTimeout(timer)
    return { ok: false, status: 0, data: null, message: '无法连接后端服务，已按本地模式处理', code: 'NETWORK_ERROR' }
  })
}

export const get = (path) => request('GET', path)
export const post = (path, body) => request('POST', path, body)
export const patch = (path, body) => request('PATCH', path, body)
export const del = (path) => request('DELETE', path)

/** 图片上传：dataUrl → /uploads/...；file:// 在线模式下补绝对前缀以便图片可显示 */
export async function uploadImage(dataUrl) {
  const res = await post('/api/uploads', { dataUrl })
  let url = res.data?.url || ''
  if (url.startsWith('/') && base()) url = base() + url
  return { ok: res.ok, url, message: res.message, code: res.code }
}

// 模块加载即探测；main.js 中 await detect() 会复用这次探测结果
detect()
