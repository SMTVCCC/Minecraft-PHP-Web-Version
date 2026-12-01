/**
 * 区块网格构建：面剔除、环境光遮蔽（AO）、贴图 UV。
 */
import { CHUNK_SIZE, WORLD_HEIGHT } from './world.js';
import { Flags } from './blocks.js';

const CS = CHUNK_SIZE;

// 每个面的四个顶点（相对方块原点），UV 映射，法线，光照系数
const FACES = [
  {
    // +X
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    normal: [1, 0, 0],
    shade: 0.76,
    aoAxes: [[0, 0, 1], [0, 1, 0]],
  },
  {
    // -X
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    normal: [-1, 0, 0],
    shade: 0.76,
    aoAxes: [[0, 0, 1], [0, 1, 0]],
  },
  {
    // +Y
    corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    uv: [[0, 0], [0, 1], [1, 1], [1, 0]],
    normal: [0, 1, 0],
    shade: 1.0,
    aoAxes: [[1, 0, 0], [0, 0, 1]],
  },
  {
    // -Y
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
    normal: [0, -1, 0],
    shade: 0.5,
    aoAxes: [[1, 0, 0], [0, 0, 1]],
  },
  {
    // +Z
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    normal: [0, 0, 1],
    shade: 0.64,
    aoAxes: [[1, 0, 0], [0, 1, 0]],
  },
  {
    // -Z
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    normal: [0, 0, -1],
    shade: 0.64,
    aoAxes: [[1, 0, 0], [0, 1, 0]],
  },
];

const AO_LEVELS = [0.55, 0.7, 0.85, 1.0];

function solidForAO(world, x, y, z) {
  if (y < 0) return true;
  if (y >= WORLD_HEIGHT) return false;
  const id = world.getBlock(x, y, z);
  if (id <= 0) return false;
  const b = world.registry.blocks[id];
  return !!(b.flags & Flags.SOLID) && !!(b.flags & Flags.OPAQUE);
}

class MeshBuffer {
  constructor() {
    this.verts = [];
    this.indices = [];
  }
  addQuad(points, uvs, light, tileIndex, atlas) {
    const base = this.verts.length / 6;
    const [u0, v0, u1, v1] = atlas.getUV(tileIndex);
    for (let i = 0; i < 4; i++) {
      const p = points[i];
      const uv = uvs[i];
      const u = u0 + (u1 - u0) * uv[0];
      const v = v0 + (v1 - v0) * uv[1];
      this.verts.push(p[0], p[1], p[2], u, v, light[i]);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  isEmpty() {
    return this.indices.length === 0;
  }
  finalize() {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint32Array(this.indices),
      vertexCount: this.verts.length / 6,
      indexCount: this.indices.length,
    };
  }
}

/**
 * 构建区块的三个渲染批次。
 */
export function buildChunkMesh(world, registry, atlas, chunk, options = {}) {
  const smoothLighting = options.smoothLighting !== false;
  const opaque = new MeshBuffer();
  const cutout = new MeshBuffer();
  const transparent = new MeshBuffer();
  const blocks = chunk.blocks;
  const ox = chunk.cx * CS;
  const oz = chunk.cz * CS;

  for (let y = 0; y < WORLD_HEIGHT; y++) {
    for (let z = 0; z < CS; z++) {
      for (let x = 0; x < CS; x++) {
        const id = blocks[y * 256 + z * 16 + x];
        if (id === 0) continue;
        const block = registry.blocks[id];
        if (!block || block.renderType === 'none') continue;

        const wx = ox + x;
        const wz = oz + z;

        if (block.renderType === 'cross') {
          addCross(cutout, atlas, block, wx, y, wz);
          continue;
        }

        const buffer = block.cutout ? cutout : (block.transparent || block.liquid) ? transparent : opaque;
        const isLiquid = block.liquid;
        const topH = isLiquid ? 0.88 : 1;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = wx + face.normal[0];
          const ny = y + face.normal[1];
          const nz = wz + face.normal[2];
          const nid = world.getBlock(nx, ny, nz);
          if (nid > 0) {
            const nb = registry.blocks[nid];
            if (!nb) continue;
            if (nb.flags & Flags.OPAQUE) continue;
            if (nid === id) continue;
            if (block.liquid && nb.liquid) continue;
          } else if (nid < 0) {
            // 未加载的邻居，暂时跳过面，加载后重新构建
            continue;
          }

          const pts = [];
          const lights = [];
          for (let v = 0; v < 4; v++) {
            const c = face.corners[v];
            const py = c[1] === 1 ? y + topH : y;
            pts.push([wx + c[0], py, wz + c[2]]);
            let shade = face.shade;
            if (block.light > 0) {
              shade = 1;
            } else if (smoothLighting) {
              const ao = computeAO(world, wx, y, wz, face, c);
              shade *= AO_LEVELS[ao];
            }
            lights.push(shade);
          }
          buffer.addQuad(pts, face.uv, lights, block.tileIndex[f], atlas);
        }
      }
    }
  }

  return {
    opaque: opaque.isEmpty() ? null : opaque.finalize(),
    cutout: cutout.isEmpty() ? null : cutout.finalize(),
    transparent: transparent.isEmpty() ? null : transparent.finalize(),
  };
}

function computeAO(world, bx, by, bz, face, corner) {
  const [a1, a2] = face.aoAxes;
  const n = face.normal;
  const s1 = corner[0] === 1 ? 1 : -1;
  const s2 = corner[1] === 1 ? 1 : -1;
  const s3 = corner[2] === 1 ? 1 : -1;

  // 映射到两个切向轴
  let u1x = 0, u1y = 0, u1z = 0, u2x = 0, u2y = 0, u2z = 0;
  if (a1[0]) { u1x = s1; } else if (a1[1]) { u1y = s2; } else { u1z = s3; }
  if (a2[0]) { u2x = s1; } else if (a2[1]) { u2y = s2; } else { u2z = s3; }

  const x = bx + n[0], y = by + n[1], z = bz + n[2];
  const side1 = solidForAO(world, x + u1x, y + u1y, z + u1z);
  const side2 = solidForAO(world, x + u2x, y + u2y, z + u2z);
  const cornerSolid = solidForAO(world, x + u1x + u2x, y + u1y + u2y, z + u1z + u2z);
  if (side1 && side2) return 0;
  return 3 - ((side1 ? 1 : 0) + (side2 ? 1 : 0) + (cornerSolid ? 1 : 0));
}

function addCross(buffer, atlas, block, wx, y, wz) {
  const tile = block.tileIndex[0];
  const light = block.light > 0 ? 1 : 0.95;
  const a = 0.12;
  const b = 0.88;
  const quads = [
    {
      pts: [
        [wx + a, y, wz + a],
        [wx + b, y, wz + b],
        [wx + b, y + 1, wz + b],
        [wx + a, y + 1, wz + a],
      ],
      uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    },
    {
      pts: [
        [wx + b, y, wz + a],
        [wx + a, y, wz + b],
        [wx + a, y + 1, wz + b],
        [wx + b, y + 1, wz + a],
      ],
      uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
    },
  ];
  for (const q of quads) {
    buffer.addQuad(q.pts, q.uv, [light, light, light, light], tile, atlas);
  }
}
