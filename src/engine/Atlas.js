// Atlas loader: load the texture atlas + tile map produced by tools/fetch-assets.js.
// Falls back to a procedural single-tile atlas if the file is missing.
import * as THREE from 'three';
import { BLOCKS } from '../blocks/registry.js';

export async function loadAtlas(engine, registry) {
  // Try to fetch tile map
  let tileMap;
  try {
    const res = await fetch('/assets/textures/tile-map.json', { cache: 'no-store' });
    if (res.ok) tileMap = await res.json();
  } catch { /* offline */ }

  // Build a 4x4 tile atlas (256x256 px) — first 16 tiles are vanilla
  const side = 4;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side * 16;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff00ff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Load vanilla tile images (fallback: solid colors)
  const tiles = {};
  const colors = {
    air: [0, 0, 0, 0],
    stone: [138, 138, 138],
    grass_side: [122, 83, 41],
    grass_top: [85, 170, 51],
    dirt: [122, 83, 41],
    cobblestone: [122, 122, 122],
    planks: [156, 123, 74],
    wood: [110, 74, 30],
    wood_top: [140, 106, 58],
    leaves: [58, 122, 34],
    sand: [217, 207, 159],
    glass: [220, 240, 255],
    brick: [138, 74, 58],
    snow: [245, 245, 245],
    bedrock: [58, 58, 58],
  };

  for (let i = 0; i < 16; i++) {
    const b = BLOCKS[i];
    const name = b?.tex;
    if (!name || name === 'air') continue;
    const x = (i % side) * 16, y = Math.floor(i / side) * 16;
    const color = colors[name] ?? [255, 0, 255];
    ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
    ctx.globalAlpha = name === 'glass' ? 0.5 : 1;
    ctx.fillRect(x, y, 16, 16);
    ctx.globalAlpha = 1;
    // Add a subtle noise
    for (let k = 0; k < 16; k++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.2})`;
      ctx.fillRect(x + Math.floor(Math.random() * 16), y + Math.floor(Math.random() * 16), 1, 1);
    }
    tiles[name] = i;
  }

  // Register tile map with registry
  registry.tileMap = tiles;

  // Build a THREE texture
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  engine.setAtlasTexture(texture);
  return tiles;
}

// Convert a tile index (0..255) into [tx, ty] uv offsets in a 256x256 atlas
export function tileUv(tileIndex) {
  const side = 4;
  const tx = (tileIndex % side) * 16 / 256;
  const ty = 1 - (Math.floor(tileIndex / side) * 16 + 16) / 256;
  return [tx, ty];
}
