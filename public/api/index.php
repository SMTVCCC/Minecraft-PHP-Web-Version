<?php
// VoxelCraft public API front controller.
// For Apache, .htaccess rewrites /api/* to this file.
// For `php -S`, this file is executed directly and proxies to /api/index.php.

if (!defined('VOXELCRAFT_PUBLIC_PROXY')) {
    define('VOXELCRAFT_PUBLIC_PROXY', true);
} else {
    // Already in the middle of the router; stop re-entering.
    return;
}

$apiIndex = null;
foreach ([__DIR__ . '/../../api/index.php', __DIR__ . '/../api/index.php'] as $candidate) {
    if (file_exists($candidate)) {
        $apiIndex = $candidate;
        break;
    }
}
if ($apiIndex === null) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['error' => 'api/index.php not found; check server layout']);
    exit;
}
require $apiIndex;
