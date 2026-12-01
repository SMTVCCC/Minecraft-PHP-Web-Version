<?php
/**
 * PHP 内置服务器路由脚本：
 *   PHP_CLI_SERVER_WORKERS=8 php -S 0.0.0.0:8000 -t public public/router.php
 * 已存在的静态文件由内置服务器直接返回，其余交给 index.php。
 */
$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$file = __DIR__ . $uri;
if ($uri !== '/' && is_file($file) && !str_ends_with($uri, '.php')) {
    return false;
}
require __DIR__ . '/index.php';
