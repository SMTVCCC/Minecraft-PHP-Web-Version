# VoxelCraft

Browser-based voxel sandbox (Minecraft-like) with a PHP backend.
The 3D engine runs 100% in the browser via WebGL (Three.js); the PHP
backend provides room management, world persistence, mod registry,
and a WebSocket relay for multiplayer.

## Quick start

```bash
# 1. Install dependencies
npm install
composer install

# 2. Fetch textures + build the frontend bundle
npm run build

# 3. Initialize the database
php bin/init-db.php

# 4. Start HTTP + WS (in two terminals)
php -S 127.0.0.1:8080 -t public
php bin/ws-server.php    # listens on :8081

# 5. Open in browser
open http://127.0.0.1:8080
```

## Multiplayer

Open `http://127.0.0.1:8080` in two browser tabs → "Multiplayer" →
"Create Room" in one tab, the same room in another. Each tab is a
distinct player; positions + block edits sync at 10 Hz.

## Modding

Mods are JSON manifests (see `docs/mod-spec.md`). Install via:

```bash
curl -X POST http://127.0.0.1:8080/api/mods \
  -H 'Content-Type: application/json' \
  -d '{"id":"my-mod","name":"My Mod","version":"0.1","blocks":[{"id":"my_block"}]}'
```

Then in the game, click "Mods" → "Load sample mods" (or hot-load from a
URL via the console: `game.loader.loadFromJsonUrl('/my-mod.json')`).

## Custom server

A self-hostable server pack (just the PHP relay) is available at:
`GET /api/server-pack`.

## License

- Engine: Three.js (MIT), VoxelCraft (MIT)
- Textures: Mojang `bedrock-samples` + `destruc7i0n/minecraft-textures`
  (non-commercial only, see Mojang EULA)
