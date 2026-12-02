// Simple terrain generator: 2D simplex noise heightmap + a few trees.
// Seeded with a deterministic LCG so the same seed always produces the
// same world.
import { SimplexNoise } from './SimplexNoise.js';

export class Terrain {
  constructor(seed) {
    this.seed = seed;
    this.rng = this._lcg(seed);
    this.noise = new SimplexNoise(seed);
  }

  _lcg(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Tiny 2D value-noise (good enough for terrain shape)
  _makeSimplex(seed) {
    const rng = this._lcg(seed);
    const PERM = 256;
    const grad = [];
    for (let i = 0; i < PERM; i++) grad.push([rng() * 2 - 1, rng() * 2 - 1]);
    const perm = new Uint8Array(PERM * 2);
    for (let i = 0; i < PERM * 2; i++) perm[i] = i % PERM;
    for (let i = PERM - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const dot = (g, x, y) => g[0] * x + g[1] * y;
    return (x, y) => {
      const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255;
      const xf = x - Math.floor(x), yf = y - Math.floor(y);
      const u = fade(xf), v = fade(yf);
      const aa = perm[perm[xi] + yi] & 255, ab = perm[perm[xi] + yi + 1] & 255;
      const ba = perm[perm[xi + 1] + yi] & 255, bb = perm[perm[xi + 1] + yi + 1] & 255;
      const n0 = dot(grad[aa], xf, yf);
      const n1 = dot(grad[ba], xf - 1, yf);
      const n2 = dot(grad[ab], xf, yf - 1);
      const n3 = dot(grad[bb], xf - 1, yf - 1);
      const x0 = n0 + (n1 - n0) * u;
      const x1 = n2 + (n3 - n2) * u;
      return x0 + (x1 - x0) * v;
    };
  }

  heightAt(x, z) {
    // Multi-octave blend
    let h = 0;
    let amp = 1, freq = 1 / 64;
    for (let o = 0; o < 4; o++) {
      h += amp * this.noise.noise3(x * freq, 0, z * freq);
      amp *= 0.5;
      freq *= 2;
    }
    // Normalize to 0..1
    const t = Math.max(0, Math.min(1, (h + 1) / 2));
    // Terrain profile: 0..0.45 flat, 0.45..0.7 hills, 0.7..0.85 mountains, 0.85..1 snow
    const base = 20 + t * 70;
    return Math.floor(base);
  }

  // Fill the world with terrain.
  generate(world) {
    // Bedrock layer
    world.fill([0, 0, 0, world.width - 1, 0, world.depth - 1], 12);
    // Dirt
    world.fill([0, 1, 0, world.width - 1, 1, world.depth - 1], 3);
    // Stone
    world.fill([0, 2, 0, world.width - 1, 127, world.depth - 1], 1);

    // Surface: for each column, place dirt/grass
    for (let x = 0; x < world.width; x++) {
      for (let z = 0; z < world.depth; z++) {
        const h = this.heightAt(x, z);
        // Bedrock already at y=0, dirt at y=1, stone above.
        // Carve down to h, then lay dirt/grass on top
        if (h < 2) continue;
        // Fill from h up to 3 with dirt, h+3 with grass top
        for (let y = Math.min(h, 4); y <= h; y++) {
          world.setBlock(x, y, z, y === h ? 2 : 3); // grass on top, dirt below
        }
        // Sand near "water level" (around 22)
        if (h <= 24 && h >= 20) {
          for (let y = h - 2; y <= h; y++) if (y >= 1) world.setBlock(x, y, z, 8);
        }
        // Snow on peaks
        if (h >= 70) {
          for (let y = h - 1; y <= h; y++) world.setBlock(x, y, z, 11);
        }
      }
    }

    // Trees: random placement on grass
    for (let i = 0; i < 300; i++) {
      const tx = Math.floor(this.rng() * world.width);
      const tz = Math.floor(this.rng() * world.depth);
      const th = this.heightAt(tx, tz);
      if (th < 25 || th > 65) continue; // not on snow
      // Check the column is grass
      if (world.getBlock(tx, th, tz) !== 2) continue;
      const trunkH = 4 + Math.floor(this.rng() * 3);
      for (let y = th + 1; y <= th + trunkH; y++) world.setBlock(tx, y, tz, 6);
      // Leaves: 3x3 canopy at top
      const topY = th + trunkH;
      for (let dx = -2; dx <= 2; dx++)
        for (let dz = -2; dz <= 2; dz++)
          for (let dy = 0; dy <= 2; dy++) {
            if (Math.abs(dx) + Math.abs(dz) + Math.abs(dy) > 4) continue;
            const lx = tx + dx, lz = tz + dz, ly = topY - 1 + dy;
            if (lx < 0 || lz < 0 || lx >= world.width || lz >= world.depth) continue;
            if (world.getBlock(lx, ly, lz) === 0) world.setBlock(lx, ly, lz, 7);
          }
    }

    // Ores
    for (let i = 0; i < 200; i++) {
      const ox = Math.floor(this.rng() * world.width);
      const oz = Math.floor(this.rng() * world.depth);
      const oy = 4 + Math.floor(this.rng() * 40);
      if (world.getBlock(ox, oy, oz) === 1) {
        world.setBlock(ox, oy, oz, this.rng() < 0.7 ? 14 : 15);
      }
    }

    // Spawn point: center
    const sx = Math.floor(world.width / 2);
    const sz = Math.floor(world.depth / 2);
    const sh = this.heightAt(sx, sz) + 2;
    // Make spawn area flat
    for (let dx = -3; dx <= 3; dx++)
      for (let dz = -3; dz <= 3; dz++) {
        const x = sx + dx, z = sz + dz;
        if (x < 0 || z < 0 || x >= world.width || z >= world.depth) continue;
        for (let y = 0; y <= sh; y++) {
          const b = world.getBlock(x, y, z);
          if (b === 1 || b === 3 || b === 14 || b === 15) world.setBlock(x, y, z, 2);
        }
        world.setBlock(x, sh, z, 2);
      }
  }

  findSpawn(world) {
    const x = Math.floor(world.width / 2);
    const z = Math.floor(world.depth / 2);
    // Find topmost block
    for (let y = world.height - 1; y >= 0; y--) {
      if (world.getBlock(x, y, z) !== 0) return { x: x + 0.5, y: y + 1.0, z: z + 0.5 };
    }
    return { x: x + 0.5, y: 30, z: z + 0.5 };
  }
}
