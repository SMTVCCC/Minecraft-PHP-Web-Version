import { clamp } from '../core/util.js';

const PLAYER_HEIGHT = 1.8;
const PLAYER_RADIUS = 0.3;

export class Player {
  constructor(world, registry, options = {}) {
    this.world = world;
    this.registry = registry;
    this.mode = options.mode === 'creative' ? 'creative' : 'survival';
    const spawn = options.pos || world.findSpawn();
    this.pos = [spawn[0], spawn[1], spawn[2]];
    this.spawn = [...this.pos];
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.flying = false;
    this.onGround = false;
    this.inWater = false;
    this.sprinting = false;
    this.health = 20;
    this.hunger = 20;
    this.air = 10;
    this.dead = false;
    this.fallStart = this.pos[1];
    this.regenTimer = 0;
    this.damageTimer = 0;
    this.walkTime = 0;
    this.inventory = { slots: new Array(36).fill(null), selected: 0 };
    if (options.inventory) this.loadInventory(options.inventory);
    if (options.health !== undefined) this.health = options.health;
    if (options.hunger !== undefined) this.hunger = options.hunger;
    if (options.flying) this.flying = !!options.flying;
  }

  get eye() {
    return [this.pos[0], this.pos[1] + 1.62, this.pos[2]];
  }

  get selectedName() {
    const slot = this.inventory.slots[this.inventory.selected];
    return slot ? slot.name : null;
  }

  get selectedItem() {
    return this.registry.item(this.selectedName);
  }

  addItem(name, count = 1) {
    if (!name) return count;
    const item = this.registry.item(name);
    if (!item) return count;
    const max = item.stack || 64;
    let left = count;
    for (let i = 0; i < this.inventory.slots.length && left > 0; i++) {
      const slot = this.inventory.slots[i];
      if (slot && slot.name === name && slot.count < max) {
        const take = Math.min(max - slot.count, left);
        slot.count += take;
        left -= take;
      }
    }
    for (let i = 0; i < this.inventory.slots.length && left > 0; i++) {
      if (!this.inventory.slots[i]) {
        const take = Math.min(max, left);
        this.inventory.slots[i] = { name, count: take };
        left -= take;
      }
    }
    return left;
  }

  countItem(name) {
    return this.inventory.slots.reduce((sum, slot) => sum + (slot && slot.name === name ? slot.count : 0), 0);
  }

  removeItem(name, count = 1) {
    let left = count;
    for (let i = 0; i < this.inventory.slots.length && left > 0; i++) {
      const slot = this.inventory.slots[i];
      if (!slot || slot.name !== name) continue;
      const take = Math.min(slot.count, left);
      slot.count -= take;
      left -= take;
      if (slot.count <= 0) this.inventory.slots[i] = null;
    }
    return left === 0;
  }

  consumeSelected(count = 1) {
    const idx = this.inventory.selected;
    const slot = this.inventory.slots[idx];
    if (!slot) return false;
    slot.count -= count;
    if (slot.count <= 0) this.inventory.slots[idx] = null;
    return true;
  }

  craft(recipe) {
    if (!recipe) return false;
    for (const [name, need] of Object.entries(recipe.ingredients)) {
      if (this.countItem(name) < need) return false;
    }
    for (const [name, need] of Object.entries(recipe.ingredients)) this.removeItem(name, need);
    const left = this.addItem(recipe.result.name, recipe.result.count);
    if (left > 0) {
      // 背包满时退还材料
      for (const [name, need] of Object.entries(recipe.ingredients)) this.addItem(name, need);
      return false;
    }
    return true;
  }

  giveStarterKit() {
    this.addItem('planks', 16);
    this.addItem('torch', 8);
    this.addItem('wood_pickaxe', 1);
    this.addItem('wood_sword', 1);
    this.addItem('crafting_table', 1);
    this.addItem('apple', 3);
    this.inventory.selected = 0;
  }

  damage(amount) {
    if (this.mode === 'creative' || this.dead) return;
    this.health = Math.max(0, this.health - amount);
    this.damageTimer = 0.35;
    if (this.health <= 0) {
      this.dead = true;
      if (this.onDeath) this.onDeath();
    }
  }

  heal(amount) {
    this.health = Math.min(20, this.health + amount);
  }

  inLiquid(name) {
    const b = this.world.getBlock(Math.floor(this.pos[0]), Math.floor(this.pos[1] + 0.9), Math.floor(this.pos[2]));
    return b && b.name === name;
  }

  move(dx, dy, dz) {
    this.pos[0] += dx;
    if (this.collides()) {
      this.pos[0] -= dx;
      this.vel[0] = 0;
    }
    this.pos[1] += dy;
    this.onGround = false;
    if (this.collides()) {
      this.pos[1] -= dy;
      if (dy < 0) this.onGround = true;
      this.vel[1] = 0;
    }
    this.pos[2] += dz;
    if (this.collides()) {
      this.pos[2] -= dz;
      this.vel[2] = 0;
    }
  }

  collides() {
    const x0 = this.pos[0] - PLAYER_RADIUS;
    const x1 = this.pos[0] + PLAYER_RADIUS;
    const y0 = this.pos[1] + 0.001;
    const y1 = this.pos[1] + PLAYER_HEIGHT;
    const z0 = this.pos[2] - PLAYER_RADIUS;
    const z1 = this.pos[2] + PLAYER_RADIUS;
    for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
      for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
        for (let z = Math.floor(z0); z <= Math.floor(z1); z++) {
          const b = this.world.getBlock(x, y, z);
          if (b && b.solid) return true;
        }
      }
    }
    return false;
  }

  update(dt, input = {}) {
    dt = Math.min(dt, 0.05);
    if (this.dead) return;
    if (this.damageTimer > 0) this.damageTimer -= dt;

    const forwardVec = [-Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
    const rightVec = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
    let mx = 0, mz = 0;
    if (input.forward) { mx += forwardVec[0]; mz += forwardVec[2]; }
    if (input.back) { mx -= forwardVec[0]; mz -= forwardVec[2]; }
    if (input.right) { mx += rightVec[0]; mz += rightVec[2]; }
    if (input.left) { mx -= rightVec[0]; mz -= rightVec[2]; }
    const moveLen = Math.hypot(mx, mz);
    if (moveLen > 0) { mx /= moveLen; mz /= moveLen; }

    this.inWater = this.inLiquid('water');
    this.inLava = this.inLiquid('lava');
    this.sprinting = !!input.sprint && moveLen > 0 && !this.inWater;
    let speed = this.sprinting ? 5.8 : 4.3;
    if (this.inWater) speed = 3.1;
    if (this.inLava) speed = 1.8;

    if (this.mode === 'creative' && this.flying) {
      const flySpeed = this.sprinting ? 18 : 10.5;
      this.vel[0] = mx * flySpeed;
      this.vel[2] = mz * flySpeed;
      let vy = 0;
      if (input.jump) vy += flySpeed * 0.8;
      if (input.sneak) vy -= flySpeed * 0.8;
      this.vel[1] = vy;
    } else {
      const accel = this.onGround ? 28 : 9;
      this.vel[0] += (mx * speed - this.vel[0]) * Math.min(1, accel * dt);
      this.vel[2] += (mz * speed - this.vel[2]) * Math.min(1, accel * dt);
      if (this.onGround && input.jump && !this.inWater) {
        this.vel[1] = 8.2;
        this.onGround = false;
      }
      if (this.inWater) {
        this.vel[1] -= 8 * dt;
        if (input.jump) this.vel[1] = 3.6;
        this.vel[1] = clamp(this.vel[1], -4, 4);
      } else if (this.inLava) {
        this.vel[1] -= 6 * dt;
        this.vel[1] = clamp(this.vel[1], -3, 2.2);
      } else {
        this.vel[1] -= 24 * dt;
        this.vel[1] = Math.max(-48, this.vel[1]);
      }
    }

    const wasOnGround = this.onGround;
    const beforeY = this.pos[1];
    this.move(this.vel[0] * dt, this.vel[1] * dt, this.vel[2] * dt);
    if (wasOnGround && this.onGround) this.fallStart = this.pos[1];
    if (!this.onGround) {
      if (this.pos[1] > this.fallStart) this.fallStart = this.pos[1];
    } else if (this.pos[1] < beforeY - 0.001) {
      const fall = this.fallStart - this.pos[1];
      if (fall > 3.4 && !this.inWater) this.damage(Math.floor(fall - 3));
      this.fallStart = this.pos[1];
    }

    if (this.inLava) this.damage(4 * dt);
    if (this.pos[1] < -24) this.damage(10 * dt);

    // 氧气
    const headBlock = this.world.getBlock(Math.floor(this.pos[0]), Math.floor(this.pos[1] + 1.6), Math.floor(this.pos[2]));
    if (headBlock && headBlock.name === 'water') {
      this.air = Math.max(0, this.air - dt);
      if (this.air <= 0) {
        this.drownTimer = (this.drownTimer || 0) + dt;
        if (this.drownTimer > 1) {
          this.drownTimer = 0;
          this.damage(2);
        }
      }
    } else {
      this.air = Math.min(10, this.air + dt * 3);
    }

    // 饥饿与回血
    if (this.mode === 'survival') {
      const drain = (this.sprinting ? 0.045 : moveLen > 0 ? 0.012 : 0.002) * dt * 10;
      this.hunger = Math.max(0, this.hunger - drain);
      this.regenTimer += dt;
      if (this.regenTimer > 4) {
        this.regenTimer = 0;
        if (this.hunger > 17 && this.health < 20) {
          this.health = Math.min(20, this.health + 1);
          this.hunger = Math.max(0, this.hunger - 0.4);
        } else if (this.hunger <= 0) {
          this.damage(1);
          this.hunger = 0;
        }
      }
    }

    this.walkTime += Math.hypot(this.vel[0], this.vel[2]) * dt;
  }

  serialize() {
    return {
      pos: [...this.pos],
      spawn: [...this.spawn],
      yaw: this.yaw,
      pitch: this.pitch,
      health: this.health,
      hunger: this.hunger,
      air: this.air,
      mode: this.mode,
      flying: this.flying,
      inventory: this.serializeInventory(),
    };
  }

  serializeInventory() {
    return {
      selected: this.inventory.selected,
      slots: this.inventory.slots.map((s) => (s ? { name: s.name, count: s.count } : null)),
    };
  }

  loadInventory(data) {
    if (!data || !Array.isArray(data.slots)) return;
    this.inventory.selected = clamp(Number(data.selected) || 0, 0, 8);
    this.inventory.slots = data.slots.slice(0, 36).map((s) => (s && s.name ? { name: String(s.name), count: Math.max(1, Number(s.count) || 1) } : null));
    while (this.inventory.slots.length < 36) this.inventory.slots.push(null);
  }

  applySave(data) {
    if (!data) return;
    if (Array.isArray(data.pos)) this.pos = data.pos.slice(0, 3).map(Number);
    if (Array.isArray(data.spawn)) this.spawn = data.spawn.slice(0, 3).map(Number);
    this.yaw = Number(data.yaw) || 0;
    this.pitch = Number(data.pitch) || 0;
    this.health = Number.isFinite(data.health) ? data.health : 20;
    this.hunger = Number.isFinite(data.hunger) ? data.hunger : 20;
    this.air = Number.isFinite(data.air) ? data.air : 10;
    this.mode = data.mode === 'creative' ? 'creative' : 'survival';
    this.flying = !!data.flying;
    if (data.inventory) this.loadInventory(data.inventory);
  }
}
