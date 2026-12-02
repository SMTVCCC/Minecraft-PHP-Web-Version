// ModRegistry: single source of truth for blocks/items/entities/recipes.
// Supports transactional merges from mods (rollback on failure).
import { BLOCKS, blockById, blockByName, AIR } from '../blocks/registry.js';

export class ModRegistry {
  constructor(engine) {
    this.engine = engine;
    this.version = '1.0.0';
    this.blocks = new Map();
    this.items = new Map();
    this.entities = new Map();
    this.recipes = [];
    this.mods = new Map(); // modId -> {manifest, tileOffset}
    this._nextBlockId = 16; // 1..15 are vanilla
    this._nextTileIndex = 0; // atlas tile index

    // Seed vanilla blocks
    for (const b of BLOCKS) this.blocks.set(b.id, b);
    // Wire up world.registry
    if (engine?.world) engine.world.registry = this;

    // Vanilla recipes: log -> planks
    this.recipes.push({
      id: 'planks_from_log', output: { id: 5, count: 4 },
      input: [{ id: 6, count: 1 }],
    });
    this.recipes.push({
      id: 'stick_from_planks', output: { id: 5, count: 1 },
      input: [{ id: 5, count: 2 }],
    });
  }

  // Register a block from a mod. Returns the new block id.
  registerBlock(def) {
    const id = this._nextBlockId++;
    const block = {
      id,
      name: def.id || `mod_block_${id}`,
      tex: def.tex ?? def.name,
      texTop: def.texTop,
      texBottom: def.texBottom,
      solid: def.solid ?? true,
      blocks: def.blocks ?? def.solid ?? true,
      trans: def.trans ?? false,
      light: def.light ?? 0,
      hard: def.hard ?? 1.0,
      tool: def.tool ?? null,
      sound: def.sound ?? 'click',
      origin: def.origin ?? 'mod',
    };
    this.blocks.set(id, block);
    // Also register by name for lookups
    return id;
  }

  registerItem(def) {
    const id = this._nextBlockId++;
    this.items.set(id, {
      id,
      name: def.id,
      tex: def.tex ?? def.id,
      stackMax: def.stackMax ?? 64,
      use: def.use ?? null,
      food: def.food ?? null,
    });
    return id;
  }

  registerEntity(def) {
    const id = this._nextBlockId++;
    this.entities.set(id, {
      id,
      name: def.id,
      type: def.type ?? 'mob',
      model: def.model ?? {},
      ai: def.ai ?? 'wander',
      drop: def.drop ?? [],
    });
    return id;
  }

  registerRecipe(def) {
    this.recipes.push(def);
  }

  blockById(id) {
    return this.blocks.get(id) ?? blockById(id);
  }
  blockByName(name) {
    return this.blocks.get(name) ?? blockByName(name);
  }

  // Validate a mod manifest. Returns { ok, errors }.
  static validate(m, engineVersion) {
    const errors = [];
    if (!m.id) errors.push('missing id');
    if (!m.name) errors.push('missing name');
    if (!m.version) errors.push('missing version');
    if (m.minEngine && !satisfies(engineVersion, m.minEngine)) {
      errors.push(`requires engine ${m.minEngine}, got ${engineVersion}`);
    }
    if (!/^[a-z0-9._-]+$/.test(m.id ?? '')) errors.push('bad id');
    if (Array.isArray(m.blocks)) {
      for (const b of m.blocks) {
        if (!b.id) errors.push('block missing id');
        if (BLOCKS.some((v) => v.name === b.id)) errors.push(`block '${b.id}' collides with vanilla`);
      }
    }
    if (Array.isArray(m.items)) {
      for (const i of m.items) if (!i.id) errors.push('item missing id');
    }
    if (Array.isArray(m.recipes)) {
      for (const r of m.recipes) if (!r.id) errors.push('recipe missing id');
    }
    return { ok: errors.length === 0, errors };
  }

  // Apply a mod manifest transactionally.
  applyMod(m) {
    const v = ModRegistry.validate(m, this.version);
    if (!v.ok) throw new Error(`Mod validation failed: ${v.errors.join(', ')}`);
    const snapshot = {
      blocks: new Map(this.blocks),
      nextBlockId: this._nextBlockId,
      nextTileIndex: this._nextTileIndex,
      items: new Map(this.items),
      entities: new Map(this.entities),
      recipes: this.recipes.slice(),
    };
    try {
      const tileOffset = this._nextTileIndex;
      for (const b of m.blocks ?? []) this.registerBlock(b);
      for (const i of m.items ?? []) this.registerItem(i);
      for (const e of m.entities ?? []) this.registerEntity(e);
      for (const r of m.recipes ?? []) this.registerRecipe(r);
      this.mods.set(m.id, { manifest: m, tileOffset });
      return true;
    } catch (e) {
      // rollback
      this.blocks = snapshot.blocks;
      this._nextBlockId = snapshot.nextBlockId;
      this._nextTileIndex = snapshot.nextTileIndex;
      this.items = snapshot.items;
      this.entities = snapshot.entities;
      this.recipes = snapshot.recipes;
      throw e;
    }
  }

  // Hot-reload a mod: re-apply with new manifest (tile offsets preserved)
  reloadMod(m) {
    const old = this.mods.get(m.id);
    if (!old) return this.applyMod(m);
    // Roll back old tile range (best effort: mark as removed)
    old.manifest.removed = true;
    this.mods.set(m.id, { ...old, manifest: m });
    // Re-register any added blocks (skip those already there)
    for (const b of m.blocks ?? []) {
      if (![...this.blocks.values()].some((x) => x.name === b.id && x.origin === 'mod')) {
        this.registerBlock(b);
      }
    }
    return true;
  }

  // Fetch a manifest URL and reload it.
  async reloadFromUrl(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const m = await res.json();
    this.reloadMod(m);
    return m;
  }
}

// Simple semver check: "1.0.0" satisfies "1.0.0"
function satisfies(actual, min) {
  const a = actual.split('.').map(Number);
  const m = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] > m[i]) return true;
    if (a[i] < m[i]) return false;
  }
  return true;
}
