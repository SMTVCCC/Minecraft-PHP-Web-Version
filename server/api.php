<?php
declare(strict_types=1);

require_once __DIR__ . '/pack.php';

function api_handle(string $method, string $path): void
{
    $method = strtoupper($method);
    $path = trim($path, '/');

    if ($path === 'ping') {
        $pdo = db();
        room_cleanup($pdo);
        $rooms = (int)$pdo->query('SELECT COUNT(*) FROM rooms')->fetchColumn();
        $players = (int)$pdo->query('SELECT COUNT(DISTINCT player_id) FROM room_players WHERE last_seen > ' . (time() - 15))->fetchColumn();
        json_out([
            'ok' => true,
            'app' => 'mcweb',
            'version' => APP_VERSION,
            'protocol' => 1,
            'rooms' => $rooms,
            'players' => $players,
            'features' => ['relay', 'websocket', 'p2p', 'mods', 'resourcepacks', 'shaderpacks'],
        ]);
    }

    if ($path === 'config') {
        json_out([
            'ok' => true,
            'version' => APP_VERSION,
            'base' => app_base_path(),
            'origin' => app_origin(),
            'maxUpload' => 25 * 1024 * 1024,
            'docs' => _docs_list(),
        ]);
    }

    if ($path === 'stats') {
        $pdo = db();
        json_out([
            'ok' => true,
            'users' => (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'servers' => (int)$pdo->query('SELECT COUNT(*) FROM servers')->fetchColumn(),
            'mods' => (int)$pdo->query('SELECT COUNT(*) FROM mods')->fetchColumn(),
            'rooms' => (int)$pdo->query('SELECT COUNT(*) FROM rooms')->fetchColumn(),
        ]);
    }

    if ($path === 'docs') {
        json_out(['ok' => true, 'docs' => _docs_list()]);
    }
    if (preg_match('#^docs/([a-z0-9_-]+)$#', $path, $m)) {
        $name = $m[1];
        $file = DOCS_DIR . '/' . $name . '.md';
        if (!is_file($file)) {
            json_error('doc_not_found', '文档不存在', 404);
        }
        json_out(['ok' => true, 'name' => $name, 'title' => _doc_title($name), 'markdown' => (string)file_get_contents($file)]);
    }

    if ($path === 'auth/register' && $method === 'POST') {
        $data = read_json();
        $username = input_str($data, 'username');
        $password = input_str($data, 'password');
        if (!preg_match('/^[\p{L}\p{N}_-]{3,20}$/u', $username)) {
            json_error('invalid_username', '用户名需为 3-20 位字母、数字、下划线或短横线');
        }
        if (strlen($password) < 6) {
            json_error('invalid_password', '密码至少 6 位');
        }
        $pdo = db();
        $stmt = $pdo->prepare('SELECT id FROM users WHERE username = ?');
        $stmt->execute([$username]);
        if ($stmt->fetchColumn()) {
            json_error('user_exists', '用户名已被占用', 409);
        }
        $stmt = $pdo->prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?,?,?)');
        $stmt->execute([$username, password_hash($password, PASSWORD_DEFAULT), time()]);
        $id = (int)$pdo->lastInsertId();
        $token = new_token($id);
        json_out(['ok' => true, 'token' => $token, 'user' => ['id' => $id, 'name' => $username]]);
    }

    if ($path === 'auth/login' && $method === 'POST') {
        $data = read_json();
        $username = input_str($data, 'username');
        $password = input_str($data, 'password');
        $pdo = db();
        $stmt = $pdo->prepare('SELECT * FROM users WHERE username = ?');
        $stmt->execute([$username]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, (string)$user['password_hash'])) {
            json_error('bad_credentials', '用户名或密码错误', 401);
        }
        $token = new_token((int)$user['id']);
        json_out(['ok' => true, 'token' => $token, 'user' => ['id' => (int)$user['id'], 'name' => $user['username']]]);
    }

    if ($path === 'auth/me') {
        $user = require_user();
        json_out(['ok' => true, 'user' => ['id' => (int)$user['id'], 'name' => $user['username']]]);
    }

    if ($path === 'auth/logout' && $method === 'POST') {
        $token = auth_token();
        if ($token !== '') {
            db()->prepare('DELETE FROM tokens WHERE token = ?')->execute([$token]);
        }
        json_out(['ok' => true]);
    }

    /* ---------------- 服务器 ---------------- */
    if ($path === 'servers' && $method === 'GET') {
        $user = current_user();
        $pdo = db();
        $sql = 'SELECT s.*, (SELECT COUNT(*) FROM favorites f WHERE f.server_id = s.id AND f.user_id = ?) AS fav FROM servers s ORDER BY s.official DESC, s.id ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$user ? (int)$user['id'] : 0]);
        $servers = [];
        foreach ($stmt->fetchAll() as $s) {
            $servers[] = [
                'id' => (int)$s['id'],
                'name' => $s['name'],
                'address' => $s['address'],
                'description' => $s['description'],
                'official' => (bool)$s['official'],
                'visits' => (int)$s['visits'],
                'favorite' => (bool)$s['fav'],
                'own' => $user && (int)($s['owner_id'] ?? 0) === (int)$user['id'],
            ];
        }
        json_out(['ok' => true, 'servers' => $servers]);
    }

    if ($path === 'servers' && $method === 'POST') {
        $user = require_user();
        $data = read_json();
        $name = input_str($data, 'name');
        $address = input_str($data, 'address');
        if ($name === '' || mb_strlen($name) > 40) {
            json_error('invalid_name', '服务器名称需为 1-40 个字符');
        }
        if (!preg_match('#^(https?|wss?)://[^\s/]+#i', $address)) {
            json_error('invalid_address', '地址需以 http://、https://、ws:// 或 wss:// 开头');
        }
        $stmt = db()->prepare('INSERT INTO servers (name, address, description, official, owner_id, visits, created_at) VALUES (?,?,?,0,?,0,?)');
        $stmt->execute([$name, rtrim($address, '/'), input_str($data, 'description'), (int)$user['id'], time()]);
        json_out(['ok' => true, 'id' => (int)db()->lastInsertId()]);
    }

    if (preg_match('#^servers/(\d+)$#', $path, $m) && $method === 'DELETE') {
        $user = require_user();
        $stmt = db()->prepare('DELETE FROM servers WHERE id = ? AND owner_id = ? AND official = 0');
        $stmt->execute([(int)$m[1], (int)$user['id']]);
        json_out(['ok' => true, 'deleted' => $stmt->rowCount() > 0]);
    }

    if (preg_match('#^servers/(\d+)/favorite$#', $path, $m) && $method === 'POST') {
        $user = require_user();
        $pdo = db();
        $stmt = $pdo->prepare('SELECT 1 FROM favorites WHERE user_id = ? AND server_id = ?');
        $stmt->execute([(int)$user['id'], (int)$m[1]]);
        if ($stmt->fetchColumn()) {
            $pdo->prepare('DELETE FROM favorites WHERE user_id = ? AND server_id = ?')->execute([(int)$user['id'], (int)$m[1]]);
            json_out(['ok' => true, 'favorite' => false]);
        }
        $pdo->prepare('INSERT INTO favorites (user_id, server_id, created_at) VALUES (?,?,?)')->execute([(int)$user['id'], (int)$m[1], time()]);
        json_out(['ok' => true, 'favorite' => true]);
    }

    if (preg_match('#^servers/(\d+)/visit$#', $path, $m) && $method === 'POST') {
        db()->prepare('UPDATE servers SET visits = visits + 1 WHERE id = ?')->execute([(int)$m[1]]);
        json_out(['ok' => true]);
    }

    /* ---------------- 模组 ---------------- */
    if ($path === 'mods' && $method === 'GET') {
        $user = current_user();
        $mods = db()->query('SELECT * FROM mods ORDER BY builtin DESC, created_at ASC')->fetchAll();
        json_out(['ok' => true, 'mods' => array_map(static fn($m) => mod_public_info($m, $user ? (int)$user['id'] : null), $mods)]);
    }

    if ($path === 'mods/upload' && $method === 'POST') {
        api_mod_upload();
    }

    if (preg_match('#^mods/([a-z0-9_-]+)/toggle$#', $path, $m) && $method === 'POST') {
        $user = current_user();
        $data = read_json();
        $enabled = !empty($data['enabled']) ? 1 : 0;
        $pdo = db();
        $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
        $stmt->execute([$m[1]]);
        $mod = $stmt->fetch();
        if (!$mod) {
            json_error('mod_not_found', '模组不存在', 404);
        }
        if (!(bool)$mod['builtin']) {
            if (!$user) {
                json_error('unauthorized', '请先登录', 401);
            }
            if ((int)($mod['owner_id'] ?? 0) !== (int)$user['id']) {
                json_error('forbidden', '只能修改自己上传的模组', 403);
            }
        }
        $pdo->prepare('UPDATE mods SET enabled = ? WHERE id = ?')->execute([$enabled, (int)$mod['id']]);
        json_out(['ok' => true, 'enabled' => (bool)$enabled]);
    }

    if (preg_match('#^mods/([a-z0-9_-]+)$#', $path, $m) && $method === 'DELETE') {
        $user = require_user();
        $pdo = db();
        $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
        $stmt->execute([$m[1]]);
        $mod = $stmt->fetch();
        if (!$mod) {
            json_error('mod_not_found', '模组不存在', 404);
        }
        if ((bool)$mod['builtin']) {
            json_error('builtin_protected', '内置模组不能删除', 403);
        }
        if ((int)($mod['owner_id'] ?? 0) !== (int)$user['id']) {
            json_error('forbidden', '无权删除该模组', 403);
        }
        _remove_dir((string)$mod['file_dir']);
        $pdo->prepare('DELETE FROM mods WHERE id = ?')->execute([(int)$mod['id']]);
        json_out(['ok' => true]);
    }

    if (preg_match('#^mods/([a-z0-9_-]+)/files/(.+)$#', $path, $m) && $method === 'GET') {
        api_mod_file($m[1], urldecode($m[2]));
    }

    /* ---------------- 房间 ---------------- */
    if ($path === 'rooms' && $method === 'GET') {
        $pdo = db();
        room_cleanup($pdo);
        $stmt = $pdo->prepare('SELECT r.*, (SELECT COUNT(*) FROM room_players p WHERE p.room_code = r.code AND p.last_seen > ?) AS online FROM rooms r WHERE r.created_at > ? ORDER BY r.id DESC LIMIT 50');
        $stmt->execute([time() - 15, time() - 86400]);
        $rooms = [];
        foreach ($stmt->fetchAll() as $r) {
            $rooms[] = [
                'code' => $r['code'],
                'name' => $r['name'],
                'mode' => $r['mode'],
                'seed' => (int)$r['seed'],
                'hasPassword' => (string)$r['password_hash'] !== '',
                'maxPlayers' => (int)$r['max_players'],
                'players' => (int)$r['online'],
                'mods' => json_decode((string)$r['mods'], true) ?: [],
                'createdAt' => (int)$r['created_at'],
            ];
        }
        json_out(['ok' => true, 'rooms' => $rooms]);
    }

    if ($path === 'rooms' && $method === 'POST') {
        $user = current_user();
        $data = read_json();
        $name = input_str($data, 'name', '未命名房间');
        $mode = input_str($data, 'mode', 'survival') === 'creative' ? 'creative' : 'survival';
        $seedRaw = input_str($data, 'seed');
        $seed = $seedRaw !== '' && is_numeric($seedRaw) ? (int)$seedRaw : random_int(1, 99999999);
        $password = input_str($data, 'password');
        $mods = $data['mods'] ?? [];
        if (!is_array($mods)) {
            $mods = [];
        }
        $mods = array_values(array_filter(array_map(static fn($v) => is_string($v) ? preg_replace('/[^a-z0-9_-]/', '', $v) : '', $mods)));
        $pdo = db();
        $code = make_room_code();
        $stmt = $pdo->prepare('INSERT INTO rooms (code, name, mode, seed, password_hash, mods, max_players, owner_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
        $stmt->execute([
            $code,
            mb_substr($name, 0, 40),
            $mode,
            $seed,
            $password !== '' ? password_hash($password, PASSWORD_DEFAULT) : '',
            json_encode($mods),
            12,
            $user ? (int)$user['id'] : null,
            time(),
        ]);
        $stmt = $pdo->prepare('SELECT * FROM rooms WHERE code = ?');
        $stmt->execute([$code]);
        json_out(['ok' => true, 'room' => _room_public($stmt->fetch(), $pdo)]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})$#', $path, $m) && $method === 'GET') {
        $pdo = db();
        $stmt = $pdo->prepare('SELECT * FROM rooms WHERE code = ?');
        $stmt->execute([$m[1]]);
        $room = $stmt->fetch();
        if (!$room) {
            json_error('room_not_found', '房间不存在或已关闭', 404);
        }
        json_out(['ok' => true, 'room' => _room_public($room, $pdo)]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/join$#', $path, $m) && $method === 'POST') {
        api_room_join($m[1]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/sync$#', $path, $m) && $method === 'POST') {
        api_room_sync($m[1]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/edit$#', $path, $m) && $method === 'POST') {
        api_room_edit($m[1]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/chat$#', $path, $m) && $method === 'POST') {
        api_room_chat($m[1]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/leave$#', $path, $m) && $method === 'POST') {
        $data = read_json();
        $pid = input_str($data, 'playerId');
        $pdo = db();
        $pdo->prepare('DELETE FROM room_players WHERE room_code = ? AND player_id = ?')->execute([$m[1], $pid]);
        $name = input_str($data, 'name', '玩家');
        $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)')
            ->execute([$m[1], $pid, 'leave', json_encode(['name' => $name], JSON_UNESCAPED_UNICODE), time()]);
        json_out(['ok' => true]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/signal$#', $path, $m)) {
        $pdo = db();
        if ($method === 'POST') {
            $data = read_json();
            $from = input_str($data, 'from');
            $to = input_str($data, 'to');
            if ($from === '' || $to === '') {
                json_error('invalid_signal', '缺少 from/to');
            }
            $stmt = $pdo->prepare('INSERT INTO signals (room_code, from_id, to_id, type, payload, created_at) VALUES (?,?,?,?,?,?)');
            $stmt->execute([
                $m[1], $from, $to,
                input_str($data, 'type', 'signal'),
                json_encode($data['payload'] ?? null, JSON_UNESCAPED_UNICODE),
                time(),
            ]);
            json_out(['ok' => true]);
        }
        $to = (string)($_GET['to'] ?? '');
        $since = (int)($_GET['since'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM signals WHERE room_code = ? AND to_id = ? AND id > ? ORDER BY id ASC LIMIT 100');
        $stmt->execute([$m[1], $to, $since]);
        $items = [];
        foreach ($stmt->fetchAll() as $s) {
            $items[] = [
                'id' => (int)$s['id'],
                'from' => $s['from_id'],
                'to' => $s['to_id'],
                'type' => $s['type'],
                'payload' => json_decode((string)$s['payload'], true),
                'at' => (int)$s['created_at'],
            ];
        }
        json_out(['ok' => true, 'signals' => $items]);
    }

    if ($path === 'serverpack' && $method === 'GET') {
        $fresh = !empty($_GET['fresh']);
        $zip = build_server_pack($fresh);
        if (!$zip) {
            json_error('pack_failed', '开服包生成失败', 500);
        }
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="minecraft-web-server-' . APP_VERSION . '.zip"');
        header('Content-Length: ' . (string)filesize($zip));
        readfile($zip);
        exit;
    }

    json_error('not_found', '接口不存在', 404);
}

function _docs_list(): array
{
    $list = [
        ['name' => 'usage', 'title' => '功能使用说明'],
        ['name' => 'deploy', 'title' => '安装与部署'],
        ['name' => 'modding', 'title' => '模组开发指南'],
        ['name' => 'multiplayer', 'title' => '多人联机与开服'],
        ['name' => 'api', 'title' => 'API 参考'],
        ['name' => 'faq', 'title' => '常见问题'],
    ];
    return array_values(array_filter($list, static fn($d) => is_file(DOCS_DIR . '/' . $d['name'] . '.md')));
}

function _doc_title(string $name): string
{
    foreach (_docs_list() as $d) {
        if ($d['name'] === $name) {
            return $d['title'];
        }
    }
    return $name;
}

function _room_public(array $room, PDO $pdo): array
{
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ? AND last_seen > ?');
    $stmt->execute([$room['code'], time() - 15]);
    $online = (int)$stmt->fetchColumn();
    $ver = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM room_events WHERE room_code = ?');
    $ver->execute([$room['code']]);
    return [
        'code' => $room['code'],
        'name' => $room['name'],
        'mode' => $room['mode'],
        'seed' => (int)$room['seed'],
        'hasPassword' => (string)$room['password_hash'] !== '',
        'maxPlayers' => (int)$room['max_players'],
        'players' => $online,
        'mods' => json_decode((string)$room['mods'], true) ?: [],
        'version' => (int)$ver->fetchColumn(),
        'createdAt' => (int)$room['created_at'],
    ];
}

function _room_or_404(string $code): array
{
    $stmt = db()->prepare('SELECT * FROM rooms WHERE code = ?');
    $stmt->execute([$code]);
    $room = $stmt->fetch();
    if (!$room) {
        json_error('room_not_found', '房间不存在或已关闭', 404);
    }
    return $room;
}

function api_room_join(string $code): void
{
    $room = _room_or_404($code);
    $data = read_json();
    $password = input_str($data, 'password');
    if ((string)$room['password_hash'] !== '' && !password_verify($password, (string)$room['password_hash'])) {
        json_error('wrong_password', '房间密码错误', 403);
    }
    $pdo = db();
    $online = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ? AND last_seen > ?');
    $online->execute([$code, time() - 15]);
    $pid = input_str($data, 'playerId');
    if (!preg_match('/^[A-Za-z0-9_-]{8,40}$/', $pid)) {
        $pid = 'p' . bin2hex(random_bytes(6));
    }
    $exists = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ? AND player_id = ?');
    $exists->execute([$code, $pid]);
    if (!(int)$exists->fetchColumn() && (int)$online->fetchColumn() >= (int)$room['max_players']) {
        json_error('room_full', '房间人数已满', 409);
    }
    $name = input_str($data, 'name', '玩家');
    $name = mb_substr(preg_replace('/[\x00-\x1f\x7f]/u', '', $name) ?: '玩家', 0, 16);
    $stmt = $pdo->prepare('INSERT INTO room_players (room_code, player_id, name, x, y, z, yaw, pitch, health, mode, last_seen)
        VALUES (?,?,?,64,80,64,0,0,20,?,?)
        ON CONFLICT(room_code, player_id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen');
    $stmt->execute([$code, $pid, $name, $room['mode'], time()]);
    $blocksStmt = $pdo->prepare('SELECT x,y,z,block FROM room_blocks WHERE room_code = ? LIMIT 50000');
    $blocksStmt->execute([$code]);
    $blocks = [];
    foreach ($blocksStmt->fetchAll() as $b) {
        $blocks[] = [(int)$b['x'], (int)$b['y'], (int)$b['z'], $b['block']];
    }
    $events = $pdo->prepare('SELECT COALESCE(MAX(id),0) FROM room_events WHERE room_code = ?');
    $events->execute([$code]);
    $version = (int)$events->fetchColumn();
    $players = _room_players($code);
    $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)')
        ->execute([$code, $pid, 'join', json_encode(['name' => $name], JSON_UNESCAPED_UNICODE), time()]);
    json_out([
        'ok' => true,
        'playerId' => $pid,
        'room' => _room_public($room, $pdo),
        'players' => $players,
        'blocks' => $blocks,
        'version' => $version,
    ]);
}

function _room_players(string $code): array
{
    $stmt = db()->prepare('SELECT player_id, name, x, y, z, yaw, pitch, health, mode FROM room_players WHERE room_code = ? AND last_seen > ?');
    $stmt->execute([$code, time() - 15]);
    $out = [];
    foreach ($stmt->fetchAll() as $p) {
        $out[] = [
            'id' => $p['player_id'],
            'name' => $p['name'],
            'x' => (float)$p['x'],
            'y' => (float)$p['y'],
            'z' => (float)$p['z'],
            'yaw' => (float)$p['yaw'],
            'pitch' => (float)$p['pitch'],
            'health' => (float)$p['health'],
            'mode' => $p['mode'],
        ];
    }
    return $out;
}

function api_room_sync(string $code): void
{
    _room_or_404($code);
    $data = read_json();
    $pdo = db();
    $pid = input_str($data, 'playerId');
    if ($pid === '') {
        json_error('invalid_player', '缺少 playerId');
    }
    $state = is_array($data['state'] ?? null) ? $data['state'] : [];
    $up = $pdo->prepare('UPDATE room_players SET x=?, y=?, z=?, yaw=?, pitch=?, health=?, mode=?, last_seen=? WHERE room_code=? AND player_id=?');
    $up->execute([
        (float)($state['x'] ?? 0), (float)($state['y'] ?? 80), (float)($state['z'] ?? 0),
        (float)($state['yaw'] ?? 0), (float)($state['pitch'] ?? 0), (float)($state['health'] ?? 20),
        input_str($state, 'mode', 'survival'), time(), $code, $pid,
    ]);
    if ($up->rowCount() === 0) {
        $check = $pdo->prepare('SELECT 1 FROM room_players WHERE room_code = ? AND player_id = ?');
        $check->execute([$code, $pid]);
        if (!$check->fetchColumn()) {
            json_error('not_joined', '尚未加入房间', 409);
        }
    }
    $since = input_int($data, 'since', 0);
    $stmt = $pdo->prepare('SELECT * FROM room_events WHERE room_code = ? AND id > ? ORDER BY id ASC LIMIT 200');
    $stmt->execute([$code, $since]);
    $events = [];
    foreach ($stmt->fetchAll() as $e) {
        if ($e['player_id'] === $pid) {
            continue;
        }
        $events[] = [
            'id' => (int)$e['id'],
            'playerId' => $e['player_id'],
            'type' => $e['type'],
            'data' => json_decode((string)$e['payload'], true),
            'at' => (int)$e['created_at'],
        ];
    }
    $ver = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM room_events WHERE room_code = ?');
    $ver->execute([$code]);
    $version = max($since, (int)$ver->fetchColumn());
    json_out([
        'ok' => true,
        'version' => $version,
        'players' => _room_players($code),
        'events' => $events,
        'serverTime' => time(),
    ]);
}

function api_room_edit(string $code): void
{
    _room_or_404($code);
    $data = read_json();
    $pid = input_str($data, 'playerId');
    $block = input_str($data, 'block', 'air');
    if (!preg_match('/^[a-z0-9_]{1,40}$/', $block)) {
        json_error('invalid_block', '方块名称不合法');
    }
    $x = input_int($data, 'x');
    $y = input_int($data, 'y');
    $z = input_int($data, 'z');
    if (abs($x) > 30000000 || abs($z) > 30000000 || $y < -64 || $y > 512) {
        json_error('invalid_position', '坐标超出范围');
    }
    $pdo = db();
    $check = $pdo->prepare('SELECT 1 FROM room_players WHERE room_code = ? AND player_id = ? AND last_seen > ?');
    $check->execute([$code, $pid, time() - 20]);
    if (!$check->fetchColumn()) {
        json_error('not_joined', '尚未加入房间', 409);
    }
    $stmt = $pdo->prepare('INSERT INTO room_blocks (room_code, x, y, z, block) VALUES (?,?,?,?,?)
        ON CONFLICT(room_code, x, y, z) DO UPDATE SET block = excluded.block');
    $stmt->execute([$code, $x, $y, $z, $block]);
    $stmt = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
    $stmt->execute([$code, $pid, 'block', json_encode(['x' => $x, 'y' => $y, 'z' => $z, 'block' => $block], JSON_UNESCAPED_UNICODE), time()]);
    json_out(['ok' => true]);
}

function api_room_chat(string $code): void
{
    _room_or_404($code);
    $data = read_json();
    $pid = input_str($data, 'playerId');
    $text = mb_substr(input_str($data, 'text'), 0, 200);
    if ($text === '') {
        json_error('empty_message', '消息不能为空');
    }
    $stmt = db()->prepare('SELECT name FROM room_players WHERE room_code = ? AND player_id = ?');
    $stmt->execute([$code, $pid]);
    $name = (string)($stmt->fetchColumn() ?: '玩家');
    $stmt = db()->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
    $stmt->execute([$code, $pid, 'chat', json_encode(['name' => $name, 'text' => $text], JSON_UNESCAPED_UNICODE), time()]);
    json_out(['ok' => true]);
}

function api_mod_upload(): void
{
    $user = require_user();
    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        json_error('no_file', '请选择模组 zip 文件');
    }
    $file = $_FILES['file'];
    if (($file['error'] ?? 1) !== UPLOAD_ERR_OK) {
        json_error('upload_error', '上传失败（错误码 ' . (string)($file['error'] ?? '?') . '）');
    }
    if ((int)$file['size'] > 25 * 1024 * 1024) {
        json_error('too_large', 'zip 不能超过 25MB');
    }
    $zip = new ZipArchive();
    if ($zip->open((string)$file['tmp_name']) !== true) {
        json_error('bad_zip', '无法读取 zip 文件');
    }
    $entries = [];
    $manifestEntry = null;
    $basePrefix = '';
    $total = 0;
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = str_replace('\\', '/', (string)$zip->getNameIndex($i));
        $safe = sanitize_relative_path($name);
        if ($safe === null) {
            continue;
        }
        $entries[$i] = $safe;
        $total += (int)$zip->statIndex($i)['size'];
        if (preg_match('#^(?:[^/]+/)?manifest\.json$#', $safe)) {
            $manifestEntry = $i;
            $basePrefix = str_contains($safe, '/') ? substr($safe, 0, strpos($safe, '/') + 1) : '';
        }
    }
    if ($manifestEntry === null) {
        $zip->close();
        json_error('no_manifest', 'zip 内未找到 manifest.json');
    }
    if ($total > 40 * 1024 * 1024 || count($entries) > 300) {
        $zip->close();
        json_error('too_large', '解压后不能超过 40MB / 300 个文件');
    }
    $manifest = json_decode((string)$zip->getFromIndex($manifestEntry), true);
    if (!is_array($manifest)) {
        $zip->close();
        json_error('bad_manifest', 'manifest.json 不是合法 JSON');
    }
    $slug = (string)($manifest['id'] ?? '');
    if (!preg_match('/^[a-z0-9_-]{2,40}$/', $slug)) {
        $zip->close();
        json_error('invalid_id', 'manifest.id 需为 2-40 位小写字母、数字、下划线或短横线');
    }
    $type = in_array($manifest['type'] ?? 'mod', ['mod', 'resourcepack', 'shaderpack'], true) ? $manifest['type'] : 'mod';
    $manifest['type'] = $type;
    $pdo = db();
    $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
    $stmt->execute([$slug]);
    if ($stmt->fetch()) {
        $zip->close();
        json_error('mod_exists', '模组 ID 已存在', 409);
    }
    $allowed = ['json', 'js', 'mjs', 'css', 'png', 'jpg', 'jpeg', 'webp', 'txt', 'md', 'glsl', 'frag', 'vert'];
    $targetDir = MODS_DIR . '/u' . (int)$user['id'] . '-' . $slug . '-' . bin2hex(random_bytes(3));
    if (!mkdir($targetDir, 0775, true) && !is_dir($targetDir)) {
        $zip->close();
        json_error('mkdir_failed', '无法创建模组目录', 500);
    }
    $written = 0;
    foreach ($entries as $i => $safe) {
        if ($basePrefix !== '' && !str_starts_with($safe, $basePrefix)) {
            continue;
        }
        $rel = $basePrefix !== '' ? substr($safe, strlen($basePrefix)) : $safe;
        if ($rel === '' || str_ends_with($safe, '/')) {
            continue;
        }
        $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
        if (!in_array($ext, $allowed, true)) {
            continue;
        }
        $content = $zip->getFromIndex($i);
        if ($content === false) {
            continue;
        }
        $dest = $targetDir . '/' . $rel;
        $dir = dirname($dest);
        if (!is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        file_put_contents($dest, $content);
        $written++;
    }
    $zip->close();
    if ($written === 0) {
        _remove_dir($targetDir);
        json_error('empty_mod', '没有可提取的有效文件');
    }
    $stmt = $pdo->prepare('INSERT INTO mods (slug, name, version, type, api_version, description, author, manifest, enabled, builtin, owner_id, file_dir, created_at)
        VALUES (?,?,?,?,?,?,?,?,1,0,?,?,?)');
    $stmt->execute([
        $slug,
        (string)($manifest['name'] ?? $slug),
        (string)($manifest['version'] ?? '1.0.0'),
        $type,
        (string)($manifest['apiVersion'] ?? '1'),
        (string)($manifest['description'] ?? ''),
        (string)($manifest['author'] ?? ''),
        json_encode($manifest, JSON_UNESCAPED_UNICODE),
        (int)$user['id'],
        $targetDir,
        time(),
    ]);
    $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
    $stmt->execute([$slug]);
    json_out(['ok' => true, 'mod' => mod_public_info($stmt->fetch(), (int)$user['id'])]);
}

function api_mod_file(string $slug, string $rel): void
{
    $stmt = db()->prepare('SELECT * FROM mods WHERE slug = ?');
    $stmt->execute([$slug]);
    $mod = $stmt->fetch();
    if (!$mod) {
        json_error('mod_not_found', '模组不存在', 404);
    }
    $rel = sanitize_relative_path($rel);
    if ($rel === null) {
        json_error('invalid_path', '非法路径', 400);
    }
    $base = realpath(mod_dir_for($mod));
    $file = realpath($base . '/' . $rel);
    if (!$base || !$file || !str_starts_with($file, $base . DIRECTORY_SEPARATOR) || !is_file($file)) {
        json_error('file_not_found', '文件不存在', 404);
    }
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    $types = [
        'js' => 'text/javascript; charset=utf-8',
        'mjs' => 'text/javascript; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'md' => 'text/markdown; charset=utf-8',
        'txt' => 'text/plain; charset=utf-8',
    ];
    header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
    header('Cache-Control: no-cache');
    header('Access-Control-Allow-Origin: *');
    readfile($file);
    exit;
}

function _remove_dir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($items as $item) {
        if ($item->isDir()) {
            @rmdir($item->getPathname());
        } else {
            @unlink($item->getPathname());
        }
    }
    @rmdir($dir);
}
