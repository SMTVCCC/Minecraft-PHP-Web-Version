import { clamp } from '../core/util.js';

const MOB_DEFS = {
  pig: { health: 10, speed: 1.2, color: [0.95, 0.6, 0.62] },
  sheep: { health: 8, speed: 1.1, color: [0.92, 0.92, 0.88] },
  zombie: { health: 20, speed: 2.1, color: [0.35, 0.62, 0.3] },
};

function rayAABB(origin, dir, maxDist, cx, cy, cz, sx, sy, sz) {
  const min = [cx - sx / 2, cy, cz - sz / 2];
  const max = [cx + sx / 2, cy + sy, cz + sz / 2];
  let tmin = 0;
  let tmax = maxDist;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-6) {
      if (origin[i] < min[i] || origin[i] > max[i]) return null;
    } else {
      let t1 = (min[i] - origin[i]) / dir[i];
      let t2 = (max[i] - origin[i]) / dir[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

export class Mob {
  constructor(type, x, y, z) {
    const def = MOB_DEFS[type] || MOB_DEFS.pig;
    this.type = type;
    this.kind = type;
    this.x = x;
    this.y = y;
    this.z = z;
    this.sx = type === 'zombie' ? 0.6 : 0.9;
    this.sy = type === 'zombie' ? 1.85 : 0.9;
    this.sz = 0.6;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = Math.random() * Math.PI * 2;
    this.health = def.health;
    this.maxHealth = def.health;
    this.speed = def.speed;
    this.color = def.color;
    this.dead = false;
    this.onGround = false;
    this.wanderTimer = 0;
    this.attackCooldown = 0;
    this.hurtTimer = 0;
  }

  hit(damage, knockDir = null) {
    if (this.dead) return false;
    this.health -= damage;
    this.hurtTimer = 0.25;
    if (knockDir) {
      this.vx += knockDir[0] * 4;
      this.vz += knockDir[2] * 4;
      this.vy = 4;
    }
    if (this.health <= 0) {
      this.dead = true;
      return true;
    }
    return false;
  }

  collides(world) {
    const minX = Math.floor(this.x - this.sx / 2);
    const maxX = Math.floor(this.x + this.sx / 2);
    const minZ = Math.floor(this.z - this.sz / 2);
    const maxZ = Math.floor(this.z + this.sz / 2);
    const minY = Math.floor(this.y + 0.02);
    const maxY = Math.floor(this.y + this.sy);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          const b = world.getBlock(x, y, z);
          if (b && b.solid) return true;
        }
      }
    }
    return false;
  }

  update(dt, world, player, game) {
    if (this.dead) return;
    dt = Math.min(dt, 0.05);
    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    this.wanderTimer -= dt;

    const dx = player.pos[0] - this.x;
    const dz = player.pos[2] - this.z;
    const dist = Math.hypot(dx, dz);
    const hostile = this.type === 'zombie';
    let moveX = 0;
    let moveZ = 0;

    if (hostile && dist < 18 && !player.dead) {
      this.yaw = Math.atan2(-dx, -dz);
      if (dist > 1.2) {
        moveX = Math.sin(this.yaw) * -1;
        moveZ = Math.cos(this.yaw) * -1;
      }
      if (dist < 1.6 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.2;
        player.damage(3);
      }
    } else {
      if (this.wanderTimer <= 0) {
        this.wanderTimer = 2 + Math.random() * 4;
        this.yaw = Math.random() * Math.PI * 2;
        this.moving = Math.random() > 0.35;
      }
      if (this.moving) {
        moveX = -Math.sin(this.yaw);
        moveZ = -Math.cos(this.yaw);
      }
    }

    const speed = this.speed;
    this.vx += (moveX * speed - this.vx) * Math.min(1, dt * 8);
    this.vz += (moveZ * speed - this.vz) * Math.min(1, dt * 8);
    this.vy -= 20 * dt;
    this.vy = Math.max(this.vy, -30);

    this.x += this.vx * dt;
    if (this.collides(world)) {
      this.x -= this.vx * dt;
      this.vx = 0;
    }
    this.z += this.vz * dt;
    if (this.collides(world)) {
      this.z -= this.vz * dt;
      this.vz = 0;
    }
    this.y += this.vy * dt;
    this.onGround = false;
    if (this.collides(world)) {
      this.y -= this.vy * dt;
      if (this.vy < 0) this.onGround = true;
      this.vy = 0;
    }
    if (this.inWater(world)) {
      this.vy = Math.max(this.vy, 1.2);
    }
    if (this.y < -20) this.dead = true;
  }

  inWater(world) {
    const b = world.getBlock(Math.floor(this.x), Math.floor(this.y + this.sy * 0.4), Math.floor(this.z));
    return b && b.name === 'water';
  }
}

export class EntityManager {
  constructor(world) {
    this.world = world;
    this.mobs = [];
    this.spawnTimer = 0;
  }

  trySpawn(player, dayTime = 0.4, dt = 0.016) {
    this.spawnTimer += Math.max(0, dt);
    if (this.spawnTimer < 2.5) return;
    this.spawnTimer = 0;
    if (this.mobs.filter((m) => !m.dead).length >= (player.mode === 'creative' ? 8 : 12)) return;
    const night = dayTime > 0.72 || dayTime < 0.18;
    const types = night ? ['zombie', 'zombie', 'pig'] : ['pig', 'sheep', 'sheep'];
    const type = types[Math.floor(Math.random() * types.length)];
    const angle = Math.random() * Math.PI * 2;
    const radius = 14 + Math.random() * 16;
    const x = Math.floor(player.pos[0] + Math.cos(angle) * radius) + 0.5;
    const z = Math.floor(player.pos[2] + Math.sin(angle) * radius) + 0.5;
    const y = this.world.topSolidY(x, z) + 1;
    if (y <= 62) return;
    const mob = new Mob(type, x, y, z);
    this.mobs.push(mob);
  }

  update(dt, player, game) {
    for (const mob of this.mobs) {
      mob.update(dt, this.world, player, game);
      const dist = Math.hypot(mob.x - player.pos[0], mob.z - player.pos[2]);
      if (dist > 90) mob.dead = true;
    }
    this.mobs = this.mobs.filter((m) => !m.dead || m === this.deathFlash);
  }

  renderList() {
    return this.mobs.filter((m) => !m.dead).map((m) => ({
      kind: m.type,
      type: m.type,
      x: m.x,
      y: m.y,
      z: m.z,
      yaw: m.yaw,
      dead: m.dead,
    }));
  }

  raycast(origin, direction, maxDistance = 4) {
    let best = null;
    let bestDist = maxDistance;
    for (const mob of this.mobs) {
      if (mob.dead) continue;
      const t = rayAABB(origin, direction, maxDistance, mob.x, mob.y, mob.z, mob.sx, mob.sy, mob.sz);
      if (t !== null && t < bestDist) {
        best = { mob, distance: t };
        bestDist = t;
      }
    }
    return best;
  }
}

export { rayAABB };
