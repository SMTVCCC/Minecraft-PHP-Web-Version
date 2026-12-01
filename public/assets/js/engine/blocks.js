export const FLAGS = {
  SOLID: 1,
  OPAQUE: 2,
  LIQUID: 4,
  CROSS: 8,
  CUTOUT: 16,
  GLASS: 32,
  REPLACEABLE: 64,
};

export const FACE_NAMES = ['east', 'west', 'top', 'bottom', 'south', 'north'];

function resolveTiles(tiles) {
  if (typeof tiles === 'string') tiles = { all: tiles };
  const all = tiles.all || 'stone';
  return FACE_NAMES.map((face) => tiles[face] || (face === 'top' ? tiles.top : face === 'bottom' ? tiles.bottom : tiles.side) || all);
}

export class BlockRegistry {
  constructor() {
    this.blocks = [];
    this.byName = new Map();
    this.items = new Map();
    this.recipes = [];
  }

  registerBlock(def) {
    const name = String(def.name || '').trim();
    if (!name || this.byName.has(name)) return name;
    const flags = def.flags || 0;
    const block = {
      id: this.blocks.length,
      name,
      display: def.display || name,
      tiles: resolveTiles(def.tiles || { all: name }),
      hardness: def.hardness ?? 1,
      tool: def.tool || null,
      drops: def.drops === undefined ? name : def.drops,
      flags,
      solid: !!(flags & FLAGS.SOLID),
      opaque: !!(flags & FLAGS.OPAQUE),
      cutout: !!(flags & FLAGS.CUTOUT),
      transparent: !!(flags & FLAGS.GLASS),
      liquid: !!(flags & FLAGS.LIQUID),
      cross: !!(flags & FLAGS.CROSS),
      replaceable: !!(flags & FLAGS.REPLACEABLE),
      light: def.light || 0,
      sound: def.sound || 'stone',
      damage: def.damage || 0,
      def,
    };
    this.blocks.push(block);
    this.byName.set(name, block);
    if (name !== 'air' && !block.liquid && (block.drops !== false)) {
      this.registerItem({ name, display: block.display, icon: name, isBlock: true, stack: 64 });
    }
    return name;
  }

  registerItem(def) {
    const name = String(def.name || '').trim();
    if (!name) return name;
    if (this.items.has(name)) return name;
    this.items.set(name, {
      name,
      display: def.display || name,
      icon: def.icon || name,
      stack: def.stack || 64,
      kind: def.kind || 'item',
      tool: def.tool || null,
      food: def.food || 0,
      isBlock: !!def.isBlock,
    });
    return name;
  }

  registerRecipe(def) {
    if (!def || !def.result || !def.ingredients) return;
    const id = def.id || `${def.result.name}_${this.recipes.length}`;
    if (this.recipes.some((r) => r.id === id)) return;
    this.recipes.push({
      id,
      result: { name: def.result.name, count: def.result.count || 1 },
      ingredients: { ...def.ingredients },
    });
  }

  get(nameOrId) {
    if (typeof nameOrId === 'number') return this.blocks[nameOrId] || null;
    return this.byName.get(String(nameOrId)) || null;
  }

  byId(id) {
    return this.blocks[id] || null;
  }

  item(name) {
    return this.items.get(String(name)) || null;
  }

  any(name) {
    return this.byName.get(String(name)) || this.items.get(String(name)) || null;
  }

  idOf(name) {
    const b = this.byName.get(String(name));
    return b ? b.id : -1;
  }

  nameOf(id) {
    const b = this.blocks[id];
    return b ? b.name : 'air';
  }

  isSolid(idOrName) {
    const b = this.get(idOrName);
    return !!(b && b.solid);
  }
}

export function breakTime(registry, block, itemName) {
  if (!block) return 0;
  const hardness = Number(block.hardness);
  if (!Number.isFinite(hardness) || hardness >= 9999) return Infinity;
  const item = registry.item(itemName);
  let time = Math.max(0.05, hardness);
  if (item && item.tool) {
    if (block.tool === item.tool.kind) {
      time /= item.tool.speed || 1;
    } else if (block.tool) {
      time *= 1.8;
    }
  } else if (block.tool) {
    time *= 2.2;
  }
  return Math.max(0.05, Math.min(30, time));
}

export function itemDamage(registry, itemName) {
  const item = registry.item(itemName);
  return item && item.tool && item.tool.damage ? item.tool.damage : 1;
}

export function createRegistry() {
  const reg = new BlockRegistry();
  const B = FLAGS;

  reg.registerBlock({ name: 'air', display: '空气', tiles: { all: 'stone' }, hardness: 0, flags: B.REPLACEABLE, drops: false });
  reg.registerBlock({ name: 'grass', display: '草方块', tiles: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' }, hardness: 0.6, tool: 'shovel', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'dirt', display: '泥土', tiles: { all: 'dirt' }, hardness: 0.5, tool: 'shovel', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'stone', display: '石头', tiles: { all: 'stone' }, hardness: 1.5, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE, drops: 'cobblestone' });
  reg.registerBlock({ name: 'cobblestone', display: '圆石', tiles: { all: 'cobblestone' }, hardness: 2, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'sand', display: '沙子', tiles: { all: 'sand' }, hardness: 0.5, tool: 'shovel', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'sandstone', display: '砂岩', tiles: { all: 'sandstone' }, hardness: 0.8, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'gravel', display: '砂砾', tiles: { all: 'gravel' }, hardness: 0.6, tool: 'shovel', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'log', display: '原木', tiles: { top: 'log_top', bottom: 'log_top', side: 'log_side' }, hardness: 1.8, tool: 'axe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'leaves', display: '橡树叶', tiles: { all: 'leaves' }, hardness: 0.25, flags: B.SOLID | B.CUTOUT });
  reg.registerBlock({ name: 'planks', display: '木板', tiles: { all: 'planks' }, hardness: 1.5, tool: 'axe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'water', display: '水', tiles: { all: 'water' }, hardness: 9999, flags: B.LIQUID | B.GLASS | B.REPLACEABLE, drops: false });
  reg.registerBlock({ name: 'glass', display: '玻璃', tiles: { all: 'glass' }, hardness: 0.4, flags: B.SOLID | B.GLASS, drops: false });
  reg.registerBlock({ name: 'bedrock', display: '基岩', tiles: { all: 'bedrock' }, hardness: 9999, flags: B.SOLID | B.OPAQUE, drops: false });
  reg.registerBlock({ name: 'snow_block', display: '雪块', tiles: { all: 'snow' }, hardness: 0.4, tool: 'shovel', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'ice', display: '冰', tiles: { all: 'ice' }, hardness: 0.5, tool: 'pickaxe', flags: B.SOLID | B.GLASS, drops: false });
  reg.registerBlock({ name: 'coal_ore', display: '煤矿石', tiles: { all: 'coal_ore' }, hardness: 2.2, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE, drops: 'coal' });
  reg.registerBlock({ name: 'iron_ore', display: '铁矿石', tiles: { all: 'iron_ore' }, hardness: 2.6, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE, drops: 'raw_iron' });
  reg.registerBlock({ name: 'gold_ore', display: '金矿石', tiles: { all: 'gold_ore' }, hardness: 2.8, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE, drops: 'raw_gold' });
  reg.registerBlock({ name: 'diamond_ore', display: '钻石矿石', tiles: { all: 'diamond_ore' }, hardness: 3.2, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE, drops: 'diamond' });
  reg.registerBlock({ name: 'crafting_table', display: '工作台', tiles: { top: 'crafting_top', bottom: 'planks', side: 'crafting_side' }, hardness: 2, tool: 'axe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'torch', display: '火把', tiles: { all: 'torch' }, hardness: 0.1, flags: B.CROSS, light: 14 });
  reg.registerBlock({ name: 'cactus', display: '仙人掌', tiles: { top: 'cactus_top', bottom: 'cactus_top', side: 'cactus_side' }, hardness: 0.6, flags: B.SOLID | B.OPAQUE, damage: 1 });
  reg.registerBlock({ name: 'flower', display: '花', tiles: { all: 'flower' }, hardness: 0.05, flags: B.CROSS | B.REPLACEABLE });
  reg.registerBlock({ name: 'tall_grass', display: '高草', tiles: { all: 'tall_grass' }, hardness: 0.05, flags: B.CROSS | B.REPLACEABLE, drops: false });
  reg.registerBlock({ name: 'glowstone', display: '荧石', tiles: { all: 'glowstone' }, hardness: 0.5, flags: B.SOLID | B.OPAQUE, light: 15 });
  reg.registerBlock({ name: 'brick', display: '砖块', tiles: { all: 'brick' }, hardness: 2, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'obsidian', display: '黑曜石', tiles: { all: 'obsidian' }, hardness: 12, tool: 'pickaxe', flags: B.SOLID | B.OPAQUE });
  reg.registerBlock({ name: 'lava', display: '岩浆', tiles: { all: 'lava' }, hardness: 9999, flags: B.LIQUID | B.GLASS, drops: false, damage: 4 });

  reg.registerItem({ name: 'stick', display: '木棍', icon: 'item_stick' });
  reg.registerItem({ name: 'coal', display: '煤炭', icon: 'item_coal' });
  reg.registerItem({ name: 'raw_iron', display: '粗铁', icon: 'item_raw_iron' });
  reg.registerItem({ name: 'raw_gold', display: '粗金', icon: 'item_raw_gold' });
  reg.registerItem({ name: 'diamond', display: '钻石', icon: 'item_diamond' });
  reg.registerItem({ name: 'apple', display: '苹果', icon: 'item_apple', kind: 'food', food: 6 });
  reg.registerItem({ name: 'wood_pickaxe', display: '木镐', icon: 'tool_wood_pick', stack: 1, kind: 'tool', tool: { kind: 'pickaxe', speed: 2, damage: 2 } });
  reg.registerItem({ name: 'stone_pickaxe', display: '石镐', icon: 'tool_stone_pick', stack: 1, kind: 'tool', tool: { kind: 'pickaxe', speed: 4, damage: 3 } });
  reg.registerItem({ name: 'wood_sword', display: '木剑', icon: 'tool_wood_sword', stack: 1, kind: 'tool', tool: { kind: 'sword', speed: 1, damage: 3 } });
  reg.registerItem({ name: 'stone_sword', display: '石剑', icon: 'tool_stone_sword', stack: 1, kind: 'tool', tool: { kind: 'sword', speed: 1, damage: 5 } });

  reg.registerRecipe({ id: 'planks', result: { name: 'planks', count: 4 }, ingredients: { log: 1 } });
  reg.registerRecipe({ id: 'stick', result: { name: 'stick', count: 4 }, ingredients: { planks: 2 } });
  reg.registerRecipe({ id: 'crafting_table', result: { name: 'crafting_table', count: 1 }, ingredients: { planks: 4 } });
  reg.registerRecipe({ id: 'torch', result: { name: 'torch', count: 4 }, ingredients: { stick: 1, coal: 1 } });
  reg.registerRecipe({ id: 'wood_pickaxe', result: { name: 'wood_pickaxe', count: 1 }, ingredients: { planks: 3, stick: 2 } });
  reg.registerRecipe({ id: 'stone_pickaxe', result: { name: 'stone_pickaxe', count: 1 }, ingredients: { cobblestone: 3, stick: 2 } });
  reg.registerRecipe({ id: 'wood_sword', result: { name: 'wood_sword', count: 1 }, ingredients: { planks: 2, stick: 1 } });
  reg.registerRecipe({ id: 'stone_sword', result: { name: 'stone_sword', count: 1 }, ingredients: { cobblestone: 2, stick: 1 } });

  return reg;
}
