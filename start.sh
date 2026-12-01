#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

PORT="${PORT:-8080}"
HOST="${HOST:-0.0.0.0}"

if ! command -v php >/dev/null 2>&1; then
  echo "未找到 php，请先安装 PHP 8.0+"
  exit 1
fi

echo "Minecraft Web"
echo "  PHP:  $(php -r 'echo PHP_VERSION;')"
echo "  地址: http://127.0.0.1:${PORT}"
echo "  停止: Ctrl+C"
echo

exec php -S "${HOST}:${PORT}" -t public public/router.php
