const GRAD2 = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function hash2(seed, x, y) {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x27d4eb2d);
  h = Math.imul(h ^ (y | 0), 0x165667b1);
  h ^= h >>> 15;
  return h | 0;
}

function hash3(seed, x, y, z) {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x27d4eb2d);
  h = Math.imul(h ^ (y | 0), 0x165667b1);
  h = Math.imul(h ^ (z | 0), 0x9e3779b1);
  h ^= h >>> 13;
  return h | 0;
}

function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }

export function noise2(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf);
  const dot = (h, dx, dy) => {
    const g = GRAD2[(h >>> 0) % 8];
    return g[0] * dx + g[1] * dy;
  };
  const n00 = dot(hash2(seed, xi, yi), xf, yf);
  const n10 = dot(hash2(seed, xi + 1, yi), xf - 1, yf);
  const n01 = dot(hash2(seed, xi, yi + 1), xf, yf - 1);
  const n11 = dot(hash2(seed, xi + 1, yi + 1), xf - 1, yf - 1);
  return (n00 + (n10 - n00) * u) * (1 - v) + (n01 + (n11 - n01) * u) * v;
}

export function noise3(seed, x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  const dot = (h, dx, dy, dz) => {
    const g = GRAD3[(h >>> 0) % 12];
    return g[0] * dx + g[1] * dy + g[2] * dz;
  };
  const n000 = dot(hash3(seed, xi, yi, zi), xf, yf, zf);
  const n100 = dot(hash3(seed, xi + 1, yi, zi), xf - 1, yf, zf);
  const n010 = dot(hash3(seed, xi, yi + 1, zi), xf, yf - 1, zf);
  const n110 = dot(hash3(seed, xi + 1, yi + 1, zi), xf - 1, yf - 1, zf);
  const n001 = dot(hash3(seed, xi, yi, zi + 1), xf, yf, zf - 1);
  const n101 = dot(hash3(seed, xi + 1, yi, zi + 1), xf - 1, yf, zf - 1);
  const n011 = dot(hash3(seed, xi, yi + 1, zi + 1), xf, yf - 1, zf - 1);
  const n111 = dot(hash3(seed, xi + 1, yi + 1, zi + 1), xf - 1, yf - 1, zf - 1);
  const x00 = n000 + (n100 - n000) * u;
  const x10 = n010 + (n110 - n010) * u;
  const x01 = n001 + (n101 - n001) * u;
  const x11 = n011 + (n111 - n011) * u;
  const y0 = x00 + (x10 - x00) * v;
  const y1 = x01 + (x11 - x01) * v;
  return y0 + (y1 - y0) * w;
}

export function fbm2(seed, x, y, octaves = 4, gain = 0.5, lacunarity = 2) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(seed + i * 131, x * freq, y * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / (norm || 1);
}

export function fbm3(seed, x, y, z, octaves = 3, gain = 0.5, lacunarity = 2) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(seed + i * 131, x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / (norm || 1);
}

export class TerrainSampler {
  constructor(seed) {
    this.seed = seed | 0;
    this.cache = new Map();
  }

  column(x, z) {
    const key = (x | 0) + ',' + (z | 0);
    const cached = this.cache.get(key);
    if (cached) return cached;

    const s = this.seed;
    const continent = fbm2(s, x * 0.0028, z * 0.0028, 4);
    const hills = fbm2(s + 999, x * 0.014, z * 0.014, 4);
    const mountain = fbm2(s + 555, x * 0.0042, z * 0.0042, 3);
    const ridge = Math.pow(Math.max(0, mountain), 2);

    let height = 63 + continent * 16 + hills * 9 + ridge * 26;
    height = Math.max(6, Math.min(120, height));

    const temp = fbm2(s + 2222, x * 0.0016, z * 0.0016, 3);
    const forestNoise = fbm2(s + 4444, x * 0.006, z * 0.006, 3);

    let biome = 'plains';
    if (height < 59) biome = 'ocean';
    else if (height < 63) biome = 'beach';
    else if (temp > 0.28 && height < 88) biome = 'desert';
    else if (temp < -0.32) biome = 'snow';
    else if (forestNoise > 0.12) biome = 'forest';
    else if (height > 96) biome = 'mountain';

    const col = {
      height: Math.round(height),
      biome,
      temperature: temp,
      forest: forestNoise,
      treeChance: biome === 'forest' ? 0.055 : biome === 'plains' ? 0.012 : biome === 'snow' ? 0.02 : 0,
    };
    this.cache.set(key, col);
    return col;
  }

  caveAt(x, y, z) {
    if (y < 4 || y > 110) return false;
    const a = fbm3(this.seed + 777, x * 0.035, y * 0.05, z * 0.035, 2);
    const b = fbm3(this.seed + 888, x * 0.04 + 50, y * 0.055, z * 0.04 + 20, 2);
    return a * a + b * b < 0.0045;
  }

  clearCache() {
    this.cache.clear();
  }
}
