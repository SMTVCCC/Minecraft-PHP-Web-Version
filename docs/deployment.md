# VoxelCraft Deployment Guide

## Requirements
- PHP 8.1+ (with `pdo_sqlite`)
- Composer 2
- Node.js 20+ (build only; not needed at runtime)
- nginx (production) or `php -S` (dev)
- Optional: ratchet-supervisor for production WS relay

## Development

```bash
npm install && composer install
npm run build           # produces public/assets/bundle.js
php bin/init-db.php     # creates data/db.sqlite

# Terminal 1 (HTTP)
php -S 127.0.0.1:8080 -t public

# Terminal 2 (WS relay)
php bin/ws-server.php   # listens on :8081

# Terminal 3 (dev HMR, optional)
npm run dev             # Vite on :5173, proxies /api + /ws to :8080/:8081
```

## Production (nginx + php-fpm + ratchet-supervisor)

### nginx config
```nginx
server {
    listen 80;
    server_name voxelcraft.example.com;
    root /opt/voxelcraft/public;
    index index.html;

    # Static assets
    location /assets/ {
        expires 30d;
        add_header Cache-Control "public";
    }

    # HTTP API
    location /api/ {
        try_files $uri /api/index.php;
    }

    # PHP fallback
    location ~ \.php$ {
        fastpass /run/php-fpm.sock;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    }

    # WebSocket relay
    location /ws {
        proxy_pass http://127.0.0.1:8081;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;
    }
}
```

### ratchet-supervisor (WS relay as a service)
```bash
composer global require cboden/ratchet-supervisor
ratchet-supervisor --no-color bin/ws-server.php
```

Or a systemd unit:
```ini
[Unit]
Description=VoxelCraft WS relay
After=network.target

[Service]
User=www-data
WorkingDirectory=/opt/voxelcraft
ExecStart=/usr/local/bin/ratchet-supervisor --no-color /opt/voxelcraft/bin/ws-server.php
Restart=always
Environment=VOXELCRAFT_WS_HOST=127.0.0.1 VOXELCRAFT_WS_PORT=8081 VOXELCRAFT_SECRET=<long-random>

[Install]
WantedBy=multi-user.target
```

## Configuration (env vars)

| Variable | Default | Description |
|---|---|---|
| `VOXELCRAFT_WS_HOST` | `0.0.0.0` | WS bind address |
| `VOXELCRAFT_WS_PORT` | `8081` | WS port |
| `VOXELCRAFT_SECRET` | dev fallback | JWT secret (use a long random string in prod) |

## Self-Hosting for Third Parties

A self-hostable server pack is at `GET /api/server-pack` (or built locally
via `bash tools/pack-server.sh`). Anyone can unpack it and run their own
relay; clients just point at the relay's `/ws` URL via the "Favorite
Servers" UI.
