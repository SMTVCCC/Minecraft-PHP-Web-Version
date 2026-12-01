const BASE = window.MCWEB_BASE || '';
const TOKEN_KEY = 'mcweb.token';

export function normalizeAddress(address) {
  let a = String(address || '').trim().replace(/\/+$/, '');
  if (!a) return '';
  if (!/^(https?|wss?):\/\//i.test(a)) a = 'http://' + a;
  return a;
}

export function isWebSocketAddress(address) {
  return /^wss?:\/\//i.test(normalizeAddress(address));
}

export class Api {
  constructor(base = BASE) {
    this.base = String(base || '').replace(/\/+$/, '');
    this.token = '';
    try { this.token = localStorage.getItem(TOKEN_KEY) || ''; } catch { /* ignore */ }
  }

  setToken(token) {
    this.token = token || '';
    try {
      if (this.token) localStorage.setItem(TOKEN_KEY, this.token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch { /* ignore */ }
  }

  async request(path, options = {}) {
    let url = this.base + '/api' + path;
    const method = options.method || 'GET';
    if (method === 'GET') url += (url.includes('?') ? '&' : '?') + 't=' + Date.now();
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers['X-Auth-Token'] = this.token;
    let response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch (error) {
      throw new Error('无法连接服务器，请检查网络或地址');
    }
    let data = null;
    try { data = await response.json(); } catch { /* ignore */ }
    const payloadOk = !!(data && data.ok === true);
    if ((!response.ok && !payloadOk) || (data && data.ok === false)) {
      const err = new Error((data && data.message) || `请求失败（${response.status}）`);
      err.code = data && data.error;
      err.status = response.status;
      throw err;
    }
    return data || {};
  }

  get(path) { return this.request(path); }
  post(path, body) { return this.request(path, { method: 'POST', body: body || {} }); }
  del(path) { return this.request(path, { method: 'DELETE' }); }

  ping() { return this.request('/ping'); }
  config() { return this.request('/config'); }
  stats() { return this.request('/stats'); }
  register(username, password) { return this.post('/auth/register', { username, password }); }
  login(username, password) { return this.post('/auth/login', { username, password }); }
  me() { return this.get('/auth/me'); }
  logout() { return this.post('/auth/logout'); }

  servers() { return this.get('/servers'); }
  addServer(data) { return this.post('/servers', data); }
  deleteServer(id) { return this.del('/servers/' + id); }
  favoriteServer(id) { return this.post(`/servers/${id}/favorite`); }
  visitServer(id) { return this.post(`/servers/${id}/visit`); }

  mods() { return this.get('/mods'); }
  toggleMod(slug, enabled) { return this.post(`/mods/${slug}/toggle`, { enabled }); }
  deleteMod(slug) { return this.del(`/mods/${slug}`); }
  modFileUrl(slug, file) { return `${this.base}/api/mods/${encodeURIComponent(slug)}/files/${file.split('/').map(encodeURIComponent).join('/')}`; }
  uploadMod(file) {
    const form = new FormData();
    form.append('file', file);
    const headers = {};
    if (this.token) headers['X-Auth-Token'] = this.token;
    return fetch(this.base + '/api/mods/upload', { method: 'POST', body: form, headers, cache: 'no-store' })
      .then(async (r) => {
        const data = await r.json().catch(() => null);
        if ((!r.ok && !(data && data.ok === true)) || (data && data.ok === false)) {
          throw new Error((data && data.message) || '上传失败');
        }
        return data;
      });
  }

  rooms() { return this.get('/rooms'); }
  room(code) { return this.get('/rooms/' + encodeURIComponent(code)); }
  createRoom(data) { return this.post('/rooms', data); }
  joinRoom(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/join`, data); }
  syncRoom(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/sync`, data); }
  editRoom(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/edit`, data); }
  chatRoom(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/chat`, data); }
  leaveRoom(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/leave`, data); }
  signal(code, data) { return this.post(`/rooms/${encodeURIComponent(code)}/signal`, data); }
  signals(code, to, since) { return this.get(`/rooms/${encodeURIComponent(code)}/signal?to=${encodeURIComponent(to)}&since=${since}`); }

  docs() { return this.get('/docs'); }
  doc(name) { return this.get('/docs/' + encodeURIComponent(name)); }
  serverPackUrl(base) { return (base ?? this.base) + '/api/serverpack'; }
}

export async function probeServer(address) {
  const normalized = normalizeAddress(address);
  if (!normalized) throw new Error('地址不能为空');
  if (/^wss?:\/\//i.test(normalized)) {
    await new Promise((resolve, reject) => {
      let ws;
      const timer = setTimeout(() => {
        try { ws && ws.close(); } catch { /* ignore */ }
        reject(new Error('WebSocket 连接超时'));
      }, 4000);
      try {
        ws = new WebSocket(normalized);
      } catch {
        clearTimeout(timer);
        reject(new Error('WebSocket 地址无效'));
        return;
      }
      ws.onopen = () => {
        clearTimeout(timer);
        try { ws.close(); } catch { /* ignore */ }
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('无法连接 WebSocket 服务器'));
      };
    });
    return { ok: true, kind: 'websocket', address: normalized };
  }
  const api = new Api(normalized);
  const ping = await api.ping();
  if (ping.app !== 'mcweb') throw new Error('该地址不是 Minecraft Web 服务器');
  return { ok: true, kind: 'http', address: normalized, ping };
}
