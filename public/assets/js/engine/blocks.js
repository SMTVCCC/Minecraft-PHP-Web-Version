/**
 * 方块与物品注册表、默认内容、合成配方。
 */

export const RenderType = {
  CUBE: 'cube',
  CROSS: 'cross',
  LIQUID: 'liquid',
  NONE: 'none',
};

export const Flags = {
  SOLID: 1,
  OPAQUE: 2,
  LIQUID: 4,
  CROSS: 8,
  CUTOUT: 16,
  TRANSPARENT: 32,
  REPLACEABLE: 64,
  NO_COLLIDE: 128,
  LIGHT: 256,
};

const FACE_NAMES = ['east', 'west', 'top', 'bottom', 'south', 'north'];

/**
 * 方块注册表。
 */
export class BlockRegistry {
  constructor() {
    this.blocks = [];
    this.byName = new Map();
    this.items = new Map();
    this.recipes = [];
    this.overrides = new Map(); // tileName -> 绘制函数 / 图片
    this.hooks = null;
  }

  define(def) {
    if (!def || !def.name) throw new Error('方块缺少 name');
    if (this.byName.has(def.name)) throw new Error(`方块重复定义: ${def.name}`);
    const id = this.blocks.length;
    let flags = 0;
    if (def.solid !== false) flags |= Flags.SOLID;
    if (def.opaque !== false) flags |= Flags.OPAQUE;
    if (def.liquid) flags |= Flags.LIQUID;
    if (def.cross) flags |= Flags.CROSS;
    if (def.cutout) flags |= Flags.CUTOUT;
    if (def.transparent) flags |= Flags.TRANSPARENT;
    if (def.replaceable) flags |= Flags.REPLACEABLE;
    if (def.noCollide) flags |= Flags.NO_COLLIDE;
    if (def.light > 0) flags |= Flags.LIGHT;

    const tiles = def.tiles || { all: def.name };
    const tileFor = (face) => {
      if (typeof tiles === 'string') return tiles;
      if (tiles.all) return tiles.all;
      const specific = tiles[FACE_NAMES[face]];
      if (specific) return specific;
      if (face === 2) return tiles.top || tiles.side || def.name;
      if (face === 3) return tiles.bottom || tiles.side || def.name;
      return tiles.side || tiles.all || def.name;
    };
    const faceTiles = [0, 1, 2, 3, 4, 5].map(tileFor);

    const block = {
      id,
      name: def.name,
      display: def.display || def.name,
      flags,
      renderType: def.renderType || (def.cross ? RenderType.CROSS : def.liquid ? RenderType.LIQUID : RenderType.CUBE),
      faceTiles,
      tileNames: faceTiles,
      tileIndex: [0, 1, 2, 3, 4, 5],
      hardness: def.hardness ?? 1.2,
      tool: def.tool || null,
      drops: def.drops === undefined ? def.name : def.drops,
      light: def.light || 0,
      sound: def.sound || 'stone',
      damage: def.damage || 0,
      stack: def.stack || 64,
      custom: def.custom || null,
      modId: def.modId || null,
      color: def.color || null,
    };
    this.blocks.push(block);
    this.byName.set(block.name, block);
    return block;
  }

  defineItem(def) {
    if (!def || !def.name) throw new Error('物品缺少 name');
    if (this.items.has(def.name) || this.byName.has(def.name)) throw new Error(`物品重复定义: ${def.name}`);
    const item = {
      name: def.name,
      display: def.display || def.name,
      icon: def.icon || def.name,
      stack: def.stack || 64,
      kind: def.kind || 'item',
      tool: def.tool || null,
      damage: def.damage || 1,
      food: def.food || 0,
      modId: def.modId || null,
    };
    this.items.set(item.name, item);
    return item;
  }

  defineRecipe(recipe) {
    if (!recipe || !recipe.result || !recipe.ingredients) return;
    this.recipes.push({
      id: recipe.id || `${recipe.result.name}_${this.recipes.length}`,
      result: { name: recipe.result.name, count: recipe.result.count || 1 },
      ingredients: { ...recipe.ingredients },
      modId: recipe.modId || null,
    });
  }

  get(nameOrId) {
    if (typeof nameOrId === 'number') return this.blocks[nameOrId] || this.blocks[0];
    return this.byName.get(nameOrId) || null;
  }

  item(name) {
    return this.items.get(name) || null;
  }

  /** 方块或物品都可以查询（掉落、背包使用） */
  any(name) {
    return this.byName.get(name) || this.items.get(name) || null;
  }

  idOf(name) {
    const b = this.byName.get(name);
    return b ? b.id : 0;
  }

  isSolid(id) { return (this.blocks[id]?.flags & Flags.SOLID) !== 0; }
  isOpaque(id) { return (this.blocks[id]?.flags & Flags.OPAQUE) !== 0; }
  isLiquid(id) { return (this.blocks[id]?.flags & Flags.LIQUID) !== 0; }
  isReplaceable(id) { return (this.blocks[id]?.flags & Flags.REPLACEABLE) !== 0 || id === 0; }

  /**
   * 绑定纹理图集：把 tile 名称转换为图集索引。
   */
  bindTiles(tileIndexFn) {
    for (const b of this.blocks) {
      b.tileIndex = b.tileNames.map((t) => tileIndexFn(t));
    }
  }

  /** 热重载前记录 id -> name */
  idNameMap() {
    const map = new Map();
    for (const b of this.blocks) map.set(b.id, b.name);
    return map;
  }
}

/* ---------------- 默认方块 ---------------- */
export function registerDefaultBlocks(reg) {
  reg.define({
    name: 'air', display: '空气', solid: false, opaque: false, renderType: RenderType.NONE,
    hardness: 0, drops: null, replaceable: true, tiles: { all: 'air' },
  });

  reg.define({
    name: 'grass', display: '草方块', tiles: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' },
    hardness: 0.6, tool: 'shovel', drops: 'dirt', sound: 'grass',
  });
  reg.define({ name: 'dirt', display: '泥土', tiles: { all: 'dirt' }, hardness: 0.5, tool: 'shovel', sound: 'gravel' });
  reg.define({ name: 'stone', display: '石头', tiles: { all: 'stone' }, hardness: 1.5, tool: 'pickaxe', drops: 'cobblestone' });
  reg.define({ name: 'cobblestone', display: '圆石', tiles: { all: 'cobblestone' }, hardness: 2, tool: 'pickaxe' });
  reg.define({ name: 'sand', display: '沙子', tiles: { all: 'sand' }, hardness: 0.5, tool: 'shovel', sound: 'sand' });
  reg.define({ name: 'sandstone', display: '砂岩', tiles: { top: 'sandstone_top', bottom: 'sandstone_bottom', side: 'sandstone_side' }, hardness: 0.8, tool: 'pickaxe' });
  reg.define({ name: 'gravel', display: '沙砾', tiles: { all: 'gravel' }, hardness: 0.6, tool: 'shovel', sound: 'gravel' });
  reg.define({ name: 'log', display: '橡木原木', tiles: { top: 'log_top', bottom: 'log_top', side: 'log_side' }, hardness: 2, tool: 'axe', sound: 'wood' });
  reg.define({
    name: 'leaves', display: '橡树树叶', tiles: { all: 'leaves' }, hardness: 0.2, opaque: false,
    cutout: true, transparent: true, drops: null, tool: 'axe', sound: 'grass',
  });
  reg.define({ name: 'planks', display: '橡木木板', tiles: { all: 'planks' }, hardness: 2, tool: 'axe', sound: 'wood' });
  reg.define({
    name: 'water', display: '水', tiles: { all: 'water' }, liquid: true, solid: false, opaque: false,
    transparent: true, replaceable: true, renderType: RenderType.LIQUID, hardness: 100, drops: null,
    sound: 'water',
  });
  reg.define({
    name: 'glass', display: '玻璃', tiles: { all: 'glass' }, hardness: 0.3, transparent: true,
    opaque: false, cutout: true, drops: null, sound: 'glass',
  });
  reg.define({ name: 'bedrock', display: '基岩', tiles: { all: 'bedrock' }, hardness: 9999, drops: null });
  reg.define({ name: 'snow_block', display: '雪块', tiles: { all: 'snow' }, hardness: 0.4, tool: 'shovel', sound: 'snow' });
  reg.define({
    name: 'ice', display: '冰', tiles: { all: 'ice' }, hardness: 0.6, transparent: true, opaque: false,
    cutout: true, drops: null, sound: 'glass',
  });
  reg.define({ name: 'coal_ore', display: '煤矿石', tiles: { all: 'coal_ore' }, hardness: 3, tool: 'pickaxe', drops: 'coal' });
  reg.define({ name: 'iron_ore', display: '铁矿石', tiles: { all: 'iron_ore' }, hardness: 3.5, tool: 'pickaxe', drops: 'raw_iron' });
  reg.define({ name: 'gold_ore', display: '金矿石', tiles: { all: 'gold_ore' }, hardness: 3.5, tool: 'pickaxe', drops: 'raw_gold' });
  reg.define({ name: 'diamond_ore', display: '钻石矿石', tiles: { all: 'diamond_ore' }, hardness: 4, tool: 'pickaxe', drops: 'diamond' });
  reg.define({
    name: 'crafting_table', display: '工作台', tiles: { top: 'crafting_table_top', bottom: 'planks', side: 'crafting_table_side' },
    hardness: 2.5, tool: 'axe', sound: 'wood',
  });
  reg.define({
    name: 'torch', display: '火把', tiles: { all: 'torch' }, cross: true, solid: false, opaque: false,
    cutout: true, light: 14, hardness: 0.1, drops: 'torch', sound: 'wood',
  });
  reg.define({
    name: 'cactus', display: '仙人掌', tiles: { top: 'cactus_top', bottom: 'cactus_bottom', side: 'cactus_side' },
    hardness: 0.6, cutout: true, opaque: false, damage: 1, sound: 'grass',
  });
  reg.define({
    name: 'flower', display: '蒲公英', tiles: { all: 'flower' }, cross: true, solid: false, opaque: false,
    cutout: true, hardness: 0.05, sound: 'grass',
  });
  reg.define({
    name: 'tall_grass', display: '草', tiles: { all: 'tall_grass' }, cross: true, solid: false, opaque: false,
    cutout: true, replaceable: true, drops: null, hardness: 0.05, sound: 'grass',
  });
  reg.define({ name: 'glowstone', display: '荧石', tiles: { all: 'glowstone' }, hardness: 0.9, light: 15, sound: 'glass' });
  reg.define({ name: 'brick', display: '砖块', tiles: { all: 'brick' }, hardness: 2, tool: 'pickaxe' });
  reg.define({ name: 'obsidian', display: '黑曜石', tiles: { all: 'obsidian' }, hardness: 8, tool: 'pickaxe' });
  reg.define({
    name: 'lava', display: '岩浆', tiles: { all: 'lava' }, liquid: true, solid: false, opaque: false,
    transparent: true, replaceable: true, renderType: RenderType.LIQUID, light: 15, hardness: 100,
    drops: null, damage: 4, sound: 'lava',
  });
  reg.define({ name: 'snow_layer', display: '雪', tiles: { all: 'snow' }, hardness: 0.2, tool: 'shovel', sound: 'snow' });
}

/* ---------------- 默认物品 ---------------- */
export function registerDefaultItems(reg) {
  reg.defineItem({ name: 'stick', display: '木棍', icon: 'item_stick' });
  reg.defineItem({ name: 'coal', display: '煤炭', icon: 'item_coal' });
  reg.defineItem({ name: 'raw_iron', display: '粗铁', icon: 'item_iron' });
  reg.defineItem({ name: 'raw_gold', display: '粗金', icon: 'item_gold' });
  reg.defineItem({ name: 'diamond', display: '钻石', icon: 'item_diamond' });
  reg.defineItem({ name: 'apple', display: '苹果', icon: 'item_apple', kind: 'food', food: 6 });
  reg.defineItem({
    name: 'wooden_pickaxe', display: '木镐', icon: 'tool_wood_pick', stack: 1, kind: 'tool',
    tool: { kind: 'pickaxe', speed: 2.6 }, damage: 3,
  });
  reg.defineItem({
    name: 'stone_pickaxe', display: '石镐', icon: 'tool_stone_pick', stack: 1, kind: 'tool',
    tool: { kind: 'pickaxe', speed: 4.6 }, damage: 4,
  });
  reg.defineItem({
    name: 'wooden_sword', display: '木剑', icon: 'tool_wood_sword', stack: 1, kind: 'tool',
    tool: { kind: 'sword', speed: 1.2 }, damage: 5,
  });
  reg.defineItem({
    name: 'stone_sword', display: '石剑', icon: 'tool_stone_sword', stack: 1, kind: 'tool',
    tool: { kind: 'sword', speed: 1.2 }, damage: 6,
  });
}

/* ---------------- 默认配方 ---------------- */
export function registerDefaultRecipes(reg) {
  reg.defineRecipe({ id: 'planks', result: { name: 'planks', count: 4 }, ingredients: { log: 1 } });
  reg.defineRecipe({ id: 'stick', result: { name: 'stick', count: 4 }, ingredients: { planks: 2 } });
  reg.defineRecipe({ id: 'crafting_table', result: { name: 'crafting_table', count: 1 }, ingredients: { planks: 4 } });
  reg.defineRecipe({ id: 'torch', result: { name: 'torch', count: 4 }, ingredients: { coal: 1, stick: 1 } });
  reg.defineRecipe({ id: 'wooden_pickaxe', result: { name: 'wooden_pickaxe', count: 1 }, ingredients: { planks: 3, stick: 2 } });
  reg.defineRecipe({ id: 'wooden_sword', result: { name: 'wooden_sword', count: 1 }, ingredients: { planks: 2, stick: 1 } });
  reg.defineRecipe({ id: 'stone_pickaxe', result: { name: 'stone_pickaxe', count: 1 }, ingredients: { cobblestone: 3, stick: 2 } });
  reg.defineRecipe({ id: 'stone_sword', result: { name: 'stone_sword', count: 1 }, ingredients: { cobblestone: 2, stick: 1 } });
  reg.defineRecipe({ id: 'glass', result: { name: 'glass', count: 2 }, ingredients: { sand: 4, coal: 1 } });
  reg.defineRecipe({ id: 'brick', result: { name: 'brick', count: 2 }, ingredients: { cobblestone: 4, coal: 1 } });
  reg.defineRecipe({ id: 'apple', result: { name: 'apple', count: 1 }, ingredients: { leaves: 3, tall_grass: 1 } });
  reg.defineRecipe({ id: 'snow_block', result: { name: 'snow_block', count: 1 }, ingredients: { snow_layer: 2 } });
}

export function createRegistry() {
  const reg = new BlockRegistry();
  registerDefaultBlocks(reg);
  registerDefaultItems(reg);
  registerDefaultRecipes(reg);
  return reg;
}

/**
 * 计算破坏耗时（秒）。
 */
export function breakTime(reg, block, heldItem) {
  if (!block || block.hardness >= 9999) return Infinity;
  const item = heldItem ? reg.item(heldItem) : null;
  let speed = 1;
  if (item && item.tool) {
    if (block.tool && item.tool.kind === block.tool) speed = item.tool.speed;
    else speed = 1.15;
  } else if (block.tool) {
    speed = 0.55;
  }
  return Math.max(0.05, (block.hardness * 1.15) / speed);
}

export function itemDamage(reg, itemName) {
  const item = itemName ? reg.item(itemName) : null;
  return item ? item.damage || 1 : 1;
}
