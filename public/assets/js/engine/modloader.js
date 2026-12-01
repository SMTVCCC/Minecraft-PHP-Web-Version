/**
 * 模组加载器与 MCL 模组 API。
 * 支持：方块 / 物品 / 配方注册、事件钩子、贴图覆盖、光影参数、聊天指令、热重载。
 */
import { api } from '../core/api.js';
import { loadImage } from '../core/util.js';

export const MOD_EVENTS = ['gameStart', 'tick', 'blockBreak', 'blockPlace', 'chat', 'worldReady', 'afterRender'];

export class ModManager {
  constructor() {
    this.mods = [];
    this.loaded = [];
    this.errors = [];
    this.overrides = new Map();
    this.hooks = new Map();
    this.commands = new Map();
    this.textures = new Map(); // tileName -> {type:'image'|'draw', image|fn}
    this.shaderConfig = null;
    this.game = null;
    this.registry = null;
    this.currentMod = null;
    this.pendingTextures = [];
    this.versionCounter = 0;
  }

  async fetchMods() {
    try {
      const data = await api.mods();
      this.mods = data.mods || [];
      return this.mods;
    } catch (e) {
      this.errors.push({ slug: 'api', message: e.message });
      return [];
    }
  }

  setGame(game) {
    this.game = game;
  }

  /**
   * 加载全部启用的模组（必须在纹理图集构建之前调用）。
   */
  async loadAll(registry) {
    this.registry = registry;
    this.loaded = [];
    this.errors = [];
    this.hooks.clear();
    this.commands.clear();
    this.textures.clear();
    this.overrides.clear();
    this.shaderConfig = null;
    this.pendingTextures = [];
    this.versionCounter++;
    for (const evt of MOD_EVENTS) this.hooks.set(evt, []);
    await this.fetchMods();
    this.buildApi();

    const enabled = this.mods.filter((m) => m.enabled);
    const enabledSlugs = new Set(enabled.map((m) => m.slug));
    // 兼容性检查
    for (const mod of enabled) {
      if (mod.error) delete mod.error;
      const manifest = mod.manifest || {};
      const apiMajor = parseInt(String(manifest.apiVersion ?? mod.apiVersion ?? '1'), 10) || 1;
      if (apiMajor > 1) {
        mod.error = `需要 MCL API v${apiMajor}，当前仅支持 v1`;
        continue;
      }
      const depends = Array.isArray(manifest.depends) ? manifest.depends : [];
      const missing = depends.filter((d) => !enabledSlugs.has(d));
      if (missing.length) {
        mod.error = `缺少依赖模组：${missing.join(', ')}`;
        continue;
      }
      const conflicts = Array.isArray(manifest.conflicts) ? manifest.conflicts : [];
      const bad = conflicts.filter((c) => enabledSlugs.has(c));
      if (bad.length) {
        mod.error = `与已启用模组冲突：${bad.join(', ')}`;
        continue;
      }
      await this.#loadMod(mod);
    }
    await Promise.allSettled(this.pendingTextures);
    return this;
  }

  async #loadMod(mod) {
    const manifest = mod.manifest || {};
    const mainFile = manifest.main || 'main.js';
    this.currentMod = mod;
    const overridesBefore = this.textures.size;
    try {
      // 资源包声明的贴图文件
      if (manifest.textures && typeof manifest.textures === 'object') {
        for (const [tile, path] of Object.entries(manifest.textures)) {
          const url = api.modFileUrl(mod.slug, String(path));
          const promise = loadImage(url).then((img) => {
            this.textures.set(tile, { type: 'image', image: img });
          }).catch((e) => {
            this.errors.push({ slug: mod.slug, message: `贴图 ${tile} 加载失败: ${e.message}` });
          });
          this.pendingTextures.push(promise);
        }
      }
      // 执行入口脚本
      const url = api.modFileUrl(mod.slug, mainFile) + `?v=${encodeURIComponent(mod.version)}&r=${this.versionCounter}`;
      const module = await import(/* @vite-ignore */ url);
      if (module && typeof module.default === 'function') {
        await module.default(window.MCL, { mod, api });
      }
      if (Array.isArray(manifest.depends)) { /* 已校验 */ }
      this.loaded.push(mod);
      if (mod.error) delete mod.error;
    } catch (e) {
      console.warn('[mod] 加载失败', mod.slug, e);
      mod.error = e.message || String(e);
      this.errors.push({ slug: mod.slug, message: mod.error });
    } finally {
      this.currentMod = null;
    }
  }

  buildApi() {
    const self = this;
    const MCL = {
      version: '1.0.0',
      apiVersion: 1,
      get mod() { return self.currentMod; },
      get game() { return self.game; },
      get world() { return self.game ? self.game.world : null; },
      get player() { return self.game ? self.game.player : null; },
      get settings() { return self.game ? self.game.settings : null; },

      registerBlock(def) {
        if (!def || typeof def !== 'object') throw new Error('registerBlock 参数错误');
        const blockDef = { ...def };
        if (!blockDef.name) throw new Error('方块缺少 name');
        if (!blockDef.tiles) blockDef.tiles = { all: blockDef.name };
        blockDef.modId = self.currentMod ? self.currentMod.slug : 'unknown';
        const block = self.registry.define(blockDef);
        return block.id;
      },

      registerItem(def) {
        const itemDef = { ...def, modId: self.currentMod ? self.currentMod.slug : 'unknown' };
        return self.registry.defineItem(itemDef);
      },

      registerRecipe(recipe) {
        const r = { ...recipe };
        if (self.currentMod) r.modId = self.currentMod.slug;
        self.registry.defineRecipe(r);
      },

      overrideTexture(tileName, value) {
        if (typeof value === 'function') {
          self.textures.set(tileName, { type: 'draw', fn: value });
        } else if (typeof value === 'string' && value.startsWith('data:')) {
          const p = loadImage(value).then((img) => self.textures.set(tileName, { type: 'image', image: img }));
          self.pendingTextures.push(p.catch(() => {}));
        } else if (typeof value === 'string') {
          const url = value.startsWith('http') ? value : api.modFileUrl(self.currentMod ? self.currentMod.slug : '', value);
          const p = loadImage(url).then((img) => self.textures.set(tileName, { type: 'image', image: img }));
          self.pendingTextures.push(p.catch((e) => self.errors.push({ slug: self.currentMod?.slug || '', message: `贴图 ${tileName} 加载失败` })));
        } else if (value instanceof HTMLImageElement) {
          self.textures.set(tileName, { type: 'image', image: value });
        } else if (value && value.type === 'image' && value.image) {
          self.textures.set(tileName, value);
        } else {
          throw new Error('overrideTexture 参数无效');
        }
      },

      on(event, fn) {
        if (!MOD_EVENTS.includes(event)) {
          console.warn('[MCL] 未知事件', event);
          return () => {};
        }
        if (typeof fn !== 'function') return () => {};
        const list = self.hooks.get(event) || [];
        list.push({ fn, mod: self.currentMod });
        self.hooks.set(event, list);
        return () => {
          const l = self.hooks.get(event) || [];
          const idx = l.findIndex((h) => h.fn === fn);
          if (idx >= 0) l.splice(idx, 1);
        };
      },

      command(name, fn) {
        MCL.registerCommand(name, fn);
      },

      registerCommand(name, fn) {
        if (typeof name !== 'string' || typeof fn !== 'function') return;
        const clean = name.replace(/^\//, '').toLowerCase();
        self.commands.set(clean, { fn, mod: self.currentMod });
      },

      toast(message, type = 'info') {
        if (self.game && self.game.hooks.onToast) self.game.hooks.onToast(message, type);
      },

      chat(message, cls = 'system') {
        if (self.game && self.game.hooks.onChat) self.game.hooks.onChat({ text: String(message), cls });
      },

      log(...args) {
        console.log(`[mod:${self.currentMod ? self.currentMod.slug : '?'}]`, ...args);
      },

      shader: {
        set(config) {
          self.shaderConfig = Object.assign(self.shaderConfig || {}, config || {});
        },
        get() {
          return { ...(self.shaderConfig || {}) };
        },
      },

      util: {
        clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
        random: (a = 0, b = 1) => a + Math.random() * (b - a),
      },
    };
    window.MCL = MCL;
    return MCL;
  }

  get enabledMods() {
    return this.mods.filter((m) => m.enabled);
  }

  get errorList() {
    const list = [...this.errors];
    for (const mod of this.mods) {
      if (mod.error && !list.some((e) => e.slug === mod.slug)) {
        list.push({ slug: mod.slug, message: mod.error });
      }
    }
    return list;
  }

  emit(event, payload, game = this.game) {
    const list = this.hooks.get(event) || [];
    let canceled = false;
    for (const h of list) {
      try {
        const result = h.fn(payload, game);
        if (result === false) canceled = true;
      } catch (e) {
        console.warn('[mod hook error]', event, h.mod?.slug, e);
        this.errors.push({ slug: h.mod?.slug || 'unknown', message: `${event}: ${e.message}` });
      }
    }
    return !canceled;
  }

  runCommand(name, args, game) {
    const clean = String(name).replace(/^\//, '').toLowerCase();
    const cmd = this.commands.get(clean);
    if (!cmd) return false;
    try {
      const result = cmd.fn(args, game);
      if (result && result.message && game.hooks.onChat) {
        game.hooks.onChat({ text: String(result.message), cls: 'system' });
      }
      return true;
    } catch (e) {
      if (game.hooks.onChat) game.hooks.onChat({ text: `指令执行失败: ${e.message}`, cls: 'error' });
      return true;
    }
  }
}

export const modManager = new ModManager();
