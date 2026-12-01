/**
 * 联机传输层：HTTP 中转（默认，兼容性最好）与 WebSocket（低延迟）。
 */
export class BaseTransport {
  constructor() {
    this.handlers = new Map();
    this.playerId = '';
    this.room = null;
    this.snapshot = [];
    this.state = null;
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
    return () => {
      const list = this.handlers.get(event) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit(event, data) {
    for (const fn of this.handlers.get(event) || []) {
      try { fn(data); } catch (e) { console.warn('[transport]', event, e); }
    }
  }

  update(dt, state) {
    this.state = state;
  }

  startRealtime() {}
  sendEdit() {}
  sendChat() {}
  close() {}
}

export class RelayTransport extends BaseTransport {
  constructor(api, opts) {
    super();
    this.api = api;
    this.code = opts.room.code;
    this.name = opts.name;
    this.password = opts.password || '';
    this.playerIdInput = opts.playerId || '';
    this.lastEventId = 0;
    this.running = false;
    this.timer = null;
    this.interval = opts.interval || 160;
    this.lastStateSent = 0;
    this.lastError = 0;
    this.started = false;
  }

  async join() {
    const data = await this.api.joinRoom(this.code, {
      name: this.name,
      password: this.password,
      playerId: this.playerIdInput,
    });
    this.playerId = data.playerId;
    this.room = data.room;
    this.snapshot = data.blocks || [];
    this.lastEventId = data.version || 0;
    this.emit('joined', data);
    this.emit('blocks', this.snapshot);
    return data;
  }

  startRealtime() {
    if (this.started) return;
    this.started = true;
    this.running = true;
    this.loop();
  }

  async loop() {
    if (!this.running) return;
    try {
      const res = await this.api.syncRoom(this.code, {
        playerId: this.playerId,
        since: this.lastEventId,
        state: this.state,
      }, 8000);
      if (!this.running) return;
      if (res.players) this.emit('players', res.players);
      for (const ev of res.events || []) {
        this.lastEventId = Math.max(this.lastEventId, ev.id);
        if (ev.type === 'block' && ev.data) {
          if (ev.playerId === this.playerId) continue;
          this.emit('block', ev.data);
        } else if (ev.type === 'chat' && ev.data) {
          if (ev.playerId === this.playerId) continue;
          this.emit('chat', { name: ev.data.name || '玩家', text: ev.data.text || '', cls: '' });
        } else if (ev.type === 'join' && ev.data) {
          if (ev.playerId !== this.playerId) this.emit('system', `${ev.data.name || '玩家'} 加入了房间`);
        } else if (ev.type === 'leave' && ev.data) {
          if (ev.playerId !== this.playerId) this.emit('system', `${ev.data.name || '玩家'} 离开了房间`);
        }
      }
      if (res.version) this.lastEventId = Math.max(this.lastEventId, res.version);
      this.lastError = 0;
    } catch (e) {
      const now = Date.now();
      if (now - this.lastError > 8000) {
        this.lastError = now;
        if (e.code === 'room_not_found') {
          this.emit('error', '房间已关闭');
          this.running = false;
          return;
        }
        this.emit('status', '连接不稳定，正在重试…');
      }
    }
    if (this.running) {
      this.timer = setTimeout(() => this.loop(), this.interval);
    }
  }

  sendEdit(x, y, z, block) {
    this.api.editBlock(this.code, { playerId: this.playerId, x, y, z, block }).catch((e) => {
      if (e.code === 'rate_limited') {
        const now = Date.now();
        if (now - this.lastError > 3000) {
          this.lastError = now;
          this.emit('status', '操作过于频繁，已限流');
        }
      }
    });
  }

  sendChat(text) {
    this.api.sendChat(this.code, { playerId: this.playerId, text }).catch((e) => {
      this.emit('error', '消息发送失败：' + e.message);
    });
  }

  close() {
    if (!this.running) return;
    this.running = false;
    clearTimeout(this.timer);
    try {
      this.api.leaveRoom(this.code, { playerId: this.playerId });
    } catch { /* ignore */ }
  }
}

/**
 * WebSocket 传输：协议与服务端 bin/wsserver.php 对应。
 */
export class WsTransport extends BaseTransport {
  constructor(api, opts) {
    super();
    this.api = api;
    this.url = opts.url;
    this.code = opts.room?.code || opts.code;
    this.name = opts.name;
    this.password = opts.password || '';
    this.playerIdInput = opts.playerId || '';
    this.ws = null;
    this.connected = false;
    this.joined = false;
    this.timer = null;
    this.started = false;
    this.lastSend = 0;
    this.joinResolve = null;
    this.joinReject = null;
    this.buffer = [];
  }

  join() {
    return new Promise((resolve, reject) => {
      this.joinResolve = resolve;
      this.joinReject = reject;
      const timeout = setTimeout(() => {
        if (!this.joined) {
          try { this.ws && this.ws.close(); } catch { /* ignore */ }
          reject(new Error('连接 WebSocket 服务器超时'));
        }
      }, 9000);
      this.joinTimeout = timeout;
      try {
        this.ws = new WebSocket(this.url);
      } catch (e) {
        clearTimeout(timeout);
        reject(new Error('WebSocket 地址无效：' + e.message));
        return;
      }
      this.ws.onopen = () => {
        this.connected = true;
        this.send({
          type: 'join',
          room: this.code,
          name: this.name,
          password: this.password,
          playerId: this.playerIdInput,
        });
      };
      this.ws.onmessage = (ev) => this.onMessage(ev);
      this.ws.onerror = () => {
        if (!this.joined) {
          clearTimeout(timeout);
          reject(new Error('WebSocket 连接失败'));
        } else {
          this.emit('status', 'WebSocket 连接异常');
        }
      };
      this.ws.onclose = () => {
        this.connected = false;
        if (this.joined) {
          this.emit('status', '已断开与 WebSocket 服务器的连接');
        } else {
          clearTimeout(timeout);
          reject(new Error('WebSocket 连接已关闭'));
        }
      };
    });
  }

  onMessage(ev) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (!this.joined && msg.type === 'welcome') {
      this.joined = true;
      this.playerId = msg.playerId;
      this.room = msg.room;
      this.snapshot = msg.blocks || [];
      clearTimeout(this.joinTimeout);
      this.emit('joined', { room: msg.room, playerId: msg.playerId, blocks: this.snapshot, version: msg.version || 0 });
      this.emit('blocks', this.snapshot);
      if (msg.players) this.emit('players', msg.players);
      this.joinResolve?.(msg);
      return;
    }
    if (!this.joined) {
      if (msg.type === 'error') {
        clearTimeout(this.joinTimeout);
        this.joinReject?.(new Error(msg.message || '加入房间失败'));
      }
      return;
    }
    switch (msg.type) {
      case 'players':
        this.emit('players', msg.players || []);
        break;
      case 'block':
        if (msg.playerId === this.playerId) break;
        this.emit('block', { x: msg.x, y: msg.y, z: msg.z, block: msg.block });
        break;
      case 'chat':
        if (msg.playerId === this.playerId) break;
        this.emit('chat', { name: msg.name || '玩家', text: msg.text || '' });
        break;
      case 'join':
        if (msg.playerId !== this.playerId) this.emit('system', `${msg.name || '玩家'} 加入了房间`);
        break;
      case 'leave':
        if (msg.playerId !== this.playerId) this.emit('system', `${msg.name || '玩家'} 离开了房间`);
        break;
      case 'error':
        this.emit('error', msg.message || '服务器错误');
        break;
      case 'pong':
        break;
      default:
        break;
    }
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  startRealtime() {
    if (this.started) return;
    this.started = true;
    this.timer = setInterval(() => {
      if (!this.connected || !this.state) return;
      const now = performance.now();
      if (now - this.lastSend < 90) return;
      this.lastSend = now;
      this.send({ type: 'state', ...this.state });
    }, 100);
  }

  sendEdit(x, y, z, block) {
    this.send({ type: 'edit', x, y, z, block });
  }

  sendChat(text) {
    this.send({ type: 'chat', text });
  }

  close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'leave' });
        this.ws.close();
      }
    } catch { /* ignore */ }
    this.connected = false;
    this.joined = false;
  }
}
