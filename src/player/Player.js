// Player: local input, physics, block interaction.
import { blockById, AIR } from '../blocks/registry.js';

export class Player {
  constructor({ pos, world, engine, creative = true, health = 20, hunger = 20 }) {
    this.pos = { ...pos };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.fly = false;
    this.creative = creative;
    this.health = health;
    this.maxHealth = health;
    this.hunger = hunger;
    this.maxHunger = hunger;
    this.air = 0;
    this.sprinting = false;
    this.selectedSlot = 0;
    this.inventory = new Array(36).fill(null);
    this.hotbarSize = 9;
    this.world = world;
    this.engine = engine;
    this._lastBlockEditAt = 0;
    this._fallStartY = null;
    this._breaking = null; // { x,y,z, started, need }
    this.onLookDelta = null; // set by engine

    // Initial items: give player some blocks to start
    this.inventory[0] = { id: 1, count: 64 };
    this.inventory[1] = { id: 5, count: 64 };
    this.inventory[2] = { id: 6, count: 64 };
    this.inventory[3] = { id: 2, count: 64 };
  }

  attachToEngine() {
    this.engine.bindPlayerControls(this);
    // Give some items to creative slot (hotbar)
    if (this.creative) {
      for (let i = 0; i < 9; i++) {
        if (!this.inventory[i]) this.inventory[i] = { id: [1,5,6,2,8,10,9,4,11][i], count: 64 };
      }
    }
  }

  toggleFly() {
    this.fly = !this.fly;
    if (this.fly) this.vel.y = 0;
  }

  // 20 Hz raycast target
  _getTarget() {
    return this.engine.raycast(5);
  }

  leftClick() {
    if (this.fly) return; // no break in fly
    const t = this._getTarget();
    if (!t) return;
    const now = performance.now();
    if (now - this._lastBlockEditAt < 250) return;
    const b = blockById(this.world.getBlock(t.x, t.y, t.z));
    if (!b || b.id === 12) return; // bedrock unbreakable
    // Start or continue breaking
    if (this._breaking && this._breaking.x === t.x && this._breaking.y === t.y && this._breaking.z === t.z) {
      this._breaking.held = true;
      return;
    }
    this._breaking = {
      x: t.x, y: t.y, z: t.z,
      started: now,
      need: (b.hard ?? 1) * 1000,
      held: true,
    };
  }

  // Called continuously while mouse down
  holdLeft() {
    if (!this._breaking) return;
    const now = performance.now();
    const b = this._breaking;
    if ((now - b.started) >= b.need) {
      this.world.setBlock(b.x, b.y, b.z, 0);
      this._breaking = null;
      this._lastBlockEditAt = now;
    }
  }

  stopLeft() {
    this._breaking = null;
  }

  rightClick() {
    const t = this._getTarget();
    if (!t) return;
    const now = performance.now();
    if (now - this._lastBlockEditAt < 250) return;
    const [dx, dy, dz] = t.face;
    const px = t.x + dx, py = t.y + dy, pz = t.z + dz;
    if (px < 0 || py < 0 || pz < 0 ||
        px >= this.world.width || py >= this.world.height || pz >= this.world.depth) return;
    // Don't place inside the player's AABB
    const p = this.pos;
    const inAABB = px + 1 > p.x - 0.3 && px < p.x + 0.3 &&
                    pz + 1 > p.z - 0.3 && pz < p.z + 0.3 &&
                    py + 1 > p.y && py < p.y + 1.8;
    if (!inAABB) {
      const sel = this.inventory[this.selectedSlot];
      if (sel && sel.count > 0) {
        this.world.setBlock(px, py, pz, sel.id);
        sel.count--;
        if (sel.count === 0) this.inventory[this.selectedSlot] = null;
      }
    }
    this._lastBlockEditAt = now;
  }

  // Fixed step 1/60 s physics
  onTick(dt) {
    const keys = this.engine._input.keys;
    const speed = this.fly ? 6 : (this.sprinting ? 6.5 : 4.5);

    // Movement
    let mx = 0, mz = 0;
    if (keys['KeyW']) mz -= 1;
    if (keys['KeyS']) mz += 1;
    if (keys['KeyA']) mx -= 1;
    if (keys['KeyD']) mx += 1;
    const len = Math.hypot(mx, mz) || 1;
    mx /= len; mz /= len;

    this.sprinting = keys['ShiftLeft'] && !this.fly && (mx !== 0 || mz !== 0);

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const wx = mx * cy + mz * sy;
    const wz = mz * cy - mx * sy;

    this.vel.x = wx * speed;
    this.vel.z = wz * speed;
    if (this.fly) {
      this.vel.y = 0;
      if (keys['Space']) this.vel.y = speed;
      if (keys['ShiftLeft']) this.vel.y = -speed;
    } else {
      this.vel.y -= 25 * dt; // gravity
      if (keys['Space'] && this.onGround) {
        this.vel.y = 8.5;
        this.onGround = false;
      }
    }

    // Integrate
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    // Collision: 3-axis sweep
    this._collideAxis('x');
    this._collideAxis('y');
    this._collideAxis('z');

    // Ground check
    this.onGround = this._collideAxis('y', true);

    // Fall damage
    if (!this.fly && this.onGround && this._fallStartY !== null) {
      const fall = this._fallStartY - this.pos.y;
      if (fall > 4 && !this.creative) {
        this.health = Math.max(0, this.health - (fall - 4) * 2);
      }
      this._fallStartY = null;
    }
    if (this.vel.y < -10 && this._fallStartY === null) this._fallStartY = this.pos.y;

    // Hunger drain
    if (!this.fly && this.sprinting) this.hunger = Math.max(0, this.hunger - 0.05 * dt);
    if (this.hunger === 0 && this.health > 0) this.health = Math.max(0, this.health - 0.5 * dt);
    if (this.hunger > 18 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + 0.5 * dt);

    // Update engine camera
    this.engine.camera.position.set(this.pos.x, this.pos.y + 1.62, this.pos.z);
    this.engine.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    // Continue breaking
    this.holdLeft();
  }

  _collideAxis(axis, groundCheck = false) {
    const w = 0.3; // half-width
    const h = 1.8;
    const p = this.pos;
    // Build AABB
    let x0 = p.x - w, x1 = p.x + w;
    let y0 = p.y,     y1 = p.y + h;
    let z0 = p.z - w, z1 = p.z + w;
    // Query voxel grid
    const ix0 = Math.floor(x0), ix1 = Math.floor(x1);
    const iy0 = Math.floor(y0), iy1 = Math.floor(y1 - 0.001);
    const iz0 = Math.floor(z0), iz1 = Math.floor(z1);
    let hit = false;
    for (let y = iy0; y <= iy1 && !hit; y++)
      for (let z = iz0; z <= iz1 && !hit; z++)
        for (let x = ix0; x <= ix1 && !hit; x++) {
          if (this.world.getBlock(x, y, z) === 0) continue;
          hit = true;
          // Resolve by pushing back along axis
          if (axis === 'x') {
            if (this.vel.x > 0) p.x = x - w - 0.001;
            else if (this.vel.x < 0) p.x = x + 1 + w + 0.001;
            this.vel.x = 0;
          } else if (axis === 'z') {
            if (this.vel.z > 0) p.z = z - w - 0.001;
            else if (this.vel.z < 0) p.z = z + 1 + w + 0.001;
            this.vel.z = 0;
          } else {
            if (this.vel.y > 0) {
              p.y = y - h - 0.001;
              this.vel.y = 0;
            } else if (this.vel.y < 0) {
              p.y = y + 1 + 0.001;
              this.vel.y = 0;
              if (!groundCheck) return true;
            }
          }
        }
    return hit;
  }

  // Mouse wheel / number key to select slot
  selectSlot(i) { this.selectedSlot = Math.max(0, Math.min(this.hotbarSize - 1, i % this.hotbarSize)); }
}
