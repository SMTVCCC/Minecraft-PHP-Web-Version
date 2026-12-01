#!/usr/bin/env bash
# Minecraft Web 一键启动脚本（Linux / macOS）
set -euo pipefail
cd "$(dirname "$0")"

PORT="${1:-${PORT:-8000}}"
WS_PORT="${WS_PORT:-8081}"
WORKERS="${WORKERS:-8}"

if ! command -v php >/dev/null 2>&1; then
  echo "错误：未找到 PHP。请先安装 PHP 8.0+（需要 pdo_sqlite、zip 扩展）。"
  exit 1
fi

PHP_VER=$(php -r 'echo PHP_VERSION;')
if ! php -r 'exit(extension_loaded("pdo_sqlite") ? 0 : 1);'; then
  echo "错误：PHP 缺少 pdo_sqlite 扩展。"
  exit 1
fi

mkdir -p storage/mods storage/cache storage/tmp
chmod -R u+rwX storage 2>/dev/null || true

echo "=============================================="
echo " Minecraft Web · 我的世界网页版"
echo " PHP ${PHP_VER}"
echo " 游戏地址: http://localhost:${PORT}"
echo " 按 Ctrl+C 停止服务"
echo "=============================================="

WS_PID=""
if [ "${WITH_WS:-1}" = "1" ]; then
  if php -r '$s=@stream_socket_server("tcp://127.0.0.1:'"${WS_PORT}"'",$e,$m); if($s){fclose($s);exit(0);} exit(1);'; then
    echo "[WS] 启动 WebSocket 服务：ws://localhost:${WS_PORT}（在游戏内添加该地址即可低延迟联机）"
    php bin/wsserver.php 0.0.0.0 "${WS_PORT}" &
    WS_PID=$!
    trap 'if [ -n "${WS_PID}" ]; then kill "${WS_PID}" 2>/dev/null || true; fi' EXIT INT TERM
  else
    echo "[WS] 端口 ${WS_PORT} 已被占用，跳过 WebSocket 服务。"
  fi
fi

PHP_CLI_SERVER_WORKERS="${WORKERS}" php -S "0.0.0.0:${PORT}" -t public public/router.php
