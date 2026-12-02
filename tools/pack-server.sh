#!/usr/bin/env bash
# Build a minimal self-hostable server pack tarball.
# Includes: api/, bin/, public/index.html, composer.json, README
set -euo pipefail
cd "$(dirname "$0")/.."
VER="1.0.0"
OUT="server-pack/voxelcraft-server-${VER}.tar.gz"
STAGE=$(mktemp -d)
PKG="$STAGE/voxelcraft-server"
mkdir -p "$PKG"
cp -r api public composer.json "$PKG/"
mkdir -p "$PKG/bin"
cp -f bin/*.php "$PKG/bin/"
# Use the committed server-pack/README.md as the in-pack README
if [ -f server-pack/README.md ]; then
  cp -f server-pack/README.md "$PKG/README.md"
else
  cat > "$PKG/README.md" <<'EOF'
# VoxelCraft Self-Hosted Server Pack
Copy of the VoxelCraft backend. Quick start:
    composer install
    php bin/init-db.php
    php -S 0.0.0.0:8080 -t public
    php bin/ws-server.php   # WS relay on :8081
EOF
fi
# Ensure frontend bundle is present
if [ ! -f public/assets/bundle.js ]; then
  echo "[pack] public/assets/bundle.js missing — running npm run build"
  npm run build || echo "[pack] WARN: build failed, pack will lack frontend"
fi
tar -czf "$OUT" -C "$STAGE" voxelcraft-server
rm -rf "$STAGE"
echo "[pack] wrote $OUT ($(du -h "$OUT" | cut -f1))"
