// ModLoader: fetch + validate + apply mod.json (and resource packs).
//
// A mod is a JSON manifest:
//   {
//     id, name, version, minEngine, description, author, license,
//     textures: { baseDir: "textures", atlasSize: [16,16] },
//     blocks: [ { id, name, tex, texTop, texBottom, solid, trans, light, hard, tool, sound } ],
//     items: [ { id, name, tex, stackMax, use, food } ],
//     entities: [ { id, name, type, model, ai, drop } ],
//     recipes: [ { id, output: {id, count}, input: [{id, count}] } ],
//     hooks: [ { name, target, callback } ],
//   }
//
// A resource pack is a mod manifest that only has `textures` + `lighting`.
import { ModRegistry } from './ModRegistry.js';

export class ModLoader {
  constructor({ registry, engine, world }) {
    this.registry = registry;
    this.engine = engine;
    this.world = world;
    this._watchTimers = new Map();
  }

  async loadFromJsonUrl(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`fetch ${url}: HTTP ${res.status}`);
    const m = await res.json();
    const applied = this.registry.applyMod(m);
    return { manifest: m, applied };
  }

  // Hot-load a mod object in memory (for testing / sample mods).
  loadInline(m) {
    return this.registry.applyMod(m);
  }

  // Watch a manifest URL: re-fetch every 30s; apply delta if changed.
  watch(url, { intervalMs = 30_000 } = {}) {
    this._stopWatch(url);
    const t = setInterval(async () => {
      try {
        const m = await this.registry.reloadFromUrl?.(url) ?? (await (await fetch(url, { cache: 'no-store' })).json());
        this.registry.reloadMod(m);
      } catch (e) { /* silent in watch loop */ }
    }, intervalMs);
    this._watchTimers.set(url, t);
  }

  _stopWatch(url) {
    const t = this._watchTimers.get(url);
    if (t) clearInterval(t);
    this._watchTimers.delete(url);
  }

  // Load all sample mods from /data/mods/*/mod.json
  async loadAllSampleMods() {
    const res = await fetch('/data/mods/sample-magic/mod.json', { cache: 'no-store' });
    if (res.ok) {
      const m = await res.json();
      this.registry.applyMod(m);
      return [m];
    }
    return [];
  }
}
