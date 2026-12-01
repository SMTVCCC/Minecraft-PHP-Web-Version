/**
 * 程序化纹理图集：16x16 像素风贴图，无外部图片依赖。
 * 资源包可通过 overrideTexture 覆盖任意贴图。
 */
import { canvas2d, mulberry32, hashString, clamp } from '../core/util.js';

const TILE = 16;
const COLS = 16;
const ROWS = 16;
const SIZE = TILE * COLS;

function P(ctx, color, x, y, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function noise(ctx, rng, colors, x = 0, y = 0, w = TILE, h = TILE) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      P(ctx, colors[Math.floor(rng() * colors.length)], px, py);
    }
  }
}

function speckle(ctx, rng, color, count, x = 0, y = 0, w = TILE, h = TILE) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.fillRect(x + Math.floor(rng() * w), y + Math.floor(rng() * h), 1, 1);
  }
}

function blob(ctx, color, cx, cy, r, rng, jitter = 1) {
  ctx.fillStyle = color;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r + 0.5) continue;
      if (rng() < 0.12) continue;
      const jx = jitter ? Math.round((rng() - 0.5) * jitter) : 0;
      const jy = jitter ? Math.round((rng() - 0.5) * jitter) : 0;
      ctx.fillRect(cx + x + jx, cy + y + jy, 1, 1);
    }
  }
}

/* ---------------- 贴图绘制函数 ---------------- */
const painters = {
  air(ctx) { ctx.clearRect(0, 0, TILE, TILE); },

  grass_top(ctx, rng) {
    noise(ctx, rng, ['#7cb342', '#6fa832', '#8bc34a', '#79ae3a', '#5f9229']);
    speckle(ctx, rng, '#557f22', 26);
    speckle(ctx, rng, '#9ccc5a', 18);
  },

  grass_side(ctx, rng) {
    noise(ctx, rng, ['#8a5a3b', '#79502f', '#6b4529', '#8f6140']);
    speckle(ctx, rng, '#5c3c22', 20);
    speckle(ctx, rng, '#a06c47', 10);
    // 顶部草皮锯齿
    for (let x = 0; x < TILE; x++) {
      const depth = 3 + Math.floor(rng() * 3) + (rng() < 0.18 ? 2 : 0);
      for (let y = 0; y < depth; y++) {
        P(ctx, y < 2 ? ['#7cb342', '#6fa832', '#8bc34a'][Math.floor(rng() * 3)] : '#5f9229', x, y);
      }
    }
    speckle(ctx, rng, '#4f7d22', 10, 0, 0, TILE, 6);
  },

  dirt(ctx, rng) {
    noise(ctx, rng, ['#8a5a3b', '#79502f', '#6b4529', '#8f6140']);
    speckle(ctx, rng, '#5c3c22', 34);
    speckle(ctx, rng, '#a06c47', 12);
  },

  stone(ctx, rng) {
    noise(ctx, rng, ['#8e8e8e', '#868686', '#7d7d7d', '#969696']);
    speckle(ctx, rng, '#6e6e6e', 30);
    speckle(ctx, rng, '#a2a2a2', 14);
    // 裂缝
    ctx.fillStyle = '#6a6a6a';
    let cx = 2 + Math.floor(rng() * 4);
    for (let y = 0; y < TILE; y++) {
      if (rng() < 0.5) cx = clamp(cx + (rng() < 0.5 ? -1 : 1), 0, 15);
      ctx.fillRect(cx, y, 1, 1);
    }
  },

  cobblestone(ctx, rng) {
    ctx.fillStyle = '#6f6f6f';
    ctx.fillRect(0, 0, TILE, TILE);
    const stones = [
      [3, 3, 3], [10, 3, 3], [4, 10, 3], [11, 10, 2], [7, 6, 2],
    ];
    for (const [cx, cy, r] of stones) {
      blob(ctx, ['#9a9a9a', '#8d8d8d', '#a4a4a4'][Math.floor(rng() * 3)], cx, cy, r, rng, 1);
    }
    speckle(ctx, rng, '#5d5d5d', 24);
    speckle(ctx, rng, '#b0b0b0', 8);
  },

  sand(ctx, rng) {
    noise(ctx, rng, ['#e2d7a8', '#dbd0a0', '#e8ddb0', '#d5c996']);
    speckle(ctx, rng, '#c7ba86', 30);
    speckle(ctx, rng, '#f2e9c4', 14);
  },

  sandstone_top(ctx, rng) {
    noise(ctx, rng, ['#dcd0a3', '#d4c898', '#e4d9ad']);
    speckle(ctx, rng, '#c4b784', 20);
  },

  sandstone_bottom(ctx, rng) {
    noise(ctx, rng, ['#c6b988', '#bdaf7d', '#cfc291']);
    speckle(ctx, rng, '#ab9d6e', 26);
  },

  sandstone_side(ctx, rng) {
    noise(ctx, rng, ['#dbcfa2', '#d3c69a', '#e2d6ab']);
    for (let y = 2; y < TILE; y += 5) {
      P(ctx, '#bfb17e', 0, y, TILE, 1);
    }
    speckle(ctx, rng, '#c8ba87', 18);
  },

  gravel(ctx, rng) {
    ctx.fillStyle = '#726a63';
    ctx.fillRect(0, 0, TILE, TILE);
    for (let i = 0; i < 14; i++) {
      blob(ctx, ['#9b9188', '#8a8178', '#7c736b', '#b0a69c'][Math.floor(rng() * 4)], 1 + Math.floor(rng() * 14), 1 + Math.floor(rng() * 14), 1 + Math.floor(rng() * 2), rng, 0);
    }
  },

  log_side(ctx, rng) {
    noise(ctx, rng, ['#7a5230', '#6e4929', '#825a36', '#66431f']);
    for (let x = 0; x < TILE; x += 3 + Math.floor(rng() * 2)) {
      P(ctx, rng() < 0.5 ? '#5c3c1c' : '#8d6339', x, 0, 1, TILE);
    }
    speckle(ctx, rng, '#4f3217', 16);
    speckle(ctx, rng, '#9a7044', 10);
  },

  log_top(ctx, rng) {
    noise(ctx, rng, ['#b18a54', '#a57e49', '#bd9660']);
    const cx = 8;
    for (let r = 1; r < 8; r += 2) {
      ctx.strokeStyle = '#7a5230';
      ctx.beginPath();
      ctx.arc(cx, 8, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    speckle(ctx, rng, '#8a6238', 12);
  },

  leaves(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    noise(ctx, rng, ['#3f7a24', '#36701f', '#4a8a2a', '#2f651b']);
    speckle(ctx, rng, '#5ba332', 30);
    speckle(ctx, rng, '#256015', 26);
    // 透光孔
    ctx.clearRect(0, 0, 0, 0);
    for (let i = 0; i < 26; i++) {
      ctx.clearRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 1, 1);
    }
    // 边框加深
    ctx.fillStyle = 'rgba(20,60,10,0.35)';
    ctx.fillRect(0, 0, TILE, 1);
    ctx.fillRect(0, 0, 1, TILE);
  },

  planks(ctx, rng) {
    noise(ctx, rng, ['#b08a52', '#a88148', '#b8945c', '#a07a43']);
    for (let y = 0; y < TILE; y += 4) {
      P(ctx, '#7f5c2d', 0, y, TILE, 1);
      P(ctx, '#c9a56b', 0, y + 1, TILE, 1);
    }
    speckle(ctx, rng, '#8a6435', 18);
    speckle(ctx, rng, '#d0ad74', 10);
  },

  water(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const wave = Math.sin((x + y * 0.6) * 0.9) * 0.5 + 0.5;
        const c = wave > 0.62 ? 'rgba(72, 140, 220, 0.75)' : wave > 0.3 ? 'rgba(56, 122, 205, 0.72)' : 'rgba(45, 105, 190, 0.7)';
        P(ctx, c, x, y);
      }
    }
    speckle(ctx, rng, 'rgba(150, 205, 255, 0.35)', 12);
  },

  glass(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgba(200, 235, 255, 0.16)';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgba(225, 245, 255, 0.85)';
    ctx.fillRect(0, 0, TILE, 1);
    ctx.fillRect(0, 15, TILE, 1);
    ctx.fillRect(0, 0, 1, TILE);
    ctx.fillRect(15, 0, 1, TILE);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(2, 2, 4, 1);
    ctx.fillRect(2, 3, 1, 2);
  },

  bedrock(ctx, rng) {
    noise(ctx, rng, ['#4a4a4a', '#3d3d3d', '#565656', '#333333']);
    speckle(ctx, rng, '#222222', 40);
    speckle(ctx, rng, '#6a6a6a', 12);
  },

  snow(ctx, rng) {
    noise(ctx, rng, ['#f2f7fa', '#e8f0f5', '#fafdff', '#e0eaf2']);
    speckle(ctx, rng, '#d3e2ec', 22);
    speckle(ctx, rng, '#ffffff', 20);
  },

  ice(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    noise(ctx, rng, ['rgba(150, 205, 245, 0.72)', 'rgba(135, 195, 240, 0.7)', 'rgba(170, 220, 250, 0.7)']);
    ctx.strokeStyle = 'rgba(235, 250, 255, 0.65)';
    ctx.beginPath();
    ctx.moveTo(2, 3); ctx.lineTo(6, 7); ctx.lineTo(4, 11); ctx.lineTo(8, 14);
    ctx.moveTo(10, 2); ctx.lineTo(13, 6);
    ctx.stroke();
  },

  coal_ore(ctx, rng) { oreTile(ctx, rng, '#2b2b2b', '#171717'); },
  iron_ore(ctx, rng) { oreTile(ctx, rng, '#c9a98a', '#a8805b'); },
  gold_ore(ctx, rng) { oreTile(ctx, rng, '#f5d24a', '#c9a127'); },
  diamond_ore(ctx, rng) { oreTile(ctx, rng, '#5fe3e0', '#2fb6b3'); },

  crafting_table_top(ctx, rng) {
    painters.planks(ctx, rng);
    ctx.strokeStyle = '#5d3f1e';
    ctx.strokeRect(1, 1, 14, 14);
    ctx.fillStyle = '#7a5228';
    ctx.fillRect(3, 3, 4, 4);
    ctx.fillRect(9, 3, 4, 4);
    ctx.fillRect(3, 9, 4, 4);
    ctx.fillRect(9, 9, 4, 4);
    ctx.fillStyle = '#d7b47a';
    ctx.fillRect(4, 4, 2, 2);
    ctx.fillRect(10, 4, 2, 2);
    ctx.fillRect(4, 10, 2, 2);
    ctx.fillRect(10, 10, 2, 2);
  },
  crafting_table_side(ctx, rng) {
    painters.planks(ctx, rng);
    ctx.fillStyle = '#6c4a24';
    ctx.fillRect(2, 2, 12, 5);
    ctx.fillStyle = '#c9a56b';
    ctx.fillRect(4, 3, 8, 1);
    ctx.fillStyle = '#5d3f1e';
    ctx.fillRect(2, 7, 12, 1);
    // 工具剪影
    ctx.fillStyle = '#4a3216';
    ctx.fillRect(6, 8, 1, 6);
    ctx.fillRect(7, 8, 3, 1);
  },

  torch(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    P(ctx, '#6e4929', 7, 7, 2, 9);
    P(ctx, '#8a6238', 7, 7, 1, 9);
    P(ctx, '#ffd166', 6, 4, 4, 3);
    P(ctx, '#ffb627', 7, 3, 2, 2);
    P(ctx, '#fff3b0', 7, 5, 2, 1);
  },

  cactus_top(ctx, rng) {
    noise(ctx, rng, ['#4d8f2f', '#447f29', '#58a038']);
    ctx.strokeStyle = '#2f6318';
    ctx.strokeRect(1, 1, 14, 14);
    speckle(ctx, rng, '#6fbb4a', 16);
  },
  cactus_bottom(ctx, rng) {
    noise(ctx, rng, ['#3f7524', '#376a1e']);
  },
  cactus_side(ctx, rng) {
    noise(ctx, rng, ['#4d8f2f', '#447f29', '#58a038']);
    for (let x = 2; x < TILE; x += 4) {
      P(ctx, '#2f6318', x, 0, 1, TILE);
      speckle(ctx, rng, '#e8f5c8', 3, x + 1, 0, 2, TILE);
    }
  },

  flower(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    P(ctx, '#3f7a24', 7, 8, 2, 8);
    P(ctx, '#4d8f2f', 5, 11, 2, 2);
    P(ctx, '#f2c14e', 5, 3, 6, 5);
    P(ctx, '#ffd85e', 6, 4, 4, 3);
    P(ctx, '#e8a22a', 7, 6, 2, 2);
    P(ctx, '#b87d1a', 6, 7, 4, 1);
  },

  tall_grass(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 9; i++) {
      const x = 1 + Math.floor(rng() * 14);
      const h = 5 + Math.floor(rng() * 9);
      const c = ['#5f9a2e', '#6fae38', '#4d8224'][Math.floor(rng() * 3)];
      for (let y = 0; y < h; y++) P(ctx, c, x + Math.round(Math.sin(y * 0.5 + i) * 1), 15 - y);
    }
  },

  glowstone(ctx, rng) {
    noise(ctx, rng, ['#d9a63c', '#c4912d', '#e8bc55', '#b88326']);
    for (let i = 0; i < 10; i++) {
      blob(ctx, '#ffe08a', 2 + Math.floor(rng() * 12), 2 + Math.floor(rng() * 12), 1 + Math.floor(rng() * 2), rng, 0);
    }
    speckle(ctx, rng, '#fff3c4', 10);
  },

  brick(ctx, rng) {
    ctx.fillStyle = '#a8443a';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#c9c1b8';
    for (let y = 0; y < TILE; y += 4) {
      ctx.fillRect(0, y, TILE, 1);
    }
    for (let y = 0; y < TILE; y += 4) {
      const offset = (y / 4) % 2 === 0 ? 0 : 4;
      for (let x = offset; x < TILE; x += 8) {
        ctx.fillRect(x, y, 1, 4);
      }
    }
    speckle(ctx, rng, '#8f342c', 22);
    speckle(ctx, rng, '#c25a4d', 14);
  },

  obsidian(ctx, rng) {
    noise(ctx, rng, ['#1d1526', '#241a30', '#171020', '#2c2038']);
    speckle(ctx, rng, '#3f2e55', 20);
    speckle(ctx, rng, '#5b4478', 8);
  },

  lava(ctx, rng) {
    noise(ctx, rng, ['#e2571c', '#f07a24', '#c94212', '#ff9433']);
    for (let i = 0; i < 6; i++) {
      blob(ctx, '#ffe066', 2 + Math.floor(rng() * 12), 2 + Math.floor(rng() * 12), 1, rng, 0);
    }
    speckle(ctx, rng, '#8f2a08', 18);
  },

  /* ---- 物品图标 ---- */
  item_stick(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 10; i++) {
      P(ctx, i % 2 ? '#8a6238' : '#a5794a', 4 + i, 11 - i, 2, 2);
    }
  },
  item_coal(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    blob(ctx, '#2a2a2a', 8, 9, 4, rng, 1);
    blob(ctx, '#3c3c3c', 7, 8, 3, rng, 1);
    P(ctx, '#6a6a6a', 6, 7, 2, 1);
  },
  item_iron(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    blob(ctx, '#d8b28d', 8, 9, 4, rng, 1);
    blob(ctx, '#e8c9a8', 7, 8, 3, rng, 1);
    P(ctx, '#f4e3cf', 6, 7, 2, 1);
  },
  item_gold(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    blob(ctx, '#e8bf2f', 8, 9, 4, rng, 1);
    blob(ctx, '#ffd94a', 7, 8, 3, rng, 1);
    P(ctx, '#fff0a8', 6, 7, 2, 1);
  },
  item_diamond(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    P(ctx, '#2fb6b3', 6, 4, 4, 1);
    P(ctx, '#45d6d3', 4, 6, 8, 2);
    P(ctx, '#5fe3e0', 5, 8, 6, 2);
    P(ctx, '#2fb6b3', 6, 10, 4, 2);
    P(ctx, '#a8fbfa', 7, 5, 1, 3);
    P(ctx, '#ffffff', 6, 6, 1, 1);
  },
  item_apple(ctx, rng) {
    ctx.clearRect(0, 0, TILE, TILE);
    blob(ctx, '#c9302c', 8, 9, 5, rng, 1);
    blob(ctx, '#e8453f', 7, 8, 3, rng, 1);
    P(ctx, '#ffb0a8', 6, 7, 2, 1);
    P(ctx, '#6b4529', 8, 3, 1, 3);
    P(ctx, '#4d8f2f', 9, 3, 3, 2);
  },
  tool_wood_pick(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 9; i++) P(ctx, i % 2 ? '#a5794a' : '#8a6238', 3 + i, 12 - i, 2, 2);
    P(ctx, '#b08a52', 8, 2, 7, 2);
    P(ctx, '#8a6238', 10, 4, 2, 2);
    P(ctx, '#c9a56b', 9, 2, 4, 1);
  },
  tool_stone_pick(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 9; i++) P(ctx, i % 2 ? '#a5794a' : '#8a6238', 3 + i, 12 - i, 2, 2);
    P(ctx, '#9a9a9a', 8, 2, 7, 2);
    P(ctx, '#7a7a7a', 10, 4, 2, 2);
    P(ctx, '#bcbcbc', 9, 2, 4, 1);
  },
  tool_wood_sword(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 8; i++) P(ctx, '#b08a52', 5 + i, 11 - i, 2, 2);
    P(ctx, '#d7b47a', 8, 4, 2, 4);
    P(ctx, '#6c4a24', 4, 10, 6, 2);
    P(ctx, '#8a6238', 3, 12, 3, 2);
  },
  tool_stone_sword(ctx) {
    ctx.clearRect(0, 0, TILE, TILE);
    for (let i = 0; i < 8; i++) P(ctx, '#9a9a9a', 5 + i, 11 - i, 2, 2);
    P(ctx, '#c0c0c0', 8, 4, 2, 4);
    P(ctx, '#6c4a24', 4, 10, 6, 2);
    P(ctx, '#8a6238', 3, 12, 3, 2);
  },

  /* ---- 内置模组用到的贴图 ---- */
  lucky_block_side(ctx, rng) {
    noise(ctx, rng, ['#e0b03a', '#d5a52f', '#ecc24f']);
    ctx.strokeStyle = '#8a6412';
    ctx.strokeRect(0, 0, TILE, TILE);
    // 问号
    ctx.fillStyle = '#5c4208';
    ctx.fillRect(6, 4, 4, 1);
    ctx.fillRect(9, 5, 1, 2);
    ctx.fillRect(8, 7, 1, 1);
    ctx.fillRect(7, 8, 1, 2);
    ctx.fillRect(7, 11, 1, 1);
    P(ctx, '#fff0b0', 6, 3, 2, 1);
  },
  lucky_block_top(ctx, rng) {
    noise(ctx, rng, ['#f0c64a', '#e6bb3f']);
    speckle(ctx, rng, '#fff0a8', 20);
    ctx.strokeStyle = '#8a6412';
    ctx.strokeRect(0, 0, TILE, TILE);
  },
  neon_stone(ctx, rng) {
    noise(ctx, rng, ['#1d2f4f', '#243a5e', '#16263f']);
    ctx.fillStyle = '#39e6ff';
    ctx.fillRect(0, 0, TILE, 1);
    ctx.fillRect(0, 15, TILE, 1);
    ctx.fillStyle = 'rgba(57,230,255,0.5)';
    for (let i = 0; i < 4; i++) ctx.fillRect(2 + i * 4, 5 + (i % 2) * 4, 2, 1);
    speckle(ctx, rng, '#5ff0ff', 10);
  },
  neon_grass_top(ctx, rng) {
    noise(ctx, rng, ['#1fa86e', '#18945f', '#27c07e']);
    speckle(ctx, rng, '#7bffd0', 20);
  },
  neon_grass_side(ctx, rng) {
    noise(ctx, rng, ['#1d2f4f', '#243a5e', '#16263f']);
    for (let x = 0; x < TILE; x++) {
      const depth = 3 + Math.floor(rng() * 2);
      for (let y = 0; y < depth; y++) P(ctx, y < 2 ? '#27c07e' : '#18945f', x, y);
    }
    ctx.fillStyle = 'rgba(57,230,255,0.55)';
    ctx.fillRect(0, 3, TILE, 1);
  },
};

function oreTile(ctx, rng, color, dark) {
  painters.stone(ctx, rng);
  for (let i = 0; i < 5; i++) {
    const cx = 2 + Math.floor(rng() * 12);
    const cy = 2 + Math.floor(rng() * 12);
    const r = 1 + Math.floor(rng() * 2);
    blob(ctx, color, cx, cy, r, rng, 1);
    blob(ctx, dark, cx + 1, cy + 1, Math.max(1, r - 1), rng, 0);
  }
}

/**
 * 资源包纹理覆盖：绘制函数 (ctx, rng, size)
 */
export function painterFor(name, rng) {
  const fn = painters[name];
  if (fn) return (ctx) => fn(ctx, rng);
  // 未知贴图：占位棋盘
  return (ctx) => {
    for (let y = 0; y < TILE; y += 4) {
      for (let x = 0; x < TILE; x += 4) {
        P(ctx, ((x + y) / 4) % 2 === 0 ? '#b23bd4' : '#1c1c1c', x, y, 4, 4);
      }
    }
    ctx.fillStyle = '#fff';
    ctx.font = '7px monospace';
    ctx.fillText('?', 5, 11);
  };
}

export function hasPainter(name) {
  return Object.prototype.hasOwnProperty.call(painters, name);
}

export class TextureAtlas {
  constructor(registry) {
    this.registry = registry;
    this.canvas = canvas2d(SIZE, SIZE);
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.tileNames = [];
    this.index = new Map();
    this.tileCanvases = new Map();
    this.overrides = new Map();
    this.animated = false;
  }

  override(tileName, value) {
    this.overrides.set(tileName, value);
  }

  async build() {
    const names = [];
    const add = (n) => {
      if (n && !names.includes(n)) names.push(n);
    };
    for (const b of this.registry.blocks) {
      if (b.renderType === 'none') continue;
      for (const n of b.tileNames) add(n);
    }
    for (const item of this.registry.items.values()) add(item.icon);
    for (const key of this.overrides.keys()) add(key);

    this.tileNames = names;
    this.index.clear();
    this.tileCanvases.clear();
    this.ctx.clearRect(0, 0, SIZE, SIZE);
    this.ctx.imageSmoothingEnabled = false;

    for (let i = 0; i < names.length && i < COLS * ROWS; i++) {
      const name = names[i];
      this.index.set(name, i);
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const cx = col * TILE;
      const cy = row * TILE;
      const tileCanvas = canvas2d(TILE, TILE);
      const tctx = tileCanvas.getContext('2d');
      tctx.imageSmoothingEnabled = false;
      const rng = mulberry32(hashString(name) ^ 0x9e3779b9);
      const override = this.overrides.get(name);
      try {
        if (override && override.type === 'image' && override.image) {
          tctx.drawImage(override.image, 0, 0, TILE, TILE);
        } else if (override && override.type === 'draw' && typeof override.fn === 'function') {
          override.fn(tctx, rng, TILE);
        } else if (override && typeof override === 'function') {
          override(tctx, rng, TILE);
        } else {
          painterFor(name, rng)(tctx);
        }
      } catch (e) {
        console.warn('[atlas] 贴图绘制失败', name, e);
        painterFor('__missing__', rng)(tctx);
      }
      // 若绘制函数使用 globalAlpha / 合成，确保恢复
      tctx.globalAlpha = 1;
      tctx.globalCompositeOperation = 'source-over';
      this.tileCanvases.set(name, tileCanvas);
      this.ctx.drawImage(tileCanvas, cx, cy);
    }

    // 绑定索引到方块
    this.registry.bindTiles((name) => {
      const idx = this.index.get(name);
      return idx === undefined ? 0 : idx;
    });
    return this;
  }

  getUV(index) {
    const col = index % COLS;
    const row = Math.floor(index / COLS);
    const inset = 0.5 / SIZE;
    const u0 = (col * TILE) / SIZE + inset;
    const u1 = ((col + 1) * TILE) / SIZE - inset;
    const v0 = (row * TILE) / SIZE + inset;
    const v1 = ((row + 1) * TILE) / SIZE - inset;
    return [u0, v0, u1, v1];
  }

  indexOf(name) {
    return this.index.get(name) ?? 0;
  }

  getTileCanvas(name) {
    return this.tileCanvases.get(name) || null;
  }

  getTileDataURL(name) {
    const c = this.getTileCanvas(name);
    return c ? c.toDataURL('image/png') : '';
  }
}

export { TILE as TILE_SIZE, SIZE as ATLAS_SIZE, COLS as ATLAS_COLS };
