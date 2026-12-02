#!/usr/bin/env bash
# VoxelCraft WS relay launcher.
# - Finds the repo root (walk up until vendor/autoload.php exists).
# - Ensures the DB is initialized.
# - Runs api/bin/ws-server.php via a small bootstrap that rewrites the
#   bootstrap tail (HttpServer adapter) for Ratchet 0.5.x.
set -euo pipefail
cd "$(dirname "$0")/.."

# Walk up to the repo root
ROOT="$(pwd)"
for i in 1 2 3; do
  [ -f "$ROOT/vendor/autoload.php" ] && break
  ROOT="$(dirname "$ROOT")" || break
done

# Make sure the DB exists
if [ ! -f "$ROOT/data/db.sqlite" ]; then
  echo "[ws] initializing database"
  php "$ROOT/bin/init-db.php"
fi

# Build a temporary ws-server.php with the Ratchet 0.5.x-compatible adapter
# tail, then run it.
TMP_WS="$(mktemp -d)"
trap 'rm -rf "$TMP_WS"' EXIT

# Read the original ws-server.php
ORIG="$ROOT/api/bin/ws-server.php"
cp "$ORIG" "$TMP_WS/ws-server.php"

# Replace the wire-up tail (from "// Wire up" to the end) with a Ratchet
# 0.5.x-compatible version that uses an HttpServerInterface adapter.
python3 - "$TMP_WS/ws-server.php" <<'PYEOF'
import re, sys
path = sys.argv[1]
src = open(path).read()

# Split at the "// Wire up" marker
marker = "// Wire up"
if marker in src:
    head, tail = src.split(marker, 1)
else:
    head, tail = src, ""

new_tail = '''// Wire up (Ratchet 0.5.x — WsServer accepts a HttpServerInterface adapter)
VoxelCraft\\Api\\Service\\Db::init(__DIR__ . '/../../data');

$relay = new WsRelay();
$host = getenv('VOXELCRAFT_WS_HOST') ?? '0.0.0.0';
$port = (int)(getenv('VOXELCRAFT_WS_PORT') ?? 8081);

class WsRelayHttpAdapter implements \\\\Ratchet\\\\Http\\\\HttpServerInterface {
    private \\\\Ratchet\\\\MessageComponentInterface $relay;
    public function __construct(\\\\Ratchet\\\\MessageComponentInterface $relay) {
        $this->relay = $relay;
    }
    public function onOpen(\\\\Ratchet\\\\ConnectionInterface $conn, \\\\Psr\\\\Http\\\\Message\\\\RequestInterface $request = null): void {
        $this->relay->onOpen($conn);
    }
    public function onMessage(\\\\Ratchet\\\\ConnectionInterface $conn, $data): void {
        $this->relay->onMessage($conn, $data);
    }
    public function onClose(\\\\Ratchet\\\\ConnectionInterface $conn): void {
        $this->relay->onClose($conn);
    }
    public function onError(\\\\Ratchet\\\\ConnectionInterface $conn, \\\\Throwable $e): void {
        $this->relay->onError($conn, $e);
    }
}

$adapter = new WsRelayHttpAdapter($relay);
$server = new \\\\Ratchet\\\\WebSocket\\\\WsServer($adapter);

$io = \\\\Ratchet\\\\Server\\\\IoServer::factory($server, $port, $host);
$relay->setLoop($io->loop);

fwrite(STDOUT, "VoxelCraft WS relay listening on ws://$host:$port\\n");
$io->run();
'''

open(path, 'w').write(head + marker + new_tail)
print("[ws] patched tail for Ratchet 0.5.x")
PYEOF

# Now patch the autoload-lookup block to point at the actual vendor dir
python3 - "$TMP_WS/ws-server.php" <<'PYEOF'
import re, sys
path = sys.argv[1]
src = open(path).read()
# The original block looks for __DIR__ . '/../../vendor/autoload.php' (api/bin
# level). In the tmp copy we keep that; just verify the path exists.
import os
expected = os.path.join(os.path.dirname(path), '..', '..', 'vendor', 'autoload.php')
expected = os.path.realpath(expected)
if os.path.exists(expected):
    print(f"[ws] autoload path ok: {expected}")
PYEOF

exec php "$TMP_WS/ws-server.php"
