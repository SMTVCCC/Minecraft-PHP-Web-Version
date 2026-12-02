// core/state.js — persistent settings / profile / world metadata.
// Backed by localStorage via util.js `store`. No network.

import { store, clamp, hashCode, uuid } from './util.js';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const SETTINGS_KEY = 'mcweb.settings';

export const DEFAULT_SETTINGS = {
	quality: 'balanced',
	renderDistance: 6, // in chunks
	resScale: 1, // canvas resolution multiplier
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
	renderer: 'auto', // 'auto' | 'webgl2' | 'webgl'
};

/**
 * Load settings from localStorage, merged over defaults.
 * @returns {object} the merged settings object (NOT exported as the live one —
 *   `settings` is what callers should use; this is the initial load only).
 */
export function loadSettings() {
	const saved = store.get(SETTINGS_KEY, {});
	const merged = Object.assign({}, DEFAULT_SETTINGS, saved);
	// Defensive: enforce clamps so a hand-edited localStorage value cannot
	// break the engine.
	clampSettings(merged); // mutates in place
	return merged;
}

// The live settings object. Mutate via `clampSettings` (which persists) or
// assign directly then call saveSettings().
export let settings = loadSettings();

export function saveSettings() {
	store.set(SETTINGS_KEY, settings);
}

export const QUALITY_PRESETS = {
	fast: {
		label: '流畅',
		desc: '优先帧率，适合集成显卡与低配设备',
		values: {
			renderDistance: 4,
			resScale: 0.75,
			maxFps: 60,
			smoothLighting: false,
			clouds: false,
			postFx: false,
			particles: false,
		},
	},
	balanced: {
		label: '均衡',
		desc: '画质与性能的平衡，推荐大多数设备',
		values: {
			renderDistance: 6,
			resScale: 1,
			maxFps: 60,
			smoothLighting: true,
			clouds: true,
			postFx: true,
			particles: true,
		},
	},
	high: {
		label: '高清',
		desc: '更远的视野与更细腻的画面',
		values: {
			renderDistance: 10,
			resScale: 1,
			maxFps: 240,
			smoothLighting: true,
			clouds: true,
			postFx: true,
			particles: true,
		},
	},
};

/** Apply a named quality preset. */
export function applyQualityPreset(key) {
	const preset = QUALITY_PRESETS[key];
	if (!preset) return settings;
	Object.assign(settings, preset.values, { quality: key });
	saveSettings();
	return settings;
}

/** Reset to defaults. */
export function resetSettings() {
	Object.assign(settings, DEFAULT_SETTINGS);
	saveSettings();
	return settings;
}

/**
 * Apply a partial patch to settings, clamping numeric fields. Persists.
 * @returns {object} settings
 */
export function clampSettings(patch) {
	if (patch) Object.assign(settings, patch);
	// Defensive clamps
	settings.renderDistance = clamp(Number(settings.renderDistance) || 6, 2, 16);
	settings.resScale = clamp(Number(settings.resScale) || 1, 0.5, 1.5);
	settings.maxFps = clamp(Number(settings.maxFps) || 60, 30, 240);
	settings.fov = clamp(Number(settings.fov) || 75, 50, 110);
	settings.sensitivity = clamp(Number(settings.sensitivity) || 1, 0.3, 2.5);
	settings.volume = clamp(Number(settings.volume) || 0.6, 0, 1);
	saveSettings();
	return settings;
}

// ---------------------------------------------------------------------------
// Player profile
// ---------------------------------------------------------------------------

export const PROFILE_KEY = 'mcweb.profile';

function randomHex32() {
	// 32 hex characters
	let s = '';
	const chars = '0123456789abcdef';
	for (let i = 0; i < 32; i++) s += chars[(Math.random() * 16) | 0];
	return s;
}

export function loadProfile() {
	const saved = store.get(PROFILE_KEY, null);
	if (saved && typeof saved === 'object') {
		// normalise
		if (!saved.name) saved.name = 'Steve';
		if (!saved.playerId || saved.playerId.length < 32) saved.playerId = randomHex32();
		if (!saved.skin || !String(saved.skin).startsWith('#')) saved.skin = '#4a90d9';
		return saved;
	}
	const p = { name: 'Steve', playerId: randomHex32(), skin: '#4a90d9' };
	store.set(PROFILE_KEY, p);
	return p;
}

export const profile = loadProfile();

export function saveProfile() {
	store.set(PROFILE_KEY, profile);
}

// ---------------------------------------------------------------------------
// World metadata (per-world chunk data stored separately under WORLD_PREFIX)
// ---------------------------------------------------------------------------

export const WORLDS_KEY = 'mcweb.worlds';
export const WORLD_PREFIX = 'mcweb.world.';

export function listWorlds() {
	return store.get(WORLDS_KEY, []);
}

export function saveWorlds(worlds) {
	store.set(WORLDS_KEY, worlds);
}

function newWorldId() {
	const ts = Date.now().toString(36);
	const rand = uuid().replace(/-/g, '').slice(0, 8);
	return 'w' + ts + rand;
}

function normalizeWorld(w) {
	const name = String(w.name || 'World').slice(0, 32);
	const seed = typeof w.seed === 'number' ? Math.floor(w.seed) : hashCode(name);
	const mode = w.mode === 'creative' ? 'creative' : 'survival';
	const out = {
		id: w.id || newWorldId(),
		name,
		seed,
		mode,
		createdAt: w.createdAt || Date.now(),
		lastPlayedAt: w.lastPlayedAt || w.createdAt || Date.now(),
		playtime: Number(w.playtime) || 0,
	};
	return out;
}

export function createWorld({ name, seed, mode } = {}) {
	const worlds = listWorlds();
	const w = normalizeWorld({
		name: name || 'World ' + (worlds.length + 1),
		seed: seed != null ? seed : null,
		mode,
	});
	if (w.seed == null || !isFinite(w.seed)) w.seed = hashCode(w.name + Date.now());
	worlds.push(w);
	// sort newest first
	worlds.sort((a, b) => b.createdAt - a.createdAt);
	saveWorlds(worlds);
	// initial empty data entry
	saveWorldData(w.id, { edits: {}, spawn: null });
	return w;
}

export function updateWorld(id, patch) {
	const worlds = listWorlds();
	const idx = worlds.findIndex((w) => w.id === id);
	if (idx < 0) return null;
	const merged = normalizeWorld(Object.assign({}, worlds[idx], patch));
	worlds[idx] = merged;
	saveWorlds(worlds);
	return merged;
}

export function deleteWorld(id) {
	const worlds = listWorlds();
	const next = worlds.filter((w) => w.id !== id);
	saveWorlds(next);
	// best-effort remove chunk data
	store.remove(WORLD_PREFIX + id);
	store.remove(WORLD_PREFIX + id + '.player');
	// clear last-played if it points to this world
	const last = store.get(WORLD_PREFIX + 'last', null);
	if (last === id) store.remove(WORLD_PREFIX + 'last');
}

export function loadWorldData(id) {
	return store.get(WORLD_PREFIX + id, { edits: {}, spawn: null });
}

export function saveWorldData(id, data) {
	store.set(WORLD_PREFIX + id, data);
}

export function lastWorldId() {
	return store.get(WORLD_PREFIX + 'last', null);
}

export function setLastWorldId(id) {
	store.set(WORLD_PREFIX + 'last', id);
}

export default {
	DEFAULT_SETTINGS,
	QUALITY_PRESETS,
	loadSettings,
	saveSettings,
	applyQualityPreset,
	resetSettings,
	clampSettings,
	loadProfile,
	saveProfile,
	listWorlds,
	saveWorlds,
	createWorld,
	updateWorld,
	deleteWorld,
	loadWorldData,
	saveWorldData,
	lastWorldId,
	setLastWorldId,
};
