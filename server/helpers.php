<?php
declare(strict_types=1);

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Auth-Token');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $error, string $message, int $status = 400): void
{
    json_out(['ok' => false, 'error' => $error, 'message' => $message], $status);
}

function read_json(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function input_str(array $data, string $key, string $default = ''): string
{
    $v = $data[$key] ?? $default;
    return is_string($v) ? trim($v) : (is_numeric($v) ? (string)$v : $default);
}

function input_int(array $data, string $key, int $default = 0): int
{
    $v = $data[$key] ?? $default;
    return is_numeric($v) ? (int)$v : $default;
}

function auth_token(): string
{
    $header = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
    if ($header === '' && isset($_COOKIE['mcweb_token'])) {
        $header = (string)$_COOKIE['mcweb_token'];
    }
    if ($header === '' && isset($_GET['token'])) {
        $header = (string)$_GET['token'];
    }
    return trim($header);
}

function current_user(): ?array
{
    static $cached = false;
    static $user = null;
    if ($cached) {
        return $user;
    }
    $cached = true;
    $token = auth_token();
    if ($token === '') {
        return null;
    }
    $stmt = db()->prepare('SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?');
    $stmt->execute([$token]);
    $row = $stmt->fetch();
    $user = $row ?: null;
    return $user;
}

function require_user(): array
{
    $user = current_user();
    if (!$user) {
        json_error('unauthorized', '请先登录', 401);
    }
    return $user;
}

function new_token(int $userId): string
{
    $token = bin2hex(random_bytes(24));
    $stmt = db()->prepare('INSERT INTO tokens (token, user_id, created_at) VALUES (?,?,?)');
    $stmt->execute([$token, $userId, time()]);
    return $token;
}

function mod_dir_for(array $mod): string
{
    return (string)$mod['file_dir'];
}

function mod_public_info(array $mod, ?int $userId = null): array
{
    $manifest = json_decode((string)$mod['manifest'], true) ?: [];
    return [
        'id' => (int)$mod['id'],
        'slug' => $mod['slug'],
        'name' => $mod['name'],
        'version' => $mod['version'],
        'type' => $mod['type'],
        'apiVersion' => (string)$mod['api_version'],
        'description' => $mod['description'],
        'author' => $mod['author'],
        'enabled' => (bool)$mod['enabled'],
        'builtin' => (bool)$mod['builtin'],
        'manifest' => $manifest,
        'main' => (string)($manifest['main'] ?? 'main.js'),
        'textures' => $manifest['textures'] ?? null,
        'own' => $userId !== null && (int)($mod['owner_id'] ?? 0) === $userId,
    ];
}

function make_room_code(): string
{
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for ($attempt = 0; $attempt < 20; $attempt++) {
        $code = '';
        for ($i = 0; $i < 6; $i++) {
            $code .= $chars[random_int(0, strlen($chars) - 1)];
        }
        $stmt = db()->prepare('SELECT 1 FROM rooms WHERE code = ?');
        $stmt->execute([$code]);
        if (!$stmt->fetchColumn()) {
            return $code;
        }
    }
    return strtoupper(substr(bin2hex(random_bytes(5)), 0, 6));
}

function sanitize_relative_path(string $path): ?string
{
    $path = str_replace('\\', '/', $path);
    $parts = [];
    foreach (explode('/', $path) as $part) {
        if ($part === '' || $part === '.') {
            continue;
        }
        if ($part === '..' || $part[0] === '.') {
            return null;
        }
        $parts[] = $part;
    }
    return $parts ? implode('/', $parts) : null;
}

function room_cleanup(PDO $pdo): void
{
    $pdo->prepare('DELETE FROM room_players WHERE last_seen < ?')->execute([time() - 20]);
    $stmt = $pdo->prepare('SELECT code FROM rooms WHERE created_at < ?');
    $stmt->execute([time() - 86400]);
    foreach ($stmt->fetchAll() as $room) {
        $check = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ?');
        $check->execute([$room['code']]);
        if ((int)$check->fetchColumn() === 0) {
            $pdo->prepare('DELETE FROM rooms WHERE code = ?')->execute([$room['code']]);
            $pdo->prepare('DELETE FROM room_events WHERE room_code = ?')->execute([$room['code']]);
            $pdo->prepare('DELETE FROM room_blocks WHERE room_code = ?')->execute([$room['code']]);
            $pdo->prepare('DELETE FROM signals WHERE room_code = ?')->execute([$room['code']]);
        }
    }
    $pdo->prepare('DELETE FROM room_events WHERE created_at < ?')->execute([time() - 86400]);
}
