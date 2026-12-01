import { World } from './world.js';
import { Player } from './player.js';
import { EntityManager } from './entities.js';
import { Renderer } from './renderer.js';
import { buildChunkMesh } from './mesher.js';
import { breakTime, itemDamage } from './blocks.js';
import { clamp } from '../core/util.js';
import { toast } from '../ui/common.js';

const BLOCK_COLORS = {
  grass: [0.45, 0.68, 0.25],
  dirt: [0.48, 0.34, 0.2],
  stone: [0.5, 0.5, 0.5],
  cobblestone: [0.42, 0.42, 0.42],
  sand: [0.85, 0.79, 0.55],
  sandstone: [0.83, 0.75, 0.52],
  log: [0.42, 0.29, 0.16],
  leaves: [0.27, 0.5, 0.16],
  planks: [0.65, 0.48, 0.25],
  water: [0.2, 0.45, 0.8],
  glass: [0.8, 0.92, 1],
  snow_block: [0.95, 0.97, 1],
  coal_ore: [0.3, 0.3, 0.3],
  iron_ore: [0.7, 0.5, 0.35],
  gold_ore: [0.9, 0.75, 0.25],
  diamond_ore: [0.35, 0.9, 0.85],
  brick: [0.64, 0.3, 0.24],
  glowstone: [0.9, 0.75, 0.3],
  lucky_block: [0.85, 0.68, 0.2],
};

export class Game {
  constructor(app) {
    this.app = app;
    this.canvas = app.canvas;
    this.settings = app.settings;
    this.registry = app.registry;
    this.atlas = app.atlas;
    this.audio = app.audio;
    this.hud = app.hud;
    this.running = false;
    this.paused = true;
    this.uiOpen = false;
    this.keys = new Set();
    this.input = { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false };
    this.breakProgress = 0;
    this.mining = false;
    this.target = null;
    this.fps = 60;
    this.lastTime = 0;
    this.lastFrame = 0;
    this.elapsed = 0;
    this.saveTimer = 0;
    this.netTimer = 0;
    this.netErrorTimer = 0;
    this.remotePlayers = [];
    this.playerListDirty = false;
    this.particles = [];
    this.transport = null;
    this.roomCode = '';
    this.dayTime = 0.4;
    this.playtime = 0;
    this.debugText = '';
    this.inventoryOpen = false;
    this.lastSpaceTap = 0;
    this.frame = this.frame.bind(this);
    this.#bindEvents();
  }

  async start({ worldMeta, save = null, transport = null, joinPassword = '' }) {
    this.worldMeta = worldMeta;
    this.transport = transport;
    this.registry = this.app.registry;
    this.atlas = this.app.atlas;
    this.settings = this.app.settings;
    this.world = new World(this.registry, worldMeta.seed | 0, (save && save.edits) || []);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) this.world.getChunk(dx, dz, true);
    }
    const spawn = this.world.findSpawn();
    const pos = (save && save.player && Array.isArray(save.player.pos)) ? save.player.pos : spawn;
    this.player = new Player(this.world, this.registry, {
      mode: worldMeta.mode,
      pos,
      inventory: save && save.player ? save.player.inventory : null,
    });
    if (!save) this.player.giveStarterKit();
    if (save && save.player) this.player.applySave(save.player);
    this.player.onDeath = () => this.#onDeath();
    this.dayTime = save && Number.isFinite(save.dayTime) ? save.dayTime : 0.4;
    this.playtime = (save && save.playtime) || 0;
    this.entities = new EntityManager(this.world);

    try {
      this.renderer = new Renderer(this.canvas, this.atlas, this.settings);
    } catch (error) {
      throw new Error(error.message || '无法初始化 WebGL2 渲染器');
    }

    this.remotePlayers = [];
    this.playerListDirty = true;
    if (this.transport) {
      this.roomCode = this.transport.code;
      this.transport.onBlocks = (blocks) => {
        for (const entry of blocks) {
          if (Array.isArray(entry) && entry.length >= 4) {
            this.world.applyRemoteEdit(entry[0], entry[1], entry[2], entry[3]);
          }
        }
        this.world.markAllDirty();
      };
      this.transport.onPlayers = (players) => {
        this.remotePlayers = (players || [])
          .filter((p) => p.id !== this.transport.playerId)
          .map((p) => ({ ...p, kind: 'player', name: p.name || '玩家', y: Number(p.y) || 0 }));
        this.playerListDirty = true;
      };
      this.transport.onEvent = (event) => this.#handleRemoteEvent(event);
      this.transport.onError = (error) => {
        const now = performance.now();
        if (now - this.netErrorTimer > 8000) {
          this.netErrorTimer = now;
          toast(`联机连接异常：${error.message || error}`, 'error');
        }
      };
      await this.transport.join(joinPassword);
    }

    this.hud.bind({
      onChatSend: (text) => this.#sendChat(text),
      onChatClose: () => {
        this.uiOpen = false;
        this.#lockPointer();
      },
      onSelectSlot: (index) => {
        this.player.inventory.selected = clamp(index, 0, 8);
        this.audio.play('click');
      },
    });
    this.hud.show();
    this.hud.setRoomBadge(this.roomCode ? `房间 ${this.roomCode}` : '');
    this.uiOpen = false;
    this.paused = false;
    this.running = true;
    this.lastTime = performance.now();
    this.lastFrame = 0;
    this.world.markAllDirty();
    this.#lockPointer();
    requestAnimationFrame(this.frame);
  }

  #bindEvents() {
    this.onKeyDown = (event) => {
      if (!this.running) return;
      if (this.hud.isChatOpen()) return;
      if (this.app.inventory.isOpen) {
        if (event.code === 'KeyE' || event.code === 'Escape') this.app.inventory.hide();
        return;
      }
      if (event.code === 'Escape') {
        if (!this.paused) this.pause();
        return;
      }
      if (event.code === 'Tab') {
        event.preventDefault();
        this.hud.togglePlayerList();
        return;
      }
      if (event.code === 'F3') {
        event.preventDefault();
        this.app.updateSetting('showCoords', !this.settings.showCoords);
        return;
      }
      if (this.paused) return;
      switch (event.code) {
        case 'KeyW': case 'ArrowUp': this.keys.add('forward'); break;
        case 'KeyS': case 'ArrowDown': this.keys.add('back'); break;
        case 'KeyA': case 'ArrowLeft': this.keys.add('left'); break;
        case 'KeyD': case 'ArrowRight': this.keys.add('right'); break;
        case 'Space': {
          this.keys.add('jump');
          const now = performance.now();
          if (this.player.mode === 'creative' && now - this.lastSpaceTap < 320) {
            this.player.flying = !this.player.flying;
            this.player.vel[1] = 0;
            toast(this.player.flying ? '已开启飞行' : '已关闭飞行');
          }
          this.lastSpaceTap = now;
          event.preventDefault();
          break;
        }
        case 'ShiftLeft': case 'ShiftRight': this.keys.add('sneak'); break;
        case 'ControlLeft': case 'ControlRight': this.keys.add('sprint'); break;
        case 'KeyE': this.#openInventory(); break;
        case 'KeyT': this.#openChat(''); break;
        case 'Slash': this.#openChat('/'); event.preventDefault(); break;
        case 'KeyF':
          if (this.player.mode === 'creative') {
            this.player.flying = !this.player.flying;
            this.player.vel[1] = 0;
            toast(this.player.flying ? '已开启飞行' : '已关闭飞行');
          }
          break;
        case 'KeyQ': this.#dropItem(); break;
        default:
          if (event.code.startsWith('Digit')) {
            const n = Number(event.code.slice(5));
            if (n >= 1 && n <= 9 && this.player) this.player.inventory.selected = n - 1;
          }
          break;
      }
    };
    this.onKeyUp = (event) => {
      switch (event.code) {
        case 'KeyW': case 'ArrowUp': this.keys.delete('forward'); break;
        case 'KeyS': case 'ArrowDown': this.keys.delete('back'); break;
        case 'KeyA': case 'ArrowLeft': this.keys.delete('left'); break;
        case 'KeyD': case 'ArrowRight': this.keys.delete('right'); break;
        case 'Space': this.keys.delete('jump'); break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.delete('sneak'); break;
        case 'ControlLeft': case 'ControlRight': this.keys.delete('sprint'); break;
        case 'Tab': this.hud.togglePlayerList(false); break;
        default: break;
      }
    };
    this.onMouseMove = (event) => {
      if (!this.running || this.paused || !document.pointerLockElement || this.uiOpen) return;
      const sens = (this.settings.sensitivity || 1) * 0.0022;
      this.player.yaw -= event.movementX * sens;
      const pitchDelta = event.movementY * sens * (this.settings.invertY ? -1 : 1);
      this.player.pitch = clamp(this.player.pitch - pitchDelta, -1.55, 1.55);
    };
    this.onMouseDown = (event) => {
      if (!this.running || this.paused || this.uiOpen) return;
      if (!document.pointerLockElement) {
        this.#lockPointer();
        return;
      }
      if (event.button === 0) {
        this.mining = true;
        this.#attackEntity();
        if (this.player.mode === 'creative' && this.target) this.#breakBlock(this.target);
      } else if (event.button === 2) {
        this.#useItem();
      }
    };
    this.onMouseUp = (event) => {
      if (event.button === 0) this.mining = false;
    };
    this.onWheel = (event) => {
      if (!this.running || this.paused || this.uiOpen) return;
      const dir = event.deltaY > 0 ? 1 : -1;
      this.player.inventory.selected = (this.player.inventory.selected + dir + 9) % 9;
      event.preventDefault();
    };
    this.onPointerLockChange = () => {
      if (!this.running) return;
      if (!document.pointerLockElement && !this.paused && !this.uiOpen && !this.hud.isChatOpen() && !this.app.inventory.isOpen) {
        this.pause();
      }
    };
    this.onContextMenu = (event) => event.preventDefault();
    this.onBlur = () => {
      this.keys.clear();
      if (this.running && !this.paused && !this.uiOpen) this.pause();
    };

    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
  }

  #unbindEvents() {
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onBlur);
  }

  #lockPointer() {
    if (!this.running || this.paused) return;
    const result = this.canvas.requestPointerLock?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  }

  #openChat(prefill) {
    this.uiOpen = true;
    this.keys.clear();
    this.hud.openChat(prefill);
    document.exitPointerLock?.();
  }

  #openInventory() {
    if (this.inventoryOpen) return;
    this.inventoryOpen = true;
    this.uiOpen = true;
    this.keys.clear();
    document.exitPointerLock?.();
    this.app.inventory.show(this, () => {
      this.inventoryOpen = false;
      this.uiOpen = false;
      this.#lockPointer();
    });
  }

  #dropItem() {
    const slot = this.player.inventory.slots[this.player.inventory.selected];
    if (!slot) return;
    this.player.inventory.slots[this.player.inventory.selected] = null;
    toast(`已丢弃 ${slot.name} ×${slot.count}`);
  }

  #sendChat(text) {
    if (!text) return;
    if (text.startsWith('/')) {
      this.#runCommand(text.slice(1).trim());
      return;
    }
    this.hud.addChat(`<${this.app.profile.name}> ${text}`, 'player');
    this.hud.closeChat(true);
    this.uiOpen = false;
    this.#lockPointer();
    if (this.transport) this.transport.sendChat(text);
    this.app.modManager.emit('chat', { text, player: this.player, game: this });
  }

  #runCommand(raw) {
    const parts = raw.split(/\s+/).filter(Boolean);
    if (!parts.length) return;
    const [cmd, ...args] = parts;
    const modManager = this.app.modManager;
    if (modManager.hasCommand(cmd)) {
      modManager.runCommand(cmd, args, { game: this, player: this.player, world: this.world });
      return;
    }
    switch (cmd.toLowerCase()) {
      case 'help':
        this.hud.addChat('指令：/gamemode <survival|creative> /time set <day|night> /tp <x> <y> <z> /give <物品> [数量] /seed /spawn /heal /kill /clear /fly /mods', 'system');
        break;
      case 'gamemode': {
        const value = (args[0] || '').toLowerCase();
        if (['creative', 'c', '1'].includes(value)) {
          this.player.mode = 'creative';
          toast('已切换到创造模式');
        } else if (['survival', 's', '0'].includes(value)) {
          this.player.mode = 'survival';
          this.player.flying = false;
          toast('已切换到生存模式');
        } else {
          toast('用法：/gamemode creative|survival', 'error');
        }
        break;
      }
      case 'time': {
        const value = (args[1] || args[0] || '').toLowerCase();
        if (value === 'day') this.dayTime = 0.5;
        else if (value === 'night') this.dayTime = 0.0;
        else if (value === 'noon') this.dayTime = 0.5;
        else if (value === 'midnight') this.dayTime = 0.0;
        else if (Number.isFinite(Number(value))) this.dayTime = ((Number(value) % 1) + 1) % 1;
        else {
          toast('用法：/time set day|night', 'error');
          break;
        }
        toast('时间已调整');
        break;
      }
      case 'tp': {
        const [x, y, z] = args.map(Number);
        if ([x, y, z].every(Number.isFinite)) {
          this.player.pos = [x, y, z];
          this.player.vel = [0, 0, 0];
          toast('已传送');
        } else {
          toast('用法：/tp x y z', 'error');
        }
        break;
      }
      case 'give': {
        const name = args[0];
        const count = Math.max(1, Math.min(64, Number(args[1]) || 1));
        if (!name || !this.registry.any(name)) {
          toast('未知物品', 'error');
          break;
        }
        this.player.addItem(name, count);
        toast(`已获得 ${name} ×${count}`);
        break;
      }
      case 'seed':
        this.hud.addChat(`当前世界种子：${this.worldMeta.seed}`, 'system');
        break;
      case 'spawn':
        this.player.pos = [...this.player.spawn];
        this.player.vel = [0, 0, 0];
        toast('已回到出生点');
        break;
      case 'heal':
        this.player.health = 20;
        this.player.hunger = 20;
        this.player.air = 10;
        this.player.dead = false;
        toast('已恢复生命值');
        break;
      case 'kill':
        this.player.damage(999);
        break;
      case 'clear':
        this.player.inventory.slots.fill(null);
        toast('背包已清空');
        break;
      case 'fly':
        if (this.player.mode !== 'creative') {
          toast('仅创造模式可飞行', 'error');
          break;
        }
        this.player.flying = !this.player.flying;
        toast(this.player.flying ? '已开启飞行' : '已关闭飞行');
        break;
      case 'mods':
        this.hud.addChat(`已启用扩展：${this.app.modManager.enabledMods().map((m) => m.name).join('、') || '无'}`, 'system');
        break;
      case 'where':
        this.hud.addChat(`坐标 ${this.player.pos.map((v) => v.toFixed(1)).join(', ')}`, 'system');
        break;
      default:
        toast(`未知指令：/${cmd}，输入 /help 查看帮助`, 'error');
        break;
    }
  }

  #handleRemoteEvent(event) {
    if (!event) return;
    if (event.type === 'edit') {
      this.world.applyRemoteEdit(event.x, event.y, event.z, event.block);
      return;
    }
    if (event.type === 'chat') {
      this.hud.addChat(`<${event.name}> ${event.text}`, 'player');
      return;
    }
    if (event.type === 'join') {
      this.hud.addChat(`${event.name} 加入了房间`, 'system');
      return;
    }
    if (event.type === 'leave') {
      this.hud.addChat(`${event.name} 离开了房间`, 'system');
    }
  }

  frame(now) {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    if (this.paused) {
      this.lastTime = now;
      this.lastFrame = now;
      return;
    }
    const minFrame = 1000 / Math.max(30, this.settings.maxFps || 60) - 1.5;
    if (this.lastFrame && now - this.lastFrame < minFrame) return;
    this.lastFrame = now;

    const raw = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = clamp(raw, 0.0001, 0.05);
    this.fps = this.fps * 0.92 + (1 / Math.max(raw, 0.001)) * 0.08;

    this.#update(dt);
    this.#render(dt);
  }

  #update(dt) {
    const player = this.player;
    if (!player) return;
    this.elapsed += dt;
    this.playtime += dt;

    const input = this.uiOpen ? { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false } : {
      forward: this.keys.has('forward'),
      back: this.keys.has('back'),
      left: this.keys.has('left'),
      right: this.keys.has('right'),
      jump: this.keys.has('jump'),
      sneak: this.keys.has('sneak'),
      sprint: this.keys.has('sprint'),
    };
    player.update(dt, input);
    if (input.jump && player.onGround && !this.lastJumped) this.audio.play('jump');
    this.lastJumped = input.jump;

    this.entities.trySpawn(player, this.dayTime, dt);
    this.entities.update(dt, player, this);

    const dir = this.#viewDirection();
    this.target = this.world.raycast(player.eye, dir, 6);
    if (this.mining && !this.uiOpen && this.target) {
      const block = this.target.block;
      const time = Math.max(0.05, breakTime(this.registry, block, player.selectedName));
      this.breakProgress += dt / time;
      if (this.breakProgress >= 1) {
        this.#breakBlock(this.target);
        this.breakProgress = 0;
        this.target = this.world.raycast(player.eye, dir, 6);
      }
    } else {
      this.breakProgress = 0;
    }

    this.#updateParticles(dt);
    this.dayTime = (this.dayTime + dt / 600) % 1;

    if (player.health < this.lastHealth) this.hud.flashDamage();
    this.lastHealth = player.health;

    this.#updateChunks(7);
    this.#updateNetwork(dt);
    this.#updateDebug();

    this.saveTimer += dt;
    if (this.saveTimer > 15) {
      this.saveTimer = 0;
      this.save();
    }
    this.hud.update(this, dt);
    this.app.modManager.emit('tick', { dt, game: this, player, world: this.world });
  }

  #viewDirection() {
    const pitch = this.player.pitch;
    const yaw = this.player.yaw;
    return [
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
    ];
  }

  #updateNetwork() {
    if (!this.transport) return;
    this.netTimer += 1;
    if (this.netTimer < 6) return;
    this.netTimer = 0;
    this.transport.tick({
      x: this.player.pos[0],
      y: this.player.pos[1],
      z: this.player.pos[2],
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      health: this.player.health,
      mode: this.player.mode,
    });
  }

  #updateChunks(budgetMs) {
    const start = performance.now();
    const world = this.world;
    const rd = this.settings.renderDistance;
    const pcx = Math.floor(this.player.pos[0] / 16);
    const pcz = Math.floor(this.player.pos[2] / 16);

    for (const [key, chunk] of [...world.chunks.entries()]) {
      if (Math.abs(chunk.cx - pcx) > rd + 3 || Math.abs(chunk.cz - pcz) > rd + 3) {
        this.renderer.removeChunk(key);
        world.unloadChunk(key);
      }
    }

    const missing = [];
    for (let dz = -rd - 1; dz <= rd + 1; dz++) {
      for (let dx = -rd - 1; dx <= rd + 1; dx++) {
        if (dx * dx + dz * dz > (rd + 1) * (rd + 1)) continue;
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (!world.chunks.has(`${cx},${cz}`)) missing.push([dx * dx + dz * dz, cx, cz]);
      }
    }
    missing.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz] of missing) {
      if (performance.now() - start > budgetMs) break;
      world.getChunk(cx, cz, true);
    }

    const dirty = [];
    for (const chunk of world.chunks.values()) {
      if (!chunk.meshDirty) continue;
      if (Math.abs(chunk.cx - pcx) > rd + 1 || Math.abs(chunk.cz - pcz) > rd + 1) continue;
      const dist = (chunk.cx - pcx) ** 2 + (chunk.cz - pcz) ** 2;
      dirty.push([dist, chunk]);
    }
    dirty.sort((a, b) => a[0] - b[0]);
    for (const [, chunk] of dirty) {
      if (performance.now() - start > budgetMs + 6) break;
      const mesh = buildChunkMesh(world, this.registry, this.atlas, chunk, this.settings);
      this.renderer.uploadChunk(chunk, mesh);
    }
  }

  #updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  #spawnBreakParticles(x, y, z, name) {
    if (!this.settings.particles) return;
    const color = BLOCK_COLORS[name] || [0.6, 0.6, 0.6];
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        x: x + 0.2 + Math.random() * 0.6,
        y: y + 0.2 + Math.random() * 0.6,
        z: z + 0.2 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 2.4,
        vy: 1.5 + Math.random() * 2,
        vz: (Math.random() - 0.5) * 2.4,
        life: 0.5 + Math.random() * 0.4,
        maxLife: 0.9,
        color,
      });
    }
  }

  #breakBlock(target) {
    const { x, y, z, block } = target;
    if (!block || block.name === 'air' || block.name === 'bedrock') return;
    const drops = block.drops;
    this.world.setBlock(x, y, z, 'air');
    if (this.player.mode === 'survival' && drops) this.player.addItem(drops, 1);
    this.#spawnBreakParticles(x, y, z, block.name);
    this.audio.play('break');
    this.app.modManager.emit('blockBreak', { x, y, z, block: block.name, player: this.player, game: this });
    if (this.transport) this.transport.sendEdit(x, y, z, 'air');
    this.saveTimer = Math.max(this.saveTimer, 12);
  }

  #placeBlockAt(target) {
    const player = this.player;
    const selected = player.selectedName;
    if (!selected) return;
    const def = this.registry.byName.get(selected);
    if (!def || def.name === 'air' || def.liquid) return;
    const x = target.x + target.normal[0];
    const y = target.y + target.normal[1];
    const z = target.z + target.normal[2];
    if (y < 0 || y >= 128) return;
    const existing = this.world.getBlock(x, y, z);
    if (existing && existing.name !== 'air' && !existing.replaceable) return;
    if (this.#overlapsPlayer(x, y, z)) return;
    this.world.setBlock(x, y, z, def.name);
    if (player.mode === 'survival') player.consumeSelected(1);
    this.audio.play('place');
    this.app.modManager.emit('blockPlace', { x, y, z, block: def.name, player, game: this });
    if (this.transport) this.transport.sendEdit(x, y, z, def.name);
    this.saveTimer = Math.max(this.saveTimer, 12);
  }

  #overlapsPlayer(x, y, z) {
    const [px, py, pz] = this.player.pos;
    return (x + 1 > px - 0.3 && x < px + 0.3)
      && (y + 1 > py && y < py + 1.8)
      && (z + 1 > pz - 0.3 && z < pz + 0.3);
  }

  #useItem() {
    const player = this.player;
    const selected = player.selectedName;
    if (this.target && this.target.block && this.target.block.name === 'crafting_table' && !this.keys.has('sneak')) {
      this.#openInventory();
      return;
    }
    const item = this.registry.item(selected);
    if (item && item.kind === 'food' && item.food > 0) {
      if (player.hunger >= 20) {
        toast('现在还不饿');
        return;
      }
      player.consumeSelected(1);
      player.hunger = Math.min(20, player.hunger + item.food);
      this.audio.play('eat');
      toast(`吃掉了 ${item.display}`);
      return;
    }
    if (this.target) this.#placeBlockAt(this.target);
  }

  #attackEntity() {
    const hit = this.entities.raycast(this.player.eye, this.#viewDirection(), 3.6);
    if (!hit) return;
    const damage = itemDamage(this.registry, this.player.selectedName);
    const dir = this.#viewDirection();
    const died = hit.mob.hit(damage, dir);
    this.audio.play('hit');
    if (died) {
      toast(`击杀了 ${hit.mob.type === 'zombie' ? '僵尸' : hit.mob.type === 'sheep' ? '羊' : '猪'}`);
    }
  }

  #updateDebug() {
    const pos = this.player.pos;
    this.debugText = [
      `XYZ ${pos[0].toFixed(1)} ${pos[1].toFixed(1)} ${pos[2].toFixed(1)}`,
      `FPS ${Math.round(this.fps)}`,
      `区块 ${this.renderer ? this.renderer.visibleChunks : 0}`,
      `生物 ${this.entities.mobs.filter((m) => !m.dead).length}`,
      this.remotePlayers.length ? `玩家 ${this.remotePlayers.length + 1}` : '',
      `时间 ${this.dayTime < 0.25 || this.dayTime > 0.75 ? '夜晚' : '白天'}`,
    ].filter(Boolean).join(' · ');
  }

  #render(dt) {
    if (!this.renderer || !this.world || !this.player) return;
    const bob = this.settings.viewBob && this.player.onGround && !this.uiOpen
      ? Math.sin(this.player.walkTime * 1.8) * 0.035
      : 0;
    const renderPlayer = bob ? { ...this.player, eye: [this.player.eye[0], this.player.eye[1] + bob, this.player.eye[2]] } : this.player;
    this.renderer.render({
      world: this.world,
      player: renderPlayer,
      entities: this.entities.renderList(),
      remotePlayers: this.remotePlayers,
      particles: this.particles,
      target: this.target,
      dayTime: this.dayTime,
      dt,
    });
  }

  pause() {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.uiOpen = true;
    this.keys.clear();
    document.exitPointerLock?.();
    this.hud.closeChat(true);
    this.app.screens.showPause();
  }

  resume() {
    if (!this.running) return;
    this.paused = false;
    this.uiOpen = false;
    this.lastTime = performance.now();
    this.lastFrame = 0;
    this.app.screens.hide();
    this.hud.show();
    this.#lockPointer();
  }

  #onDeath() {
    this.paused = true;
    this.uiOpen = true;
    document.exitPointerLock?.();
    this.app.screens.showDeath('生命值耗尽，你在方块世界中倒下了');
  }

  respawn() {
    const p = this.player;
    p.pos = [...p.spawn];
    p.vel = [0, 0, 0];
    p.health = 20;
    p.hunger = 20;
    p.air = 10;
    p.dead = false;
    p.fallStart = p.pos[1];
    this.app.screens.hide();
    this.hud.show();
    this.paused = false;
    this.uiOpen = false;
    this.lastTime = performance.now();
    this.lastFrame = 0;
    this.#lockPointer();
  }

  save() {
    if (!this.world || !this.worldMeta || !this.worldMeta.id) return;
    const data = {
      version: 1,
      seed: this.worldMeta.seed,
      edits: this.world.serializeEdits(),
      player: this.player.serialize(),
      dayTime: this.dayTime,
      playtime: this.playtime,
      savedAt: Date.now(),
    };
    this.app.saveWorldData(this.worldMeta.id, data);
  }

  applyModChanges(registry, atlas) {
    if (!this.world) {
      this.registry = registry;
      this.atlas = atlas;
      return;
    }
    const old = this.registry;
    if (registry !== old) {
      for (const chunk of this.world.chunks.values()) {
        for (let i = 0; i < chunk.blocks.length; i++) {
          const id = chunk.blocks[i];
          if (!id) continue;
          const name = old.nameOf(id);
          const next = registry.idOf(name);
          chunk.blocks[i] = next < 0 ? 0 : next;
        }
      }
      this.world.registry = registry;
      this.player.registry = registry;
      this.registry = registry;
    }
    this.atlas = atlas;
    if (this.renderer) {
      this.renderer.setAtlas(atlas);
      this.world.markAllDirty();
    }
    this.hud.hotbarCache = '';
    this.hud.barCache = '';
  }

  stop(saveIt = true) {
    if (this.running && saveIt) this.save();
    this.running = false;
    this.paused = true;
    this.mining = false;
    this.keys.clear();
    document.exitPointerLock?.();
    this.#unbindEvents();
    if (this.transport) {
      this.transport.leave();
      this.transport = null;
    }
    this.hud.setRoomBadge('');
    this.hud.closeChat(true);
  }
}
