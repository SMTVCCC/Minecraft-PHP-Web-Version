#!/usr/bin/env node
/**
 * VoxelCraft texture pipeline:
 *   - generate procedural 16x16 fallback PNGs for each block when vanilla
 *     textures are not available (guarantees the build never fails)
 *   - pack all 16x16 textures into a single atlas.png + emit a tile map
 *     (JSON) that the frontend uses to reference tiles by block id.
 *
 * Usage:
 *   node tools/fetch-assets.js --fallback
 *   node tools/fetch-assets.js --atlas
 *   node tools/fetch-assets.js            # both
 */
import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const texRoot = join(root, 'assets/textures');
const outDir = join(root, 'public/assets/textures');

// Block color table for procedural fallback (hex per block id)
const BLOCK_COLORS = {
  stone: 0x8a8a8a,
  cobblestone: 0x7a7a7a,
  dirt: 0x7a5329,
  grass_top: 0x55aa33,
  grass_side: 0x7a5329,
  planks: 0x9c7b4a,
  wood: 0x6e4a1e,
  wood_top: 0x8c6a3a,
  leaves: 0x3a7a22,
  sand: 0xd9cf9f,
  glass: 0xffffff,
  brick: 0x8a4a3a,
  snow: 0xf5f5f5,
  bedrock: 0x3a3a3a,
};

function genCanvas() {
  // try canvas module; fall back to pure-Node 16x16 PNG writer
  try {
    return createRequire(import.meta.url)('canvas');
  } catch {
    return null;
  }
}

function writePng16x16(buffer, path) {
  writeFileSync(path, buffer);
}

function generateProcedural() {
  mkdirSync(join(texRoot, 'fallback'), { recursive: true });
  const Canvas = genCanvas();
  const blockIds = Object.keys(BLOCK_COLORS);

  if (!Canvas) {
    // No canvas module — write a tiny solid-color 16x16 PNG manually
    console.log('[fetch-assets] canvas not available, writing minimal solid-color PNGs');
    const pngs = solidPngs();
    for (const id of blockIds) {
      const color = BLOCK_COLORS[id];
      writePng16x16(pngs(color), join(texRoot, 'fallback', `${id}.png`));
    }
    return;
  }

  for (const id of blockIds) {
    const c = BLOCK_COLORS[id];
    const canvas = new Canvas.createCanvas(16, 16);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = `rgb(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255})`;
    ctx.fillRect(0, 0, 16, 16);
    // add subtle noise so it doesn't look totally flat
    for (let i = 0; i < 64; i++) {
      const x = Math.floor(Math.random() * 16);
      const y = Math.floor(Math.random() * 16);
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.2})`;
      ctx.fillRect(x, y, 1, 1);
    }
    writePng16x16(Buffer.from(canvas.toBuffer('image/png')), join(texRoot, 'fallback', `${id}.png`));
  }
  console.log(`[fetch-assets] generated ${blockIds.length} procedural PNGs`);
}

// Minimal solid-color 16x16 PNG writer (PNG format, no deps)
function solidPngs() {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  return (color) => {
    const width = 16, height = 16;
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      raw[y * (width * 3 + 1)] = 0; // filter byte
      for (let x = 0; x < width; x++) {
        const off = y * (width * 3 + 1) + 1 + x * 3;
        raw[off] = (color >> 16) & 255;
        raw[off + 1] = (color >> 8) & 255;
        raw[off + 2] = color & 255;
      }
    }
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 2;  // color type: RGB
    return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', raw), chunk('IEND', Buffer.alloc(0))]);
  };
}

function collectTextures() {
  const out = [];
  const subdirs = ['vanilla', 'java', 'fallback'];
  const usedIds = new Set();
  for (const dir of subdirs) {
    const p = join(texRoot, dir);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) {
      if (!f.endsWith('.png')) continue;
      const base = f.replace(/\.png$/, '');
      if (usedIds.has(base)) continue;
      usedIds.add(base);
      out.push({ id: base, src: `assets/textures/${dir}/${f}` });
    }
  }
  return out;
}

function buildAtlas() {
  const textures = collectTextures();
  mkdirSync(join(outDir, 'atlas'), { recursive: true });

  // Determine atlas size: ceil(sqrt(n)) tiles per side, power of two
  const n = textures.length;
  const side = Math.max(4, Math.pow(2, Math.ceil(Math.log2(Math.sqrt(n)))));
  const atlasW = side * 16, atlasH = side * 16;

  // Try canvas; otherwise emit a single tile map and let the engine
  // load individual tiles (less efficient but always works).
  const Canvas = genCanvas();
  let atlasDataUrl = null;
  if (Canvas) {
    const canvas = new Canvas.createCanvas(atlasW, atlasH);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff00ff'; ctx.fillRect(0, 0, atlasW, atlasH);
    const tileMap = {};
    textures.forEach((t, i) => {
      const x = (i % side) * 16, y = Math.floor(i / side) * 16;
      const img = new Canvas.Image();
      const buf = readFileSync(resolve(root, t.src));
      img.src = buf;
      ctx.drawImage(img, x, y);
      tileMap[t.id] = { tx: x / 16, ty: y / 16 };
    });
    atlasDataUrl = canvas.toDataURL('image/png');
    writeFileSync(join(outDir, 'atlas.png'), Buffer.from(atlasDataUrl.split(',')[1], 'base64'));
    writeFileSync(join(outDir, 'tile-map.json'), JSON.stringify({ side, tileMap }, null, 2));
  } else {
    // No canvas: emit individual textures + tile map that points to file URLs
    console.log('[fetch-assets] canvas unavailable — emitting individual tiles + tile-map.json');
    const tileMap = {};
    textures.forEach((t, i) => {
      const x = (i % side) * 16, y = Math.floor(i / side) * 16;
      const dest = join(outDir, 'tiles', t.id + '.png');
      mkdirSync(dirname(dest), { recursive: true });
      const buf = readFileSync(resolve(root, t.src));
      writeFileSync(dest, buf);
      tileMap[t.id] = { tx: x / 16, ty: y / 16, file: `textures/tiles/${t.id}.png` };
    });
    writeFileSync(join(outDir, 'tile-map.json'), JSON.stringify({ side, mode: 'individual', tileMap }, null, 2));
  }

  console.log(`[fetch-assets] atlas side=${side} tiles=${n}`);
}

const argv = process.argv.slice(2);
if (argv.includes('--fallback') || (!argv.includes('--atlas') && !argv.includes('--fallback'))) {
  generateProcedural();
}
if (argv.includes('--atlas') || argv.length === 0) {
  buildAtlas();
}
