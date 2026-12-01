/**
 * 玩家：物理运动、碰撞、生命 / 饥饿、背包与合成。
 */
import { clamp, lerp } from '../core/util.js';
import { breakTime } from './blocks.js';

const GRAVITY = 30;
const JUMP = 8.7;

export class Player {
  constructor(world, registry, opts = {}) {
    this.world = world;
    this.registry = registry;
    this.pos = opts.pos ? [...opts.pos] : [0.5, 80, 0.5];
    this.vel = [0, 0, 0];
    this.yaw = opts.yaw || 0;
    this.pitch = opts.pitch || 0;
    this.mode = opts.mode || 'survival';
    this.flying = false;
    this.onGround = false;
    this.inWater = false;
    this.headInWater = false;
    this.sprinting = false;
    this.sneaking = false;
    this.health = opts.health ?? 20;
    this.hunger = opts.hunger ?? 20;
    this.air = opts.air ?? 10;
    this.dead = false;
    this.eyeHeight = 1.62;
    this.height = 1.8;
    this.width = 0.6;
    this.walkDistance = 0;
    this.fallStart = null;
    this.hurtTimer = 0;
    this.regenTimer = 0;
    this.starveTimer = 0;
    this.drownTimer = 0;
    this.spawn = this.world.findSpawn();
    this.pos = opts.pos ? [...opts.pos] : [...this.spawn];
    this.inventory = {
      slots: new Array(36).fill(null),
      selected: 0,
    };
    this.breaking = null;
    this.breakProgress = 0;
    this.lastSpace = 0;
    if (opts.inventory) this.loadInventory(opts.inventory);
    if (opts.mode === 'creative') {
      this.health = 20;
      this.hunger = 20;
    }
  }

  get eye() {
    return [this.pos[0], this.pos[1] + this.eyeHeight - (this.sneaking ? 0.15 : 0), this.pos[2]];
  }

  get dir() {
    const cp = Math.cos(this.pitch);
    return [
      -Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cp,
    ];
  }

  look(dx, dy, sensitivity, invertY = false) {
    this.yaw -= dx * sensitivity;
    this.pitch -= (invertY ? -dy : dy) * sensitivity;
    const lim = Math.PI / 2 - 0.01;
    this.pitch = clamp(this.pitch, -lim, lim);
    this.yaw = ((this.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  }

  /* ---------------- 物理 ---------------- */
  collidesAt(x, y, z) {
    const r = this.width / 2;
    const minX = Math.floor(x - r);
    const maxX = Math.floor(x + r);
    const minY = Math.floor(y + 0.001);
    const maxY = Math.floor(y + this.height - 0.001);
    const minZ = Math.floor(z - r);
    const maxZ = Math.floor(z + r);
    const blocks = this.registry.blocks;
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        for (let bx = minX; bx <= maxX; bx++) {
          const id = this.world.getBlock(bx, by, bz, false);
          if (id <= 0) continue;
          const b = blocks[id];
          if (!b) continue;
          if (!(b.flags & 1)) continue;
          if (b.flags & 128) continue;
          return true;
        }
      }
    }
    return false;
  }

  update(dt, input, hooks = {}) {
    if (this.dead) return;
    dt = Math.min(dt, 0.05);
    const world = this.world;
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);

    // 水中检测
    const feetBlock = world.getBlock(Math.floor(this.pos[0]), Math.floor(this.pos[1] + 0.2), Math.floor(this.pos[2]));
    const headBlock = world.getBlock(Math.floor(this.pos[0]), Math.floor(this.pos[1] + this.eyeHeight), Math.floor(this.pos[2]));
    this.inWater = feetBlock > 0 && (this.registry.blocks[feetBlock].flags & 4) !== 0;
    this.headInWater = headBlock > 0 && (this.registry.blocks[headBlock].flags & 4) !== 0;
    this.onGround = !this.flying && this.collidesAt(this.pos[0], this.pos[1] - 0.06, this.pos[2]);

    // 飞行
    if (this.mode !== 'creative') this.flying = false;
    this.sneaking = !!input.sneak && !this.flying;
    this.sprinting = !!input.sprint && !this.sneaking;

    let speed = this.sneaking ? 1.7 : this.sprinting ? 6.2 : 4.3;
    if (this.flying) speed = this.sprinting ? 18 : 10.5;
    if (this.inWater) speed *= 0.6;

    // 输入方向
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    let mx = 0;
    let mz = 0;
    if (input.forward) { mx += fwdX; mz += fwdZ; }
    if (input.back) { mx -= fwdX; mz -= fwdZ; }
    if (input.left) { mx -= rightX; mz -= rightZ; }
    if (input.right) { mx += rightX; mz += rightZ; }
    const mlen = Math.hypot(mx, mz);
    if (mlen > 0) { mx /= mlen; mz /= mlen; }

    const targetVX = mx * speed;
    const targetVZ = mz * speed;
    const accel = this.flying ? 8 : this.onGround ? 14 : 4;
    const t = Math.min(1, accel * dt);
    this.vel[0] = lerp(this.vel[0], targetVX, t);
    this.vel[2] = lerp(this.vel[2], targetVZ, t);

    if (this.flying) {
      const targetVY = input.jump ? 8.5 : input.sneak ? -8.5 : 0;
      this.vel[1] = lerp(this.vel[1], targetVY, Math.min(1, 10 * dt));
    } else {
      if (input.jump) {
        if (this.inWater) {
          this.vel[1] = Math.max(this.vel[1], 3.6);
        } else if (this.onGround) {
          this.vel[1] = JUMP;
          this.onGround = false;
          if (hooks.onJump) hooks.onJump(this.inWater);
        }
      }
      this.vel[1] -= GRAVITY * dt;
      if (this.vel[1] < -58) this.vel[1] = -58;
      if (this.inWater && this.vel[1] < -2) this.vel[1] = -2;
    }

    // 分步移动与碰撞
    const dx = this.vel[0] * dt;
    const dy = this.vel[1] * dt;
    const dz = this.vel[2] * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.18));
    const sx = dx / steps;
    const sy = dy / steps;
    const sz = dz / steps;
    let wasGround = this.onGround;
    this.onGround = false;
    const startY = this.pos[1];

    for (let i = 0; i < steps; i++) {
      // X
      if (sx !== 0) {
        this.pos[0] += sx;
        if (this.collidesAt(this.pos[0], this.pos[1], this.pos[2])) {
          this.pos[0] -= sx;
          this.vel[0] = 0;
        }
      }
      // Z
      if (sz !== 0) {
        this.pos[2] += sz;
        if (this.collidesAt(this.pos[0], this.pos[1], this.pos[2])) {
          this.pos[2] -= sz;
          this.vel[2] = 0;
        }
      }
      // Y
      if (sy !== 0) {
        this.pos[1] += sy;
        if (this.collidesAt(this.pos[0], this.pos[1], this.pos[2])) {
          this.pos[1] -= sy;
          if (sy < 0) {
            this.onGround = true;
            if (!wasGround && this.fallStart !== null) {
              const fall = this.fallStart - this.pos[1];
              if (fall > 3.2 && this.mode === 'survival') {
                this.damage(Math.floor((fall - 3) * 1.4), hooks, 'fall');
              }
            }
            this.fallStart = null;
          }
          this.vel[1] = 0;
        }
      }
    }

    if (!this.onGround && !this.flying && this.vel[1] < 0) {
      if (this.fallStart === null) this.fallStart = startY;
      this.fallStart = Math.max(this.fallStart, startY);
    }
    if (this.onGround) {
      const moved = Math.hypot(this.pos[0] - (this.pos[0] - dx), this.pos[2] - (this.pos[2] - dz));
      this.walkDistance += moved;
      if (hooks.onStep && moved > 0.01) {
        this.stepTimer = (this.stepTimer || 0) + dt;
        if (this.stepTimer > (this.sprinting ? 0.28 : 0.42)) {
          this.stepTimer = 0;
          hooks.onStep(this.inWater);
        }
      }
    }

    // 世界底部保护
    if (this.pos[1] < -20) {
      this.pos = [...this.spawn];
      this.vel = [0, 0, 0];
      this.damage(2, hooks, 'void');
    }

    // 生存状态
    if (this.mode === 'survival') {
      this.updateVitals(dt, hooks, mlen > 0);
    } else {
      this.health = 20;
      this.hunger = 20;
      this.air = 10;
    }
  }

  updateVitals(dt, hooks, moving) {
    // 饥饿
    const drain = (moving ? (this.sprinting ? 0.06 : 0.025) : 0.004) + (this.flying ? 0.02 : 0);
    this.hunger = clamp(this.hunger - drain * dt, 0, 20);
    // 溺水
    if (this.headInWater) {
      this.air -= dt * 1.2;
      if (this.air <= 0) {
        this.air = 0;
        this.drownTimer += dt;
        if (this.drownTimer > 1) {
          this.drownTimer = 0;
          this.damage(2, hooks, 'drown');
        }
      }
    } else {
      this.air = clamp(this.air + dt * 4, 0, 10);
      this.drownTimer = 0;
    }
    // 回血
    if (this.hunger > 16 && this.health > 0 && this.health < 20) {
      this.regenTimer += dt;
      if (this.regenTimer > 4) {
        this.regenTimer = 0;
        this.health = Math.min(20, this.health + 1);
        this.hunger = Math.max(0, this.hunger - 0.6);
      }
    } else {
      this.regenTimer = 0;
    }
    // 饿死
    if (this.hunger <= 0) {
      this.starveTimer += dt;
      if (this.starveTimer > 4) {
        this.starveTimer = 0;
        this.damage(1, hooks, 'starve');
      }
    }
  }

  damage(amount, hooks = {}, cause = 'generic') {
    if (this.mode === 'creative' || this.dead) return;
    if (this.hurtTimer > 0 && cause !== 'fall') return;
    this.health = Math.max(0, this.health - amount);
    this.hurtTimer = 0.45;
    if (hooks.onDamage) hooks.onDamage(amount, cause);
    if (this.health <= 0) {
      this.dead = true;
      if (hooks.onDeath) hooks.onDeath(cause);
    }
  }

  heal(amount) {
    this.health = Math.min(20, this.health + amount);
  }

  respawn() {
    this.dead = false;
    this.health = 20;
    this.hunger = 20;
    this.air = 10;
    this.pos = [...this.spawn];
    this.vel = [0, 0, 0];
    this.fallStart = null;
  }

  toggleFly(hooks = {}) {
    if (this.mode !== 'creative') {
      if (hooks.onWarn) hooks.onWarn('只有创造模式才能飞行');
      return false;
    }
    this.flying = !this.flying;
    this.vel[1] = 0;
    if (hooks.onFlyToggle) hooks.onFlyToggle(this.flying);
    return true;
  }

  /* ---------------- 背包 ---------------- */
  get selectedItem() {
    return this.inventory.slots[this.inventory.selected];
  }

  selectedName() {
    const s = this.selectedItem;
    return s ? s.name : null;
  }

  stackMax(name) {
    const def = this.registry.any(name);
    return def ? (def.stack || 64) : 64;
  }

  addItem(name, count = 1) {
    const max = this.stackMax(name);
    let left = count;
    const slots = this.inventory.slots;
    // 先堆叠
    if (max > 1) {
      for (let i = 0; i < slots.length && left > 0; i++) {
        const s = slots[i];
        if (s && s.name === name && s.count < max) {
          const add = Math.min(max - s.count, left);
          s.count += add;
          left -= add;
        }
      }
    }
    // 再找空位（优先快捷栏）
    for (let i = 0; i < slots.length && left > 0; i++) {
      if (!slots[i]) {
        const add = Math.min(max, left);
        slots[i] = { name, count: add };
        left -= add;
      }
    }
    return left;
  }

  countItem(name) {
    let total = 0;
    for (const s of this.inventory.slots) if (s && s.name === name) total += s.count;
    return total;
  }

  removeItem(name, count = 1) {
    let need = count;
    for (let i = 0; i < this.inventory.slots.length && need > 0; i++) {
      const s = this.inventory.slots[i];
      if (s && s.name === name) {
        const take = Math.min(s.count, need);
        s.count -= take;
        need -= take;
        if (s.count <= 0) this.inventory.slots[i] = null;
      }
    }
    return need === 0;
  }

  consumeSelected(count = 1) {
    const i = this.inventory.selected;
    const s = this.inventory.slots[i];
    if (!s) return false;
    s.count -= count;
    if (s.count <= 0) this.inventory.slots[i] = null;
    return true;
  }

  setSelected(i) {
    this.inventory.selected = ((i % 9) + 9) % 9;
  }

  canCraft(recipe) {
    for (const [name, need] of Object.entries(recipe.ingredients)) {
      if (this.countItem(name) < need) return false;
    }
    return true;
  }

  craft(recipe) {
    if (!this.canCraft(recipe)) return false;
    const max = this.stackMax(recipe.result.name);
    if (this.countItem(recipe.result.name) + recipe.result.count > 64 * 36) return false;
    for (const [name, need] of Object.entries(recipe.ingredients)) {
      this.removeItem(name, need);
    }
    this.addItem(recipe.result.name, recipe.result.count);
    return true;
  }

  saveInventory() {
    return {
      selected: this.inventory.selected,
      slots: this.inventory.slots.map((s) => (s ? [s.name, s.count] : null)),
    };
  }

  loadInventory(data) {
    if (!data || !Array.isArray(data.slots)) return;
    const slots = new Array(36).fill(null);
    data.slots.forEach((s, i) => {
      if (i < 36 && Array.isArray(s) && s.length >= 2) {
        slots[i] = { name: String(s[0]), count: Math.max(1, Number(s[1]) || 1) };
      }
    });
    this.inventory.slots = slots;
    this.inventory.selected = clamp(Number(data.selected) || 0, 0, 8);
  }

  giveStarterKit() {
    if (this.mode === 'creative') return;
    this.addItem('wooden_pickaxe', 1);
    this.addItem('wooden_sword', 1);
    this.addItem('planks', 16);
    this.addItem('torch', 8);
    this.addItem('crafting_table', 1);
    this.addItem('apple', 3);
  }

  breakSeconds(block) {
    return breakTime(this.registry, block, this.selectedName());
  }

  serialize() {
    return {
      pos: this.pos.map((v) => Math.round(v * 100) / 100),
      yaw: this.yaw,
      pitch: this.pitch,
      mode: this.mode,
      flying: this.flying,
      health: this.health,
      hunger: this.hunger,
      air: this.air,
      inventory: this.saveInventory(),
    };
  }
}
