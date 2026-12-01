/**
 * 体素世界：区块生成、方块读写、编辑记录、射线检测。
 */
import { TerrainSampler, hash2i } from './noise.js';
import { clamp } from '../core/util.js';

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 128;
export const SEA_LEVEL = 62;

const CS = CHUNK_SIZE;
const CS2 = CS * CS;

export function blockKey(x, y, z) {
  return `${x},${y},${z}`;
}

export class World {
  constructor(registry, seed, edits = null) {
    this.registry = registry;
    this.seed = seed | 0;
    this.sampler = new TerrainSampler(this.seed);
    this.chunks = new Map();
    this.edits = new Map(); // chunkKey -> Map(index -> blockName)
    this.idCache = new Map();
    this.dayTime = 0.22;
    this.generatedCount = 0;
    this.spawnPoint = null;
    if (edits && edits.length) this.loadEdits(edits);
  }

  id(name) {
    let v = this.idCache.get(name);
    if (v === undefined) {
      v = this.registry.idOf(name);
      this.idCache.set(name, v);
    }
    return v;
  }

  chunkKey(cx, cz) {
    return cx + ',' + cz;
  }

  getChunk(cx, cz, generate = true) {
    const key = this.chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;
    if (!generate) return null;
    chunk = {
      cx,
      cz,
      key,
      blocks: new Uint8Array(CS2 * WORLD_HEIGHT),
      generated: false,
      meshDirty: true,
      meshVersion: 0,
      meshBuilt: false,
      hasMesh: false,
      topY: 0,
    };
    this.chunks.set(key, chunk);
    this.generateChunk(chunk);
    return chunk;
  }

  /* ---------------- 生成 ---------------- */
  generateChunk(chunk) {
    if (chunk.generated) return chunk;
    const { cx, cz, blocks } = chunk;
    const ox = cx * CS;
    const oz = cz * CS;
    const reg = this.registry;
    const air = 0;
    const idBedrock = this.id('bedrock');
    const idStone = this.id('stone');
    const idWater = this.id('water');
    const idSand = this.id('sand');
    const idGravel = this.id('gravel');
    const idDirt = this.id('dirt');
    const idGrass = this.id('grass');
    const idSnow = this.id('snow_block');
    const idSandstone = this.id('sandstone');
    const idCactus = this.id('cactus');
    const idFlower = this.id('flower');
    const idTallGrass = this.id('tall_grass');
    const idCoal = this.id('coal_ore');
    const idIron = this.id('iron_ore');
    const idGold = this.id('gold_ore');
    const idDiamond = this.id('diamond_ore');

    const setLocal = (lx, y, lz, id, onlyAir = false) => {
      if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || y < 0 || y >= WORLD_HEIGHT) return;
      const idx = y * CS2 + lz * CS + lx;
      if (onlyAir && blocks[idx] !== 0) return;
      blocks[idx] = id;
      if (id !== 0 && y > chunk.topY) chunk.topY = y;
    };

    for (let lz = 0; lz < CS; lz++) {
      for (let lx = 0; lx < CS; lx++) {
        const wx = ox + lx;
        const wz = oz + lz;
        const col = this.sampler.column(wx, wz);
        const h = col.height;
        const biome = col.biome;
        const maxY = Math.max(h, SEA_LEVEL);

        // 基础地层
        for (let y = 0; y <= maxY; y++) {
          let id = air;
          if (y === 0 || (y === 1 && hash2i(wx, wz, this.seed + 3) < 0.6)) {
            id = idBedrock;
          } else if (y <= h) {
            if (y === h) {
              if (biome === 'ocean') id = hash2i(wx, wz, this.seed + 9) < 0.35 ? idGravel : idSand;
              else if (biome === 'desert') id = idSand;
              else if (biome === 'snow') id = idSnow;
              else if (h > 96) id = idStone;
              else id = idGrass;
            } else if (y > h - 4) {
              if (biome === 'desert') id = y > h - 3 ? idSand : idSandstone;
              else if (biome === 'ocean') id = idSand;
              else id = idDirt;
            } else {
              id = idStone;
              // 矿石
              const r = hash2i(wx * 31 + y * 7, wz * 17 + y * 13, this.seed + 71);
              if (y < 66 && r < 0.0075) id = idCoal;
              else if (y < 48 && r > 0.9925) id = idIron;
              else if (y < 28 && r > 0.9975) id = idGold;
              else if (y < 16 && r > 0.9992) id = idDiamond;
            }
            // 洞穴
            if (id !== idBedrock && y > 3 && this.sampler.caveAt(wx, y, wz)) id = air;
          } else if (y <= SEA_LEVEL) {
            id = idWater;
          }
          if (id !== air) setLocal(lx, y, lz, id);
        }

        // 沙漠仙人掌
        if (biome === 'desert' && h > SEA_LEVEL) {
          const r = hash2i(wx, wz, this.seed + 411);
          if (r < 0.008) {
            const ch = 2 + Math.floor(hash2i(wx, wz, this.seed + 412) * 3);
            for (let i = 1; i <= ch; i++) setLocal(lx, h + i, lz, idCactus);
          }
        }
      }
    }

    // 植被与树木（考虑跨区块）
    for (let lz = -3; lz < CS + 3; lz++) {
      for (let lx = -3; lx < CS + 3; lx++) {
        const wx = ox + lx;
        const wz = oz + lz;
        const col = this.sampler.column(wx, wz);
        const h = col.height;
        if (h <= SEA_LEVEL + 1) continue;
        const biome = col.biome;
        let treeChance = 0;
        if (biome === 'forest') treeChance = 0.055;
        else if (biome === 'plains') treeChance = 0.008;
        else if (biome === 'hills') treeChance = 0.014;
        else if (biome === 'snow') treeChance = 0.006;
        if (treeChance > 0 && hash2i(wx, wz, this.seed + 555) < treeChance) {
          this.#placeTree(setLocal, wx, wz, h, lx, lz);
        } else if (biome === 'plains' || biome === 'forest') {
          // 花草
          if (hash2i(wx, wz, this.seed + 621) < 0.14) {
            const r = hash2i(wx, wz, this.seed + 622);
            setLocal(lx, h + 1, lz, r < 0.32 ? idFlower : idTallGrass);
          }
        }
      }
    }

    // 应用玩家编辑
    const editMap = this.edits.get(chunk.key);
    if (editMap) {
      for (const [index, name] of editMap) {
        const id = this.id(name);
        blocks[index] = id;
        const y = Math.floor(index / CS2);
        if (id !== 0 && y > chunk.topY) chunk.topY = y;
      }
    }

    chunk.generated = true;
    chunk.meshDirty = true;
    this.generatedCount++;
    // 邻居的边界面需要刷新
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.chunks.get(this.chunkKey(cx + dx, cz + dz));
      if (n && n.generated) n.meshDirty = true;
    }
    return chunk;
  }

  #placeTree(setLocal, wx, wz, h, lx, lz) {
    const idLog = this.id('log');
    const idLeaves = this.id('leaves');
    const trunkH = 4 + Math.floor(hash2i(wx, wz, this.seed + 777) * 3);
    for (let i = 1; i <= trunkH; i++) {
      setLocal(lx, h + i, lz, idLog);
    }
    const topY = h + trunkH;
    for (let dy = -2; dy <= 1; dy++) {
      const radius = dy >= 0 ? 1 : 2;
      const y = topY + dy;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (dx === 0 && dz === 0 && dy <= 0) continue;
          if (Math.abs(dx) === radius && Math.abs(dz) === radius) {
            if (hash2i(wx + dx, wz + dz + y * 3, this.seed + 888) < 0.55) continue;
          }
          const targetX = lx + dx;
          const targetZ = lz + dz;
          if (targetX < 0 || targetX >= CS || targetZ < 0 || targetZ >= CS) continue;
          setLocal(targetX, y, targetZ, idLeaves, true);
        }
      }
    }
  }

  /* ---------------- 方块读写 ---------------- */
  getBlock(x, y, z, lazy = true) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    const cx = Math.floor(x / CS);
    const cz = Math.floor(z / CS);
    const chunk = this.getChunk(cx, cz, lazy);
    if (!chunk) return -1;
    const lx = ((x % CS) + CS) % CS;
    const lz = ((z % CS) + CS) % CS;
    return chunk.blocks[y * CS2 + lz * CS + lx];
  }

  getBlockName(x, y, z) {
    const id = this.getBlock(x, y, z);
    return id > 0 ? this.registry.blocks[id].name : 'air';
  }

  isSolid(x, y, z) {
    const id = this.getBlock(x, y, z, false);
    if (id <= 0) return false;
    return (this.registry.blocks[id].flags & 1) !== 0 && (this.registry.blocks[id].flags & 128) === 0;
  }

  isOpaque(x, y, z) {
    const id = this.getBlock(x, y, z, false);
    if (id <= 0) return false;
    return (this.registry.blocks[id].flags & 2) !== 0;
  }

  isWaterAt(x, y, z) {
    const id = this.getBlock(x, y, z, false);
    if (id <= 0) return false;
    return (this.registry.blocks[id].flags & 4) !== 0;
  }

  setBlock(x, y, z, name, record = true) {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const b = this.registry.get(name);
    if (!b) return false;
    const id = b.id;
    const cx = Math.floor(x / CS);
    const cz = Math.floor(z / CS);
    const chunk = this.getChunk(cx, cz, true);
    const lx = ((x % CS) + CS) % CS;
    const lz = ((z % CS) + CS) % CS;
    const index = y * CS2 + lz * CS + lx;
    const prev = chunk.blocks[index];
    if (prev === id) return false;
    chunk.blocks[index] = id;
    if (id !== 0) chunk.topY = Math.max(chunk.topY, y);
    else {
      // 重新计算 topY
      let top = 0;
      for (let yy = WORLD_HEIGHT - 1; yy >= 0; yy--) {
        if (chunk.blocks[yy * CS2 + lz * CS + lx] !== 0) { top = yy; break; }
      }
      chunk.topY = Math.max(chunk.topY, top);
    }
    chunk.meshDirty = true;
    if (lx === 0) this.#markNeighbor(cx - 1, cz);
    if (lx === CS - 1) this.#markNeighbor(cx + 1, cz);
    if (lz === 0) this.#markNeighbor(cx, cz - 1);
    if (lz === CS - 1) this.#markNeighbor(cx, cz + 1);
    if (record) {
      let map = this.edits.get(chunk.key);
      if (!map) { map = new Map(); this.edits.set(chunk.key, map); }
      if (b.name === 'air') map.set(index, 'air');
      else map.set(index, b.name);
    }
    return true;
  }

  applyRemoteEdit(x, y, z, name) {
    return this.setBlock(x, y, z, name, true);
  }

  #markNeighbor(cx, cz) {
    const c = this.chunks.get(this.chunkKey(cx, cz));
    if (c) c.meshDirty = true;
  }

  /* ---------------- 射线检测 ---------------- */
  raycast(origin, dir, maxDist = 6) {
    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);
    const stepX = dir[0] > 0 ? 1 : -1;
    const stepY = dir[1] > 0 ? 1 : -1;
    const stepZ = dir[2] > 0 ? 1 : -1;
    const tDeltaX = Math.abs(1 / (dir[0] || 1e-9));
    const tDeltaY = Math.abs(1 / (dir[1] || 1e-9));
    const tDeltaZ = Math.abs(1 / (dir[2] || 1e-9));
    let tMaxX = dir[0] === 0 ? Infinity : ((dir[0] > 0 ? x + 1 - origin[0] : origin[0] - x) / Math.abs(dir[0] || 1e-9));
    let tMaxY = dir[1] === 0 ? Infinity : ((dir[1] > 0 ? y + 1 - origin[1] : origin[1] - y) / Math.abs(dir[1] || 1e-9));
    let tMaxZ = dir[2] === 0 ? Infinity : ((dir[2] > 0 ? z + 1 - origin[2] : origin[2] - z) / Math.abs(dir[2] || 1e-9));
    let face = [0, 0, 0];
    let t = 0;
    for (let i = 0; i < 256; i++) {
      const id = this.getBlock(x, y, z);
      if (id > 0) {
        const block = this.registry.blocks[id];
        if (block && (block.flags & 64) === 0 && (block.flags & 4) === 0) {
          return { x, y, z, id, block, face, distance: t, normal: face.slice() };
        }
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        face = [-stepX, 0, 0];
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        face = [0, -stepY, 0];
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        face = [0, 0, -stepZ];
      }
      if (t > maxDist) break;
      if (y < -2 || y > WORLD_HEIGHT + 2) break;
    }
    return null;
  }

  /* ---------------- 辅助 ---------------- */
  topSolidY(x, z) {
    const chunk = this.getChunk(Math.floor(x / CS), Math.floor(z / CS), true);
    const lx = ((x % CS) + CS) % CS;
    const lz = ((z % CS) + CS) % CS;
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const id = chunk.blocks[y * CS2 + lz * CS + lx];
      if (id !== 0) {
        const b = this.registry.blocks[id];
        if (b && (b.flags & 1) && !(b.flags & 4)) return y;
      }
    }
    return 0;
  }

  findSpawn() {
    if (this.spawnPoint) return this.spawnPoint;
    for (const biome of ['plains', 'hills', 'desert', 'snow', 'forest']) {
      for (let r = 0; r < 40; r++) {
        for (let a = 0; a < 8; a++) {
          const x = Math.round(Math.cos((a / 8) * Math.PI * 2) * r * 4);
          const z = Math.round(Math.sin((a / 8) * Math.PI * 2) * r * 4);
          const col = this.sampler.column(x, z);
          if (col.biome === biome && col.height > SEA_LEVEL + 1) {
            this.spawnPoint = [x + 0.5, col.height + 1.2, z + 0.5];
            return this.spawnPoint;
          }
        }
      }
    }
    this.spawnPoint = [0.5, this.topSolidY(0, 0) + 2, 0.5];
    return this.spawnPoint;
  }

  /**
   * 在出生点附近寻找一处 3×3 无树干、头顶无树冠的站立点，
   * 避免玩家出生在树里，面向树干。
   */
  findSafeSpawn(origin) {
    const base = origin || this.findSpawn();
    const bx = Math.floor(base[0]);
    const bz = Math.floor(base[2]);
    const blocking = (id) => {
      if (id <= 0) return false;
      const b = this.registry.blocks[id];
      return !!(b && (b.flags & 1) && (b.flags & 4) === 0 && (b.flags & 8) === 0);
    };
    for (let r = 0; r <= 12; r++) {
      let best = null;
      let bestScore = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = bx + dx;
          const z = bz + dz;
          const col = this.sampler.column(x, z);
          if (!['plains', 'hills', 'desert', 'snow', 'forest'].includes(col.biome)) continue;
          if (col.height <= SEA_LEVEL + 1) continue;
          const gy = col.height;
          if (!blocking(this.getBlock(x, gy, z))) continue;
          let clear = true;
          for (let ox = -1; ox <= 1 && clear; ox++) {
            for (let oz = -1; oz <= 1 && clear; oz++) {
              for (let oy = 1; oy <= 2; oy++) {
                if (blocking(this.getBlock(x + ox, gy + oy, z + oz))) { clear = false; break; }
              }
            }
          }
          // 头顶需要能看到天空，避免出生在树冠下
          for (let oy = 3; oy <= 9 && clear; oy++) {
            if (blocking(this.getBlock(x, gy + oy, z))) clear = false;
          }
          if (!clear) continue;
          const score = dx * dx + dz * dz;
          if (score < bestScore) {
            bestScore = score;
            best = [x + 0.5, gy + 1.05, z + 0.5];
          }
        }
      }
      if (best) return best;
    }
    return [...base];
  }

  /**
   * 清理出生点附近的树干与树冠，保证首屏视野开阔。
   * 只移除原木与树叶，不破坏地表。
   */
  clearSpawnGlade(x, z, radius = 4, height = 9) {
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const wx = cx + dx;
        const wz = cz + dz;
        const gy = this.sampler.column(wx, wz).height;
        for (let oy = 1; oy <= height; oy++) {
          const id = this.getBlock(wx, gy + oy, wz);
          if (id <= 0) continue;
          const b = this.registry.blocks[id];
          if (b && (b.name === 'log' || b.name === 'leaves')) {
            this.setBlock(wx, gy + oy, wz, 'air');
          }
        }
      }
    }
  }

  /* ---------------- 存档 ---------------- */
  serializeEdits() {
    const out = [];
    for (const [key, map] of this.edits) {
      const [cx, cz] = key.split(',').map(Number);
      for (const [index, name] of map) {
        const y = Math.floor(index / CS2);
        const rem = index % CS2;
        const z = Math.floor(rem / CS);
        const x = rem % CS;
        out.push([cx * CS + x, y, cz * CS + z, name]);
      }
    }
    return out;
  }

  loadEdits(list) {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!Array.isArray(item) || item.length < 4) continue;
      const [x, y, z, name] = item;
      const cx = Math.floor(x / CS);
      const cz = Math.floor(z / CS);
      const key = this.chunkKey(cx, cz);
      let map = this.edits.get(key);
      if (!map) { map = new Map(); this.edits.set(key, map); }
      const lx = ((x % CS) + CS) % CS;
      const lz = ((z % CS) + CS) % CS;
      map.set(y * CS2 + lz * CS + lx, String(name));
    }
  }

  clear() {
    this.chunks.clear();
    this.generatedCount = 0;
    this.spawnPoint = null;
  }

  /** 解除全部网格缓存（热重载 / 渲染距离变化） */
  markAllDirty() {
    for (const c of this.chunks.values()) c.meshDirty = true;
  }

  removeFarChunks(cameraX, cameraZ, maxDist) {
    for (const [key, c] of this.chunks) {
      const dx = (c.cx + 0.5) * CS - cameraX;
      const dz = (c.cz + 0.5) * CS - cameraZ;
      if (Math.hypot(dx, dz) > maxDist + CS * 2) {
        this.chunks.delete(key);
      }
    }
  }
}
