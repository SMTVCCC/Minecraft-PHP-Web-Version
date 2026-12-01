/**
 * 后端 API 客户端 + 第三方服务器探测。
 */
import { BASE, store } from './util.js';

export class ApiError extends Error {
  constructor(message, status = 0, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export class Api {
  constructor(baseUrl = null) {
    this.base = baseUrl === null ? BASE : String(baseUrl).replace(/\/$/, '');
  }

  url(path) {
    if (/^https?:\/\//i.test(path)) return path;
    return this.base + (path.startsWith('/') ? path : '/' + path);
  }

  get token() { return store.get('token', ''); }
  set token(v) { v ? store.set('token', v) : store.remove('token'); }

  async request(path, { method = 'GET', body = null, form = null, timeout = 15000, signal = null } = {}) {
    const headers = {};
    const token = this.token;
    if (token) headers['X-Auth-Token'] = token;
    let payload;
    if (form) {
      payload = form;
    } else if (body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    if (signal) signal.addEventListener('abort', () => ctrl.abort());
    let res;
    try {
      res = await fetch(this.url(path), {
        method,
        headers,
        body: payload,
        credentials: 'same-origin',
        signal: ctrl.signal,
        cache: 'no-store',
      });
    } catch (e) {
      clearTimeout(timer);
      if (e.name === 'AbortError') throw new ApiError('请求超时，请检查网络或服务器地址', 0, 'timeout');
      throw new ApiError('无法连接服务器：' + (e.message || '网络错误'), 0, 'network');
    }
    clearTimeout(timer);
    const ct = res.headers.get('content-type') || '';
    let data = null;
    if (ct.includes('application/json')) {
      try { data = await res.json(); } catch { data = null; }
    } else {
      const text = await res.text();
      data = { ok: res.ok, message: text };
    }
    if (!res.ok || (data && data.ok === false)) {
      throw new ApiError((data && data.message) || `请求失败 (${res.status})`, res.status, (data && data.error) || 'error');
    }
    return data;
  }

  async register(username, password) {
    const d = await this.request('/api/auth/register', { method: 'POST', body: { username, password } });
    this.token = d.token;
    return d.user;
  }

  async login(username, password) {
    const d = await this.request('/api/auth/login', { method: 'POST', body: { username, password } });
    this.token = d.token;
    return d.user;
  }

  async logout() {
    await this.request('/api/auth/logout', { method: 'POST' });
    this.token = '';
  }

  me() { return this.request('/api/auth/me'); }
  ping() { return this.request('/api/ping', { timeout: 6000 }); }
  stats() { return this.request('/api/stats'); }
  config() { return this.request('/api/config'); }

  servers() { return this.request('/api/servers'); }
  addServer(payload) { return this.request('/api/servers', { method: 'POST', body: payload }); }
  deleteServer(id) { return this.request(`/api/servers/${id}`, { method: 'DELETE' }); }
  favoriteServer(id) { return this.request(`/api/servers/${id}/favorite`, { method: 'POST' }); }
  visitServer(id) { return this.request(`/api/servers/${id}/visit`, { method: 'POST' }); }

  mods() { return this.request('/api/mods'); }
  uploadMod(file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', this.url('/api/mods/upload'));
      const token = this.token;
      if (token) xhr.setRequestHeader('X-Auth-Token', token);
      xhr.upload.onprogress = (e) => {
        if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) resolve(data);
        else reject(new ApiError((data && data.message) || '上传失败', xhr.status, (data && data.error) || 'upload_error'));
      };
      xhr.onerror = () => reject(new ApiError('上传失败，请检查网络', 0, 'network'));
      const fd = new FormData();
      fd.append('file', file);
      xhr.send(fd);
    });
  }
  toggleMod(slug, enabled) { return this.request(`/api/mods/${slug}/toggle`, { method: 'POST', body: { enabled } }); }
  deleteMod(slug) { return this.request(`/api/mods/${slug}`, { method: 'DELETE' }); }
  modFileUrl(slug, path = '') { return this.url(`/api/mods/${slug}/files/${path}`); }

  rooms() { return this.request('/api/rooms'); }
  createRoom(payload) { return this.request('/api/rooms', { method: 'POST', body: payload }); }
  room(code) { return this.request(`/api/rooms/${code}`); }
  joinRoom(code, payload) { return this.request(`/api/rooms/${code}/join`, { method: 'POST', body: payload }); }
  syncRoom(code, payload, timeout = 8000) { return this.request(`/api/rooms/${code}/sync`, { method: 'POST', body: payload, timeout }); }
  editBlock(code, payload) { return this.request(`/api/rooms/${code}/edit`, { method: 'POST', body: payload }); }
  sendChat(code, payload) { return this.request(`/api/rooms/${code}/chat`, { method: 'POST', body: payload }); }
  leaveRoom(code, payload) { return this.request(`/api/rooms/${code}/leave`, { method: 'POST', body: payload }); }
  signal(code, payload) { return this.request(`/api/rooms/${code}/signal`, { method: 'POST', body: payload }); }
  signals(code, to, since) { return this.request(`/api/rooms/${code}/signal?to=${encodeURIComponent(to)}&since=${since}`); }

  docs() { return this.request('/api/docs'); }
  doc(name) { return this.request('/api/docs/' + name); }
  serverPackUrl(fresh = false) { return this.url('/api/serverpack' + (fresh ? '?fresh=1' : '')); }
}

export const api = new Api();

/**
 * 规范化用户输入的服务器地址。
 */
export function normalizeAddress(input) {
  let addr = String(input || '').trim();
  if (!addr) return '';
  if (/^(https?|wss?):\/\//i.test(addr)) return addr.replace(/\/$/, '');
  if (/^[a-zA-Z0-9.\-]+:\d{2,5}$/.test(addr)) return 'http://' + addr;
  if (/^[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(addr)) return 'https://' + addr.replace(/\/$/, '');
  return 'http://' + addr.replace(/\/$/, '');
}

export function isWebSocketAddress(addr) {
  return /^wss?:\/\//i.test(addr);
}

/**
 * 探测服务器：HTTP API 或 WebSocket 服务。
 */
export async function probeServer(address, timeout = 5000) {
  const addr = normalizeAddress(address);
  if (!addr) return { ok: false, error: '地址为空' };
  const started = performance.now();
  if (isWebSocketAddress(addr)) {
    return new Promise((resolve) => {
      let settled = false;
      let ws;
      const done = (result) => {
        if (settled) return;
        settled = true;
        try { ws && ws.close(); } catch { /* ignore */ }
        resolve(result);
      };
      const timer = setTimeout(() => done({ ok: false, error: '连接超时', address: addr }), timeout);
      try {
        ws = new WebSocket(addr);
        ws.onopen = () => {
          clearTimeout(timer);
          done({ ok: true, kind: 'websocket', address: addr, ping: Math.round(performance.now() - started) });
        };
        ws.onerror = () => {
          clearTimeout(timer);
          done({ ok: false, error: 'WebSocket 无法连接', address: addr });
        };
      } catch (e) {
        clearTimeout(timer);
        done({ ok: false, error: e.message, address: addr });
      }
    });
  }
  const httpBase = addr.replace(/\/api\/?$/, '');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const res = await fetch(httpBase + '/api/ping', { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status, address: addr };
    const data = await res.json();
    if (!data || data.app !== 'mcweb') {
      return { ok: false, error: '不是 Minecraft Web 服务器', address: addr };
    }
    return {
      ok: true,
      kind: 'http',
      address: httpBase,
      ping: Math.round(performance.now() - started),
      version: data.version,
      rooms: data.rooms,
      players: data.players,
      protocol: data.protocol,
      features: data.features || [],
    };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '连接超时' : '无法访问服务器', address: addr };
  }
}
