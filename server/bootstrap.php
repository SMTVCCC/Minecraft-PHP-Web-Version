<?php
/**
 * Minecraft Web - PHP 后端引导文件
 * 负责常量、目录、数据库、通用响应与鉴权。
 */
declare(strict_types=1);

define('APP_NAME', 'Minecraft Web');
define('APP_VERSION', '1.0.0');
define('APP_PROTOCOL', 1);

define('ROOT_DIR', dirname(__DIR__));
define('PUBLIC_DIR', ROOT_DIR . '/public');
define('STORAGE_DIR', ROOT_DIR . '/storage');
define('PACKS_DIR', ROOT_DIR . '/packs');
define('DOCS_DIR', ROOT_DIR . '/docs');
define('UPLOAD_MODS_DIR', STORAGE_DIR . '/mods');
define('DB_PATH', STORAGE_DIR . '/mcweb.sqlite');

foreach ([STORAGE_DIR, UPLOAD_MODS_DIR, STORAGE_DIR . '/cache', STORAGE_DIR . '/tmp'] as $dir) {
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
}

date_default_timezone_set('Asia/Shanghai');

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/api.php';

// ---------- 全局错误处理：API 返回 JSON ----------
set_exception_handler(static function (Throwable $e): void {
    error_log('[mcweb] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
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

/**
 * 计算应用部署的基础路径（支持子目录部署）。
 */
function app_base_path(): string
{
    $script = $_SERVER['SCRIPT_NAME'] ?? '/index.php';
    $dir = str_replace('\\', '/', dirname($script));
    if ($dir === '/' || $dir === '.') {
        return '';
    }
    return rtrim($dir, '/');
}

/**
 * 站点根地址（含协议、域名、子路径）。
 */
function app_origin(): string
{
    $scheme = 'http';
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        $scheme = 'https';
    } elseif (isset($_SERVER['HTTP_X_FORWARDED_PROTO'])) {
        $scheme = strtolower(explode(',', $_SERVER['HTTP_X_FORWARDED_PROTO'])[0]) === 'https' ? 'https' : 'http';
    }
    $host = $_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? 'localhost';
    return $scheme . '://' . $host . app_base_path();
}
