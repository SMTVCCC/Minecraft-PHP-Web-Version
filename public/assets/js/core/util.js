// core/util.js — small DOM / math / storage helpers shared across the game.
// No dependencies. ES module.

/**
 * Create a DOM element with attributes and properties.
 *
 * @param {string} tag - element tag name
 * @param {object} [attrs] - optional attribute/property map.
 *   Recognized keys:
 *   - class   (string): sets className
 *   - text    (string): sets textContent
 *   - html    (string): sets innerHTML
 *   - style   (object|string): applies styles
 *   - onclick, onkeydown, oninput, ... (fn): adds event listener
 *   - data-* : sets dataset value (camelCase)
 *   - other keys: setAttribute if string/number, else setProperty
 */
export function el(tag, attrs = {}) {
	const node = document.createElement(tag);
	for (const key in attrs) {
		const value = attrs[key];
		if (value === undefined || value === null) continue;

		if (key === 'class') {
			node.className = value;
		} else if (key === 'text') {
			node.textContent = value;
		} else if (key === 'html') {
			node.innerHTML = value;
		} else if (key === 'style') {
			if (typeof value === 'object') {
				for (const k in value) {
					node.style[k] = value[k];
				}
			} else {
				node.style.cssText = value;
			}
		} else if (key === 'dataset') {
			for (const k in value) node.dataset[k] = value[k];
		} else if (key.startsWith('on') && key.length > 2) {
			// e.g. onclick, oninput, onkey
			const type = key.slice(2).toLowerCase();
			node.addEventListener(type, value);
		} else if (key === 'disabled') {
			node.disabled = !!value;
		} else if (key === 'checked') {
			node.checked = !!value;
		} else if (key === 'selected') {
			node.selected = !!value;
		} else if (key === 'value') {
			node.value = value;
		} else {
			// default: set attribute; if object/number, fall back to property
			if (typeof value === 'object') {
				node[key] = value;
			} else {
				node.setAttribute(key, value);
			}
		}
	}
	return node;
}

/** Escape a string for safe HTML embedding. */
export function escapeHtml(str) {
	if (str == null) return '';
	return String(str)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function clamp(v, min, max) {
	if (v < min) return min;
	if (v > max) return max;
	return v;
}

export function lerp(a, b, t) {
	return a + (b - a) * t;
}

/**
 * Simple localStorage wrapper.
 * All values are JSON-serialised; failures are swallowed silently.
 */
export const store = {
	get(key, defaultValue = null) {
		try {
			const raw = localStorage.getItem(key);
			if (raw === null) return defaultValue;
			return JSON.parse(raw);
		} catch (e) {
			return defaultValue;
		}
	},
	set(key, value) {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch (e) {
			// quota / JSON errors — silently ignore, but console.warn in dev
			// eslint-disable-next-line no-console
			if (typeof console !== 'undefined') console.warn('[store] set failed', key, e);
		}
	},
	remove(key) {
		try {
			localStorage.removeItem(key);
		} catch (e) {
			/* ignore */
		}
	},
};

/** Generate a random id (UUID-ish). */
export function uuid() {
	// Use crypto.randomUUID when available, otherwise fall back to v4-ish.
	if (typeof crypto !== 'undefined' && crypto.randomUUID) {
		return crypto.randomUUID();
	}
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		const v = c === 'x' ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

export function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function now() {
	return Date.now();
}

/** Convert an integer (seed) to a deterministic 32-bit hash. */
export function hashSeed(seed) {
	// FNV-1a
	let h = 0x811c9dc5;
	const s = String(seed);
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

export function hashCode(str) {
	let h = 0;
	const s = String(str || '');
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		h = (Math.imul(h, 31) + c) | 0;
	}
	return h >>> 0;
}

export default { el, escapeHtml, clamp, lerp, store, uuid, sleep, now, hashSeed, hashCode };
