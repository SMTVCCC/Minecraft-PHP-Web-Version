// Core game orchestration: engine + player + UI + multiplayer.
import { Engine } from './engine/Engine.js';
import { loadAtlas } from './engine/Atlas.js';
import { Player } from './player/Player.js';
import { World } from './world/World.js';
import { Terrain } from './world/Terrain.js';
import { HUD, Menu } from './ui/UI.js';
import { state as settings, subscribe } from './settings/State.js';
import { MultiplayerClient } from './multiplayer/Client.js';
import { ModLoader } from './mods/ModLoader.js';
import { ModRegistry } from './mods/ModRegistry.js';

export async function createGame({ canvas, ui }) {
  // 1. Mod registry (vanilla pre-registered)
  const engine = null; // placeholder, real engine created after world
  const registry = new ModRegistry({ world: null, registryHost: 'engine' });

  // 2. World
  const terrain = new Terrain(0xC0FFEE);
  const world = new World({ width: 512, height: 128, depth: 512 });
  terrain.generate(world);
  registry._attachWorld(world);

  // 3. Engine (3D renderer + input)
  const engineInstance = new Engine({
    canvas,
    world,
    settings,
    fogDistance: settings.renderDistance * 16,
  });

  // 4. Atlas (vanilla tiles first)
  await loadAtlas(engineInstance, registry);

  // 5. Player
  const spawn = terrain.findSpawn(world);
  const player = new Player({
    pos: spawn, world, engine: engineInstance,
    creative: true,
    health: 20, hunger: 20,
  });
  player.attachToEngine();

  // 6. UI
  const menu = new Menu({ ui, mp: null });
  const hud = new HUD({ ui, player, registry });

  // 7. Multiplayer (lazy connect)
  const mp = new MultiplayerClient({
    wsUrl: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws',
    world, registry, hud, engine: engineInstance,
  });
  mp.setLocalPlayerGetter(() => player);
  menu.mp = mp;

  // 8. Mod loader
  const loader = new ModLoader({ registry, engine: engineInstance, world });

  // 9. Subscribe to settings changes
  subscribe((s) => {
    engineInstance._applySettings();
    // Re-mark chunks for render-distance change
    if (s.renderDistance !== settings.renderDistance) {
      // full refresh: clear cache (next update will mark all chunks dirty)
      engineInstance.dirtyChunks.clear();
      for (const c of world.eachChunk()) engineInstance.markChunkDirty(c[0], c[1], c[2]);
    }
  });

  // 10. Wire block edits → mp broadcast
  const origSet = world.setBlock.bind(world);
  world.setBlock = (x, y, z, id) => {
    const ok = origSet(x, y, z, id);
    if (ok) {
      engineInstance.markChunkDirty(x >> 4, y >> 4, z >> 4);
      if (mp.connected) {
        if (id === 0) mp.broadcastBlockBreak(x, y, z);
        else mp.broadcastBlockSet(x, y, z, id);
      }
    }
    return ok;
  };

  const game = {
    engine: engineInstance, world, player, menu, hud, mp, loader, registry, settings,
  };

  menu.showMain(game);

  // Initial render (start the loop immediately; menu overlays)
  engineInstance.startLoop();
  // Mark all chunks dirty so they get built
  for (const c of world.eachChunk()) engineInstance.markChunkDirty(c[0], c[1], c[2]);

  return {
    ...game,
    start() { hud.show(); },
  };
}
