export const TILE = 16;
export const COLS = 16;

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const px = (ctx, color, x, y, w = 1, h = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};
const fill = (ctx, color) => px(ctx, color, 0, 0, TILE, TILE);

function noiseFill(ctx, rng, colors, count = 110) {
  for (let i = 0; i < count; i++) {
    px(ctx, colors[Math.floor(rng() * colors.length)], Math.floor(rng() * TILE), Math.floor(rng() * TILE));
  }
}

function orePainter(base, blob) {
  return (ctx, rng) => {
    fill(ctx, base);
    noiseFill(ctx, rng, ['#6b6b6b', '#8a8a8a', '#555555'], 90);
    for (let i = 0; i < 5; i++) {
      const x = 2 + Math.floor(rng() * 11);
      const y = 2 + Math.floor(rng() * 11);
      px(ctx, blob, x, y, 2, 2);
      px(ctx, '#ffffff88', x, y);
    }
  };
}

function toolPainter(head, headDark) {
  return (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 10; i++) px(ctx, '#7a5230', 4 + i, 11 - i);
    px(ctx, '#5d3e22', 4, 11);
    for (let i = 0; i < 6; i++) {
      px(ctx, head, 3 + i, 4);
      px(ctx, i < 3 ? head : headDark, 3 + i, 5);
    }
    px(ctx, headDark, 8, 6, 2, 2);
  };
}

const PAINTERS = {
  grass_top: (ctx, rng) => {
    fill(ctx, '#6fae3f');
    noiseFill(ctx, rng, ['#7fbe4a', '#5f9c34', '#8acb57', '#568c2e'], 150);
  },
  grass_side: (ctx, rng) => {
    fill(ctx, '#7a5636');
    noiseFill(ctx, rng, ['#865f3b', '#6b4a2d', '#936a42'], 90);
    for (let x = 0; x < TILE; x++) {
      const depth = 3 + Math.floor(rng() * 3);
      for (let y = 0; y < depth; y++) {
        px(ctx, y === depth - 1 ? '#4f8a2b' : (rng() > 0.5 ? '#6fae3f' : '#5f9c34'), x, y);
      }
    }
  },
  dirt: (ctx, rng) => {
    fill(ctx, '#7a5636');
    noiseFill(ctx, rng, ['#865f3b', '#6b4a2d', '#936a42', '#5e4027'], 140);
  },
  stone: (ctx, rng) => {
    fill(ctx, '#808080');
    noiseFill(ctx, rng, ['#8a8a8a', '#757575', '#696969', '#929292'], 150);
  },
  cobblestone: (ctx, rng) => {
    fill(ctx, '#6b6b6b');
    for (let y = 0; y < TILE; y += 4) {
      for (let x = 0; x < TILE; x += 4) {
        const shade = ['#7d7d7d', '#626262', '#8a8a8a', '#575757'][Math.floor(rng() * 4)];
        px(ctx, shade, x + 1, y + 1, 3, 3);
      }
    }
    noiseFill(ctx, rng, ['#4f4f4f', '#8f8f8f'], 45);
  },
  sand: (ctx, rng) => {
    fill(ctx, '#dbc98a');
    noiseFill(ctx, rng, ['#e6d69a', '#cbb87a', '#f0e2ac'], 150);
  },
  sandstone: (ctx, rng) => {
    fill(ctx, '#d5c084');
    for (let y = 3; y < TILE; y += 6) px(ctx, '#bda86e', 0, y, TILE, 1);
    noiseFill(ctx, rng, ['#e2d097', '#c7b276'], 55);
  },
  gravel: (ctx, rng) => {
    fill(ctx, '#7d7770');
    noiseFill(ctx, rng, ['#918a82', '#665f59', '#a49b92', '#57504b'], 160);
  },
  log_side: (ctx, rng) => {
    fill(ctx, '#6b4a2a');
    for (let x = 0; x < TILE; x += 3) {
      px(ctx, '#5a3d21', x, 0, 1, TILE);
      px(ctx, '#7d5934', x + 1, 0, 1, TILE);
    }
    noiseFill(ctx, rng, ['#4c331b', '#835f38'], 40);
  },
  log_top: (ctx, rng) => {
    fill(ctx, '#8a6238');
    for (let r = 6; r >= 1; r -= 3) {
      ctx.strokeStyle = '#5f4224';
      ctx.beginPath();
      ctx.arc(8, 8, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    noiseFill(ctx, rng, ['#7a5530', '#96703f'], 35);
  },
  leaves: (ctx, rng) => {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const v = rng();
        if (v < 0.12) continue;
        px(ctx, v < 0.45 ? '#3f7a24' : v < 0.75 ? '#4d8f2c' : '#356a1e', x, y);
      }
    }
    noiseFill(ctx, rng, ['#5da337', '#2c5a19'], 30);
  },
  planks: (ctx, rng) => {
    fill(ctx, '#a5793f');
    for (let y = 0; y < TILE; y += 4) {
      px(ctx, '#8a6231', 0, y, TILE, 1);
      px(ctx, '#b9894a', 0, y + 1, TILE, 1);
    }
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(rng() * TILE);
      const y = Math.floor(rng() * TILE);
      px(ctx, '#7c582b', x, y, 1, 2);
    }
  },
  water: (ctx, rng) => {
    fill(ctx, '#2f6fd0cc');
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(rng() * TILE);
      const y = Math.floor(rng() * TILE);
      px(ctx, rng() > 0.5 ? '#4f8fe8aa' : '#2458a8aa', x, y, 3, 1);
    }
  },
  glass: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    fill(ctx, '#bfeaff22');
    px(ctx, '#e8fbffcc', 0, 0, TILE, 1);
    px(ctx, '#e8fbffcc', 0, TILE - 1, TILE, 1);
    px(ctx, '#e8fbffcc', 0, 0, 1, TILE);
    px(ctx, '#e8fbffcc', TILE - 1, 0, 1, TILE);
    px(ctx, '#ffffffaa', 3, 4, 2, 2);
  },
  bedrock: (ctx, rng) => {
    fill(ctx, '#3a3a3a');
    noiseFill(ctx, rng, ['#4d4d4d', '#2a2a2a', '#5c5c5c'], 140);
  },
  snow: (ctx, rng) => {
    fill(ctx, '#f2f7fb');
    noiseFill(ctx, rng, ['#ffffff', '#e0e9f2', '#d3dfea'], 100);
  },
  ice: (ctx, rng) => {
    fill(ctx, '#8fd4ffdd');
    noiseFill(ctx, rng, ['#b6e6ff', '#79c4f2'], 70);
    px(ctx, '#ffffff88', 2, 2, 5, 1);
  },
  coal_ore: orePainter('#808080', '#242424'),
  iron_ore: orePainter('#808080', '#c98a63'),
  gold_ore: orePainter('#808080', '#f2cc45'),
  diamond_ore: orePainter('#808080', '#5ff0e0'),
  crafting_top: (ctx, rng) => {
    fill(ctx, '#a5793f');
    px(ctx, '#6b4a24', 0, 0, TILE, 1);
    px(ctx, '#6b4a24', 0, 0, 1, TILE);
    for (let i = 2; i < TILE; i += 5) px(ctx, '#6b4a24', i, 2, 1, 12);
    for (let i = 2; i < TILE; i += 5) px(ctx, '#6b4a24', 2, i, 12, 1);
    noiseFill(ctx, rng, ['#b9894a', '#8a6231'], 25);
  },
  crafting_side: (ctx, rng) => {
    fill(ctx, '#9a6f38');
    px(ctx, '#6b4a24', 0, 0, TILE, 2);
    px(ctx, '#c79a57', 1, 3, 6, 5);
    px(ctx, '#c79a57', 9, 3, 6, 5);
    noiseFill(ctx, rng, ['#8a6231', '#b9894a'], 30);
  },
  torch: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#7a5230', 7, 7, 2, 8);
    px(ctx, '#ffd257', 6, 3, 4, 4);
    px(ctx, '#fff0a8', 7, 2, 2, 3);
  },
  cactus_top: (ctx, rng) => {
    fill(ctx, '#3f8a2e');
    noiseFill(ctx, rng, ['#4f9c38', '#357425'], 55);
    ctx.strokeStyle = '#2a5c1c';
    ctx.strokeRect(1.5, 1.5, 13, 13);
  },
  cactus_side: (ctx, rng) => {
    fill(ctx, '#3f8a2e');
    px(ctx, '#2a5c1c', 0, 0, 1, TILE);
    px(ctx, '#2a5c1c', 15, 0, 1, TILE);
    for (let y = 2; y < TILE; y += 4) {
      px(ctx, '#d9e8a0', 4, y);
      px(ctx, '#d9e8a0', 11, y + 2);
    }
    noiseFill(ctx, rng, ['#4f9c38', '#357425'], 30);
  },
  flower: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#3f8a2e', 7, 8, 2, 7);
    px(ctx, '#e14b4b', 5, 4, 6, 4);
    px(ctx, '#ffd257', 7, 5, 2, 2);
    px(ctx, '#3f8a2e', 4, 10, 3, 1);
  },
  tall_grass: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    const blades = [[3, 6], [5, 3], [7, 5], [9, 2], [11, 6], [13, 4]];
    for (const [x, y] of blades) {
      for (let i = 0; i < TILE - y; i++) px(ctx, i < 4 ? '#4d8f2c' : '#3f7a24', x + Math.floor(i / 5), y + i);
    }
  },
  glowstone: (ctx, rng) => {
    fill(ctx, '#c9a23a');
    noiseFill(ctx, rng, ['#ffe680', '#a87f28', '#fff3b0', '#8f6a1e'], 130);
  },
  brick: (ctx, rng) => {
    fill(ctx, '#a34b3c');
    for (let y = 0; y < TILE; y += 4) {
      px(ctx, '#d8c2a8', 0, y, TILE, 1);
      const off = (y / 4) % 2 ? 4 : 0;
      for (let x = off; x < TILE; x += 8) px(ctx, '#d8c2a8', x, y, 1, 4);
    }
    noiseFill(ctx, rng, ['#b35646', '#8f4033'], 40);
  },
  obsidian: (ctx, rng) => {
    fill(ctx, '#221b33');
    noiseFill(ctx, rng, ['#2e2444', '#171126', '#3b2d58', '#4a3a6e'], 80);
  },
  lava: (ctx, rng) => {
    fill(ctx, '#e8621b');
    noiseFill(ctx, rng, ['#ff9c2e', '#c43f10', '#ffd257', '#a82f0a'], 130);
  },
  lucky_block_side: (ctx, rng) => {
    fill(ctx, '#d8a92c');
    noiseFill(ctx, rng, ['#f2c84b', '#b88a1c'], 45);
    px(ctx, '#8c6610', 0, 0, TILE, 1);
    px(ctx, '#8c6610', 0, TILE - 1, TILE, 1);
    px(ctx, '#8c6610', 0, 0, 1, TILE);
    px(ctx, '#8c6610', TILE - 1, 0, 1, TILE);
    px(ctx, '#5b3f08', 6, 4, 5, 2);
    px(ctx, '#5b3f08', 9, 5, 2, 3);
    px(ctx, '#5b3f08', 7, 8, 2, 2);
    px(ctx, '#5b3f08', 7, 12, 2, 2);
  },
  lucky_block_top: (ctx, rng) => {
    fill(ctx, '#f2c84b');
    noiseFill(ctx, rng, ['#ffe27a', '#d8a92c'], 30);
    px(ctx, '#8c6610', 0, 0, TILE, 1);
    px(ctx, '#8c6610', 0, TILE - 1, TILE, 1);
    px(ctx, '#8c6610', 0, 0, 1, TILE);
    px(ctx, '#8c6610', TILE - 1, 0, 1, TILE);
  },
  item_stick: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 10; i++) px(ctx, '#8a6231', 4 + i, 11 - i, 2, 2);
  },
  item_coal: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#1d1d1d', 4, 6, 8, 6);
    px(ctx, '#3a3a3a', 5, 5, 4, 2);
    px(ctx, '#111111', 8, 9, 3, 2);
  },
  item_raw_iron: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#c98a63', 4, 6, 8, 6);
    px(ctx, '#e0a77f', 5, 5, 4, 2);
  },
  item_raw_gold: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#f2cc45', 4, 6, 8, 6);
    px(ctx, '#ffe680', 5, 5, 4, 2);
  },
  item_diamond: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#5ff0e0', 5, 4, 6, 2);
    px(ctx, '#38c9bb', 4, 6, 8, 4);
    px(ctx, '#9ffcf2', 6, 5, 2, 2);
    px(ctx, '#2a9f94', 6, 10, 4, 2);
  },
  item_apple: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    px(ctx, '#d33b3b', 4, 6, 8, 6);
    px(ctx, '#ef5a5a', 5, 5, 5, 3);
    px(ctx, '#4a8a2e', 8, 2, 1, 4);
    px(ctx, '#6fae3f', 9, 3, 3, 2);
  },
  tool_wood_pick: toolPainter('#a5793f', '#7c582b'),
  tool_stone_pick: toolPainter('#8a8a8a', '#606060'),
  tool_wood_sword: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 9; i++) px(ctx, '#b9894a', 3 + i, 11 - i, 2, 2);
    px(ctx, '#7a5230', 2, 12, 3, 2);
    px(ctx, '#e0c08a', 10, 4, 2, 2);
  },
  tool_stone_sword: (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 9; i++) px(ctx, '#a8a8a8', 3 + i, 11 - i, 2, 2);
    px(ctx, '#7a5230', 2, 12, 3, 2);
    px(ctx, '#e8e8e8', 10, 4, 2, 2);
  },
};

export class TextureAtlas {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = TILE * COLS;
    this.canvas.height = TILE * COLS;
    this.ctx = this.canvas.getContext('2d');
    this.names = [];
    this.index = new Map();
    this.overrides = new Map();
    this.tileCache = new Map();
  }

  setOverride(name, painter) {
    this.overrides.set(name, painter);
  }

  clearOverrides() {
    this.overrides.clear();
    this.tileCache.clear();
  }

  build(registry) {
    const names = new Set();
    for (const block of registry.blocks) for (const tile of block.tiles) names.add(tile);
    for (const item of registry.items.values()) names.add(item.icon);
    for (const name of this.overrides.keys()) names.add(name);
    this.names = [...names].sort();
    this.index.clear();
    this.tileCache.clear();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    this.names.forEach((name, i) => {
      this.index.set(name, i);
      const tx = (i % COLS) * TILE;
      const ty = Math.floor(i / COLS) * TILE;
      ctx.save();
      ctx.beginPath();
      ctx.rect(tx, ty, TILE, TILE);
      ctx.clip();
      ctx.translate(tx, ty);
      const rng = mulberry32(hashString(name));
      const override = this.overrides.get(name);
      const painter = PAINTERS[name];
      if (override) {
        try {
          if (typeof override === 'function') override(ctx, rng, TILE);
          else if (override instanceof HTMLCanvasElement) ctx.drawImage(override, 0, 0, TILE, TILE);
          else if (override instanceof HTMLImageElement) ctx.drawImage(override, 0, 0, TILE, TILE);
          else if (typeof override === 'string') {
            ctx.fillStyle = '#ff00ff';
            ctx.fillRect(0, 0, TILE, TILE);
          }
        } catch {
          fill(ctx, '#ff00ff');
        }
      } else if (painter) {
        painter(ctx, rng);
      } else {
        fill(ctx, '#ff00ff');
        px(ctx, '#000000', 0, 0, 8, 8);
        px(ctx, '#000000', 8, 8, 8, 8);
      }
      ctx.restore();
    });
  }

  has(name) {
    return this.index.has(name);
  }

  getUV(name) {
    let i = this.index.get(name);
    if (i === undefined) i = 0;
    const tx = i % COLS;
    const ty = Math.floor(i / COLS);
    const pad = 0.05 / (TILE * COLS);
    return [
      (tx * TILE) / (TILE * COLS) + pad,
      (ty * TILE) / (TILE * COLS) + pad,
      ((tx + 1) * TILE) / (TILE * COLS) - pad,
      ((ty + 1) * TILE) / (TILE * COLS) - pad,
    ];
  }

  getTileCanvas(name) {
    if (this.tileCache.has(name)) return this.tileCache.get(name);
    const i = this.index.get(name);
    if (i === undefined) return null;
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, (i % COLS) * TILE, Math.floor(i / COLS) * TILE, TILE, TILE, 0, 0, TILE, TILE);
    this.tileCache.set(name, canvas);
    return canvas;
  }
}
