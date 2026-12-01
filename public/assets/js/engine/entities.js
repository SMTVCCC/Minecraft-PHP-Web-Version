/**
 * 生物：简单 AI、重力、受伤与生成。
 */
import { clamp } from '../core/util.js';

export const MOB_TYPES = {
  pig: { health: 10, speed: 1.4, color: 'pig', label: '猪' },
  sheep: { health: 8, speed: 1.2, color: 'sheep', label: '羊' },
  zombie: { health: 20, speed: 2.1, color: 'zombie', label: '僵尸', hostile: true, damage: 2 },
};

let nextId = 1;

export class Mob {
  constructor(type, x, y, z) {
    this.id = nextId++;
    this.type = type;
    this.def = MOB_TYPES[type] || MOB_TYPES.pig;
    this.x = x;
    this.y = y;
    this.z = z;
    this.vy = 0;
    this.yaw = Math.random() * Math.PI * 2;
    this.targetYaw = this.yaw;
    this.health = this.def.health;
    this.maxHealth = this.def.health;
    this.walk = 0;
    this.state = 'idle';
    this.timer = Math.random() * 2;
    this.attackCooldown = 0;
    this.hurtTimer = 0;
    this.dead = false;
    this.removed = false;
  }

  update(dt, world, player) {
    if (this.dead) {
      this.removed = true;
      return;
    }
    const def = this.def;
    this.timer -= dt;
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    const px = player.pos[0];
    const pz = player.pos[2];
    const distToPlayer = Math.hypot(px - this.x, pz - this.z);

    let moving = false;
    if (def.hostile) {
      if (distToPlayer < 16 && Math.abs(player.pos[1] - this.y) < 5) {
        this.state = 'chase';
        this.targetYaw = Math.atan2(-(px - this.x), -(pz - this.z));
        // 攻击
        if (distToPlayer < 1.7 && this.attackCooldown <= 0) {
          this.attackCooldown = 1.4;
          player.damage(def.damage, { onDamage: this.onPlayerDamage }, 'zombie');
          if (this.onAttack) this.onAttack(this);
        }
      } else if (this.timer <= 0) {
        this.timer = 2 + Math.random() * 3;
        this.state = 'idle';
        this.targetYaw = this.yaw + (Math.random() - 0.5) * 2;
      }
      moving = distToPlayer < 16;
    } else {
      if (this.state === 'flee' && this.timer > 0) {
        this.targetYaw = Math.atan2(-(this.x - px), -(this.z - pz));
        moving = true;
      } else {
        if (this.timer <= 0) {
          this.timer = 2 + Math.random() * 4;
          if (Math.random() < 0.55) {
            this.state = 'walk';
            this.targetYaw = Math.random() * Math.PI * 2;
          } else {
            this.state = 'idle';
          }
        }
        moving = this.state === 'walk';
      }
    }

    // 转向
    let diff = this.targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += clamp(diff, -2.5 * dt, 2.5 * dt);

    if (moving) {
      const sp = def.speed * (this.type === 'zombie' ? 1.15 : 1);
      const nx = this.x - Math.sin(this.yaw) * sp * dt;
      const nz = this.z - Math.cos(this.yaw) * sp * dt;
      if (!this.blockedAt(world, nx, this.y, this.z)) this.x = nx;
      else this.targetYaw = this.yaw + Math.PI * (0.5 + Math.random());
      if (!this.blockedAt(world, this.x, this.y, nz)) this.z = nz;
      this.walk += dt * sp * 2.4;
    }

    // 重力
    this.vy -= 26 * dt;
    this.y += this.vy * dt;
    const ground = world.topSolidY(Math.floor(this.x), Math.floor(this.z));
    const groundY = ground + 1;
    if (this.y <= groundY) {
      this.y = groundY;
      this.vy = 0;
    }
    if (this.y < -10) this.removed = true;
    if (Math.hypot(this.x - px, this.z - pz) > 80) this.removed = true;
  }

  blockedAt(world, x, y, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const feet = world.getBlock(bx, Math.floor(y + 0.2), bz);
    const head = world.getBlock(bx, Math.floor(y + 1.2), bz);
    const solid = (id) => {
      if (id <= 0) return false;
      const b = world.registry.blocks[id];
      return b && (b.flags & 1) && !(b.flags & 128);
    };
    return solid(feet) || solid(head);
  }

  hit(amount, byPlayer = true) {
    if (this.dead) return false;
    this.health -= amount;
    this.hurtTimer = 0.3;
    if (!this.def.hostile) {
      this.state = 'flee';
      this.timer = 3;
      this.targetYaw = this.yaw + Math.PI;
    }
    if (this.health <= 0) {
      this.dead = true;
      return true;
    }
    return false;
  }

  serialize() {
    return {
      id: this.id,
      type: this.type,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      walk: this.walk,
    };
  }
}

export class EntityManager {
  constructor(world) {
    this.world = world;
    this.mobs = [];
    this.spawnTimer = 3;
    this.enabled = true;
  }

  update(dt, player, hooks = {}) {
    if (!this.enabled) {
      this.mobs.length = 0;
      return;
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 4 + Math.random() * 4;
      this.trySpawn(player);
    }
    for (const mob of this.mobs) {
      if (mob.onPlayerDamage === undefined) mob.onPlayerDamage = hooks.onPlayerDamage;
      mob.update(dt, this.world, player);
    }
    this.mobs = this.mobs.filter((m) => !m.removed && !m.dead);
  }

  trySpawn(player) {
    if (this.mobs.length >= 12) return;
    const night = this.world.dayTime > 0.5 && this.world.dayTime < 0.92;
    const dist = 16 + Math.random() * 28;
    const angle = Math.random() * Math.PI * 2;
    const x = Math.floor(player.pos[0] + Math.cos(angle) * dist);
    const z = Math.floor(player.pos[2] + Math.sin(angle) * dist);
    const y = this.world.topSolidY(x, z);
    if (y <= 1) return;
    const groundId = this.world.getBlock(x, y, z);
    if (groundId <= 0) return;
    const ground = this.world.registry.blocks[groundId];
    if (ground.flags & 4) return;
    if (this.world.getBlock(x, y + 1, z) !== 0) return;
    let type = 'pig';
    if (night) {
      type = Math.random() < 0.6 ? 'zombie' : 'sheep';
    } else {
      type = Math.random() < 0.6 ? 'pig' : 'sheep';
    }
    const biome = this.world.sampler.column(x, z).biome;
    if (biome === 'snow' && type !== 'zombie') type = 'sheep';
    this.mobs.push(new Mob(type, x + 0.5, y + 1, z + 0.5));
  }

  raycast(origin, dir, maxDist) {
    let best = null;
    let bestT = maxDist;
    for (const mob of this.mobs) {
      const min = [mob.x - 0.45, mob.y, mob.z - 0.45];
      const max = [mob.x + 0.45, mob.y + 1.4, mob.z + 0.45];
      const t = rayAABB(origin, dir, min, max);
      if (t !== null && t < bestT) {
        bestT = t;
        best = { mob, distance: t };
      }
    }
    return best;
  }

  renderList() {
    return this.mobs.map((m) => ({
      kind: m.type,
      x: m.x,
      y: m.y,
      z: m.z,
      yaw: m.yaw,
      walk: m.walk,
      health: m.health,
      maxHealth: m.maxHealth,
      hurt: m.hurtTimer > 0,
    }));
  }

  clear() {
    this.mobs.length = 0;
  }
}

export function rayAABB(origin, dir, min, max) {
  let tmin = 0;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-8) {
      if (origin[i] < min[i] || origin[i] > max[i]) return null;
    } else {
      const inv = 1 / dir[i];
      let t1 = (min[i] - origin[i]) * inv;
      let t2 = (max[i] - origin[i]) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}
