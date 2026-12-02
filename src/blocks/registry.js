// Block registry for VoxelCraft.
// Block id → texture tile name, properties.
// texture names reference tiles in public/assets/textures/tile-map.json.
//
// Each entry:
//   id, name, tex (single tile for all faces), texSide/texTop/texBottom (overrides),
//   solid (collision), blocks (render solid), trans (transparency), light (emission 0-1),
//   hard (seconds to break), tool (preferred tool), sound (sound id)
export const BLOCKS = [
  { id: 0,   name: 'air',            tex: 'air',           solid: false, blocks: false, trans: false, light: 0, hard: 0, tool: null },
  { id: 1,   name: 'stone',          tex: 'stone',         solid: true,  blocks: true,  trans: false, light: 0, hard: 1.5, tool: 'pickaxe', sound: 'stone' },
  { id: 2,   name: 'grass',          tex: 'grass_side',    texTop: 'grass_top', texBottom: 'dirt',
                                        solid: true, blocks: true,  trans: false, light: 0, hard: 0.6, tool: 'shovel', sound: 'grass' },
  { id: 3,   name: 'dirt',           tex: 'dirt',          solid: true,  blocks: true,  trans: false, light: 0, hard: 0.5, tool: 'shovel', sound: 'dirt' },
  { id: 4,   name: 'cobblestone',    tex: 'cobblestone',   solid: true,  blocks: true,  trans: false, light: 0, hard: 2.0, tool: 'pickaxe', sound: 'stone' },
  { id: 5,   name: 'planks',         tex: 'planks',        solid: true,  blocks: true,  trans: false, light: 0, hard: 0.8, tool: 'axe',     sound: 'wood' },
  { id: 6,   name: 'log',            tex: 'wood',          texTop: 'wood_top',
                                        solid: true,  blocks: true,  trans: false, light: 0, hard: 0.9, tool: 'axe',     sound: 'wood' },
  { id: 7,   name: 'leaves',         tex: 'leaves',        solid: false, blocks: true,  trans: true,  light: 0, hard: 0.2, tool: null,      sound: 'grass' },
  { id: 8,   name: 'sand',           tex: 'sand',          solid: true,  blocks: true,  trans: false, light: 0, hard: 0.5, tool: 'shovel',  sound: 'gravel' },
  { id: 9,   name: 'glass',          tex: 'glass',         solid: false, blocks: false, trans: true,  light: 0, hard: 0.2, tool: null,      sound: 'glass' },
  { id: 10,  name: 'brick',          tex: 'brick',         solid: true,  blocks: true,  trans: false, light: 0, hard: 2.0, tool: 'pickaxe', sound: 'stone' },
  { id: 11,  name: 'snow',           tex: 'snow',          solid: true,  blocks: true,  trans: false, light: 0, hard: 0.3, tool: 'shovel',  sound: 'snow' },
  { id: 12,  name: 'bedrock',        tex: 'bedrock',       solid: true,  blocks: true,  trans: false, light: 0, hard: Infinity, tool: null, sound: 'stone' },
  { id: 13,  name: 'torch',          tex: 'glass',         solid: false, blocks: false, trans: false, light: 1, hard: 0.1, tool: null, sound: 'click' },
  { id: 14,  name: 'iron_ore',       tex: 'cobblestone',   solid: true,  blocks: true,  trans: false, light: 0, hard: 3.0, tool: 'pickaxe', sound: 'stone' },
  { id: 15,  name: 'gold_ore',       tex: 'cobblestone',   solid: true,  blocks: true,  trans: false, light: 0, hard: 3.0, tool: 'pickaxe', sound: 'stone' },
];

const BY_ID = new Map(BLOCKS.map(b => [b.id, b]));
const BY_NAME = new Map(BLOCKS.map(b => [b.name, b]));

export function blockById(id) { return BY_ID.get(id) ?? BLOCKS[0]; }
export function blockByName(name) { return BY_NAME.get(name) ?? BLOCKS[0]; }

export const AIR = 0;
export const DEFAULTS = {
  world: { width: 512, height: 256, depth: 512 },
  chunk: 16,
  renderDistance: 9,
};
