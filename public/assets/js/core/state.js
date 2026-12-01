import { store, clamp } from './util.js';

export const DEFAULT_SETTINGS = {
  quality: 'balanced',
  renderDistance: 6,
  resScale: 1,
  maxFps: 60,
  fov: 75,
  smoothLighting: true,
  clouds: true,
  particles: true,
  viewBob: true,
  postFx: true,
  showFps: false,
  showCoords: true,
  crosshair: true,
  sensitivity: 1,
  invertY: false,
  volume: 0.6,
  renderer: 'auto',
};

export const SETTINGS_KEY = 'mcweb.settings';

export function loadSettings() {
  const saved = store.get(SETTINGS_KEY, {});
  return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export let settings = loadSettings();

export function saveSettings() {
  store.set(SETTINGS_KEY, settings);
}

export const QUALITY_PRESETS = {
  fast: {
    label: '流畅',
    desc: '优先帧率，适合集成显卡与低配设备',
    values: { renderDistance: 4, resScale: 0.75, maxFps: 60, smoothLighting: false, clouds: false, postFx: false, particles: false },
  },
  balanced: {
    label: '均衡',
    desc: '画质与性能的平衡，推荐大多数设备',
    values: { renderDistance: 6, resScale: 1, maxFps: 60, smoothLighting: true, clouds: true, postFx: true, particles: true },
  },
  high: {
    label: '高清',
    desc: '更远的视野与更细腻的画面',
    values: { renderDistance: 10, resScale: 1, maxFps: 240, smoothLighting: true, clouds: true, postFx: true, particles: true },
  },
};

export function applyQualityPreset(key) {
  const preset = QUALITY_PRESETS[key];
  if (!preset) return settings;
  Object.assign(settings, preset.values, { quality: key });
  saveSettings();
  return settings;
}

export function resetSettings() {
  Object.assign(settings, DEFAULT_SETTINGS);
  saveSettings();
  return settings;
}

export const PROFILE_KEY = 'mcweb.profile';

function randomPlayerId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 16; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

export function loadProfile() {
  const saved = store.get(PROFILE_KEY, {});
  return {
    name: (saved && saved.name) || 'Steve',
    playerId: (saved && saved.playerId) || randomPlayerId(),
    skin: (saved && saved.skin) || '#4a90d9',
  };
}

export const profile = loadProfile();

export function saveProfile() {
  store.set(PROFILE_KEY, profile);
}

export const WORLDS_KEY = 'mcweb.worlds';
export const WORLD_PREFIX = 'mcweb.world.';

export function listWorlds() {
  const worlds = store.get(WORLDS_KEY, []);
  return Array.isArray(worlds) ? worlds : [];
}

export function saveWorlds(worlds) {
  store.set(WORLDS_KEY, worlds);
}

export function createWorld({ name, seed, mode }) {
  const id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const parsedSeed = String(seed || '').trim();
  const numericSeed = parsedSeed !== '' && Number.isFinite(Number(parsedSeed))
    ? (Number(parsedSeed) | 0)
    : (() => {
        let h = 2166136261;
        const text = parsedSeed || String(Math.random());
        for (let i = 0; i < text.length; i++) {
          h ^= text.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return h | 0;
      })();
  const world = {
    id,
    name: (name || '新的世界').slice(0, 32),
    seed: numericSeed,
    mode: mode === 'creative' ? 'creative' : 'survival',
    createdAt: Date.now(),
    lastPlayedAt: Date.now(),
    playtime: 0,
  };
  const worlds = listWorlds();
  worlds.unshift(world);
  saveWorlds(worlds);
  return world;
}

export function updateWorld(id, patch) {
  const worlds = listWorlds();
  const idx = worlds.findIndex((w) => w.id === id);
  if (idx >= 0) {
    worlds[idx] = { ...worlds[idx], ...patch };
    saveWorlds(worlds);
    return worlds[idx];
  }
  return null;
}

export function deleteWorld(id) {
  saveWorlds(listWorlds().filter((w) => w.id !== id));
  store.remove(WORLD_PREFIX + id);
  if (store.get('mcweb.lastWorldId') === id) store.remove('mcweb.lastWorldId');
}

export function loadWorldData(id) {
  return store.get(WORLD_PREFIX + id, null);
}

export function saveWorldData(id, data) {
  const ok = store.set(WORLD_PREFIX + id, data);
  if (ok) updateWorld(id, { lastPlayedAt: Date.now(), playtime: data.playtime || 0 });
  return ok;
}

export function lastWorldId() {
  return store.get('mcweb.lastWorldId', null);
}

export function setLastWorldId(id) {
  if (id) store.set('mcweb.lastWorldId', id);
}

export function clampSettings(patch) {
  Object.assign(settings, patch || {});
  settings.renderDistance = clamp(Number(settings.renderDistance) || 6, 2, 16);
  settings.resScale = clamp(Number(settings.resScale) || 1, 0.5, 1.5);
  settings.maxFps = clamp(Number(settings.maxFps) || 60, 30, 240);
  settings.fov = clamp(Number(settings.fov) || 75, 50, 110);
  settings.sensitivity = clamp(Number(settings.sensitivity) || 1, 0.3, 2.5);
  settings.volume = clamp(Number(settings.volume) || 0, 0, 1);
  saveSettings();
  return settings;
}
