#!/usr/bin/env bash
# Run the smoke test (starts the PHP dev server if not running).
cd "$(dirname "$0")/.."

# Check whether the dev server is already running
if ! curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/healthz 2>/dev/null | grep -q '^2'; then
  echo "[smoke] starting PHP dev server on :8080"
  nohup php -S 127.0.0.1:8080 -t public > /tmp/php.log 2>&1 &
  echo $! > /tmp/php-server.pid
  sleep 2
fi
php bin/smoke-test.php
