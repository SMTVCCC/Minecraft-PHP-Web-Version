import { TerrainSampler } from './noise.js';
import { FLAGS } from './blocks.js';

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 128;
export const WATER_LEVEL = 62;
const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE;
const CHUNK_VOLUME = CHUNK_AREA * WORLD_HEIGHT;

function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

function hashInt(seed, x, z) {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x27d4eb2d);
  h = Math.imul(h ^ (z | 0), 0x165667b1);
  h ^= h >>> 13;
  return h >>> 0;
}

export class World {
  constructor(registry, seed, edits = null) {
    this.registry = registry;
    this.seed = seed | 0;
    this.sampler = new TerrainSampler(this.seed);
    this.chunks = new Map();
    this.edits = new Map();
    this.editChunks = new Map();
    this.dirty = new Set();
    if (Array.isArray(edits)) this.loadEdits(edits);
    this.spawn = null;
  }

  indexOf(lx, y, lz) {
    return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
  }

  getChunk(cx, cz, create = true) {
    const key = chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (chunk || !create) return chunk || null;
    chunk = {
      cx,
      cz,
      key,
      blocks: new Uint16Array(CHUNK_VOLUME),
      meshDirty: true,
      meshBuilt: false,
      mesh: null,
    };
    this.chunks.set(key, chunk);
    this.generateChunk(chunk);
    return chunk;
  }

  generateChunk(chunk) {
    const reg = this.registry;
    const air = 0;
    const stone = reg.idOf('stone');
    const dirt = reg.idOf('dirt');
    const grass = reg.idOf('grass');
    const sand = reg.idOf('sand');
    const sandstone = reg.idOf('sandstone');
    const water = reg.idOf('water');
    const bedrock = reg.idOf('bedrock');
    const snow = reg.idOf('snow_block');
    const log = reg.idOf('log');
    const leaves = reg.idOf('leaves');
    const coal = reg.idOf('coal_ore');
    const iron = reg.idOf('iron_ore');
    const gold = reg.idOf('gold_ore');
    const diamond = reg.idOf('diamond_ore');
    const cactus = reg.idOf('cactus');
    const flower = reg.idOf('flower');
    const tallGrass = reg.idOf('tall_grass');
    const blocks = chunk.blocks;
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseZ = chunk.cz * CHUNK_SIZE;
    const seed = this.seed;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const col = this.sampler.column(wx, wz);
        const h = Math.max(3, Math.min(WORLD_HEIGHT - 6, col.height));
        const desert = col.biome === 'desert';
        const snowy = col.biome === 'snow';
        const underwater = h < WATER_LEVEL;

        for (let y = 0; y <= h; y++) {
          let id = stone;
          if (y === 0 || (y < 3 && (hashInt(seed ^ 0x9e37, wx * 31 + y, wz * 17) & 3) === 0)) {
            id = bedrock;
          } else if (y === h) {
            if (underwater || col.biome === 'beach' || desert) id = sand;
            else if (snowy) id = snow;
            else id = grass;
          } else if (y >= h - 3) {
            id = desert ? sandstone : dirt;
          }

          if (y > 2 && y < h - 1 && id === stone && this.sampler.caveAt(wx, y, wz)) {
            id = air;
          }
          if (id === stone) {
            const r = (hashInt(seed ^ 0x1234, wx * 928371 + y * 13, wz * 12873 + y * 7) % 10000) / 10000;
            if (y < 14 && r < 0.0016) id = diamond;
            else if (y < 26 && r < 0.0045) id = gold;
            else if (y < 44 && r < 0.011) id = iron;
            else if (y < 60 && r < 0.028) id = coal;
          }
          blocks[this.indexOf(lx, y, lz)] = id;
        }

        if (underwater) {
          for (let y = h + 1; y <= WATER_LEVEL; y++) {
            blocks[this.indexOf(lx, y, lz)] = water;
          }
        } else if (h === WATER_LEVEL || h === WATER_LEVEL + 1) {
          blocks[this.indexOf(lx, h, lz)] = sand;
        }

        if (!underwater) {
          const above = h + 1;
          if (above < WORLD_HEIGHT) {
            const r = (hashInt(seed ^ 0x77, wx, wz) % 1000) / 1000;
            if (!desert && !snowy && r < 0.02) blocks[this.indexOf(lx, above, lz)] = flower;
            else if (!desert && r < 0.09) blocks[this.indexOf(lx, above, lz)] = tallGrass;
            else if (desert && r < 0.012) blocks[this.indexOf(lx, above, lz)] = cactus;
          }
        }
      }
    }

    // 树木：扫描周边 4 格，保证跨区块树冠完整
    for (let gz = -3; gz <= CHUNK_SIZE + 2; gz++) {
      for (let gx = -3; gx <= CHUNK_SIZE + 2; gx++) {
        const wx = baseX + gx;
        const wz = baseZ + gz;
        const col = this.sampler.column(wx, wz);
        if (!col.treeChance) continue;
        const r = (hashInt(seed ^ 0xabcdef, wx, wz) % 10000) / 10000;
        if (r >= col.treeChance) continue;
        if (col.height <= WATER_LEVEL + 1) continue;
        const trunk = 4 + (hashInt(seed ^ 0x1111, wx, wz) % 3);
        const top = col.height + trunk;
        for (let y = col.height + 1; y <= top; y++) {
          this.setLocalIfInside(chunk, gx, y, gz, log, true);
        }
        for (let dy = -2; dy <= 1; dy++) {
          const radius = dy === 1 ? 1 : 2;
          for (let dz = -radius; dz <= radius; dz++) {
            for (let dx = -radius; dx <= radius; dx++) {
              if (Math.abs(dx) === radius && Math.abs(dz) === radius && dy >= 1) continue;
              if (dx === 0 && dz === 0 && dy < 1) continue;
              this.setLocalIfInside(chunk, gx + dx, top + dy, gz + dz, leaves, false);
            }
          }
        }
      }
    }

    const list = this.editChunks.get(chunk.key);
    if (list) {
      for (const [x, y, z, name] of list) {
        const lx = x - baseX;
        const lz = z - baseZ;
        if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE && y >= 0 && y < WORLD_HEIGHT) {
          const id = reg.idOf(name);
          blocks[this.indexOf(lx, y, lz)] = id < 0 ? 0 : id;
        }
      }
    }
  }

  setLocalIfInside(chunk, lx, y, lz, id, overwrite) {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT) {
      return;
    }
    const i = this.indexOf(lx, y, lz);
    if (overwrite || chunk.blocks[i] === 0) {
      chunk.blocks[i] = id;
    }
  }

  getBlockId(x, y, z, lazy = true) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0 || y >= WORLD_HEIGHT) return -1;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz, lazy);
    if (!chunk) return -1;
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    return chunk.blocks[this.indexOf(lx, y, lz)];
  }

  getBlock(x, y, z, lazy = true) {
    return this.registry.byId(this.getBlockId(x, y, z, lazy));
  }

  getBlockName(x, y, z, lazy = true) {
    const b = this.getBlock(x, y, z, lazy);
    return b ? b.name : 'air';
  }

  setBlock(x, y, z, name) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz, true);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const id = this.registry.idOf(name);
    if (id < 0) return false;
    const i = this.indexOf(lx, y, lz);
    if (chunk.blocks[i] === id) return true;
    chunk.blocks[i] = id;
    const key = `${x},${y},${z}`;
    this.edits.set(key, name);
    if (!this.editChunks.has(chunk.key)) this.editChunks.set(chunk.key, []);
    this.editChunks.get(chunk.key).push([x, y, z, name]);
    this.markDirty(cx, cz);
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);
    return true;
  }

  applyRemoteEdit(x, y, z, name) {
    return this.setBlock(x, y, z, name);
  }

  markDirty(cx, cz) {
    const chunk = this.getChunk(cx, cz, false);
    if (chunk) {
      chunk.meshDirty = true;
      this.dirty.add(chunk.key);
    }
  }

  markAllDirty() {
    for (const chunk of this.chunks.values()) {
      chunk.meshDirty = true;
      this.dirty.add(chunk.key);
    }
  }

  topSolidY(x, z) {
    x = Math.floor(x); z = Math.floor(z);
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const b = this.getBlock(x, y, z, false);
      if (b && (b.flags & FLAGS.SOLID) && !(b.flags & FLAGS.LIQUID)) return y;
    }
    return 0;
  }

  findSpawn() {
    if (this.spawn) return this.spawn;
    for (let r = 0; r < 96; r += 2) {
      for (let a = 0; a < 8; a++) {
        const x = Math.round(Math.cos(a * Math.PI / 4) * r);
        const z = Math.round(Math.sin(a * Math.PI / 4) * r);
        const col = this.sampler.column(x, z);
        if (col.biome === 'ocean' || col.height <= WATER_LEVEL + 1) continue;
        this.getChunk(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE), true);
        const y = this.topSolidY(x, z);
        if (y < WATER_LEVEL) continue;
        this.spawn = [x + 0.5, y + 1.2, z + 0.5];
        return this.spawn;
      }
    }
    this.spawn = [0.5, this.topSolidY(0, 0) + 1.2, 0.5];
    return this.spawn;
  }

  raycast(origin, direction, maxDistance = 6) {
    const [ox, oy, oz] = origin;
    let [dx, dy, dz] = direction;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    const boundary = (o, d, cell) => (d > 0 ? cell + 1 - o : o - cell);
    let tMaxX = dx !== 0 ? boundary(ox, dx, x) * tDeltaX : Infinity;
    let tMaxY = dy !== 0 ? boundary(oy, dy, y) * tDeltaY : Infinity;
    let tMaxZ = dz !== 0 ? boundary(oz, dz, z) * tDeltaZ : Infinity;
    let normal = [0, 0, 0];
    for (let i = 0; i < 256; i++) {
      const block = this.getBlock(x, y, z);
      if (block && block.name !== 'air' && !block.liquid && !(block.flags & FLAGS.CROSS)) {
        return { x, y, z, block, normal: [...normal], distance: Math.min(tMaxX, tMaxY, tMaxZ) };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDistance) break;
        x += stepX;
        normal = [-stepX, 0, 0];
        tMaxX += tDeltaX;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDistance) break;
        y += stepY;
        normal = [0, -stepY, 0];
        tMaxY += tDeltaY;
      } else {
        if (tMaxZ > maxDistance) break;
        z += stepZ;
        normal = [0, 0, -stepZ];
        tMaxZ += tDeltaZ;
      }
    }
    return null;
  }

  serializeEdits() {
    return [...this.edits.entries()].map(([key, name]) => {
      const [x, y, z] = key.split(',').map(Number);
      return [x, y, z, name];
    });
  }

  loadEdits(edits) {
    for (const entry of edits) {
      if (!Array.isArray(entry) || entry.length < 4) continue;
      const [x, y, z, name] = entry;
      this.edits.set(`${x},${y},${z}`, name);
      const key = chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE));
      if (!this.editChunks.has(key)) this.editChunks.set(key, []);
      this.editChunks.get(key).push([x, y, z, name]);
    }
  }

  unloadChunk(key) {
    this.chunks.delete(key);
    this.dirty.delete(key);
  }
}
