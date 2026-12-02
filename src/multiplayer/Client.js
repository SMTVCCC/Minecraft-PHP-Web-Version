// Multiplayer client: connects to a WS relay room, broadcasts local state,
// applies remote state.
// import { Protocol } from './Protocol.js';

export class MultiplayerClient {
  constructor({ wsUrl, world, registry, hud }) {
    this.wsUrl = wsUrl;
    this.world = world;
    this.registry = registry;
    this.hud = hud;
    this.ws = null;
    this.room = null;
    this.uuid = crypto.randomUUID();
    this.name = 'Player-' + this.uuid.slice(0, 4);
    this.remotePlayers = new Map(); // uuid -> { name, pos, yaw, pitch }
    this.connected = false;
    this._tickTimer = null;
  }

  async createRoom({ name, max = 8 }) {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, max, mods: [...this.registry.mods.keys()] }),
    });
    if (!res.ok) throw new Error(`create room: HTTP ${res.status}`);
    const { room, token } = await res.json();
    this.room = room;
    this._connect(token);
    return room;
  }

  joinRoom({ room, token }) {
    this.room = room;
    this._connect(token);
  }

  _connect(token) {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.onopen = () => {
      this.connected = true;
      this.ws.send(JSON.stringify({
        type: 'hello',
        room: this.room,
        token,
        clientVersion: '1.0.0',
        uuid: this.uuid,
        name: this.name,
        mods: [...this.registry.mods.keys()],
      }));
      this._startTick();
      this._startPong();
    };
    this.ws.onmessage = (e) => this._onMessage(JSON.parse(e.data));
    this.ws.onclose = () => {
      this.connected = false;
      this._stopTick();
      this.hud?.showStatus('disconnected');
    };
  }

  _startTick() {
    this._stopTick();
    this._tickTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const p = this._playerState();
      this.ws.send(JSON.stringify({
        type: 'tick',
        id: this.uuid,
        pos: [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.z * 100) / 100],
        yaw: p.yaw,
        pitch: p.pitch,
        onGround: p.onGround,
        mode: p.mode,
        seq: this._seq++,
      }));
      this._seq = 0;
    }, 100); // 10 Hz
  }
  _stopTick() { if (this._tickTimer) { clearInterval(this._tickTimer); this._tickTimer = null; } }
  _seq = 0;

  _startPong() {
    this._pongTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
    }, 5000);
  }

  _playerState() {
    const p = this._getLocalPlayer?.();
    if (!p) return {};
    return {
      x: p.pos.x, y: p.pos.y, z: p.pos.z,
      yaw: p.yaw, pitch: p.pitch,
      onGround: p.onGround,
      mode: p.creative ? 'creative' : 'survival',
    };
  }

  // Hooked by game.js
  setLocalPlayerGetter(fn) { this._getLocalPlayer = fn; }

  _onMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        this.hud?.showStatus(`room ${msg.room} — ${msg.players.length} online`);
        for (const p of msg.players) this._upsertRemote(p);
        break;
      case 'join':
        this._upsertRemote({ id: msg.id, name: msg.name });
        this.hud?.showChat(`[+] ${msg.name} joined`);
        break;
      case 'leave':
        this.remotePlayers.delete(msg.id);
        this.hud?.showChat(`[-] ${msg.id} left`);
        break;
      case 'tick.batch':
        for (const p of msg.players) {
          const r = this.remotePlayers.get(p.id);
          if (r) {
            r.pos = p.pos;
            r.yaw = p.yaw;
            r.pitch = p.pitch;
          } else {
            this._upsertRemote({ id: p.id, name: p.name ?? '??', pos: p.pos, yaw: p.yaw, pitch: p.pitch });
          }
        }
        break;
      case 'block.set':
        this.world.setBlock(msg.x, msg.y, msg.z, msg.blockId);
        this.engine?.markChunkDirty(msg.x >> 4, msg.y >> 4, msg.z >> 4);
        break;
      case 'block.break':
        this.world.setBlock(msg.x, msg.y, msg.z, 0);
        this.engine?.markChunkDirty(msg.x >> 4, msg.y >> 4, msg.z >> 4);
        break;
      case 'chat':
        this.hud?.showChat(`${msg.name ?? msg.id}: ${msg.msg}`);
        break;
      case 'pong':
        this.hud?.showStatus(`ping ${msg.t}ms`);
        break;
      case 'error':
        this.hud?.showStatus(`server: ${msg.msg}`);
        break;
    }
  }

  _upsertRemote(p) {
    this.remotePlayers.set(p.id, {
      name: p.name,
      pos: p.pos ?? [0, 30, 0],
      yaw: p.yaw ?? 0,
      pitch: p.pitch ?? 0,
      mode: p.mode,
      version: p.version,
      mods: p.mods,
    });
  }

  chat(msg) {
    if (!this.ws || !this.connected) return;
    const m = String(msg).slice(0, 128);
    this.ws.send(JSON.stringify({ type: 'chat', id: this.uuid, name: this.name, msg: m }));
  }

  // Hook by game.js to forward local edits
  broadcastBlockSet(x, y, z, blockId) {
    if (!this.ws || !this.connected) return;
    this.ws.send(JSON.stringify({ type: 'block.set', id: this.uuid, x, y, z, blockId }));
  }

  broadcastBlockBreak(x, y, z) {
    if (!this.ws || !this.connected) return;
    this.ws.send(JSON.stringify({ type: 'block.break', id: this.uuid, x, y, z }));
  }

  disconnect() {
    this._stopTick();
    if (this._pongTimer) clearInterval(this._pongTimer);
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }
}
