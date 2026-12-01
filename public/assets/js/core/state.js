/**
 * 本地状态：设置、玩家档案、世界存档。
 */
import { store, mulberry32, randomId } from './util.js';

export const QUALITY_PRESETS = {
  fast: {
    label: '流畅',
    desc: '低配设备 / 集显优先',
    values: { renderDistance: 4, resScale: 0.75, clouds: false, postFx: false, smoothLighting: false, maxFps: 60, particles: true },
  },
  balanced: {
    label: '均衡',
    desc: '画质与性能平衡',
    values: { renderDistance: 6, resScale: 1, clouds: true, postFx: true, smoothLighting: true, maxFps: 120, particles: true },
  },
  high: {
    label: '高清',
    desc: '独显设备，更远视野',
    values: { renderDistance: 10, resScale: 1, clouds: true, postFx: true, smoothLighting: true, maxFps: 240, particles: true },
  },
};

export const DEFAULT_SETTINGS = {
  quality: 'balanced',
  renderDistance: 6,
  maxFps: 120,
  resScale: 1,
  fov: 75,
  smoothLighting: true,
  clouds: true,
  postFx: true,
  particles: true,
  viewBob: true,
  fog: true,
  mouseSensitivity: 0.0022,
  invertY: false,
  volume: 0.6,
  showFps: false,
  showCoords: false,
  showDebug: false,
  autoJump: false,
  guiScale: 1,
  crosshair: true,
  fovEffect: true,
};

export const settings = Object.assign({}, DEFAULT_SETTINGS, store.get('settings', {}));

export function saveSettings() {
  store.set('settings', settings);
}

export function applyQualityPreset(key) {
  const preset = QUALITY_PRESETS[key];
  if (!preset) return;
  settings.quality = key;
  Object.assign(settings, preset.values);
  saveSettings();
}

export function resetSettings() {
  Object.assign(settings, DEFAULT_SETTINGS, { quality: 'balanced' });
  applyQualityPreset('balanced');
  saveSettings();
}

/* ---------------- 玩家档案 ---------------- */
export const profile = Object.assign(
  {
    name: '',
    playerId: randomId(16),
    skin: 'steve',
  },
  store.get('profile', {})
);

if (!profile.playerId) profile.playerId = randomId(16);
if (!profile.name) profile.name = 'Steve';

export function saveProfile() {
  store.set('profile', profile);
}

/* ---------------- 世界管理 ---------------- */
const WORLDS_KEY = 'worlds';

export function listWorlds() {
  const worlds = store.get(WORLDS_KEY, []);
  return Array.isArray(worlds) ? worlds : [];
}

function writeWorldIndex(worlds) {
  store.set(WORLDS_KEY, worlds);
}

export function createWorld({ name, seed, mode = 'survival' }) {
  const numericSeed = Number(seed);
  const finalSeed = Number.isFinite(numericSeed) && numericSeed !== 0
    ? Math.abs(Math.floor(numericSeed)) % 999999999
    : 1 + Math.floor(Math.random() * 999999998);
  const id = 'w' + Date.now().toString(36) + randomId(4);
  const meta = {
    id,
    name: name || '新的世界',
    seed: finalSeed,
    mode,
    createdAt: Date.now(),
    lastPlayed: Date.now(),
    playtime: 0,
    edits: 0,
  };
  const worlds = listWorlds();
  worlds.unshift(meta);
  writeWorldIndex(worlds.slice(0, 60));
  store.set('lastWorldId', id);
  return meta;
}

export function getWorldMeta(id) {
  return listWorlds().find((w) => w.id === id) || null;
}

export function updateWorldMeta(id, patch) {
  const worlds = listWorlds();
  const idx = worlds.findIndex((w) => w.id === id);
  if (idx < 0) return;
  worlds[idx] = Object.assign(worlds[idx], patch);
  writeWorldIndex(worlds);
}

export function deleteWorld(id) {
  const worlds = listWorlds().filter((w) => w.id !== id);
  writeWorldIndex(worlds);
  store.remove('world.' + id);
  if (store.get('lastWorldId') === id) store.remove('lastWorldId');
}

export function saveWorldData(id, data) {
  const ok = store.set('world.' + id, data);
  updateWorldMeta(id, {
    lastPlayed: Date.now(),
    playtime: data.playtime || 0,
    edits: data.edits ? data.edits.length : 0,
    playerName: data.playerName || undefined,
  });
  return ok;
}

export function loadWorldData(id) {
  return store.get('world.' + id, null);
}

/**
 * 生成世界缩略图（程序化像素风景）。
 */
export function worldThumbnail(seed, width = 184, height = 184) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32((seed || 1) >>> 0);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#3d6ea8');
  sky.addColorStop(0.62, '#9fc3e2');
  sky.addColorStop(0.63, '#6f9c39');
  sky.addColorStop(1, '#3d5a1d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  // 太阳
  ctx.fillStyle = 'rgba(255, 244, 200, 0.9)';
  ctx.beginPath();
  ctx.arc(width * (0.7 + rnd() * 0.2), height * 0.18, height * 0.06, 0, Math.PI * 2);
  ctx.fill();
  // 云
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 4; i++) {
    const cx = rnd() * width;
    const cy = height * (0.1 + rnd() * 0.25);
    const cw = width * (0.08 + rnd() * 0.12);
    ctx.fillRect(cx, cy, cw, 6);
    ctx.fillRect(cx + 6, cy - 6, cw * 0.6, 6);
  }
  // 远山
  const baseY = height * 0.62;
  for (let layer = 0; layer < 3; layer++) {
    ctx.fillStyle = ['#41632c', '#365425', '#2a451c'][layer];
    ctx.beginPath();
    ctx.moveTo(0, height);
    let y = baseY + layer * 10 + rnd() * 14;
    for (let x = 0; x <= width; x += 8) {
      y += (rnd() - 0.5) * 16;
      y = Math.max(baseY + layer * 8, Math.min(height * 0.86, y));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
  }
  // 前景草地像素块
  const block = 8;
  for (let x = 0; x < width; x += block) {
    const h = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < h; i++) {
      ctx.fillStyle = i === 0 ? '#7fb238' : '#6b4a2a';
      ctx.fillRect(x, height - block * (i + 1), block, block);
    }
  }
  return canvas.toDataURL('image/png');
}

export function renameWorld(id, name) {
  updateWorldMeta(id, { name });
}
