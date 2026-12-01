<?php
/**
 * 前端控制器：API 路由 + 单页应用入口。
 */
declare(strict_types=1);

require_once __DIR__ . '/../server/bootstrap.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$base = app_base_path();
if ($base !== '' && str_starts_with($uri, $base)) {
    $uri = substr($uri, strlen($base));
}
if ($uri === '') {
    $uri = '/';
}
// 静态文件（部分 Web 服务器会回落到 index.php）
$file = PUBLIC_DIR . $uri;
$realFile = realpath($file);
$realPublic = realpath(PUBLIC_DIR);
if (
    $method === 'GET'
    && $uri !== '/'
    && $realFile !== false
    && $realPublic !== false
    && str_starts_with($realFile, $realPublic . DIRECTORY_SEPARATOR)
    && is_file($realFile)
    && !str_ends_with($uri, '.php')
) {
    $file = $realFile;
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    $types = [
        'css' => 'text/css; charset=utf-8',
        'js' => 'text/javascript; charset=utf-8',
        'mjs' => 'text/javascript; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon',
        'woff2' => 'font/woff2',
        'txt' => 'text/plain; charset=utf-8',
        'webmanifest' => 'application/manifest+json',
    ];
    header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
    header('Cache-Control: ' . (in_array($ext, ['png', 'jpg', 'svg', 'woff2'], true) ? 'public, max-age=604800' : 'no-cache'));
    readfile($file);
    exit;
}

// CORS（方便第三方 Web 服务器 / 客户端调用本 API）
if (str_starts_with($uri, '/api/')) {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Auth-Token');
    header('Access-Control-Max-Age: 86400');
    if ($method === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    api_dispatch($method, $uri);
    exit;
}

if ($method !== 'GET' && $method !== 'HEAD') {
    http_response_code(405);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Method Not Allowed';
    exit;
}

// 单页应用入口
$assetVersion = APP_VERSION . '.' . (int)@filemtime(PUBLIC_DIR . '/assets/js/main.js');
require __DIR__ . '/../server/views/layout.php';
