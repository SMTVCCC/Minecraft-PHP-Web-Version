<?php

declare(strict_types=1);

/**
 * Minecraft Web — application bootstrap.
 *
 * Sets global application constants and error handling. Must be required
 * before any other server file.
 */

define('APP_NAME', 'mcweb');
define('APP_VERSION', '1.0.0');
define('APP_PROTOCOL', 1);

// Resolve the project root: server/ sits next to public/, storage/, packs/.
if (!defined('STORAGE_DIR')) {
    define('STORAGE_DIR', dirname(__DIR__) . '/storage');
}

if (!is_dir(STORAGE_DIR)) {
    @mkdir(STORAGE_DIR, 0777, true);
}

// Error reporting: show errors in non-production CLI/dev, log otherwise.
error_reporting(E_ALL);

$isCli = \PHP_SAPI === 'cli';
$isProd = getenv('APP_ENV') === 'production' || (isset($_SERVER['X-Forwarded-Proto']) && $_SERVER['X-Forwarded-Proto'] === 'https');

ini_set('display_errors', $isCli ? '1' : ($isProd ? '0' : '1'));
ini_set('log_errors', '1');
ini_set('error_log', STORAGE_DIR . '/php-error.log');

set_exception_handler(function (Throwable $e): void {
    error_log('[mcweb] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'internal error', 'detail' => $isCli ? $e->getMessage() : null]);
});
