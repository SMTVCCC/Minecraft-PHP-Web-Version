<?php
/**
 * 通用工具函数。
 */
declare(strict_types=1);

function json_out(array $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400, string $code = 'bad_request'): void
{
    json_out(['ok' => false, 'error' => $code, 'message' => $message], $status);
}

function read_json(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === '' || $raw === false) {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function input_str(array $data, string $key, string $default = ''): string
{
    $v = $data[$key] ?? $default;
    return is_scalar($v) ? trim((string)$v) : $default;
}

function input_int(array $data, string $key, int $default = 0): int
{
    $v = $data[$key] ?? $default;
    return is_numeric($v) ? (int)$v : $default;
}

function input_float(array $data, string $key, float $default = 0.0): float
{
    $v = $data[$key] ?? $default;
    return is_numeric($v) ? (float)$v : $default;
}

function auth_token(): string
{
    $header = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
    if ($header !== '') {
        return trim($header);
    }
    return (string)($_COOKIE['mcweb_token'] ?? '');
}

function current_user(): ?array
{
    $token = auth_token();
    if ($token === '' || strlen($token) > 128) {
        return null;
    }
    $stmt = db()->prepare('SELECT id, username, created_at FROM users WHERE token = ?');
    $stmt->execute([$token]);
    $user = $stmt->fetch();
    return $user ?: null;
}

function require_user(): array
{
    $user = current_user();
    if (!$user) {
        json_error('需要登录后再操作', 401, 'unauthorized');
    }
    return $user;
}

function new_token(): string
{
    return bin2hex(random_bytes(24));
}

function client_ip(): string
{
    return (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

/**
 * 获取模组目录：内置优先，其次上传目录。
 */
function mod_dir_for(array $mod): ?string
{
    $dir = (string)($mod['file_dir'] ?? '');
    if ($dir !== '' && is_dir($dir)) {
        return realpath($dir) ?: null;
    }
    $builtin = PACKS_DIR . '/builtin/' . $mod['slug'];
    if (is_dir($builtin)) {
        return realpath($builtin) ?: null;
    }
    $uploaded = UPLOAD_MODS_DIR . '/' . $mod['slug'];
    if (is_dir($uploaded)) {
        return realpath($uploaded) ?: null;
    }
    return null;
}

function mod_public_info(array $mod): array
{
    $manifest = json_decode((string)$mod['manifest'], true) ?: [];
    return [
        'slug' => $mod['slug'],
        'name' => $mod['name'],
        'version' => $mod['version'],
        'type' => $mod['type'],
        'apiVersion' => $mod['api_version'],
        'description' => $mod['description'],
        'author' => $mod['author'],
        'enabled' => (bool)$mod['enabled'],
        'builtin' => (bool)$mod['builtin'],
        'ownerId' => $mod['owner_id'] !== null ? (int)$mod['owner_id'] : null,
        'manifest' => $manifest,
        'url' => '/api/mods/' . rawurlencode((string)$mod['slug']) . '/files/',
    ];
}

function valid_username(string $name): bool
{
    return (bool)preg_match('/^[\p{L}\p{N}_-]{2,20}$/u', $name);
}

function room_cleanup(PDO $pdo): void
{
    $now = time();
    $pdo->prepare('DELETE FROM room_players WHERE last_seen < ?')->execute([$now - 20]);
    $pdo->prepare('DELETE FROM room_events WHERE created_at < ?')->execute([$now - 3600]);
    $pdo->prepare('DELETE FROM signals WHERE created_at < ?')->execute([$now - 120]);
    $pdo->prepare('DELETE FROM rooms WHERE updated_at < ? AND code NOT IN (SELECT room_code FROM room_players)')->execute([$now - 86400]);
}

function make_room_code(): string
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $code = '';
    for ($i = 0; $i < 6; $i++) {
        $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    return $code;
}

function sanitize_relative_path(string $path): ?string
{
    $path = str_replace('\\', '/', $path);
    $parts = [];
    foreach (explode('/', $path) as $part) {
        if ($part === '' || $part === '.') {
            continue;
        }
        if ($part === '..' || str_starts_with($part, '.') && $part !== '.well-known') {
            return null;
        }
        $parts[] = $part;
    }
    return $parts ? implode('/', $parts) : null;
}
