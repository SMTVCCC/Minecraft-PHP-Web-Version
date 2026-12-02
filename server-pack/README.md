# VoxelCraft Self-Hosted Server Pack

A minimal PHP + Ratchet relay you can deploy on any VPS.
This pack contains:
- `api/` — the HTTP router + services
- `bin/` — CLI scripts (init-db, ws-server, smoke-test)
- `public/` — the static frontend + /api front controller
- `composer.json`

## Quick start

```bash
# 1. Get PHP 8.1+ and composer
# 2. Install dependencies
composer install

# 3. Initialize the database (creates data/db.sqlite)
php bin/init-db.php

# 4. Start the HTTP server
php -S 0.0.0.0:8080 -t public

# 5. (in a new terminal) Start the WS relay
php bin/ws-server.php   # listens on :8081
```

Then point your browser at `http://your-host:8080`.

## Production

For nginx:
- `server` block with `location / { root public; index index.html index.php; }`
- `location /api/ { try_files $uri /api/index.php; }`
- `location /ws { proxy_pass http://127.0.0.1:8081; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }`

Run the WS relay as a supervised service:
```bash
# systemd unit example (voxelet-craft-ws.service)
[Service]
ExecStart=/usr/bin/php /opt/voxelcraft/bin/ws-server.php
Restart=always
Environment=VOXELCRAFT_WS_HOST=0.0.0.0 VOXELCRAFT_WS_PORT=8081 VOXELCRAFT_SECRET=<long-random>
```

## Notes
- This is a relay only: world state lives in each client (v1).
  A future release will add server-authoritative world state.
- The frontend assumes `/assets/bundle.js` is prebuilt (run
  `npm run build` before shipping).
- The `data/` directory (SQLite DB, world blobs) should be backed up.
