<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/server/bootstrap.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uri = parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
$base = app_base_path();
if ($base !== '' && str_starts_with($uri, $base)) {
    $uri = substr($uri, strlen($base));
}
$uri = '/' . ltrim($uri, '/');

if ($method === 'OPTIONS') {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Auth-Token');
    http_response_code(204);
    exit;
}

if (str_starts_with($uri, '/api/')) {
    require_once SERVER_DIR . '/api.php';
    api_handle($method, substr($uri, 5));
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
    $ext = strtolower(pathinfo($realFile, PATHINFO_EXTENSION));
    $types = [
        'css' => 'text/css; charset=utf-8',
        'js' => 'text/javascript; charset=utf-8',
        'mjs' => 'text/javascript; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'ico' => 'image/x-icon',
        'woff2' => 'font/woff2',
        'txt' => 'text/plain; charset=utf-8',
        'md' => 'text/markdown; charset=utf-8',
    ];
    header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
    header('Cache-Control: ' . (in_array($ext, ['png', 'jpg', 'jpeg', 'webp', 'woff2', 'svg'], true) ? 'public, max-age=86400' : 'no-cache'));
    header('Content-Length: ' . (string)filesize($realFile));
    readfile($realFile);
    exit;
}

require SERVER_DIR . '/views/layout.php';
