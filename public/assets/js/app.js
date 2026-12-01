/**
 * 应用控制器：启动、界面路由、游戏生命周期、联机、模组热加载、账号与设置。
 */
import { qs, withBase, copyText, store, sleep } from './core/util.js';
import { api, Api, probeServer, normalizeAddress, isWebSocketAddress } from './core/api.js';
import { settings, profile, saveProfile, applyQualityPreset, resetSettings, saveSettings, loadWorldData, saveWorldData, getWorldMeta, createWorld, deleteWorld, listWorlds } from './core/state.js';
import { createRegistry } from './engine/blocks.js';
import { TextureAtlas } from './engine/textures.js';
import { modManager } from './engine/modloader.js';
import { Game } from './engine/game.js';
import { audio } from './engine/audio.js';
import { Hud } from './ui/hud.js';
import { InventoryUI } from './ui/inventory.js';
import { clearIconCache } from './ui/icons.js';
import { toast, openModal, confirmDialog, closeModal } from './ui/common.js';
import { mainMenu, worldsScreen, multiplayerScreen, serversScreen, modsScreen, settingsScreen, helpScreen, openAccountModal } from './ui/screens.js';
import { RelayTransport, WsTransport } from './net/transport.js';

export class App {
  constructor() {
    this.canvas = qs('#game-canvas');
    this.screenRoot = qs('#screen-root');
    this.bootScreen = qs('#boot-screen');
    this.api = api;
    this.user = null;
    this.registry = null;
    this.atlas = null;
    this.game = null;
    this.currentWorldId = null;
    this.currentScreen = 'menu';
    this.serverContext = null;
    this.modManager = modManager;
    this.settings = settings;
    this.profile = profile;
    this.worldApiCache = new Map();
    this.hud = new Hud(this);
    this.inventory = new InventoryUI(this);
    this.lastSaveAt = 0;
    this.screenParams = {};
    this.gameHooks = this.createGameHooks();
    this.pointerLockHintShown = false;
    // 每个标签页独立的联机身份，避免同一浏览器多开标签页时互相顶号
    let sessionPlayerId = '';
    try { sessionPlayerId = sessionStorage.getItem('mcweb.sessionPlayerId') || ''; } catch { /* ignore */ }
    if (!sessionPlayerId) {
      sessionPlayerId = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { sessionStorage.setItem('mcweb.sessionPlayerId', sessionPlayerId); } catch { /* ignore */ }
    }
    this.playerId = sessionPlayerId;
  }

  /* ---------------- 启动 ---------------- */
  async boot() {
    const setProgress = (pct, text) => {
      const bar = qs('#boot-progress');
      const status = qs('#boot-status');
      if (bar) bar.style.width = Math.round(pct * 100) + '%';
      if (status && text) status.textContent = text;
    };
    try {
      setProgress(0.05, '检查浏览器能力…');
      await sleep(60);
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      this.webgl2 = !!gl;
      if (gl) gl.getExtension('WEBGL_lose_context')?.loseContext();

      setProgress(0.15, '加载玩家档案…');
      if (api.token) {
        try { this.user = (await api.me()).user; } catch { this.user = null; }
      }
      this.refreshProfileDefaults();

      setProgress(0.25, '加载模组与资源包…');
      await this.buildContent((p, t) => setProgress(0.25 + p * 0.5, t));

      setProgress(0.82, '准备界面…');
      this.bindGlobalEvents();
      this.hud.setGame(null);
      this.showScreen('menu');
      if (!this.webgl2) {
        toast('当前浏览器未启用 WebGL2，可以浏览菜单与模组，但无法进入世界。', 'warn', 6000);
      }
      setProgress(1, '完成');
      await sleep(160);
      this.bootScreen.classList.add('fade-out');
      setTimeout(() => this.bootScreen.remove(), 700);
    } catch (err) {
      console.error(err);
      const fatal = qs('#fatal-error');
      const msg = qs('#fatal-message');
      if (msg) msg.textContent = err.message || String(err);
      if (fatal) fatal.classList.remove('hidden');
      this.bootScreen?.classList.add('fade-out');
    }
  }

  refreshProfileDefaults() {
    if (!profile.name || profile.name === 'Steve') {
      profile.name = 'Steve';
    }
  }

  showFatal(message) {
    const fatal = qs('#fatal-error');
    const msg = qs('#fatal-message');
    if (msg) msg.textContent = message;
    if (fatal) fatal.classList.remove('hidden');
  }

  async buildContent(onProgress = null) {
    onProgress?.(0.05, '注册方块与物品…');
    this.registry = createRegistry();
    onProgress?.(0.25, '读取已启用模组…');
    await modManager.loadAll(this.registry);
    onProgress?.(0.55, '绘制纹理图集…');
    const atlas = new TextureAtlas(this.registry);
    for (const [tile, val] of modManager.textures) {
      if (!val) continue;
      if (val.type === 'draw') atlas.override(tile, val.fn);
      else if (val.type === 'image') atlas.override(tile, { type: 'image', image: val.image });
    }
    await atlas.build();
    this.atlas = atlas;
    clearIconCache();
    onProgress?.(0.9, '模组加载完成');
    if (modManager.errorList.length) {
      const names = modManager.errorList.map((e) => e.slug).join('、');
      toast(`部分模组加载失败：${names}（详见模组页）`, 'warn', 4200);
    }
    return atlas;
  }

  bindGlobalEvents() {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (qs('#modal-root') && !qs('#modal-root').classList.contains('hidden')) return;
      if (this.game) {
        if (this.game.inventoryOpen) return;
        if (this.game.chatOpen) return;
        if (this.game.paused) {
          if (this.currentScreen && this.currentScreen.startsWith('settings')) return;
          this.resumeGame();
        }
        return;
      }
      if (this.currentScreen && this.currentScreen !== 'menu') {
        this.showScreen('menu');
      }
    });
    window.addEventListener('beforeunload', () => {
      if (this.game) this.game.save(true);
    });
    this.canvas.addEventListener('pointerlockerror', () => {
      toast('鼠标锁定失败，请再点击一次游戏画面', 'warn');
    });
  }

  /* ---------------- 界面路由 ---------------- */
  showScreen(name, params = {}) {
    if (this.game && !this.game.paused && name !== 'game') {
      // 从游戏内打开界面时暂停
      if (name === 'settings' || name === 'help') this.game.pause('ui');
    }
    this.hud.hidePause();
    this.hud.hideDeath();
    this.screenRoot.innerHTML = '';
    this.currentScreen = name;
    this.screenParams = params;
    let elScreen = null;
    switch (name) {
      case 'menu':
        if (this.game) this.exitGameToMenu(true);
        elScreen = mainMenu(this);
        break;
      case 'worlds':
        elScreen = worldsScreen(this);
        break;
      case 'multiplayer':
        elScreen = multiplayerScreen(this);
        break;
      case 'servers':
        elScreen = serversScreen(this);
        break;
      case 'mods':
        elScreen = modsScreen(this, params);
        break;
      case 'settings':
        elScreen = settingsScreen(this);
        break;
      case 'help':
        elScreen = helpScreen(this, params);
        break;
      default:
        elScreen = mainMenu(this);
    }
    this.screenRoot.appendChild(elScreen);
    audio.resume();
  }

  activeApi() {
    if (this.serverContext && this.serverContext.base) {
      if (!this.worldApiCache.has(this.serverContext.base)) {
        this.worldApiCache.set(this.serverContext.base, new Api(this.serverContext.base));
      }
      return this.worldApiCache.get(this.serverContext.base);
    }
    return this.api;
  }

  /* ---------------- 账号 ---------------- */
  async login(username, password) {
    this.user = await this.api.login(username, password);
    this.hud.updateAccount?.();
    return this.user;
  }

  async register(username, password) {
    this.user = await this.api.register(username, password);
    return this.user;
  }

  async logout() {
    try { await this.api.logout(); } catch { /* ignore */ }
    this.user = null;
    toast('已退出登录', 'info');
    this.showScreen(this.currentScreen === 'menu' ? 'menu' : this.currentScreen);
  }

  async requireAuth(message = '该操作需要登录') {
    if (this.user) return true;
    openAccountModal(this, { message });
    return false;
  }

  /* ---------------- 世界 ---------------- */
  getLastWorldId() {
    const id = store.get('lastWorldId', null);
    return id && getWorldMeta(id) ? id : null;
  }

  createWorld(data) {
    return createWorld(data);
  }

  async startWorld(id) {
    const meta = getWorldMeta(id);
    if (!meta) {
      toast('世界不存在', 'error');
      return;
    }
    const worldData = loadWorldData(id) || null;
    if (!worldData && meta.mode === 'survival') {
      // 新世界
    }
    store.set('lastWorldId', id);
    await this.launchGame({
      seed: meta.seed,
      mode: meta.mode,
      worldData,
      worldId: id,
      title: meta.name,
    });
  }

  async launchGame({ seed, mode, worldData = null, transport = null, worldId = null, initialBlocks = null, title = '' }) {
    if (!this.webgl2) {
      this.showFatal('当前浏览器不支持 WebGL2，请使用最新版 Chrome / Edge / Firefox。');
      return;
    }
    this.hud.hidePause();
    this.hud.hideDeath();
    this.screenRoot.innerHTML = '';
    this.hud.show();
    this.hud.clearChat();
    this.hud.showLoading('正在生成世界…', '首次进入需要生成地形与纹理');
    this.hud.updateLoading(0.05, '初始化世界…');
    await sleep(30);
    try {
      const game = new Game({
        canvas: this.canvas,
        registry: this.registry,
        atlas: this.atlas,
        settings,
        hooks: this.gameHooks,
        seed,
        mode,
        worldData,
        transport,
        initialBlocks,
      });
      this.game = game;
      this.hud.setGame(game);
      this.currentWorldId = worldId;
      this.currentScreen = 'game';
      this.gameTitle = title;
      this.canvas.classList.remove('blurred');
      await game.init((p, text) => this.hud.updateLoading(p, text));
      this.hud.hideLoading();
      this.hud.setHudVisible(true);
      this.hud.lastHotbarSig = '';
      this.hud.renderHotbar(game.player.inventory.slots.slice(0, 9).map((s) => (s ? { name: s.name, count: s.count } : null)), game.player.inventory.selected);
      this.hud.togglePlayerList(false);
      toast('点击游戏画面锁定鼠标开始游玩', 'info', 3400);
      if (game.isMultiplayer) {
        toast(`已加入房间 ${game.roomCode} · 按 T 聊天，Esc 菜单`, 'success', 3600);
      }
      // 检查房间模组
      if (transport?.room?.mods?.length) {
        const local = new Set(modManager.enabledMods.map((m) => m.slug));
        const missing = transport.room.mods.filter((slug) => !local.has(slug));
        if (missing.length) toast('房间需要的模组未在本地启用：' + missing.join('、'), 'warn', 6000);
      }
    } catch (e) {
      console.error(e);
      this.hud.hideLoading();
      this.hud.hide();
      this.game = null;
      toast('进入世界失败：' + e.message, 'error', 5000);
      this.showScreen(worldId ? 'worlds' : (transport ? 'multiplayer' : 'menu'));
    }
  }

  exitGameToMenu(silent = false) {
    if (!this.game) return;
    const wasMultiplayer = this.game.isMultiplayer;
    try { this.game.dispose(); } catch { /* ignore */ }
    this.game = null;
    this.hud.setGame(null);
    this.hud.hide();
    this.hud.hidePause();
    this.hud.hideDeath();
    this.hud.hideLoading();
    this.inventory.close(false);
    this.currentWorldId = null;
    this.serverContext = wasMultiplayer ? null : this.serverContext;
    if (!silent) toast('已保存并返回主菜单', 'success');
  }

  saveGame() {
    this.game?.save();
  }

  /* ---------------- 暂停 / 死亡 ---------------- */
  pauseGame() {
    if (!this.game || this.game.paused) return;
    this.game.pause('menu');
  }

  resumeGame() {
    if (!this.game) return;
    this.screenRoot.innerHTML = '';
    this.hud.hidePause();
    this.currentScreen = 'game';
    this.game.resume();
  }

  showPauseOverlay() {
    if (!this.game) return;
    this.hud.showPause({
      roomCode: this.game.roomCode,
      onResume: () => this.resumeGame(),
      onSettings: () => {
        this.hud.hidePause();
        this.showScreen('settings');
      },
      onExit: () => {
        this.hud.hidePause();
        this.exitGameToMenu();
        this.showScreen('menu');
      },
      onCopyRoom: () => this.copyInvite(),
      onDisconnect: this.game?.isMultiplayer ? () => {
        this.hud.hidePause();
        this.exitGameToMenu(true);
        this.showScreen('multiplayer');
        toast('已断开房间', 'info');
      } : null,
    });
  }

  resumeFromSettings() {
    this.screenRoot.innerHTML = '';
    if (this.game) {
      if (this.game.paused) {
        this.showPauseOverlay();
      } else {
        this.resumeGame();
      }
    } else {
      this.showScreen('menu');
    }
  }

  respawn() {
    if (!this.game) return;
    this.hud.hideDeath();
    this.game.respawn();
    this.currentScreen = 'game';
  }

  copyInvite() {
    if (!this.game?.roomCode) return;
    const addr = location.href.split('#')[0];
    const text = `来玩 Minecraft Web！房间号：${this.game.roomCode}\n地址：${addr}`;
    copyText(text).then((ok) => toast(ok ? '邀请信息已复制' : '复制失败，请手动记录房间号', ok ? 'success' : 'warn'));
  }

  /* ---------------- 联机 ---------------- */
  async connectServer(server) {
    if (!server) return;
    toast('正在检测服务器…', 'info', 1800);
    const res = await this.probe(server);
    if (!res.ok) {
      toast(`无法连接：${res.error || '服务器离线'}`, 'error', 4000);
      return;
    }
    if (isWebSocketAddress(server.address)) {
      this.serverContext = { ...server, wsUrl: server.address };
      this.promptWsRoom(server);
      return;
    }
    this.serverContext = {
      ...server,
      base: res.address && !server.official ? normalizeAddress(res.address) : '',
    };
    try { await this.api.visitServer(server.id); } catch { /* ignore */ }
    this.showScreen('multiplayer');
  }

  promptWsRoom(server) {
    const code = { value: '' };
    const name = { value: profile.name || '玩家' };
    const password = { value: '' };
    const codeInput = document.createElement('input');
    codeInput.className = 'input';
    codeInput.placeholder = '房间号';
    codeInput.maxLength = 8;
    const pwInput = document.createElement('input');
    pwInput.className = 'input';
    pwInput.type = 'password';
    pwInput.placeholder = '房间密码（没有则留空）';
    const body = document.createElement('div');
    body.appendChild(Object.assign(document.createElement('div'), { className: 'field', innerHTML: '<label>房间号</label>' }));
    body.firstChild.appendChild(codeInput);
    body.appendChild(Object.assign(document.createElement('div'), { className: 'field', innerHTML: '<label>房间密码</label>' }));
    body.lastChild.appendChild(pwInput);
    openModal({
      title: 'WebSocket 直连',
      subtitle: server.address,
      body,
      actions: [
        { label: '取消', class: 'ghost' },
        {
          label: '连接', class: 'primary',
          onClick: (close) => {
            const val = codeInput.value.trim().toUpperCase();
            if (!/^[A-Z0-9]{4,8}$/.test(val)) { toast('请输入正确的房间号', 'warn'); return false; }
            close();
            this.startJoinRoom({ room: { code: val }, password: pwInput.value, server: { ...server, wsUrl: server.address } });
          },
        },
      ],
    });
  }

  async probe(server) {
    if (server.official) {
      const started = performance.now();
      try {
        const d = await this.api.ping();
        return { ok: true, ping: Math.round(performance.now() - started), rooms: d.rooms, players: d.players, address: location.origin };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    return probeServer(server.address);
  }

  async startJoinRoom({ room, password = '', server = null }) {
    const target = server || this.serverContext || { official: true, name: '官方服务器', address: location.origin, base: '' };
    const apiClient = target.base ? this.remApi(target.base) : this.api;
    this.hud.showLoading('正在加入房间…', room.code || '');
    this.hud.updateLoading(0.2, '连接服务器…');
    let transport = null;
    try {
      let roomInfo = room;
      if (!roomInfo.seed && !target.wsUrl) {
        const d = await apiClient.room(room.code);
        roomInfo = d.room;
      }
      if (roomInfo.hasPassword && !password) {
        this.hud.hideLoading();
        this.promptRoomPassword(roomInfo, target);
        return;
      }
      const opts = {
        room: roomInfo,
        name: profile.name || '玩家',
        password,
        playerId: this.playerId,
      };
      if (target.wsUrl) {
        transport = new WsTransport(apiClient, { ...opts, url: target.wsUrl, code: roomInfo.code });
      } else {
        transport = new RelayTransport(apiClient, opts);
      }
      this.hud.updateLoading(0.45, '验证房间信息…');
      const joined = await transport.join();
      if (roomInfo.mods && roomInfo.mods.length) {
        const local = new Set(modManager.enabledMods.map((m) => m.slug));
        const missing = roomInfo.mods.filter((slug) => !local.has(slug));
        if (missing.length) toast('房间所需模组未启用：' + missing.join('、'), 'warn', 5000);
      }
      const seed = transport.room?.seed ?? roomInfo.seed ?? 12345;
      const mode = transport.room?.mode || roomInfo.mode || 'survival';
      this.hud.updateLoading(0.7, '同步世界数据…');
      await this.launchGame({
        seed,
        mode,
        transport,
        initialBlocks: transport.snapshot,
        worldId: null,
        title: transport.room?.name || roomInfo.name,
      });
      this.serverContext = target;
    } catch (e) {
      console.error('[join]', e);
      this.hud.hideLoading();
      transport?.close();
      if (e.code === 'wrong_password' || /密码/.test(e.message)) {
        this.promptRoomPassword(room, target, e.message);
      } else {
        toast('加入房间失败：' + e.message, 'error', 4500);
      }
    }
  }

  remApi(base) {
    if (!this.worldApiCache.has(base)) this.worldApiCache.set(base, new Api(base));
    return this.worldApiCache.get(base);
  }

  promptRoomPassword(room, target, message = '') {
    const input = document.createElement('input');
    input.className = 'input';
    input.type = 'password';
    input.placeholder = '请输入房间密码';
    const body = document.createElement('div');
    const field = document.createElement('div');
    field.className = 'field';
    const label = document.createElement('label');
    label.textContent = message || '该房间需要密码才能加入';
    field.appendChild(label);
    field.appendChild(input);
    body.appendChild(field);
    openModal({
      title: '加入房间 · ' + (room.name || room.code),
      subtitle: '房间号：' + (room.code || ''),
      body,
      actions: [
        { label: '取消', class: 'ghost' },
        {
          label: '加入', class: 'primary',
          onClick: (close) => {
            const pw = input.value;
            close();
            this.startJoinRoom({ room, password: pw, server: target });
          },
        },
      ],
    });
  }

  /* ---------------- 模组 ---------------- */
  async refreshMods(showToast = false) {
    try {
      await modManager.fetchMods();
      if (showToast) toast('模组列表已刷新', 'success');
      if (this.currentScreen === 'mods') this.showScreen('mods', this.screenParams);
    } catch (e) {
      toast('刷新模组失败：' + e.message, 'error');
    }
  }

  async hotReloadMods() {
    if (this.game?.isMultiplayer) {
      toast('联机中请退出房间后再热加载玩法模组', 'warn', 4000);
      return;
    }
    const inGame = !!this.game;
    let saved = null;
    let worldId = this.currentWorldId;
    let title = this.gameTitle;
    if (inGame) {
      this.game.save(true);
      saved = worldId ? loadWorldData(worldId) : null;
      this.game.dispose();
      this.game = null;
      this.hud.setGame(null);
    }
    this.hud.showLoading('正在热加载模组…', '重建方块注册表与纹理图集');
    this.hud.updateLoading(0.1, '卸载旧模组…');
    this.screenRoot.innerHTML = '';
    try {
      await this.buildContent((p, t) => this.hud.updateLoading(0.1 + p * 0.75, t));
      this.hud.updateLoading(0.95, '重建世界…');
      if (inGame && worldId) {
        const meta = getWorldMeta(worldId);
        if (meta) {
          this.hud.hideLoading();
          await this.launchGame({
            seed: saved?.seed ?? meta.seed,
            mode: saved?.mode ?? meta.mode,
            worldData: saved,
            worldId,
            title,
          });
          toast('模组热加载完成', 'success');
        } else {
          this.hud.hideLoading();
          this.showScreen('menu');
        }
      } else {
        this.hud.hideLoading();
        this.hud.hide();
        this.showScreen('mods');
        toast('模组已热加载，下次进入世界生效', 'success', 3200);
      }
    } catch (e) {
      console.error(e);
      this.hud.hideLoading();
      this.hud.hide();
      toast('热加载失败：' + e.message, 'error', 5000);
      this.showScreen('menu');
    }
  }

  /* ---------------- 设置 ---------------- */
  updateSetting(key, value) {
    settings[key] = value;
    if (this.game) this.game.settings[key] = value;
    saveSettings();
    if (this.game) {
      this.game.applySettings({ [key]: value });
      if (key === 'showDebug' || key === 'showFps' || key === 'showCoords') {
        // HUD 会自动读取
      }
    }
    if (key === 'volume') audio.setVolume(value);
  }

  applySettings() {
    if (this.game) this.game.applySettings(settings);
    audio.setVolume(settings.volume);
    saveSettings();
  }

  resetSettings() {
    resetSettings();
    if (this.game) this.game.applySettings(settings);
    audio.setVolume(settings.volume);
  }

  /* ---------------- 工具 ---------------- */
  toast(message, type = 'info', duration = 2800) {
    return toast(message, type, duration);
  }

  saveProfile() {
    saveProfile();
  }

  itemDisplayName(name) {
    if (!this.registry) return name;
    const def = this.registry.any(name);
    return def ? (def.display || name) : name;
  }

  onHotbarChange() {
    if (!this.game) return;
    const slots = this.game.player.inventory.slots.slice(0, 9).map((s) => (s ? { name: s.name, count: s.count } : null));
    this.hud.renderHotbar(slots, this.game.player.inventory.selected);
    if (this.inventory.isOpen()) this.inventory.refresh();
  }

  onInventoryChanged() {
    if (this.game) this.game.pushHud();
    if (this.inventory.isOpen()) this.inventory.refresh();
  }

  /* ---------------- 游戏回调 ---------------- */
  createGameHooks() {
    return {
      onHud: (data) => this.hud.update(data),
      onChat: (entry) => this.hud.pushChat(entry),
      onToast: (message, type) => toast(message, type, 3200),
      onDamage: () => this.hud.flashDamage(),
      onDeath: (cause) => {
        this.hud.showDeath(cause, () => this.respawn(), () => {
          this.hud.hideDeath();
          this.exitGameToMenu(true);
          this.showScreen('menu');
        });
      },
      onPause: () => this.showPauseOverlay(),
      onResume: () => {
        this.hud.hidePause();
      },
      onOpenInventory: () => this.inventory.open(this.game),
      onCloseInventory: () => {
        if (this.inventory.isOpen()) this.inventory.close(false);
      },
      onChatOpen: (prefix) => this.hud.openChatInput(prefix),
      onChatClose: () => this.hud.closeChatInput(),
      onChatClosed: () => {
        if (this.game) {
          this.game.chatOpen = false;
          this.game.requestPointerLock();
        }
      },
      onBreakProgress: (p) => this.hud.setBreakProgress(p),
      onFps: (fps) => { this.lastFps = fps; },
      onPlayerList: (show) => this.hud.togglePlayerList(show),
      onHotbarChange: () => this.onHotbarChange(),
      onInventoryChange: () => this.onInventoryChanged(),
      onStatus: (msg) => toast(msg, 'info', 1800),
      onRoomInfo: (info) => {
        if (this.game) this.game.roomCode = info.code || this.game.roomCode;
      },
      getNameTagRoot: () => this.hud.getNameTagRoot(),
      onReloadRequested: () => this.hotReloadMods(),
      onToggleHud: () => this.hud.setHudVisible(!this.hud.hudVisible),
      onSettingsChanged: () => saveSettings(),
      onSave: (data) => {
        if (!this.currentWorldId) return false;
        const ok = saveWorldData(this.currentWorldId, data);
        if (!ok) toast('存档空间不足，保存失败', 'error');
        else this.lastSaveAt = Date.now();
        return ok;
      },
    };
  }

  /* ---------------- 游戏内快捷操作 ---------------- */
  onChatSubmit(text) {
    if (!this.game) return;
    this.game.sendChat(text);
    if (!text.startsWith('/')) this.game.chatOpen = false;
    this.game.chatOpen = false;
    this.game.requestPointerLock();
  }

  onChatCancel() {
    if (!this.game) return;
    this.game.chatOpen = false;
    this.game.requestPointerLock();
  }

  openChat() {
    if (!this.game) return;
    this.game.openChat('');
  }
}
