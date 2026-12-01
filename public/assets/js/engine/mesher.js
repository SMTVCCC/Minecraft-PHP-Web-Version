const FACES = [
  {
    name: 'east', normal: [1, 0, 0], shade: 0.78,
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uvs: [[0, 1], [1, 1], [1, 0], [0, 0]],
  },
  {
    name: 'west', normal: [-1, 0, 0], shade: 0.78,
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uvs: [[0, 1], [1, 1], [1, 0], [0, 0]],
  },
  {
    name: 'top', normal: [0, 1, 0], shade: 1,
    corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    uvs: [[0, 0], [0, 1], [1, 1], [1, 0]],
  },
  {
    name: 'bottom', normal: [0, -1, 0], shade: 0.55,
    corners: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]],
    uvs: [[0, 0], [0, 1], [1, 1], [1, 0]],
  },
  {
    name: 'south', normal: [0, 0, 1], shade: 0.68,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uvs: [[0, 1], [1, 1], [1, 0], [0, 0]],
  },
  {
    name: 'north', normal: [0, 0, -1], shade: 0.68,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uvs: [[0, 1], [1, 1], [1, 0], [0, 0]],
  },
];

const FACE_INDEX = { east: 0, west: 1, top: 2, bottom: 3, south: 4, north: 5 };
const AO_FACTORS = [0.55, 0.72, 0.86, 1];
const CROSS_UV = [[0, 0], [0, 1], [1, 1], [1, 0]];

class MeshBuffer {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.lights = [];
    this.indices = [];
    this.count = 0;
  }

  quad(points, uvBox, light, flip = false) {
    const base = this.count;
    for (let i = 0; i < 4; i++) {
      const p = points[i];
      this.positions.push(p[0], p[1], p[2]);
      const uv = uvBox[i];
      this.uvs.push(uv[0], uv[1]);
      this.lights.push(light);
      this.count++;
    }
    if (flip) this.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  finalize() {
    if (!this.count) return null;
    return {
      positions: new Float32Array(this.positions),
      uvs: new Float32Array(this.uvs),
      lights: new Float32Array(this.lights),
      indices: new Uint32Array(this.indices),
      count: this.count,
    };
  }
}

export function buildChunkMesh(world, registry, atlas, chunk, settings = {}) {
  const opaque = new MeshBuffer();
  const cutout = new MeshBuffer();
  const transparent = new MeshBuffer();
  const blocks = chunk.blocks;
  const baseX = chunk.cx * 16;
  const baseZ = chunk.cz * 16;
  const smooth = settings.smoothLighting !== false;

  const blockAt = (lx, y, lz) => {
    const wx = baseX + lx;
    const wz = baseZ + lz;
    return world.getBlock(wx, y, wz, true);
  };
  const isOpaque = (wx, y, wz) => {
    const b = world.getBlock(wx, y, wz, true);
    return !!(b && b.opaque);
  };

  for (let y = 0; y < 128; y++) {
    for (let lz = 0; lz < 16; lz++) {
      for (let lx = 0; lx < 16; lx++) {
        const id = blocks[(y * 16 + lz) * 16 + lx];
        if (!id) continue;
        const block = registry.byId(id);
        if (!block || block.name === 'air') continue;
        const wx = baseX + lx;
        const wz = baseZ + lz;

        if (block.cross) {
          addCross(cutout, atlas, block, wx, y, wz);
          continue;
        }

        const target = block.transparent ? transparent : (block.cutout ? cutout : opaque);
        for (const face of FACES) {
          const nx = wx + face.normal[0];
          const ny = y + face.normal[1];
          const nz = wz + face.normal[2];
          const neighbor = world.getBlock(nx, ny, nz, true);
          if (!isFaceVisible(block, neighbor)) continue;

          const uvs = atlas.getUV(block.tiles[FACE_INDEX[face.name]]);
          const uvBox = face.uvs.map(([u, v]) => [uvs[0] + u * (uvs[2] - uvs[0]), uvs[1] + v * (uvs[3] - uvs[1])]);
          const points = [];
          let lightSum = 0;
          for (const corner of face.corners) {
            const x = wx + corner[0];
            let yy = y + corner[1];
            const z = wz + corner[2];
            if (block.liquid && corner[1] === 1) {
              const above = world.getBlock(wx, y + 1, wz, true);
              if (!above || above.name !== block.name) yy -= 0.12;
            }
            points.push([x, yy, z]);
            let ao = 1;
            if (smooth && block.opaque) {
              ao = computeAO(world, wx, y, wz, face, corner, isOpaque);
            }
            lightSum += face.shade * ao;
          }
          target.quad(points, uvBox, Math.min(1, lightSum / 4));
        }
      }
    }
  }

  return {
    opaque: opaque.finalize(),
    cutout: cutout.finalize(),
    transparent: transparent.finalize(),
  };
}

function isFaceVisible(block, neighbor) {
  if (!neighbor || neighbor.name === 'air') return true;
  if (neighbor.name === block.name) return block.liquid ? false : block.cutout ? false : false;
  if (neighbor.opaque) return false;
  if (block.liquid && neighbor.liquid) return false;
  if (block.cutout && neighbor.cutout) return true;
  return true;
}

function computeAO(world, wx, y, wz, face, corner, isOpaque) {
  const [nx, ny, nz] = face.normal;
  let sx = 0, sy = 0, sz = 0;
  let ax = 0, ay = 0, az = 0;
  if (nx !== 0) {
    sy = corner[1] ? 1 : -1;
    sz = corner[2] ? 1 : -1;
    ax = 0; ay = sy; az = 0;
    const bx = 0, by = 0, bz = sz;
    const s1 = isOpaque(wx + nx + ax, y + ay, wz + nz + az);
    const s2 = isOpaque(wx + nx + bx, y + by, wz + nz + bz);
    const cc = isOpaque(wx + nx + ax + bx, y + ay + by, wz + nz + az + bz);
    return AO_FACTORS[(s1 && s2) ? 0 : 3 - ((s1 ? 1 : 0) + (s2 ? 1 : 0) + (cc ? 1 : 0))];
  }
  if (ny !== 0) {
    sx = corner[0] ? 1 : -1;
    sz = corner[2] ? 1 : -1;
    const s1 = isOpaque(wx + sx, y + ny, wz);
    const s2 = isOpaque(wx, y + ny, wz + sz);
    const cc = isOpaque(wx + sx, y + ny, wz + sz);
    return AO_FACTORS[(s1 && s2) ? 0 : 3 - ((s1 ? 1 : 0) + (s2 ? 1 : 0) + (cc ? 1 : 0))];
  }
  sx = corner[0] ? 1 : -1;
  sy = corner[1] ? 1 : -1;
  const s1 = isOpaque(wx + sx, y, wz + nz);
  const s2 = isOpaque(wx, y + sy, wz + nz);
  const cc = isOpaque(wx + sx, y + sy, wz + nz);
  return AO_FACTORS[(s1 && s2) ? 0 : 3 - ((s1 ? 1 : 0) + (s2 ? 1 : 0) + (cc ? 1 : 0))];
}

function addCross(buffer, atlas, block, wx, y, wz) {
  const uv = atlas.getUV(block.tiles[0]);
  const uvBox = CROSS_UV.map(([u, v]) => [uv[0] + u * (uv[2] - uv[0]), uv[1] + v * (uv[3] - uv[1])]);
  const a = 0.15, b = 0.85;
  buffer.quad([
    [wx + a, y, wz + a], [wx + a, y + 1, wz + a], [wx + b, y + 1, wz + b], [wx + b, y, wz + b],
  ], uvBox, 1);
  buffer.quad([
    [wx + b, y, wz + a], [wx + b, y + 1, wz + a], [wx + a, y + 1, wz + b], [wx + a, y, wz + b],
  ], uvBox, 1);
}

export { FACES };
