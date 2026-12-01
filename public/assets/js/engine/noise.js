/**
 * 基于哈希的值噪声，用于地形 / 洞穴 / 生物群系生成。
 */

const lerp = (a, b, t) => a + (b - a) * t;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3(x, y, z, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function noise3(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const c000 = hash3(xi, yi, zi, seed);
  const c100 = hash3(xi + 1, yi, zi, seed);
  const c010 = hash3(xi, yi + 1, zi, seed);
  const c110 = hash3(xi + 1, yi + 1, zi, seed);
  const c001 = hash3(xi, yi, zi + 1, seed);
  const c101 = hash3(xi + 1, yi, zi + 1, seed);
  const c011 = hash3(xi, yi + 1, zi + 1, seed);
  const c111 = hash3(xi + 1, yi + 1, zi + 1, seed);
  const x00 = lerp(c000, c100, u);
  const x10 = lerp(c010, c110, u);
  const x01 = lerp(c001, c101, u);
  const x11 = lerp(c011, c111, u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

export function fbm2(x, y, seed, octaves = 4, persistence = 0.5, lacunarity = 2) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(fx, fy, seed + i * 131) * amp;
    norm += amp;
    amp *= persistence;
    fx *= lacunarity;
    fy *= lacunarity;
    // 轻微旋转，避免轴向条带
    const t = fx * 0.82 - fy * 0.57;
    fy = fx * 0.57 + fy * 0.82;
    fx = t;
  }
  return sum / norm;
}

export function fbm3(x, y, z, seed, octaves = 2, persistence = 0.5, lacunarity = 2) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x, fy = y, fz = z;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(fx, fy, fz, seed + i * 163) * amp;
    norm += amp;
    amp *= persistence;
    fx *= lacunarity;
    fy *= lacunarity;
    fz *= lacunarity;
  }
  return sum / norm;
}

export function hash3i(x, y, z, seed) {
  return hash3(x, y, z, seed);
}

export function hash2i(x, y, seed) {
  return hash2(x, y, seed);
}

/**
 * 地形采样器（带缓存的生物群系与高度）。
 */
export class TerrainSampler {
  constructor(seed) {
    this.seed = seed | 0;
    this.colCache = new Map();
  }

  column(x, z) {
    const key = (x & 0xffff) * 65536 + (z & 0xffff);
    let v = this.colCache.get(key);
    if (v) return v;
    const s = this.seed;
    const cont = fbm2(x * 0.0016, z * 0.0016, s, 4);
    const hill = fbm2(x * 0.011, z * 0.011, s + 101, 4);
    const detail = fbm2(x * 0.055, z * 0.055, s + 233, 2);
    const mountain = Math.max(0, (cont - 0.6) / 0.4);
    let height = 58 + (cont - 0.5) * 30 + hill * 17 + mountain * mountain * 52 + detail * 3.5;
    height = Math.max(18, Math.min(116, Math.round(height)));

    const temp = fbm2(x * 0.0022, z * 0.0022, s + 311, 3);
    const humid = fbm2(x * 0.0024, z * 0.0024, s + 487, 3);
    let biome = 'plains';
    if (height < 61) biome = 'ocean';
    else if (temp > 0.64 && humid < 0.46) biome = 'desert';
    else if (height > 92 || temp < 0.32) biome = 'snow';
    else if (humid > 0.6) biome = 'forest';
    else if (height > 80) biome = 'hills';
    v = { height, biome, temp, humid };
    if (this.colCache.size > 20000) this.colCache.clear();
    this.colCache.set(key, v);
    return v;
  }

  caveAt(x, y, z) {
    // 洞穴：两级三维噪声，靠近地表时收窄
    if (y < 4) return false;
    const n = fbm3(x * 0.028, y * 0.045, z * 0.028, this.seed + 901, 2);
    const n2 = noise3(x * 0.012, y * 0.03, z * 0.012, this.seed + 977);
    return n > 0.63 && n2 > 0.42;
  }
}
