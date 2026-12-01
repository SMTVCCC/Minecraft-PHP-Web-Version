import { Api, probeServer, normalizeAddress } from './core/api.js';
import {
  settings, applyQualityPreset as applyPreset, resetSettings as resetSettingsState,
  clampSettings, profile, saveProfile as persistProfile,
  listWorlds, createWorld as createWorldMeta, deleteWorld as removeWorld,
  loadWorldData, saveWorldData, lastWorldId as getLastWorldId, setLastWorldId,
  updateWorld,
} from './core/state.js';
import { createRegistry } from './engine/blocks.js';
import { TextureAtlas } from './engine/textures.js';
import { AudioEngine } from './engine/audio.js';
import { ModManager } from './engine/modloader.js';
import { Game } from './engine/game.js';
import { Hud } from './ui/hud.js';
import { Screens } from './ui/screens.js';
import { InventoryUI } from './ui/inventory.js';
import { clearIconCache } from './ui/icons.js';
import { toast, promptDialog } from './ui/common.js';
import { RelayTransport, WSTransport } from './net/transport.js';
import { qs } from './core/util.js';

function hashSeed(text) {
  let h = 2166136261;
  const value = String(text || 'mcweb');
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export class App {
  constructor() {
    this.api = new Api();
    this.registry = createRegistry();
    this.atlas = new TextureAtlas();
    this.atlas.build(this.registry);
    this.audio = new AudioEngine();
    this.audio.setVolume(settings.volume);
    this.profile = profile;
    this.playerId = 'p' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-5);
    this.user = null;
    this.canvas = qs('#game-canvas');
    this.hud = new Hud(this);
    this.inventory = new InventoryUI(this);
    this.screens = new Screens(this);
    this.modManager = new ModManager({
      api: this.api,
      onToast: (message, type) => toast(message, type === 'error' ? 'error' : 'info'),
      onChat: (message) => this.hud.addChat(message, 'system'),
    });
    this.game = null;
    this.booting = true;
  }

  get settings() {
    return settings;
  }

  async boot() {
    this.#bootProgress(8, '检查运行环境');
    const bootStatus = qs('#boot-status');
    const setStatus = (text) => {
      if (bootStatus) bootStatus.textContent = text;
    };

    if (this.api.token) {
      try {
        const me = await withTimeout(this.api.me(), 3500, null);
        if (me && me.user) this.user = me.user;
      } catch {
        this.api.setToken('');
      }
    }

    this.#bootProgress(24, '加载扩展列表');
    setStatus('加载模组与材质…');
    try {
      const mods = await withTimeout(this.modManager.fetchMods(), 6000, null);
      if (mods) {
        this.#bootProgress(48, '应用模组与材质');
        await this.modManager.loadAll(mods, this.registry, this.atlas);
        this.#subscribeMods();
      } else {
        this.modManager.mods = [];
      }
    } catch (error) {
      this.modManager.mods = [];
      console.warn('模组加载失败，使用原版内容', error);
    }
    clearIconCache();
    this.#bootProgress(78, '初始化界面');

    this.applyShader();
    this.hud.hide();
    this.#bootProgress(100, '准备就绪');
    setStatus('准备就绪');
    await new Promise((resolve) => setTimeout(resolve, 260));
    qs('#boot-screen')?.classList.add('hidden');
    this.booting = false;
    this.screens.showMainMenu();
  }

  #bootProgress(percent, text) {
    const bar = qs('#boot-progress');
    if (bar) bar.style.width = `${percent}%`;
    const status = qs('#boot-status');
    if (status && text) status.textContent = text;
  }

  toast(message, type = 'info') {
    toast(message, type);
  }

  /* ---------------- 世界 ---------------- */
  createWorld(data) {
    return createWorldMeta(data);
  }

  deleteWorld(id) {
    removeWorld(id);
    toast('世界已删除');
  }

  saveWorldData(id, data) {
    const ok = saveWorldData(id, data);
    if (!ok) toast('世界保存失败：浏览器本地存储空间不足', 'error');
    return ok;
  }

  lastWorldId() {
    return getLastWorldId();
  }

  async startWorld(meta) {
    if (this.game) return;
    const save = loadWorldData(meta.id);
    this.screens.showLoading('正在生成世界…');
    await new Promise((resolve) => setTimeout(resolve, 60));
    let game = null;
    try {
      game = new Game(this);
      await game.start({ worldMeta: meta, save });
      this.game = game;
      setLastWorldId(meta.id);
      updateWorld(meta.id, { lastPlayedAt: Date.now() });
      this.screens.hide();
      this.hud.show();
    } catch (error) {
      if (game) game.stop(false);
      this.hud.hide();
      const message = error && error.message ? error.message : '世界启动失败';
      if (/webgl/i.test(message)) {
        this.screens.showAppError('无法启动 3D 世界', message);
      } else {
        this.screens.showMainMenu();
        toast(message, 'error');
      }
      console.error(error);
    }
  }

  quitToMenu() {
    if (!this.game) {
      this.hud.hide();
      this.screens.showMainMenu();
      return;
    }
    this.inventory.hide();
    this.game.stop(true);
    this.game = null;
    this.hud.hide();
    this.screens.showMainMenu();
  }

  resumeGame() {
    if (this.game) this.game.resume();
  }

  respawn() {
    if (this.game) this.game.respawn();
  }

  /* ---------------- 服务器 / 房间 ---------------- */
  async refreshRooms(container) {
    if (!container) return;
    try {
      const res = await this.api.rooms();
      this.screens.renderRooms(container, res.rooms || [], (room) => this.joinRoom(room));
    } catch (error) {
      container.innerHTML = '';
      container.append(document.createTextNode(error.message || '加载房间失败'));
    }
  }

  async joinRoom(room) {
    let password = '';
    if (room.hasPassword) {
      password = await promptDialog('房间密码', `「${room.name}」需要密码`, { type: 'password' });
      if (password === null) return;
    }
    await this.#beginRoom(this.api, room, password);
  }

  async createRoom(data) {
    try {
      const res = await this.api.createRoom({
        name: data.name,
        mode: data.mode,
        seed: data.seed,
        password: data.password,
        mods: this.modManager.enabledMods().map((m) => m.slug),
      });
      await this.#beginRoom(this.api, res.room, data.password || '');
    } catch (error) {
      toast(error.message || '创建房间失败', 'error');
    }
  }

  async connectAddress(address) {
    const normalized = normalizeAddress(address);
    try {
      toast('正在探测服务器…');
      const info = await probeServer(normalized);
      if (info.kind === 'websocket') {
        const code = await promptDialog('进入 WebSocket 服务器', '请输入房间码（任意字母数字组合）', {
          value: 'MAIN',
          placeholder: '房间码',
        });
        if (code === null) return;
        await this.#beginWebSocket(info.address, (code || 'MAIN').toUpperCase().slice(0, 12));
        return;
      }
      const api = new Api(info.address);
      const roomsRes = await api.rooms();
      const rooms = (roomsRes && roomsRes.rooms) || [];
      if (!rooms.length) {
        const created = await api.createRoom({ name: `${this.profile.name} 的房间`, mode: 'survival' });
        await this.#beginRoom(api, created.room, '');
      } else {
        this.screens.showServerRooms(info.address, rooms);
      }
    } catch (error) {
      toast(error.message || '连接服务器失败', 'error');
    }
  }

  async createRoomOn(address) {
    try {
      const api = new Api(address);
      const created = await api.createRoom({ name: `${this.profile.name} 的房间`, mode: 'survival' });
      await this.#beginRoom(api, created.room, '');
    } catch (error) {
      toast(error.message || '创建房间失败', 'error');
    }
  }

  async joinExternalRoom(address, room) {
    let password = '';
    if (room.hasPassword) {
      password = await promptDialog('房间密码', `「${room.name}」需要密码`, { type: 'password' });
      if (password === null) return;
    }
    await this.#beginRoom(new Api(address), room, password);
  }

  async connectServer(server) {
    try {
      await this.api.visitServer(server.id);
    } catch {
      /* 访问计数失败不影响连接 */
    }
    if (server.address === 'self') {
      this.screens.showMultiplayer();
      return;
    }
    await this.connectAddress(server.address);
  }

  async addServer(data) {
    try {
      await this.api.addServer(data);
      toast('服务器已添加');
    } catch (error) {
      toast(error.message || '添加服务器失败', 'error');
      throw error;
    }
  }

  async favoriteServer(id) {
    try {
      const res = await this.api.favoriteServer(id);
      toast(res.favorite ? '已收藏服务器' : '已取消收藏');
    } catch (error) {
      toast(error.message || '操作失败', 'error');
    }
  }

  async deleteServer(id) {
    try {
      await this.api.deleteServer(id);
      toast('服务器已删除');
    } catch (error) {
      toast(error.message || '删除失败', 'error');
    }
  }

  async #beginRoom(api, room, password) {
    if (this.game) return;
    this.screens.showLoading(`正在加入「${room.name}」…`);
    const transport = new RelayTransport({
      api,
      code: room.code,
      name: this.profile.name,
      mode: room.mode,
      playerId: this.playerId,
    });
    const meta = { id: null, name: room.name, seed: room.seed, mode: room.mode, room: true };
    const game = new Game(this);
    try {
      await game.start({ worldMeta: meta, save: null, transport, joinPassword: password || '' });
      this.game = game;
      this.screens.hide();
      this.hud.show();
      toast(`已加入房间 ${room.code}`);
    } catch (error) {
      transport.leave();
      game.stop(false);
      this.hud.hide();
      this.screens.showMultiplayer();
      toast(error.message || '加入房间失败', 'error');
    }
  }

  async #beginWebSocket(address, code) {
    if (this.game) return;
    this.screens.showLoading(`正在连接 ${address}…`);
    const transport = new WSTransport({
      address,
      code,
      name: this.profile.name,
      mode: 'survival',
      playerId: this.playerId,
    });
    const meta = { id: null, name: `WS 房间 ${code}`, seed: hashSeed(code), mode: 'survival', room: true };
    const game = new Game(this);
    try {
      await game.start({ worldMeta: meta, save: null, transport });
      this.game = game;
      this.screens.hide();
      this.hud.show();
      toast(`已连接 WebSocket 服务器（房间 ${code}）`);
    } catch (error) {
      transport.leave();
      game.stop(false);
      this.hud.hide();
      this.screens.showMultiplayer();
      toast(error.message || 'WebSocket 连接失败', 'error');
    }
  }

  /* ---------------- 模组 ---------------- */
  async reloadMods() {
    const registry = createRegistry();
    const atlas = new TextureAtlas();
    let ok = false;
    try {
      const mods = await this.modManager.fetchMods();
      await this.modManager.loadAll(mods, registry, atlas);
      ok = true;
    } catch (error) {
      toast(`模组加载失败：${error.message || error}`, 'error');
    }
    if (!ok) return;
    clearIconCache();
    this.registry = registry;
    this.atlas = atlas;
    if (this.game) this.game.applyModChanges(registry, atlas);
    this.#subscribeMods();
    this.applyShader();
    toast('模组已热重载');
  }

  #subscribeMods() {
    this.modManager.on('shader', () => this.applyShader());
  }

  async toggleMod(slug, enabled) {
    try {
      await this.api.toggleMod(slug, enabled);
      await this.reloadMods();
      this.screens.showMods();
    } catch (error) {
      toast(error.message || '切换模组失败', 'error');
    }
  }

  async deleteMod(slug) {
    try {
      await this.api.deleteMod(slug);
      await this.reloadMods();
      this.screens.showMods();
      toast('模组已删除');
    } catch (error) {
      toast(error.message || '删除模组失败', 'error');
    }
  }

  async uploadMod(file) {
    try {
      toast('正在上传并解析模组…');
      const res = await this.api.uploadMod(file);
      toast(`已安装 ${res.mod ? res.mod.name : '模组'}`);
      await this.reloadMods();
      this.screens.showMods();
    } catch (error) {
      toast(error.message || '上传失败', 'error');
    }
  }

  applyShader() {
    const state = this.modManager.shaderState;
    const active = state && state.enabled && settings.postFx;
    this.canvas.style.filter = active ? (state.css || '') : '';
    document.body.classList.toggle('shader-aurora', !!(active && state.aurora));
  }

  /* ---------------- 设置 / 资料 / 账号 ---------------- */
  updateSetting(key, value) {
    settings[key] = value;
    clampSettings({});
    this.applySettings();
  }

  applyQualityPreset(key) {
    applyPreset(key);
    this.applySettings();
  }

  resetSettings() {
    resetSettingsState();
    this.applySettings();
    toast('已恢复默认设置');
  }

  applySettings() {
    this.audio.setVolume(settings.volume);
    if (this.game) {
      this.game.settings = settings;
      if (this.game.renderer) this.game.renderer.setSettings(settings);
    }
    this.applyShader();
  }

  saveProfile(name, skin) {
    profile.name = name || 'Steve';
    profile.skin = skin || '#4a90d9';
    persistProfile();
  }

  async login(username, password) {
    if (!username || !password) throw new Error('请输入用户名和密码');
    const res = await this.api.login(username, password);
    this.api.setToken(res.token);
    this.user = res.user;
    toast(`欢迎回来，${res.user.name}`);
    return res;
  }

  async register(username, password) {
    if (!username || !password) throw new Error('请输入用户名和密码');
    const res = await this.api.register(username, password);
    this.api.setToken(res.token);
    this.user = res.user;
    toast(`注册成功，欢迎 ${res.user.name}`);
    return res;
  }

  async logout() {
    try {
      await this.api.logout();
    } catch {
      /* 忽略退出请求失败 */
    }
    this.api.setToken('');
    this.user = null;
    toast('已退出登录');
    this.screens.showMainMenu();
  }
}
