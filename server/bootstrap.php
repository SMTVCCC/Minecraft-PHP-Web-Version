<?php
declare(strict_types=1);

define('APP_VERSION', '1.0.0');
define('ROOT_DIR', dirname(__DIR__));
define('SERVER_DIR', __DIR__);
define('PUBLIC_DIR', ROOT_DIR . '/public');
define('STORAGE_DIR', ROOT_DIR . '/storage');
define('MODS_DIR', STORAGE_DIR . '/mods');
define('CACHE_DIR', STORAGE_DIR . '/cache');
define('PACKS_DIR', ROOT_DIR . '/packs');
define('DOCS_DIR', ROOT_DIR . '/docs');

foreach ([STORAGE_DIR, MODS_DIR, CACHE_DIR, STORAGE_DIR . '/tmp'] as $dir) {
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
}

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

function app_base_path(): string
{
    $script = str_replace('\\', '/', (string)($_SERVER['SCRIPT_NAME'] ?? ''));
    $base = rtrim(str_replace('/index.php', '', $script), '/');
    return $base === '' ? '' : $base;
}

function app_origin(): string
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $scheme = $https ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    return $scheme . '://' . $host;
}

set_exception_handler(static function (Throwable $e): void {
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode([
        'ok' => false,
        'error' => 'server_error',
        'message' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE);
});
