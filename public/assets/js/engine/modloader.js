import { clamp, lerp, rand, loadImage } from '../core/util.js';

export const API_VERSION = '1';

function majorVersion(value) {
  const n = parseInt(String(value || '1').split('.')[0], 10);
  return Number.isFinite(n) ? n : 1;
}

export class ModManager {
  constructor({ api, onToast = null, onChat = null }) {
    this.api = api;
    this.onToast = onToast || (() => {});
    this.onChat = onChat || (() => {});
    this.mods = [];
    this.errors = [];
    this.listeners = new Map();
    this.commands = new Map();
    this.shaderState = { enabled: false, name: '原版', css: '', aurora: false, fog: null };
    this.registry = null;
    this.atlas = null;
    this.textureJobs = [];
  }

  async fetchMods() {
    const res = await this.api.mods();
    this.mods = Array.isArray(res.mods) ? res.mods : [];
    return this.mods;
  }

  enabledMods() {
    return this.mods.filter((m) => m.enabled);
  }

  buildApi(mod, manifest, registry, atlas) {
    const manager = this;
    const resolveTexture = (value) => {
      if (typeof value !== 'string') return value;
      if (/^(https?:|data:|blob:)/i.test(value)) return value;
      if (value.startsWith('/')) return value;
      return manager.api.modFileUrl(mod.slug, value.replace(/^\.?\//, ''));
    };
    const api = {
      version: API_VERSION,
      mod: { id: mod.slug, name: mod.name, version: mod.version, type: mod.type },
      registerBlock(def) {
        const name = registry.registerBlock(def || {});
        return name;
      },
      registerItem(def) {
        return registry.registerItem(def || {});
      },
      registerRecipe(def) {
        registry.registerRecipe(def || {});
      },
      overrideTexture(tile, source) {
        if (!tile || !source) return;
        if (typeof source === 'string') {
          const url = resolveTexture(source);
          const job = loadImage(url).then((img) => {
            atlas.setOverride(tile, img);
          }).catch(() => {
            manager.errors.push(`材质 ${tile} 加载失败`);
          });
          manager.textureJobs.push(job);
          return job;
        }
        atlas.setOverride(tile, source);
        return null;
      },
      on(event, cb) {
        return manager.on(event, cb);
      },
      command(name, handler) {
        if (!name || typeof handler !== 'function') return;
        manager.commands.set(String(name).toLowerCase(), handler);
      },
      toast(message) {
        manager.onToast(String(message || ''), 'mod');
      },
      chat(message) {
        manager.onChat(String(message || ''));
      },
      shader: {
        set(patch) {
          manager.shaderState = {
            ...manager.shaderState,
            ...(patch || {}),
            enabled: patch && patch.enabled === false ? false : true,
            name: (patch && patch.name) || mod.name,
          };
          manager.emit('shader', manager.shaderState);
        },
        get() {
          return { ...manager.shaderState };
        },
      },
      util: { clamp, lerp, rand },
    };
    return api;
  }

  async loadAll(mods, registry, atlas) {
    this.mods = Array.isArray(mods) ? mods : [];
    this.registry = registry;
    this.atlas = atlas;
    this.errors = [];
    this.textureJobs = [];
    this.listeners.clear();
    this.commands.clear();
    this.shaderState = { enabled: false, name: '原版', css: '', aurora: false, fog: null };
    atlas.clearOverrides();

    const enabled = this.enabledMods();
    const order = { resourcepack: 0, shaderpack: 1, mod: 2 };
    enabled.sort((a, b) => (order[a.type] || 2) - (order[b.type] || 2));
    const loadedSlugs = new Set();

    for (const mod of enabled) {
      const manifest = mod.manifest && typeof mod.manifest === 'object' ? mod.manifest : {};
      if (majorVersion(manifest.apiVersion || mod.apiVersion) > majorVersion(API_VERSION)) {
        this.errors.push(`${mod.name}: 需要的 API 版本过高`);
        continue;
      }
      const dependencies = Array.isArray(manifest.dependencies) ? manifest.dependencies : [];
      const missing = dependencies.filter((slug) => !loadedSlugs.has(slug) && !this.mods.some((m) => m.slug === slug && m.enabled));
      if (missing.length) {
        this.errors.push(`${mod.name}: 缺少依赖 ${missing.join(', ')}`);
        continue;
      }
      const conflicts = Array.isArray(manifest.conflicts) ? manifest.conflicts : [];
      if (conflicts.some((slug) => loadedSlugs.has(slug))) {
        this.errors.push(`${mod.name}: 与已加载模组冲突`);
        continue;
      }
      try {
        await this.#loadOne(mod, manifest, registry, atlas);
        loadedSlugs.add(mod.slug);
      } catch (error) {
        this.errors.push(`${mod.name}: ${error.message || '加载失败'}`);
      }
    }

    if (this.textureJobs.length) await Promise.allSettled(this.textureJobs);
    atlas.build(registry);
    for (const message of this.errors) this.onToast(message, 'error');
    return { registry, atlas, errors: this.errors.slice() };
  }

  async #loadOne(mod, manifest, registry, atlas) {
    const textures = manifest.textures;
    if (textures && typeof textures === 'object') {
      for (const [tile, path] of Object.entries(textures)) {
        if (typeof path !== 'string') continue;
        const job = loadImage(this.api.modFileUrl(mod.slug, path)).then((img) => {
          atlas.setOverride(tile, img);
        }).catch(() => {
          this.errors.push(`${mod.name}: 材质 ${tile} 加载失败`);
        });
        this.textureJobs.push(job);
      }
    }

    const main = mod.main || manifest.main || '';
    if (!main) return;
    const url = this.api.modFileUrl(mod.slug, main) + '?v=' + Date.now();
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`入口文件加载失败（${response.status}）`);
    let code = await response.text();
    code = this.#stripModuleSyntax(code);
    const api = this.buildApi(mod, manifest, registry, atlas);
    const previous = window.MCL;
    window.MCL = api;
    try {
      const fn = new Function('MCL', 'MCWEB', `"use strict";\n${code}`);
      fn(api, { version: window.MCWEB_VERSION || '1.0.0', profile: null });
    } catch (error) {
      throw new Error(error.message || '脚本执行出错');
    } finally {
      window.MCL = previous;
    }
    const hooks = manifest.hooks;
    if (hooks && typeof hooks === 'object') {
      for (const [event, code2] of Object.entries(hooks)) {
        if (typeof code2 !== 'string') continue;
        this.on(event, (...args) => {
          try {
            new Function('args', 'MCL', `"use strict";\n${code2}`)(args, api);
          } catch (error) {
            this.errors.push(`${mod.name}: 钩子 ${event} 出错`);
          }
        });
      }
    }
  }

  #stripModuleSyntax(code) {
    return String(code || '')
      .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
      .replace(/^\s*export\s+default\s+/gm, '')
      .replace(/^\s*export\s+/gm, '');
  }

  on(event, cb) {
    if (typeof cb !== 'function') return () => {};
    const key = String(event || '');
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(cb);
    return () => {
      const set = this.listeners.get(key);
      if (set) set.delete(cb);
    };
  }

  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(payload);
      } catch (error) {
        this.errors.push(`事件 ${event} 处理出错: ${error.message || error}`);
      }
    }
  }

  hasCommand(name) {
    return this.commands.has(String(name || '').toLowerCase());
  }

  runCommand(name, args, context) {
    const handler = this.commands.get(String(name || '').toLowerCase());
    if (!handler) return false;
    try {
      handler(Array.isArray(args) ? args : [], context || {});
      return true;
    } catch (error) {
      this.onToast(`指令执行失败: ${error.message || error}`, 'error');
      return true;
    }
  }

  shaderCss() {
    return this.shaderState && this.shaderState.enabled ? (this.shaderState.css || '') : '';
  }
}
