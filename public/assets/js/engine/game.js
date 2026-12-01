/**
 * 游戏主控制器：循环、输入、交互、区块流式加载、联机同步、存档。
 */
import { World, CHUNK_SIZE } from './world.js';
import { Player } from './player.js';
import { buildChunkMesh } from './mesher.js';
import { Renderer } from './renderer.js';
import { EntityManager, rayAABB } from './entities.js';
import { audio } from './audio.js';
import { breakTime, itemDamage } from './blocks.js';
import { clamp, nextFrame } from '../core/util.js';
import { modManager } from './modloader.js';

const DAY_LENGTH = 1200; // 20 分钟

export class Game {
  constructor(options) {
    this.canvas = options.canvas;
    this.registry = options.registry;
    this.atlas = options.atlas;
    this.settings = options.settings;
    this.hooks = options.hooks || {};
    this.registryRef = options.registry;
    this.seed = options.seed;
    this.mode = options.mode || 'survival';
    this.transport = options.transport || null;
    this.worldData = options.worldData || null;
    this.initialBlocks = options.initialBlocks || null;
    this.world = new World(this.registry, this.seed, this.worldData ? this.worldData.edits : null);
    this.player = new Player(this.world, this.registry, {
      mode: this.mode,
      pos: this.worldData?.player?.pos,
      yaw: this.worldData?.player?.yaw,
      pitch: this.worldData?.player?.pitch,
      health: this.worldData?.player?.health,
      hunger: this.worldData?.player?.hunger,
      air: this.worldData?.player?.air,
      inventory: this.worldData?.player?.inventory,
    });
    if (this.worldData?.dayTime !== undefined) this.world.dayTime = this.worldData.dayTime;
    if (!this.worldData?.player?.inventory && this.mode === 'survival') this.player.giveStarterKit();
    this.renderer = new Renderer(this.canvas, this.atlas);
    this.renderer.setSettings(this.settings);
    this.entities = new EntityManager(this.world);
    this.input = {
      forward: false, back: false, left: false, right: false,
      jump: false, sprint: false, sneak: false,
    };
    this.particles = [];
    this.mining = false;
    this.breakTarget = null;
    this.breakProgress = 0;
    this.breakElapsed = 0;
    this.usingItem = false;
    this.running = false;
    this.paused = false;
    this.disposed = false;
    this.time = 0;
    this.playtime = this.worldData?.playtime || 0;
    this.lastTime = 0;
    this.fps = 0;
    this.fpsFrames = 0;
    this.fpsTimer = 0;
    this.hudTimer = 0;
    this.saveTimer = 0;
    this.dirty = false;
    this.pointerLocked = false;
    this.chatOpen = false;
    this.inventoryOpen = false;
    this.suppressPause = false;
    this.remotePlayers = [];
    this.remoteTargets = new Map();
    this.remoteTimestamps = new Map();
    this.chunkQueue = [];
    this.meshQueue = [];
    this.lastChunkPos = null;
    this.unloadTimer = 0;
    this.spawnTimer = 0;
    this.breakCrack = 0;
    this.lastSpacePress = 0;
    this.fpsCapAccum = 0;
    this.rafId = 0;
    this.roomCode = this.transport?.room?.code || null;
    this.isMultiplayer = !!this.transport;
    this.initialized = false;
    this.boundHandlers = [];
    this.target = null;
    this.modShader = modManager.shaderConfig || null;
    this.lastChatFromSelf = new Map();
  }

  /* ---------------- 初始化 ---------------- */
  async init(onProgress = () => {}) {
    onProgress(0.1, '生成出生点地形…');
    const spawn = this.world.findSpawn();
    if (!this.worldData?.player?.pos) this.player.pos = [...spawn];
    this.player.spawn = [...spawn];
    this.applyInitialBlocks();
    await this.preloadChunks(onProgress);
    if (!this.worldData?.player?.pos && !this.isMultiplayer) {
      const safe = this.world.findSafeSpawn(spawn);
      if (safe && (safe[0] !== spawn[0] || safe[2] !== spawn[2])) {
        this.player.pos = [...safe];
        this.player.spawn = [...safe];
      }
      this.world.clearSpawnGlade(this.player.pos[0], this.player.pos[2]);
    }
    onProgress(0.85, '加载模组事件…');
    this.bindTransport();
    this.bindInput();
    this.resize();
    modManager.setGame(this);
    if (this.hooks.onChat) {
      this.hooks.onChat({ text: '欢迎来到 Minecraft Web！按 F3 查看调试信息，E 打开背包。', cls: 'system' });
      if (this.isMultiplayer) {
        this.hooks.onChat({ text: `已加入房间 ${this.roomCode}，输入 T 与其他玩家聊天。`, cls: 'system' });
      }
    }
    modManager.emit('gameStart', this);
    modManager.emit('worldReady', this);
    this.initialized = true;
    onProgress(1, '进入世界');
    this.start();
    return this;
  }

  applyInitialBlocks() {
    const list = this.initialBlocks || this.transport?.snapshot || null;
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!Array.isArray(item) || item.length < 4) continue;
      this.world.setBlock(item[0], item[1], item[2], item[3], true);
    }
  }

  async preloadChunks(onProgress) {
    this.world.findSpawn();
    const pcx = Math.floor(this.player.pos[0] / CHUNK_SIZE);
    const pcz = Math.floor(this.player.pos[2] / CHUNK_SIZE);
    const coords = [];
    const R = 2;
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) coords.push([pcx + dx, pcz + dz, Math.hypot(dx, dz)]);
    }
    coords.sort((a, b) => a[2] - b[2]);
    const total = coords.length;
    let done = 0;
    for (const [cx, cz] of coords) {
      const chunk = this.world.getChunk(cx, cz, true);
      if (chunk) {
        chunk.meshDirty = true;
        this.buildMesh(chunk);
      }
      done++;
      if (done % 2 === 1) {
        onProgress(0.1 + (done / total) * 0.65, `生成区块 ${done}/${total}`);
        await nextFrame();
      }
    }
  }

  buildMesh(chunk) {
    try {
      const mesh = buildChunkMesh(this.world, this.registry, this.atlas, chunk, {
        smoothLighting: this.settings.smoothLighting,
      });
      chunk.meshVersion++;
      chunk.meshDirty = false;
      chunk.meshBuilt = true;
      this.renderer.uploadChunk(chunk, mesh, chunk.meshVersion);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = this.world.chunks.get(this.world.chunkKey(chunk.cx + dx, chunk.cz + dz));
        if (n && !n.meshBuilt) n.meshDirty = true;
      }
    } catch (e) {
      console.error('[mesh]', chunk.cx, chunk.cz, e);
    }
  }

  /* ---------------- 输入 ---------------- */
  bindInput() {
    const add = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.boundHandlers.push(() => target.removeEventListener(type, fn, opts));
    };
    add(document, 'keydown', (e) => this.onKeyDown(e));
    add(document, 'keyup', (e) => this.onKeyUp(e));
    add(this.canvas, 'mousedown', (e) => this.onMouseDown(e));
    add(document, 'mouseup', (e) => this.onMouseUp(e));
    add(document, 'mousemove', (e) => this.onMouseMove(e));
    add(this.canvas, 'wheel', (e) => this.onWheel(e), { passive: false });
    add(this.canvas, 'contextmenu', (e) => e.preventDefault());
    add(document, 'pointerlockchange', () => this.onPointerLockChange());
    add(window, 'resize', () => this.resize());
    add(document, 'visibilitychange', () => {
      if (document.hidden) this.save(true);
    });
    add(this.canvas, 'click', () => {
      if (!this.running || this.paused || this.inventoryOpen || this.chatOpen) return;
      if (!this.pointerLocked) this.requestPointerLock();
    });
    add(window, 'blur', () => {
      this.input.forward = this.input.back = this.input.left = this.input.right = false;
      this.input.jump = this.input.sprint = this.input.sneak = false;
      this.mining = false;
    });
  }

  requestPointerLock() {
    if (!this.canvas.requestPointerLock) return;
    this.suppressPause = true;
    try {
      const result = this.canvas.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch { /* 某些浏览器在非用户手势下会抛错，忽略即可 */ }
    setTimeout(() => { this.suppressPause = false; }, 300);
  }

  exitPointerLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  onPointerLockChange() {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked && this.running && !this.paused && !this.inventoryOpen && !this.chatOpen && !this.suppressPause) {
      this.pause('esc');
    }
  }

  onKeyDown(e) {
    if (this.disposed) return;
    if (this.chatOpen) return;
    if (!this.running) return;
    const code = e.code;
    if (this.inventoryOpen) {
      if (code === 'KeyE' || code === 'Escape') {
        e.preventDefault();
        this.closeInventory();
      }
      return;
    }
    switch (code) {
      case 'KeyW': this.input.forward = true; break;
      case 'KeyS': this.input.back = true; break;
      case 'KeyA': this.input.left = true; break;
      case 'KeyD': this.input.right = true; break;
      case 'Space':
        e.preventDefault();
        this.input.jump = true;
        if (this.mode === 'creative') {
          const now = performance.now();
          if (now - this.lastSpacePress < 320) {
            this.player.toggleFly({ onFlyToggle: (f) => this.toast(f ? '飞行模式开启' : '飞行模式关闭', 'info') });
          }
          this.lastSpacePress = now;
        }
        break;
      case 'ShiftLeft':
      case 'ShiftRight': this.input.sprint = true; break;
      case 'ControlLeft':
      case 'ControlRight': this.input.sneak = true; break;
      case 'KeyE':
        e.preventDefault();
        this.openInventory();
        break;
      case 'KeyT':
      case 'Slash':
        e.preventDefault();
        this.openChat(code === 'Slash' ? '/' : '');
        break;
      case 'Escape':
        e.preventDefault();
        if (this.paused) {
          this.resume();
        } else {
          this.pause('esc');
        }
        break;
      case 'F3':
        e.preventDefault();
        this.settings.showDebug = !this.settings.showDebug;
        this.hooks.onSettingsChanged?.();
        break;
      case 'F1':
        e.preventDefault();
        this.hooks.onToggleHud?.();
        break;
      case 'F11':
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
        break;
      case 'Tab':
        e.preventDefault();
        this.hooks.onPlayerList?.(true);
        break;
      default:
        if (code.startsWith('Digit')) {
          const n = Number(code.slice(5));
          if (n >= 1 && n <= 9) {
            this.player.setSelected(n - 1);
            this.hooks.onHotbarChange?.();
            audio.uiClick();
          }
        }
    }
  }

  onKeyUp(e) {
    switch (e.code) {
      case 'KeyW': this.input.forward = false; break;
      case 'KeyS': this.input.back = false; break;
      case 'KeyA': this.input.left = false; break;
      case 'KeyD': this.input.right = false; break;
      case 'Space': this.input.jump = false; break;
      case 'ShiftLeft':
      case 'ShiftRight': this.input.sprint = false; break;
      case 'ControlLeft':
      case 'ControlRight': this.input.sneak = false; break;
      case 'Tab': this.hooks.onPlayerList?.(false); break;
      default: break;
    }
  }

  onMouseMove(e) {
    if (!this.pointerLocked || this.paused || this.inventoryOpen || this.chatOpen) return;
    if (document.pointerLockElement !== this.canvas) return;
    this.player.look(e.movementX || 0, e.movementY || 0, this.settings.mouseSensitivity, this.settings.invertY);
  }

  onMouseDown(e) {
    if (!this.running || this.paused || this.inventoryOpen || this.chatOpen) return;
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    if (e.button === 0) {
      this.mining = true;
      this.tryAttack();
      this.resetBreak();
    } else if (e.button === 1) {
      e.preventDefault();
      this.pickBlock();
    } else if (e.button === 2) {
      this.useItem();
    }
  }

  onMouseUp(e) {
    if (e.button === 0) {
      this.mining = false;
      this.resetBreak();
    }
  }

  onWheel(e) {
    if (!this.running || this.paused || this.inventoryOpen || this.chatOpen) return;
    e.preventDefault();
    const dir = Math.sign(e.deltaY);
    this.player.setSelected(this.player.inventory.selected + dir);
    this.hooks.onHotbarChange?.();
  }

  /* ---------------- 主循环 ---------------- */
  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.fpsTimer = 0;
    this.fpsFrames = 0;
    const loop = (now) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(loop);
      let dt = (now - this.lastTime) / 1000;
      const maxFps = this.settings.maxFps || 0;
      if (maxFps > 0 && dt < 1 / maxFps - 0.001) return;
      this.lastTime = now;
      dt = Math.min(dt, 0.1);
      this.fpsFrames++;
      this.fpsTimer += dt;
      if (this.fpsTimer >= 0.5) {
        this.fps = Math.round(this.fpsFrames / this.fpsTimer);
        this.fpsFrames = 0;
        this.fpsTimer = 0;
        this.hooks.onFps?.(this.fps, this.renderer);
      }
      if (!this.paused) this.update(dt);
      this.render(dt);
      this.hudTimer += dt;
      if (this.hudTimer > 0.12) {
        this.hudTimer = 0;
        this.pushHud();
      }
    };
    this.rafId = requestAnimationFrame(loop);
  }

  update(dt) {
    if (this.disposed) return;
    this.time += dt;
    this.playtime += dt;
    this.world.dayTime = (this.world.dayTime + dt / DAY_LENGTH) % 1;
    const vig = this.settings.viewBob && !this.player.flying;
    this.player.update(dt, this.input, {
      onDamage: (amount, cause) => this.onPlayerDamage(amount, cause),
      onDeath: (cause) => this.onDeath(cause),
      onStep: (inWater) => {
        if (this.player.onGround) audio.step(inWater);
      },
      onJump: () => audio.jump(),
      onWarn: (msg) => this.toast(msg, 'warn'),
      onFlyToggle: (f) => this.toast(f ? '飞行模式开启' : '飞行模式关闭', 'info'),
    });
    if (vig) this.player.eyeBob = Math.sin(this.player.walkDistance * 2.2) * 0.035;
    else this.player.eyeBob = 0;

    this.entities.update(dt, this.player, { onPlayerDamage: (a, c) => this.onPlayerDamage(a, c) });
    this.updateParticles(dt);
    this.updateBreaking(dt);
    this.updateChunks(dt);
    this.updateRemotePlayers(dt);
    this.updateTarget();
    this.updateTransport(dt);
    modManager.emit('tick', dt, this);

    this.saveTimer += dt;
    if (this.saveTimer > 25 && !this.isMultiplayer) {
      this.saveTimer = 0;
      this.save();
    }
    this.unloadTimer += dt;
    if (this.unloadTimer > 2) {
      this.unloadTimer = 0;
      this.unloadFarChunks();
    }
    if (this.player.dead && !this.deathShown) {
      this.deathShown = true;
      this.mining = false;
      this.onDeath(this.deathCause || '未知');
    }
    if (!this.player.dead) this.deathShown = false;
  }

  render(dt) {
    const p = this.player;
    const camera = {
      x: p.pos[0],
      y: p.pos[1] + p.eyeHeight - (p.sneaking ? 0.15 : 0) + (p.eyeBob || 0),
      z: p.pos[2],
      yaw: p.yaw,
      pitch: p.pitch,
      fov: this.settings.fov,
      underwater: p.headInWater,
    };
    const entities = this.entities.renderList();
    for (const rp of this.remotePlayers) {
      entities.push({
        kind: 'player',
        x: rp.x, y: rp.y, z: rp.z, yaw: rp.yaw, walk: rp.walk || 0,
        skin: rp.skin || [0.8, 0.62, 0.47],
        shirt: rp.shirt || [0.25, 0.6, 0.85],
        pants: rp.pants || [0.18, 0.28, 0.45],
        name: rp.name,
      });
    }
    this.renderer.render({
      camera,
      dt,
      dayTime: this.world.dayTime,
      selection: this.target ? { x: this.target.x, y: this.target.y, z: this.target.z } : null,
      entities,
      particles: this.particles,
      shaderPack: this.modShader,
    });
    modManager.emit('afterRender', this);
    if (this.running) this.updateNameTags();
  }

  /* ---------------- 区块流式加载 ---------------- */
  updateChunks(dt) {
    const pcx = Math.floor(this.player.pos[0] / CHUNK_SIZE);
    const pcz = Math.floor(this.player.pos[2] / CHUNK_SIZE);
    const rd = this.settings.renderDistance;
    if (!this.lastChunkPos || this.lastChunkPos[0] !== pcx || this.lastChunkPos[1] !== pcz || this.lastChunkPos[2] !== rd) {
      this.lastChunkPos = [pcx, pcz, rd];
      const list = [];
      for (let dz = -rd - 1; dz <= rd + 1; dz++) {
        for (let dx = -rd - 1; dx <= rd + 1; dx++) {
          const d = Math.hypot(dx, dz);
          if (d > rd + 1.2) continue;
          list.push({ cx: pcx + dx, cz: pcz + dz, d });
        }
      }
      list.sort((a, b) => a.d - b.d);
      this.chunkQueue = list.filter((c) => !this.world.chunks.has(this.world.chunkKey(c.cx, c.cz)));
      this.meshQueue = [];
    }

    const start = performance.now();
    const budget = 7;
    while (this.chunkQueue.length && performance.now() - start < budget) {
      const c = this.chunkQueue.shift();
      const chunk = this.world.getChunk(c.cx, c.cz, true);
      if (chunk && !chunk.meshBuilt) this.meshQueue.push(chunk);
    }
    // 收集脏区块
    if (this.meshQueue.length < 12) {
      for (const chunk of this.world.chunks.values()) {
        if (chunk.meshDirty && !this.meshQueue.includes(chunk)) this.meshQueue.push(chunk);
      }
    }
    const meshStart = performance.now();
    let built = 0;
    while (this.meshQueue.length && performance.now() - meshStart < 6 && built < 3) {
      const chunk = this.meshQueue.shift();
      if (!chunk || chunk.meshDirty === false) continue;
      this.buildMesh(chunk);
      built++;
    }
    // 每帧在时间预算内构建少量网格，保证流式加载速度同时避免长时间卡顿
  }

  unloadFarChunks() {
    const rd = this.settings.renderDistance;
    const maxDist = (rd + 3) * CHUNK_SIZE;
    const camX = this.player.pos[0];
    const camZ = this.player.pos[2];
    for (const [key, chunk] of this.world.chunks) {
      const dx = (chunk.cx + 0.5) * CHUNK_SIZE - camX;
      const dz = (chunk.cz + 0.5) * CHUNK_SIZE - camZ;
      if (Math.hypot(dx, dz) > maxDist) {
        this.world.chunks.delete(key);
        this.renderer.removeChunk(key);
        this.meshQueue = this.meshQueue.filter((c) => c !== chunk);
      }
    }
  }

  /* ---------------- 目标与交互 ---------------- */
  updateTarget() {
    const eye = this.player.eye;
    const dir = this.player.dir;
    const reach = this.mode === 'creative' ? 7 : 5.5;
    this.target = this.world.raycast(eye, dir, reach);
  }

  tryAttack() {
    const eye = this.player.eye;
    const dir = this.player.dir;
    const hit = this.entities.raycast(eye, dir, 4);
    if (!hit) return false;
    const mob = hit.mob;
    const damage = itemDamage(this.registry, this.player.selectedName());
    const killed = mob.hit(damage);
    audio.hitMob();
    if (killed) audio.mobDie();
    this.spawnParticles(mob.x, mob.y + 0.9, mob.z, 0, 6, [0.55, 0.15, 0.15]);
    return true;
  }

  resetBreak() {
    this.breakTarget = null;
    this.breakProgress = 0;
    this.breakElapsed = 0;
    this.hooks.onBreakProgress?.(0);
  }

  updateBreaking(dt) {
    if (!this.mining || this.player.dead) return;
    const target = this.target;
    if (!target) {
      this.resetBreak();
      return;
    }
    const t = this.breakTarget;
    if (!t || t.x !== target.x || t.y !== target.y || t.z !== target.z) {
      this.breakTarget = { x: target.x, y: target.y, z: target.z };
      this.breakElapsed = 0;
      this.breakProgress = 0;
    }
    if (this.mode === 'creative') {
      // 创造模式按住左键连续破坏，限制频率避免一帧拆掉整面墙
      this.creativeBreakTimer = (this.creativeBreakTimer || 0) + dt;
      if (this.creativeBreakTimer >= 0.14) {
        this.creativeBreakTimer = 0;
        this.breakBlock(target);
      }
      return;
    }
    const block = target.block;
    const seconds = breakTime(this.registry, block, this.player.selectedName());
    if (!isFinite(seconds) || seconds > 900) {
      this.breakProgress = 0;
      return;
    }
    this.breakElapsed += dt;
    this.breakProgress = clamp(this.breakElapsed / seconds, 0, 1);
    this.hooks.onBreakProgress?.(this.breakProgress);
    if (this.breakProgress >= 1) {
      this.breakBlock(target);
      this.resetBreak();
    }
  }

  breakBlock(target) {
    const block = target.block;
    if (!block) return;
    if (modManager.emit('blockBreak', { x: target.x, y: target.y, z: target.z, block: block.name }, this) === false) return;
    this.world.setBlock(target.x, target.y, target.z, 'air');
    this.spawnParticles(target.x + 0.5, target.y + 0.5, target.z + 0.5, block.tileIndex[2], 10);
    audio.breakBlock(block.sound);
    if (this.mode === 'survival' && block.drops) {
      const drop = this.registry.any(block.drops);
      if (drop) {
        const left = this.player.addItem(block.drops, 1);
        if (left > 0) this.toast('背包已满，掉落物丢失', 'warn');
        this.hooks.onInventoryChange?.();
      }
    }
    if (this.isMultiplayer && this.transport) this.transport.sendEdit(target.x, target.y, target.z, 'air');
    this.dirty = true;
    this.breakCrack = 1;
  }

  useItem() {
    const p = this.player;
    const selected = p.selectedItem;
    const target = this.target;
    if (selected) {
      const item = this.registry.item(selected.name);
      if (item && item.kind === 'food') {
        if (p.mode === 'survival' && p.hunger >= 20) {
          this.toast('现在还不饿', 'info');
          return;
        }
        p.hunger = Math.min(20, p.hunger + (item.food || 4));
        p.heal(2);
        p.consumeSelected(1);
        audio.eat();
        this.hooks.onInventoryChange?.();
        return;
      }
      const block = this.registry.get(selected.name);
      if (block) {
        this.placeBlock(block);
        return;
      }
    }
    // 空手右键：与工作台交互 → 打开合成
    if (target && target.block && target.block.name === 'crafting_table') {
      this.openInventory();
    }
  }

  placeBlock(block) {
    const p = this.player;
    const target = this.target;
    if (!target) return;
    let px = target.x;
    let py = target.y;
    let pz = target.z;
    if (!this.world.registry.isReplaceable(target.id)) {
      px += target.normal[0];
      py += target.normal[1];
      pz += target.normal[2];
    }
    if (py < 0 || py >= 128) return;
    const existing = this.world.getBlock(px, py, pz);
    if (existing !== 0 && !this.world.registry.isReplaceable(existing)) return;
    // 不与玩家重叠
    const r = p.width / 2;
    const overlaps = px + 1 > p.pos[0] - r && px < p.pos[0] + r &&
      pz + 1 > p.pos[2] - r && pz < p.pos[2] + r &&
      py + 1 > p.pos[1] && py < p.pos[1] + p.height;
    if (overlaps && block.flags & 1) {
      this.toast('这里放不下方块', 'warn');
      return;
    }
    if (modManager.emit('blockPlace', { x: px, y: py, z: pz, block: block.name }, this) === false) return;
    this.world.setBlock(px, py, pz, block.name);
    audio.placeBlock(block.sound);
    if (p.mode === 'survival') {
      p.consumeSelected(1);
      this.hooks.onInventoryChange?.();
    }
    if (this.isMultiplayer && this.transport) this.transport.sendEdit(px, py, pz, block.name);
    this.dirty = true;
  }

  pickBlock() {
    if (!this.target) return;
    const name = this.target.block.name;
    const slots = this.player.inventory.slots;
    let idx = slots.findIndex((s) => s && s.name === name);
    if (idx >= 0 && idx < 9) {
      this.player.setSelected(idx);
    } else if (this.mode === 'creative') {
      slots[this.player.inventory.selected] = { name, count: 1 };
    } else if (idx >= 9) {
      const tmp = slots[this.player.inventory.selected];
      slots[this.player.inventory.selected] = slots[idx];
      slots[idx] = tmp;
    }
    this.hooks.onHotbarChange?.();
    this.hooks.onInventoryChange?.();
  }

  /* ---------------- 粒子 ---------------- */
  spawnParticles(x, y, z, tile, count = 8, color = null) {
    if (!this.settings.particles) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.7,
        y: y + (Math.random() - 0.5) * 0.7,
        z: z + (Math.random() - 0.5) * 0.7,
        vx: (Math.random() - 0.5) * 2.4,
        vy: Math.random() * 2.6 + 0.6,
        vz: (Math.random() - 0.5) * 2.4,
        life: 0.5 + Math.random() * 0.6,
        maxLife: 1.1,
        size: color ? 0.06 : 0.07 + Math.random() * 0.05,
        tile: tile || 0,
        color,
      });
    }
    if (this.particles.length > 800) this.particles.splice(0, this.particles.length - 800);
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const ground = this.world.topSolidY(Math.floor(p.x), Math.floor(p.z)) + 1;
      if (p.y < ground) {
        p.y = ground;
        p.vy = 0;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
    }
  }

  /* ---------------- 玩家状态 / 生命 ---------------- */
  onPlayerDamage(amount, cause) {
    if (amount <= 0) return;
    audio.hurt();
    this.hooks.onDamage?.(amount, cause);
    this.player.hurtFlash = 1;
  }

  onDeath(cause) {
    if (this.deathShown && this.paused) return;
    this.deathCause = cause;
    this.deathShown = true;
    this.paused = true;
    this.exitPointerLock();
    this.hooks.onDeath?.(cause);
  }

  respawn() {
    this.player.respawn();
    this.deathShown = false;
    this.hooks.onRespawn?.();
    this.requestPointerLock();
    this.resume();
  }

  /* ---------------- 联机 ---------------- */
  bindTransport() {
    if (!this.transport) return;
    this.transport.on('joined', (data) => {
      this.roomCode = data.room?.code || this.roomCode;
      this.hooks.onRoomInfo?.({ room: data.room, playerId: data.playerId, code: this.roomCode });
    });
    this.transport.on('blocks', (list) => this.applyInitialBlocks());
    this.transport.on('players', (players) => this.onRemotePlayers(players));
    this.transport.on('block', (e) => {
      this.world.applyRemoteEdit(e.x, e.y, e.z, e.block);
      this.spawnParticles(e.x + 0.5, e.y + 0.5, e.z + 0.5, this.atlas.indexOf('stone'), 4);
    });
    this.transport.on('chat', (entry) => {
      if (this.hooks.onChat) this.hooks.onChat({ text: entry.text, who: entry.name, cls: entry.cls || '' });
    });
    this.transport.on('system', (msg) => this.hooks.onChat?.({ text: msg, cls: 'system' }));
    this.transport.on('error', (msg) => this.toast(msg, 'error'));
    this.transport.on('status', (msg) => this.hooks.onStatus?.(msg));
    this.transport.startRealtime?.();
  }

  updateTransport(dt) {
    if (!this.transport) return;
    this.transport.update(dt, {
      x: this.player.pos[0],
      y: this.player.pos[1],
      z: this.player.pos[2],
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      health: this.player.health,
      mode: this.mode,
    });
  }

  onRemotePlayers(players) {
    const now = performance.now();
    const seen = new Set();
    for (const p of players) {
      if (p.id === this.transport?.playerId) continue;
      seen.add(p.id);
      this.remoteTargets.set(p.id, { ...p, at: now });
      const existing = this.remotePlayers.find((r) => r.id === p.id);
      if (!existing) {
        const colors = skinFor(p.id);
        this.remotePlayers.push({
          id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw,
          targetX: p.x, targetY: p.y, targetZ: p.z, walk: 0,
          ...colors,
        });
      }
    }
    this.remotePlayers = this.remotePlayers.filter((r) => seen.has(r.id));
  }

  updateRemotePlayers(dt) {
    for (const rp of this.remotePlayers) {
      const t = this.remoteTargets.get(rp.id);
      if (!t) continue;
      const dx = t.x - rp.x;
      const dz = t.z - rp.z;
      const dist = Math.hypot(dx, dz);
      const speed = dist > 4 ? 12 : 6;
      rp.x += dx * Math.min(1, speed * dt);
      rp.y += (t.y - rp.y) * Math.min(1, speed * dt);
      rp.z += dz * Math.min(1, speed * dt);
      rp.yaw = t.yaw;
      rp.walk += (dist > 0.02 ? 1 : 0) * dt * 6;
    }
  }

  updateNameTags() {
    const tags = this.hooks.getNameTagRoot?.();
    if (!tags) return;
    const existing = new Map();
    for (const el of tags.children) existing.set(el.dataset.pid, el);
    for (const rp of this.remotePlayers) {
      const screen = this.renderer.project(rp.x, rp.y + 2.15, rp.z);
      let el = existing.get(rp.id);
      if (!screen) {
        if (el) el.style.display = 'none';
        continue;
      }
      if (!el) {
        el = document.createElement('div');
        el.className = 'name-tag';
        el.dataset.pid = rp.id;
        el.innerHTML = `${escapeText(rp.name)}<span class="nt-health"></span>`;
        tags.appendChild(el);
      }
      el.style.display = '';
      el.style.left = screen.x + 'px';
      el.style.top = screen.y + 'px';
      const t = this.remoteTargets.get(rp.id);
      const healthEl = el.querySelector('.nt-health');
      if (healthEl && t) healthEl.textContent = t.health < 20 ? `❤${Math.max(0, Math.round(t.health))}` : '';
    }
    for (const [id, el] of existing) {
      if (!this.remotePlayers.some((r) => r.id === id)) el.remove();
    }
  }

  sendChat(text, opts = {}) {
    const clean = String(text || '').trim();
    if (!clean) return;
    if (clean.startsWith('/')) {
      this.runCommand(clean);
      return;
    }
    this.hooks.onChat?.({ text: clean, who: '我', cls: 'self' });
    this.transport?.sendChat(clean);
    modManager.emit('chat', { text: clean }, this);
  }

  runCommand(raw) {
    const parts = raw.slice(1).trim().split(/\s+/);
    const cmd = (parts.shift() || '').toLowerCase();
    const args = parts;
    const say = (text, cls = 'system') => this.hooks.onChat?.({ text, cls });
    switch (cmd) {
      case 'help':
        say('可用指令：/time set day|night · /gamemode creative|survival · /tp x y z · /seed · /spawn · /give 物品 数量 · /clear · /kill · /mods · /reload · /room');
        break;
      case 'time':
        if (args[0] === 'set' && args[1]) {
          if (args[1] === 'day') this.world.dayTime = 0.22;
          else if (args[1] === 'night') this.world.dayTime = 0.72;
          else if (args[1] === 'noon') this.world.dayTime = 0.25;
          else if (args[1] === 'midnight') this.world.dayTime = 0.75;
          else if (args[1] === 'sunset') this.world.dayTime = 0.48;
          else say('用法：/time set day|noon|sunset|night|midnight', 'error');
          say('时间已调整');
        } else say('用法：/time set day|night', 'error');
        break;
      case 'gamemode':
        if (args[0] === 'creative' || args[0] === 'c') this.mode = this.player.mode = 'creative';
        else if (args[0] === 'survival' || args[0] === 's') this.mode = this.player.mode = 'survival';
        else { say('用法：/gamemode creative|survival', 'error'); break; }
        this.player.health = 20;
        this.player.hunger = 20;
        say(`游戏模式已切换为 ${this.mode === 'creative' ? '创造' : '生存'}`);
        this.hooks.onInventoryChange?.();
        break;
      case 'tp': {
        const x = Number(args[0]);
        const y = Number(args[1]);
        const z = Number(args[2]);
        if ([x, y, z].every((v) => Number.isFinite(v))) {
          this.player.pos = [x, y, z];
          this.player.vel = [0, 0, 0];
          say('已传送');
        } else say('用法：/tp x y z', 'error');
        break;
      }
      case 'seed':
        say(`世界种子：${this.seed}`);
        break;
      case 'spawn':
        this.player.pos = [...this.player.spawn];
        this.player.vel = [0, 0, 0];
        say('已回到出生点');
        break;
      case 'give': {
        const name = args[0];
        const count = Math.max(1, Math.min(64, Number(args[1]) || 1));
        if (!name) { say('用法：/give 物品名 数量', 'error'); break; }
        if (!this.registry.any(name)) { say('未知物品或方块：' + name, 'error'); break; }
        this.player.addItem(name, count);
        this.hooks.onInventoryChange?.();
        say(`已获得 ${name} ×${count}`);
        break;
      }
      case 'clear':
        this.player.inventory.slots.fill(null);
        this.hooks.onInventoryChange?.();
        say('背包已清空');
        break;
      case 'kill':
        this.player.damage(100, { onDeath: (c) => this.onDeath(c) }, 'command');
        break;
      case 'mods': {
        const mods = modManager.mods;
        if (!mods.length) say('未安装模组');
        else say('模组：' + mods.map((m) => `${m.name}${m.enabled ? '' : '(禁用)'}`).join('、'));
        break;
      }
      case 'reload':
        this.hooks.onReloadRequested?.();
        break;
      case 'room':
        if (this.roomCode) say(`当前房间号：${this.roomCode}`);
        else say('当前为单人游戏');
        break;
      default:
        if (!modManager.runCommand(cmd, args, this)) {
          say('未知指令：' + cmd + '，输入 /help 查看帮助', 'error');
        }
    }
  }

  /* ---------------- 界面桥接 ---------------- */
  toast(message, type = 'info') {
    this.hooks.onToast?.(message, type);
  }

  openInventory() {
    this.inventoryOpen = true;
    this.exitPointerLock();
    this.mining = false;
    this.hooks.onOpenInventory?.();
  }

  closeInventory() {
    this.inventoryOpen = false;
    this.hooks.onCloseInventory?.();
    this.requestPointerLock();
  }

  openChat(prefix = '') {
    this.chatOpen = true;
    this.exitPointerLock();
    this.input.forward = this.input.back = this.input.left = this.input.right = false;
    this.hooks.onChatOpen?.(prefix);
  }

  closeChat() {
    this.chatOpen = false;
    this.hooks.onChatClose?.();
    this.requestPointerLock();
  }

  pause(reason = 'esc') {
    if (this.paused) return;
    this.paused = true;
    this.mining = false;
    this.exitPointerLock();
    this.hooks.onPause?.(reason);
  }

  resume() {
    if (!this.paused) {
      this.requestPointerLock();
      return;
    }
    this.paused = false;
    this.hooks.onResume?.();
    this.requestPointerLock();
  }

  pushHud() {
    const slots = this.player.inventory.slots.slice(0, 9).map((s) => (s ? { name: s.name, count: s.count } : null));
    this.hooks.onHud?.({
      slots,
      selected: this.player.inventory.selected,
      health: this.player.health,
      hunger: this.player.hunger,
      air: this.player.air,
      fps: this.fps,
      coords: this.player.pos,
      mode: this.mode,
      flying: this.player.flying,
      sprinting: this.player.sprinting,
      dayTime: this.world.dayTime,
      roomCode: this.roomCode,
      players: this.remotePlayers.length + 1,
      targetName: this.target ? this.target.block.display : '',
      chunkCount: this.world.chunks.size,
      drawCalls: this.renderer.drawCalls,
      triangles: this.renderer.triangles,
      visibleChunks: this.renderer.visibleChunks,
      breakProgress: this.breakProgress,
      pointerLocked: this.pointerLocked,
      day: Math.floor(this.world.dayTime * 24),
    });
  }

  resize() {
    if (!this.renderer) return;
    this.renderer.resize(window.innerWidth, window.innerHeight, this.settings.resScale);
  }

  applySettings(settings) {
    Object.assign(this.settings, settings);
    if (this.renderer) {
      this.renderer.setSettings(this.settings);
      this.resize();
    }
    if (settings.renderDistance !== undefined) {
      this.lastChunkPos = null;
    }
    if (settings.smoothLighting !== undefined || settings.renderDistance !== undefined) {
      this.world.markAllDirty();
    }
  }

  /* ---------------- 存档 ---------------- */
  save(quiet = false) {
    if (this.disposed || this.isMultiplayer) return false;
    const data = {
      seed: this.seed,
      mode: this.mode,
      dayTime: this.world.dayTime,
      playtime: this.playtime,
      player: this.player.serialize(),
      edits: this.world.serializeEdits(),
      savedAt: Date.now(),
    };
    const ok = this.hooks.onSave?.(data) !== false;
    if (ok && !quiet) this.hooks.onStatus?.('已保存');
    this.dirty = false;
    return ok;
  }

  /* ---------------- 释放 ---------------- */
  dispose() {
    if (this.disposed) return;
    this.save(true);
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    for (const fn of this.boundHandlers) {
      try { fn(); } catch { /* ignore */ }
    }
    this.boundHandlers = [];
    try { this.transport?.close(); } catch { /* ignore */ }
    try { this.renderer.dispose(); } catch { /* ignore */ }
    this.chunks = [];
    this.particles = [];
    this.remotePlayers = [];
  }
}

function skinFor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const palette = [
    { skin: [0.8, 0.62, 0.47], shirt: [0.25, 0.6, 0.85], pants: [0.18, 0.28, 0.45] },
    { skin: [0.72, 0.52, 0.38], shirt: [0.75, 0.32, 0.3], pants: [0.22, 0.24, 0.3] },
    { skin: [0.88, 0.72, 0.58], shirt: [0.35, 0.7, 0.45], pants: [0.3, 0.25, 0.2] },
    { skin: [0.65, 0.46, 0.34], shirt: [0.55, 0.4, 0.78], pants: [0.16, 0.2, 0.28] },
    { skin: [0.9, 0.75, 0.62], shirt: [0.9, 0.65, 0.2], pants: [0.24, 0.3, 0.36] },
  ];
  return palette[h % palette.length];
}

function escapeText(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
