// VoxelCraft World: block store + chunk utilities.
//
// World is 512 (x) x 128 (y) x 512 (z) in v1, divided into 16x16x16
// chunks. Blocks are stored in a flat Uint8Array (8-bit ids, enough for
// up to 256 block types).
import { BLOCKS, blockById, AIR } from '../blocks/registry.js';

export const WORLD_W = 512, WORLD_H = 128, WORLD_D = 512;
export const CHUNK = 16;

// Chunk key packed into a single integer: cx | (cy << 8) | (cz << 16)
export function chunkIndex(cx, cy, cz) {
  return [cx, cy, cz];
}

export function chunkWorld(cx, cy, cz) {
  return [cx * CHUNK, cy * CHUNK, cz * CHUNK];
}

export class World {
  constructor({ width = WORLD_W, height = WORLD_H, depth = WORLD_D }) {
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.data = new Uint8Array(width * height * depth);
    this.registry = null; // set by ModRegistry

    this._cx = Math.floor(width / CHUNK);
    this._cy = Math.floor(height / CHUNK);
    this._cz = Math.floor(depth / CHUNK);
    this._version = 0;
  }

  _index(x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= this.width || y >= this.height || z >= this.depth) return -1;
    return (y * this.depth + z) * this.width + x;
  }

  getBlock(x, y, z) {
    const i = this._index(x, y, z);
    return i < 0 ? 0 : this.data[i];
  }

  setBlock(x, y, z, id) {
    const i = this._index(x, y, z);
    if (i < 0) return false;
    if (id < 0 || id > 255) id = 0;
    this.data[i] = id & 0xff;
    this._version++;
    return true;
  }

  getBlockName(x, y, z) {
    const id = this.getBlock(x, y, z);
    if (!this.registry) return 'unknown';
    const b = this.registry.blockById(id);
    return b ? b.name : 'unknown';
  }

  fill(region, id) {
    const [x0, y0, z0, x1, y1, z1] = region;
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++)
          this.setBlock(x, y, z, id);
  }

  // Iterate every chunk as [cx, cy, cz]
  *eachChunk() {
    for (let cy = 0; cy < this._cy; cy++)
      for (let cz = 0; cz < this._cz; cz++)
        for (let cx = 0; cx < this._cx; cx++)
          yield [cx, cy, cz];
  }

  chunkCount() { return this._cx * this._cy * this._cz; }

  // Serialize to compact JSON (for save/load)
  serialize() {
    return {
      width: this.width, height: this.height, depth: this.depth,
      // base64-encoded data
      data: btoa(String.fromCharCode(...this.data)),
      version: this._version,
    };
  }

  static deserialize(obj) {
    const w = new World({ width: obj.width, height: obj.height, depth: obj.depth });
    const bin = atob(obj.data);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    w.data = buf;
    w._version = obj.version ?? 0;
    return w;
  }
}

export { BLOCKS, blockById, AIR };
