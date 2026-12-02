import { defineConfig } from 'vite';
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync, statSync, copyFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const __dirname = dirname(process.cwd ? process.cwd() : '.');
const root = process.cwd();

// Copy static files from public/ and api/ into dist/.
// Vite emits dist/assets/bundle.js — the HTML references /assets/bundle.js.
// Then we copy bundle.js to public/assets/bundle.js for PHP dev server.
function postBuildPlugin() {
  return {
    name: 'voxelcraft-post-build',
    async closeBundle() {
      const dist = resolve(root, 'dist');
      // 1. Copy public/ static files to dist/ (skip dist/index.html since Vite emits its own)
      copyDir(resolve(root, 'public'), dist, (rel) => {
        if (rel === 'index.html') return false; // Vite already emitted it
        if (rel.startsWith('assets/')) return false; // Vite already emitted bundle
        return true;
      });
      // 2. Copy api/ router to dist/api/
      copyDir(resolve(root, 'api'), resolve(dist, 'api'), () => true);
      // 3. Copy data/mods/ to dist/data/mods/
      const modsSrc = resolve(root, 'data/mods');
      if (existsSync(modsSrc)) copyDir(modsSrc, resolve(dist, 'data/mods'), () => true);

      // 4. Mirror dist/assets/bundle.js to public/assets/bundle.js
      const bundleSrc = resolve(dist, 'assets/bundle.js');
      const bundleDest = resolve(root, 'public/assets/bundle.js');
      if (existsSync(bundleSrc)) {
        mkdirSync(dirname(bundleDest), { recursive: true });
        copyFileSync(bundleSrc, bundleDest);
        // Also copy the tile-map + individual tiles
        const tilesSrc = resolve(root, 'public/assets/textures');
        if (existsSync(tilesSrc)) {
          // (textures are already in public/assets/textures from the fetch-assets step)
        }
      }
      console.log('[post-build] mirrored bundle to public/assets/bundle.js');
    },
  };
}

function copyDir(src, dest, predicate = () => true) {
  if (!existsSync(src)) return;
  for (const rel of walk(src)) {
    if (!predicate(rel)) continue;
    const s = resolve(src, rel);
    const d = resolve(dest, rel);
    mkdirSync(dirname(d), { recursive: true });
    writeFileSync(d, readFileSync(s));
  }
}
function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = resolve(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p).map((r) => `${e}/${r}`));
    else out.push(e);
  }
  return out;
}

export default defineConfig({
  base: '/',
  root,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 10_000_000,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      input: resolve(root, 'src/main.js'),
      output: {
        format: 'iife',
        name: 'VoxelCraft',
        inlineDynamicImports: true,
        dir: 'dist/assets',
        entryFileNames: 'bundle.js',
        assetFileNames: 'assets/[name][extname]',
        banner: '/* VoxelCraft v1.0.0 */',
      },
    },
  },
  plugins: [postBuildPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/ws': { target: 'ws://127.0.0.1:8081', ws: true },
      '/data': 'http://127.0.0.1:8080',
    },
  },
});
