@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if "%~1"=="" (set PORT=8000) else (set PORT=%~1)
if "%WS_PORT%"=="" set WS_PORT=8081

where php >nul 2>nul
if errorlevel 1 (
  echo 错误：未找到 PHP。请先安装 PHP 8.0+ 并加入 PATH。
  pause
  exit /b 1
)

if not exist storage\mods mkdir storage\mods
if not exist storage\cache mkdir storage\cache
if not exist storage\tmp mkdir storage\tmp

echo ==============================================
echo  Minecraft Web - 我的世界网页版
echo  游戏地址: http://localhost:%PORT%
echo  按 Ctrl+C 停止服务
echo ==============================================

set PHP_CLI_SERVER_WORKERS=8
php -S 0.0.0.0:%PORT% -t public public/router.php
