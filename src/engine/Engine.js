// VoxelCraft engine: Three.js renderer + chunk meshing + lighting.
//
// The world is divided into 16x16x16 chunks (the bottom Y layer). Each chunk
// owns a Three.js Mesh with two geometries: opaque and translucent. Dirty
// chunks are rebuilt lazily with a 4-chunks-per-frame budget.
import * as THREE from 'three';
import { chunkIndex, chunkWorld } from '../world/World.js';

export class Engine {
  constructor({ canvas, world, settings, fogDistance }) {
    this.world = world;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      settings.fov, canvas.clientWidth / canvas.clientHeight, 0.1, 1000,
    );
    this.scene.add(this.camera);

    this.chunksGroup = new THREE.Group();
    this.scene.add(this.chunksGroup);
    this.entitiesGroup = new THREE.Group();
    this.scene.add(this.entitiesGroup);

    this.sky = this._makeSky(settings.dayNight);
    this.scene.add(this.sky);

    this.sun = new THREE.DirectionalLight(0xffffff, 1.0);
    this.sun.position.set(50, 50, 0);
    this.scene.add(this.sun);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.7);
    this.scene.add(this.ambient);

    this.scene.fog = new THREE.Fog(0x87ceeb, 0, fogDistance ?? 100);

    // Per-chunk mesh state: key -> { opaque: Mesh|null, trans: Mesh|null }
    this.chunkMeshes = new Map();
    this.dirtyChunks = new Set();
    this.dirtyBudget = 4;

    // Lighting clock (hours 0-24, advance slowly)
    this.worldTimeH = 10.0;

    this._resize();
    window.addEventListener('resize', () => this._resize());

    this._input = this._makeInput();
    this._raf = null;
    this._lastFrame = 0;
    this._frameCapMs = 0; // 0 = unlimited
    this._applySettings();
  }

  _resize() {
    const c = this.renderer.domElement;
    this.renderer.setSize(c.clientWidth, c.clientHeight, false);
    this.camera.aspect = c.clientWidth / c.clientHeight;
    this.camera.updateProjectionMatrix();
  }

  _applySettings() {
    const s = this.settings;
    this._frameCapMs = s.frameCap > 0 ? 1000 / s.frameCap : 0;
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.scene.fog.near = 0;
    this.scene.fog.far = s.renderDistance * 16;
    this.sun.intensity = 0.8 + s.brightness * 0.4;
    this.ambient.intensity = 0.4 + s.brightness * 0.4;
  }

  _makeSky(dayNight) {
    // Big sphere with sky gradient. We keep a solid color that's updated in tick.
    const g = new THREE.SphereGeometry(500, 16, 16);
    const m = new THREE.MeshBasicMaterial({ color: 0x87ceeb, side: THREE.BackSide, fog: false });
    const sky = new THREE.Mesh(g, m);
    sky.userData.dayNight = dayNight;
    return sky;
  }

  _makeInput() {
    const el = this.renderer.domElement;
    const keys = {};
    el.addEventListener('click', () => el.requestPointerLock());
    document.addEventListener('keydown', (e) => {
      keys[e.code] = true;
      if (e.code === 'KeyF') this._onFlyToggle?.();
      if (e.code === 'KeyE') this._onInventory?.();
      if (e.code === 'Escape') this._onPause?.();
      if (e.code === 'Slash') this._onChat?.();
      const numMatch = e.code.match(/^Digit(\d)$/);
      if (numMatch) this._onSlotSelect?.(parseInt(numMatch[1], 10) - 1);
    });
    document.addEventListener('keyup', (e) => { keys[e.code] = false; });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === el) {
        this._yaw -= e.movementX * 0.0022;
        this._pitch -= e.movementY * 0.0022;
        this._pitch = Math.max(-1.55, Math.min(1.55, this._pitch));
      }
    });
    el.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== el) return;
      if (e.button === 0) this._onLeftDown?.();
      if (e.button === 2) this._onRightClick?.();
    });
    el.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._onLeftUp?.();
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      const d = e.deltaY > 0 ? 1 : -1;
      this._onWheelSelect?.(d);
    });
    return { keys };
  }

  get yaw() { return this._yaw ?? 0; }
  get pitch() { return this._pitch ?? 0; }

  // Called by Player to register mouse-look
  bindPlayerControls(player) {
    this._onFlyToggle = () => player.toggleFly();
    this._onInventory = () => this._onInventory?.();
    this._onLeftDown = () => player.leftClick();
    this._onLeftUp = () => player.stopLeft();
    this._onRightClick = () => player.rightClick();
    this._onSlotSelect = (i) => player.selectSlot(i);
    this._onWheelSelect = (d) => player.selectSlot(player.selectedSlot + d);
    this._yaw = player.yaw;
    this._pitch = player.pitch;
    player.onLookDelta = (dyaw, dpitch) => {
      this._yaw += dyaw;
      this._pitch = Math.max(-1.55, Math.min(1.55, this._pitch + dpitch));
    };
  }

  markChunkDirty(cx, cy, cz) {
    this.dirtyChunks.add(chunkIndex(cx, cy, cz));
  }

  _updateChunks() {
    if (this.dirtyChunks.size === 0) return;
    // Sort by camera distance
    const keys = [...this.dirtyChunks];
    const cam = this.camera.position;
    keys.sort((a, b) => {
      const [ax, ay, az] = this._keyToCoords(a);
      const [bx, by, bz] = this._keyToCoords(b);
      const da = (ax - cam.x) ** 2 + (ay - cam.y) ** 2 + (az - cam.z) ** 2;
      const db = (bx - cam.x) ** 2 + (by - cam.y) ** 2 + (bz - cam.z) ** 2;
      return da - db;
    });
    const n = Math.min(this.dirtyBudget, keys.length);
    for (let i = 0; i < n; i++) {
      const key = keys[i];
      this.dirtyChunks.delete(key);
      this._rebuildChunkByKey(key);
    }
  }

  _keyToCoords(key) {
    return [key[0], key[1], key[2]];
  }

  _rebuildChunkByKey(key) {
    const [cx, cy, cz] = key;
    const old = this.chunkMeshes.get(key);
    if (old) {
      if (old.opaque) { this.chunksGroup.remove(old.opaque); old.opaque.geometry.dispose(); old.opaque.material.dispose(); }
      if (old.trans)  { this.chunksGroup.remove(old.trans);  old.trans.geometry.dispose();  old.trans.material.dispose(); }
    }
    const { opaque, trans } = this._buildChunkMesh(cx, cy, cz);
    const entry = { opaque, trans };
    if (opaque) this.chunksGroup.add(opaque);
    if (trans) this.chunksGroup.add(trans);
    this.chunkMeshes.set(key, entry);
  }

  _buildChunkMesh(cx, cy, cz) {
    const world = this.world;
    const registry = world.registry;
    const opaque = { positions: [], normals: [], uvs: [], indices: [] };
    const trans =  { positions: [], normals: [], uvs: [], indices: [] };
    const C = 16;
    const baseX = cx * C, baseY = cy * C, baseZ = cz * C;

    // Per-face tile index for a block id (using registry.tileMap)
    const tileIndex = (block, face) => {
      if (!registry?.tileMap) return 0;
      const name = face === 'top' ? (block.texTop ?? block.tex)
                  : face === 'bottom' ? (block.texBottom ?? block.tex)
                  : block.tex;
      return registry.tileMap[name] ?? 0;
    };

    // Per-normal face corner (unit-cube corner coords)
    const CORNER = {
      '+x':  [[1,0,1],[1,0,0],[1,1,0],[1,1,1]],
      '-x':  [[0,0,0],[0,0,1],[0,1,1],[0,1,0]],
      '+y':  [[0,1,0],[0,1,1],[1,1,1],[1,1,0]],
      '-y':  [[0,0,0],[0,0,1],[1,0,1],[1,0,0]],
      '+z':  [[0,0,1],[1,0,1],[1,1,1],[0,1,1]],
      '-z':  [[1,0,0],[0,0,0],[0,1,0],[1,1,0]],
    };
    const UV = {
      // u,v per corner (0..1 tile-local). Top/bottom/side each have 4 corners.
      '+x':  [[0,0],[1,0],[1,1],[0,1]],
      '-x':  [[1,0],[0,0],[0,1],[1,1]],
      '+y':  [[0,0],[0,1],[1,1],[1,0]],
      '-y':  [[0,0],[0,1],[1,1],[1,0]],
      '+z':  [[0,0],[1,0],[1,1],[0,1]],
      '-z':  [[1,0],[0,0],[0,1],[1,1]],
    };
    const ATLAS_TILE = 1/4; // 4x4 atlas

    const addFace = (wx, wy, wz, n, tile, target) => {
      const key = (n[1] > 0 ? '+y' : n[1] < 0 ? '-y' : n[0] > 0 ? '+x' : n[0] < 0 ? '-x' : n[2] > 0 ? '+z' : '-z');
      const cs = CORNER[key], us = UV[key];
      const tx = (tile % 4) * ATLAS_TILE;
      const ty = 1 - (Math.floor(tile / 4) * ATLAS_TILE + ATLAS_TILE);
      const base = target.positions.length / 3;
      for (let i = 0; i < 4; i++) {
        target.positions.push(wx + cs[i][0], wy + cs[i][1], wz + cs[i][2]);
        target.normals.push(n[0], n[1], n[2]);
        target.uvs.push(tx + us[i][0] * ATLAS_TILE, ty + us[i][1] * ATLAS_TILE);
      }
      target.indices.push(base, base+1, base+2, base, base+2, base+3);
    };

    const NORMALS = [
      { n: [0, 1, 0],  face: 'top' },
      { n: [0,-1, 0],  face: 'bottom' },
      { n: [1, 0, 0],  face: 'side' },
      { n: [-1,0, 0],  face: 'side' },
      { n: [0, 0, 1],  face: 'side' },
      { n: [0, 0,-1],  face: 'side' },
    ];

    for (let x = 0; x < C; x++) {
      for (let y = 0; y < C; y++) {
        for (let z = 0; z < C; z++) {
          const wx = baseX + x, wy = baseY + y, wz = baseZ + z;
          const id = world.getBlock(wx, wy, wz);
          if (id === 0) continue;
          const b = registry?.blockById?.(id);
          const isTrans = b?.trans ?? false;
          const target = isTrans ? trans : opaque;

          for (const f of NORMALS) {
            const nid = world.getBlock(wx + f.n[0], wy + f.n[1], wz + f.n[2]);
            let emit;
            if (nid === 0) emit = true;
            else {
              const nb = registry?.blockById?.(nid);
              if (!nb) { emit = true; continue; }
              if (isTrans) emit = nb.name !== b.name;
              else emit = nb.trans;
            }
            if (!emit) continue;
            const tile = tileIndex(b, f.face);
            addFace(wx, wy, wz, f.n, tile, target);
          }
        }
      }
    }

    const make = (data, material) => {
      if (data.positions.length === 0) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
      g.setIndex(data.indices);
      return new THREE.Mesh(g, material);
    };
    const opaqueMesh = make(opaque, this._opaqueMat);
    const transMesh = make(trans, this._transMat);
    if (opaqueMesh) opaqueMesh.position.set(baseX, baseY, baseZ);
    if (transMesh) transMesh.position.set(baseX, baseY, baseZ);
    return { opaque: opaqueMesh, trans: transMesh };
  }

  _opaqueMat = null;
  _transMat = null;

  initMaterials() {
    this._opaqueMat = new THREE.MeshLambertMaterial({ map: this._atlasTexture, vertexColors: false });
    this._transMat = new THREE.MeshLambertMaterial({
      map: this._atlasTexture, transparent: true, opacity: 0.9, alphaTest: 0.1,
    });
  }

  setAtlasTexture(tex) {
    this._atlasTexture = tex;
    this.initMaterials();
  }

  updateLighting() {
    if (!this.settings.dayNight) {
      this.scene.fog.color.set(0x87ceeb);
      this.sky.material.color.set(0x87ceeb);
      this.sun.intensity = 1.0;
      this.ambient.intensity = 0.7;
      return;
    }
    // t = hours 0-24
    const ang = (this.worldTimeH / 24) * Math.PI * 2 - Math.PI / 2;
    const sunY = Math.sin(ang);
    const sunX = Math.cos(ang);
    this.sun.position.set(sunX * 50, Math.max(sunY, -0.5) * 50 + 5, 0);
    const dayness = Math.max(0, sunY);
    this.scene.fog.color.setHSL(0.6, 0.6, 0.05 + dayness * 0.55);
    this.sky.material.color.copy(this.scene.fog.color);
    this.sun.intensity = 0.1 + dayness * (0.7 + this.settings.brightness * 0.4);
    this.ambient.intensity = 0.15 + dayness * (0.4 + this.settings.brightness * 0.4);
  }

  startLoop() {
    const loop = (t) => {
      if (this._frameCapMs > 0) {
        const dt = t - this._lastFrame;
        if (dt < this._frameCapMs) {
          this._raf = requestAnimationFrame(loop);
          return;
        }
        this._lastFrame = t - (dt % this._frameCapMs);
      } else {
        this._lastFrame = t;
      }
      this.update();
      this._updateChunks();
      this.updateLighting();
      this.renderer.render(this.scene, this.camera);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stopLoop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; }

  update() {
    this.worldTimeH = (this.worldTimeH + 0.0005) % 24;
  }

  addEntityMesh(mesh) { this.entitiesGroup.add(mesh); }
  removeEntityMesh(mesh) { this.entitiesGroup.remove(mesh); }

  getBlockAt(x, y, z) { return this.world.getBlock(x, y, z); }
  setBlock(x, y, z, id) {
    const ok = this.world.setBlock(x, y, z, id);
    if (ok) this.markChunkDirty(x >> 4, y >> 4, z >> 4);
    return ok;
  }

  // Raycast from camera into the world. Returns {x,y,z, face} or null.
  raycast(maxDist = 5) {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation).normalize();
    const step = 0.05;
    let px = origin.x, py = origin.y, pz = origin.z;
    for (let d = 0; d < maxDist; d += step) {
      px = origin.x + dir.x * d;
      py = origin.y + dir.y * d;
      pz = origin.z + dir.z * d;
      const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
      if (this.world.getBlock(ix, iy, iz) !== 0) {
        const prevX = Math.floor(origin.x + dir.x * Math.max(0, d - step));
        const prevY = Math.floor(origin.y + dir.y * Math.max(0, d - step));
        const prevZ = Math.floor(origin.z + dir.z * Math.max(0, d - step));
        return {
          x: ix, y: iy, z: iz,
          face: [ix - prevX, iy - prevY, iz - prevZ],
        };
      }
    }
    return null;
  }
}
