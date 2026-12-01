function noop() {}

export class RelayTransport {
  constructor(options) {
    this.kind = 'http';
    this.api = options.api;
    this.code = String(options.code || '');
    this.name = options.name || '玩家';
    this.mode = options.mode || 'survival';
    this.playerId = options.playerId || '';
    this.onBlocks = options.onBlocks || noop;
    this.onPlayers = options.onPlayers || noop;
    this.onEvent = options.onEvent || noop;
    this.onError = options.onError || noop;
    this.version = 0;
    this.lastTick = 0;
    this.inFlight = false;
    this.closed = false;
  }

  async join(password = '') {
    const res = await this.api.joinRoom(this.code, {
      playerId: this.playerId,
      name: this.name,
      password,
    });
    this.playerId = res.playerId || this.playerId;
    this.version = Number(res.version) || 0;
    if (Array.isArray(res.blocks) && res.blocks.length) {
      this.onBlocks(res.blocks);
    }
    if (Array.isArray(res.players)) this.onPlayers(res.players);
    this.closed = false;
    return res;
  }

  tick(state, now = performance.now()) {
    if (this.closed || this.inFlight) return;
    if (now - this.lastTick < 160) return;
    this.lastTick = now;
    this.inFlight = true;
    this.api.syncRoom(this.code, {
      playerId: this.playerId,
      since: this.version,
      state,
    }).then((res) => {
      this.inFlight = false;
      if (this.closed) return;
      if (Array.isArray(res.players)) this.onPlayers(res.players);
      if (Number(res.version) > this.version) this.version = Number(res.version);
      const events = Array.isArray(res.events) ? res.events : [];
      for (const event of events) {
        if (!event || event.playerId === this.playerId) continue;
        this.dispatch(event);
      }
    }).catch((error) => {
      this.inFlight = false;
      this.onError(error);
    });
  }

  dispatch(event) {
    if (event.type === 'block') {
      const data = event.data || {};
      this.onEvent({ type: 'edit', x: data.x, y: data.y, z: data.z, block: data.block, playerId: event.playerId });
    } else if (event.type === 'chat') {
      const data = event.data || {};
      this.onEvent({ type: 'chat', name: data.name || '玩家', text: data.text || '', playerId: event.playerId });
    } else if (event.type === 'join') {
      this.onEvent({ type: 'join', name: (event.data && event.data.name) || '玩家', playerId: event.playerId });
    } else if (event.type === 'leave') {
      this.onEvent({ type: 'leave', name: (event.data && event.data.name) || '玩家', playerId: event.playerId });
    }
  }

  sendEdit(x, y, z, block) {
    if (this.closed) return;
    this.api.editRoom(this.code, { playerId: this.playerId, x, y, z, block }).catch((error) => this.onError(error));
  }

  sendChat(text) {
    if (this.closed) return;
    this.api.chatRoom(this.code, { playerId: this.playerId, text }).catch((error) => this.onError(error));
  }

  async leave() {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.api.leaveRoom(this.code, { playerId: this.playerId, name: this.name });
    } catch {
      /* 离开失败不阻塞退出 */
    }
  }
}

export class WSTransport {
  constructor(options) {
    this.kind = 'websocket';
    this.address = options.address;
    this.code = String(options.code || 'ROOM');
    this.name = options.name || '玩家';
    this.mode = options.mode || 'survival';
    this.playerId = options.playerId || '';
    this.onBlocks = options.onBlocks || noop;
    this.onPlayers = options.onPlayers || noop;
    this.onEvent = options.onEvent || noop;
    this.onError = options.onError || noop;
    this.socket = null;
    this.connected = false;
    this.lastTick = 0;
    this.closed = false;
  }

  join() {
    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        socket = new WebSocket(this.address);
      } catch {
        reject(new Error('WebSocket 地址无效'));
        return;
      }
      this.socket = socket;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { socket.close(); } catch { /* ignore */ }
          reject(new Error('连接超时'));
        }
      }, 7000);
      socket.onopen = () => {
        socket.send(JSON.stringify({
          type: 'join',
          room: this.code,
          playerId: this.playerId,
          name: this.name,
          mode: this.mode,
        }));
      };
      socket.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === 'welcome') {
          this.connected = true;
          this.playerId = data.playerId || this.playerId;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            if (Array.isArray(data.blocks)) this.onBlocks(data.blocks);
            if (Array.isArray(data.players)) this.onPlayers(data.players);
            resolve(data);
          }
          return;
        }
        this.#dispatch(data);
      };
      socket.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('无法连接 WebSocket 服务器'));
        }
      };
      socket.onclose = () => {
        this.connected = false;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('WebSocket 连接已关闭'));
        } else if (!this.closed) {
          this.onError(new Error('与服务器的连接已断开'));
        }
      };
    });
  }

  #dispatch(data) {
    if (!data || !data.type) return;
    if (data.type === 'players') {
      if (Array.isArray(data.players)) this.onPlayers(data.players);
      return;
    }
    if (data.type === 'edit') {
      if (data.playerId === this.playerId) return;
      this.onEvent({ type: 'edit', x: data.x, y: data.y, z: data.z, block: data.block, playerId: data.playerId });
      return;
    }
    if (data.type === 'chat') {
      if (data.playerId === this.playerId) return;
      this.onEvent({ type: 'chat', name: data.name || '玩家', text: data.text || '', playerId: data.playerId });
      return;
    }
    if (data.type === 'join') {
      this.onEvent({ type: 'join', name: data.name || '玩家', playerId: data.playerId });
      return;
    }
    if (data.type === 'leave') {
      this.onEvent({ type: 'leave', name: data.name || '玩家', playerId: data.playerId });
    }
  }

  #send(payload) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    try { this.socket.send(JSON.stringify(payload)); } catch { /* ignore */ }
  }

  tick(state, now = performance.now()) {
    if (this.closed || !this.connected) return;
    if (now - this.lastTick < 160) return;
    this.lastTick = now;
    this.#send({ type: 'state', ...state });
  }

  sendEdit(x, y, z, block) {
    this.#send({ type: 'edit', x, y, z, block });
  }

  sendChat(text) {
    this.#send({ type: 'chat', text });
  }

  leave() {
    this.closed = true;
    this.connected = false;
    if (this.socket) {
      try { this.socket.close(); } catch { /* ignore */ }
    }
  }
}
