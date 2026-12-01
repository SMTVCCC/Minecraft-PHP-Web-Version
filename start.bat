@echo off
setlocal
cd /d "%~dp0"

if "%PORT%"=="" set PORT=8080

where php >nul 2>nul
if errorlevel 1 (
  echo 未找到 php，请先安装 PHP 8.0+ 并加入 PATH。
  pause
  exit /b 1
)

echo Minecraft Web
echo   地址: http://127.0.0.1:%PORT%
echo   停止: Ctrl+C
echo.

php -S 0.0.0.0:%PORT% -t public public/router.php
