// VoxelCraft reactive settings.
//
// Each key is a property of `state`. Subscribers are notified on change.
const STORAGE_KEY = 'voxelcraft.settings';

function load() {
  const defaults = {
    renderDistance: 9,        // 5..12
    chunkMeshLod: 'auto',    // 'auto' | 'high' | 'low'
    frameCap: 60,           // 0=unlimited, 30, 60, 120
    fov: 75,                // 45..110
    brightness: 1.0,        // 0.5..2.0
    textureQuality: 'high', // 'low' | 'high'
    particles: true,
    sound: true,
    dayNight: true,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return defaults;
}

function save(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export const state = load();
const subs = new Set();

function notify() {
  for (const f of subs) f(state);
  save(state);
}

export function set(key, value) {
  state[key] = value;
  notify();
}

export function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
