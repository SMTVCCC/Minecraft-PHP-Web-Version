<?php
/**
 * REST API 路由与处理逻辑。
 */
declare(strict_types=1);

function api_dispatch(string $method, string $path): bool
{
    if (!str_starts_with($path, '/api/')) {
        return false;
    }
    $route = substr($path, 5);
    $route = rtrim($route, '/');
    if ($route === '') {
        $route = 'ping';
    }

    header('X-Content-Type-Options: nosniff');

    // ---------- 基础信息 ----------
    if ($route === 'ping' && $method === 'GET') {
        $pdo = db();
        $rooms = (int)$pdo->query('SELECT COUNT(*) FROM rooms')->fetchColumn();
        $players = (int)$pdo->query('SELECT COUNT(*) FROM room_players WHERE last_seen > ' . (time() - 15))->fetchColumn();
        json_out([
            'ok' => true,
            'app' => 'mcweb',
            'version' => APP_VERSION,
            'protocol' => APP_PROTOCOL,
            'name' => APP_NAME,
            'time' => time(),
            'rooms' => $rooms,
            'players' => $players,
            'features' => ['relay', 'websocket', 'p2p', 'mods', 'resourcepacks', 'shaderpacks'],
        ]);
    }

    if ($route === 'config' && $method === 'GET') {
        json_out([
            'ok' => true,
            'version' => APP_VERSION,
            'origin' => app_origin(),
            'maxUploadMb' => 25,
            'roomMaxPlayers' => 12,
        ]);
    }

    // ---------- 文档 ----------
    if ($route === 'docs' && $method === 'GET') {
        $list = [];
        foreach (glob(DOCS_DIR . '/*.md') ?: [] as $file) {
            $name = basename($file, '.md');
            $title = $name;
            $first = fgets(fopen($file, 'rb'));
            if ($first && preg_match('/^#\s+(.+)$/', trim($first), $m)) {
                $title = trim($m[1]);
            }
            $list[] = ['name' => $name, 'title' => $title];
        }
        json_out(['ok' => true, 'docs' => $list]);
    }
    if (preg_match('#^docs/([a-z0-9_-]{1,40})$#', $route, $m) && $method === 'GET') {
        $file = DOCS_DIR . '/' . $m[1] . '.md';
        if (!is_file($file)) {
            json_error('文档不存在', 404, 'not_found');
        }
        $text = (string)file_get_contents($file);
        $title = $m[1];
        if (preg_match('/^#\s+(.+)$/m', $text, $mm)) {
            $title = trim($mm[1]);
        }
        json_out(['ok' => true, 'name' => $m[1], 'title' => $title, 'markdown' => $text]);
    }

    // ---------- 认证 ----------
    if ($route === 'auth/register' && $method === 'POST') {
        $body = read_json();
        $username = input_str($body, 'username');
        $password = (string)($body['password'] ?? '');
        if (!valid_username($username)) {
            json_error('用户名需为 2-20 位字符（中英文、数字、下划线、短横线）', 422);
        }
        if (strlen($password) < 6 || strlen($password) > 72) {
            json_error('密码长度需在 6-72 位之间', 422);
        }
        $pdo = db();
        $stmt = $pdo->prepare('SELECT id FROM users WHERE username = ?');
        $stmt->execute([$username]);
        if ($stmt->fetchColumn()) {
            json_error('该用户名已被注册', 409, 'conflict');
        }
        $token = new_token();
        $ins = $pdo->prepare('INSERT INTO users (username, pass_hash, token, created_at) VALUES (?,?,?,?)');
        $ins->execute([$username, password_hash($password, PASSWORD_DEFAULT), $token, time()]);
        $id = (int)$pdo->lastInsertId();
        setcookie('mcweb_token', $token, [
            'expires' => time() + 86400 * 60,
            'path' => '/',
            'samesite' => 'Lax',
        ]);
        json_out(['ok' => true, 'token' => $token, 'user' => ['id' => $id, 'username' => $username]]);
    }

    if ($route === 'auth/login' && $method === 'POST') {
        $body = read_json();
        $username = input_str($body, 'username');
        $password = (string)($body['password'] ?? '');
        $stmt = db()->prepare('SELECT id, username, pass_hash FROM users WHERE username = ?');
        $stmt->execute([$username]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, (string)$user['pass_hash'])) {
            json_error('用户名或密码错误', 401, 'unauthorized');
        }
        $token = new_token();
        db()->prepare('UPDATE users SET token = ? WHERE id = ?')->execute([$token, $user['id']]);
        setcookie('mcweb_token', $token, [
            'expires' => time() + 86400 * 60,
            'path' => '/',
            'samesite' => 'Lax',
        ]);
        json_out(['ok' => true, 'token' => $token, 'user' => ['id' => (int)$user['id'], 'username' => $user['username']]]);
    }

    if ($route === 'auth/logout' && $method === 'POST') {
        $user = current_user();
        if ($user) {
            db()->prepare('UPDATE users SET token = ? WHERE id = ?')->execute([new_token(), $user['id']]);
        }
        setcookie('mcweb_token', '', ['expires' => time() - 3600, 'path' => '/']);
        json_out(['ok' => true]);
    }

    if ($route === 'auth/me' && $method === 'GET') {
        $user = current_user();
        json_out(['ok' => true, 'user' => $user ? ['id' => (int)$user['id'], 'username' => $user['username']] : null]);
    }

    // ---------- 服务器列表 ----------
    if ($route === 'servers' && $method === 'GET') {
        $pdo = db();
        $user = current_user();
        $favs = [];
        if ($user) {
            $stmt = $pdo->prepare('SELECT server_id FROM favorites WHERE user_id = ?');
            $stmt->execute([$user['id']]);
            $favs = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
        }
        $rows = $pdo->query('SELECT * FROM servers ORDER BY is_official DESC, plays DESC, id ASC')->fetchAll();
        $servers = [];
        foreach ($rows as $row) {
            $address = $row['address'] === 'self' ? app_origin() : $row['address'];
            $servers[] = [
                'id' => (int)$row['id'],
                'name' => $row['name'],
                'address' => $address,
                'description' => $row['description'],
                'region' => $row['region'],
                'official' => (bool)$row['is_official'],
                'plays' => (int)$row['plays'],
                'ownerId' => $row['owner_id'] !== null ? (int)$row['owner_id'] : null,
                'favorite' => in_array((int)$row['id'], $favs, true),
                'mine' => $user && $row['owner_id'] !== null && (int)$row['owner_id'] === (int)$user['id'],
            ];
        }
        json_out(['ok' => true, 'servers' => $servers]);
    }

    if ($route === 'servers' && $method === 'POST') {
        $user = require_user();
        $body = read_json();
        $name = input_str($body, 'name');
        $address = input_str($body, 'address');
        $description = input_str($body, 'description');
        $region = mb_substr(input_str($body, 'region', '自定义'), 0, 12);
        if (mb_strlen($name) < 2 || mb_strlen($name) > 40) {
            json_error('服务器名称需为 2-40 个字符', 422);
        }
        if (!preg_match('#^(https?|wss?)://[^\s<>"\']{3,200}$#i', $address) && !preg_match('#^[a-zA-Z0-9\.\-]+:\d{2,5}$#', $address)) {
            json_error('地址格式无效，示例：https://mc.example.com 或 ws://1.2.3.4:8080', 422);
        }
        $pdo = db();
        $stmt = $pdo->prepare('SELECT id FROM servers WHERE address = ?');
        $stmt->execute([$address]);
        if ($stmt->fetchColumn()) {
            json_error('该服务器地址已存在', 409, 'conflict');
        }
        $ins = $pdo->prepare('INSERT INTO servers (owner_id, name, address, description, region, is_official, plays, created_at) VALUES (?,?,?,?,?,0,0,?)');
        $ins->execute([$user['id'], $name, $address, mb_substr($description, 0, 300), $region, time()]);
        json_out([
            'ok' => true,
            'server' => [
                'id' => (int)$pdo->lastInsertId(),
                'name' => $name,
                'address' => $address,
                'description' => $description,
                'region' => $region,
                'official' => false,
                'plays' => 0,
                'favorite' => false,
                'mine' => true,
            ],
        ]);
    }

    if (preg_match('#^servers/(\d+)$#', $route, $m) && $method === 'DELETE') {
        $user = require_user();
        $stmt = db()->prepare('SELECT owner_id FROM servers WHERE id = ?');
        $stmt->execute([(int)$m[1]]);
        $owner = $stmt->fetchColumn();
        if ($owner === false) {
            json_error('服务器不存在', 404, 'not_found');
        }
        if ((int)$owner !== (int)$user['id']) {
            json_error('只能删除自己添加的服务器', 403, 'forbidden');
        }
        db()->prepare('DELETE FROM servers WHERE id = ?')->execute([(int)$m[1]]);
        db()->prepare('DELETE FROM favorites WHERE server_id = ?')->execute([(int)$m[1]]);
        json_out(['ok' => true]);
    }

    if (preg_match('#^servers/(\d+)/favorite$#', $route, $m) && $method === 'POST') {
        $user = require_user();
        $id = (int)$m[1];
        $stmt = db()->prepare('SELECT id FROM servers WHERE id = ?');
        $stmt->execute([$id]);
        if (!$stmt->fetchColumn()) {
            json_error('服务器不存在', 404, 'not_found');
        }
        $check = db()->prepare('SELECT 1 FROM favorites WHERE user_id = ? AND server_id = ?');
        $check->execute([$user['id'], $id]);
        if ($check->fetchColumn()) {
            db()->prepare('DELETE FROM favorites WHERE user_id = ? AND server_id = ?')->execute([$user['id'], $id]);
            json_out(['ok' => true, 'favorite' => false]);
        }
        db()->prepare('INSERT INTO favorites (user_id, server_id) VALUES (?,?)')->execute([$user['id'], $id]);
        json_out(['ok' => true, 'favorite' => true]);
    }

    if (preg_match('#^servers/(\d+)/visit$#', $route, $m) && $method === 'POST') {
        db()->prepare('UPDATE servers SET plays = plays + 1 WHERE id = ?')->execute([(int)$m[1]]);
        json_out(['ok' => true]);
    }

    // ---------- 模组系统 ----------
    if ($route === 'mods' && $method === 'GET') {
        $rows = db()->query('SELECT * FROM mods ORDER BY builtin DESC, name ASC')->fetchAll();
        $mods = array_map('mod_public_info', $rows);
        json_out(['ok' => true, 'mods' => $mods]);
    }

    if ($route === 'mods/upload' && $method === 'POST') {
        $user = current_user();
        if (!isset($_FILES['file'])) {
            json_error('请上传 .zip 模组包', 422);
        }
        $file = $_FILES['file'];
        if (($file['error'] ?? 1) !== UPLOAD_ERR_OK) {
            json_error('上传失败，错误码 ' . (int)($file['error'] ?? -1), 422);
        }
        if (($file['size'] ?? 0) > 25 * 1024 * 1024) {
            json_error('模组包不能超过 25MB', 422);
        }
        $ext = strtolower(pathinfo((string)$file['name'], PATHINFO_EXTENSION));
        if ($ext !== 'zip') {
            json_error('仅支持 .zip 格式的模组 / 资源包', 422);
        }
        $zip = new ZipArchive();
        if ($zip->open((string)$file['tmp_name']) !== true) {
            json_error('无法读取 zip 文件', 422);
        }
        // 定位 manifest.json（支持根目录或单层文件夹）
        $prefix = '';
        if ($zip->locateName('manifest.json') === false) {
            $found = false;
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if ($name !== false && preg_match('#^([^/]+)/manifest\.json$#', $name, $mm)) {
                    $prefix = $mm[1] . '/';
                    $found = true;
                    break;
                }
            }
            if (!$found) {
                $zip->close();
                json_error('模组包缺少 manifest.json', 422);
            }
        }
        $manifestRaw = $zip->getFromName($prefix . 'manifest.json');
        $manifest = json_decode((string)$manifestRaw, true);
        if (!is_array($manifest)) {
            $zip->close();
            json_error('manifest.json 不是有效的 JSON', 422);
        }
        $slug = (string)($manifest['id'] ?? '');
        if (!preg_match('/^[a-z0-9][a-z0-9_-]{1,39}$/', $slug)) {
            $zip->close();
            json_error('manifest.json 中的 id 需为 2-40 位小写字母/数字/下划线/短横线', 422);
        }
        $type = (string)($manifest['type'] ?? 'mod');
        if (!in_array($type, ['mod', 'resourcepack', 'shaderpack'], true)) {
            $zip->close();
            json_error('type 只能为 mod / resourcepack / shaderpack', 422);
        }
        $main = (string)($manifest['main'] ?? 'main.js');
        $allowedExt = ['json', 'js', 'mjs', 'css', 'png', 'jpg', 'jpeg', 'webp', 'txt', 'md', 'glsl', 'frag', 'vert'];
        $tmpDir = STORAGE_DIR . '/tmp/mod-' . bin2hex(random_bytes(6));
        if (!mkdir($tmpDir, 0775, true) && !is_dir($tmpDir)) {
            $zip->close();
            json_error('无法创建临时目录', 500);
        }
        $total = 0;
        $count = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = $zip->getNameIndex($i);
            if ($name === false) {
                continue;
            }
            if (str_starts_with($name, '__MACOSX/')) {
                continue;
            }
            if ($prefix !== '' && !str_starts_with($name, $prefix)) {
                continue;
            }
            $relative = substr($name, strlen($prefix));
            if ($relative === '' || str_ends_with($relative, '/')) {
                continue;
            }
            $safe = sanitize_relative_path($relative);
            if ($safe === null) {
                continue;
            }
            $e = strtolower(pathinfo($safe, PATHINFO_EXTENSION));
            if (!in_array($e, $allowedExt, true)) {
                continue;
            }
            $data = $zip->getFromIndex($i);
            if ($data === false) {
                continue;
            }
            $total += strlen($data);
            $count++;
            if ($total > 40 * 1024 * 1024 || $count > 300) {
                $zip->close();
                _rrmdir($tmpDir);
                json_error('模组包内容过大（解压后上限 40MB / 300 个文件）', 422);
            }
            $target = $tmpDir . '/' . $safe;
            if (!is_dir(dirname($target))) {
                mkdir(dirname($target), 0775, true);
            }
            file_put_contents($target, $data);
        }
        $zip->close();
        if (!is_file($tmpDir . '/' . $main)) {
            _rrmdir($tmpDir);
            json_error('manifest.json 指定的入口文件 ' . $main . ' 不存在', 422);
        }
        $targetDir = UPLOAD_MODS_DIR . '/' . $slug;
        _rrmdir($targetDir);
        rename($tmpDir, $targetDir);
        $pdo = db();
        $stmt = $pdo->prepare('SELECT builtin, owner_id FROM mods WHERE slug = ?');
        $stmt->execute([$slug]);
        $existing = $stmt->fetch();
        if ($existing && (int)$existing['builtin'] === 1) {
            _rrmdir($targetDir);
            json_error('该 id 与内置模组冲突，请更换 manifest 中的 id', 409, 'conflict');
        }
        $manifestJson = json_encode($manifest, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $upsert = $pdo->prepare('INSERT INTO mods (slug, name, version, type, api_version, description, author, manifest, enabled, builtin, owner_id, file_dir, created_at)
            VALUES (?,?,?,?,?,?,?,?,1,0,?,?,?)
            ON CONFLICT(slug) DO UPDATE SET name=excluded.name, version=excluded.version, type=excluded.type, api_version=excluded.api_version, description=excluded.description, author=excluded.author, manifest=excluded.manifest, enabled=1, file_dir=excluded.file_dir');
        $upsert->execute([
            $slug,
            (string)($manifest['name'] ?? $slug),
            (string)($manifest['version'] ?? '1.0.0'),
            $type,
            (string)($manifest['apiVersion'] ?? '1'),
            (string)($manifest['description'] ?? ''),
            (string)($manifest['author'] ?? '匿名'),
            $manifestJson,
            $user ? (int)$user['id'] : null,
            $targetDir,
            time(),
        ]);
        $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
        $stmt->execute([$slug]);
        json_out(['ok' => true, 'mod' => mod_public_info($stmt->fetch())]);
    }

    if (preg_match('#^mods/([a-z0-9_-]{2,40})/toggle$#', $route, $m) && $method === 'POST') {
        $body = read_json();
        $enabled = !empty($body['enabled']) ? 1 : 0;
        $stmt = db()->prepare('UPDATE mods SET enabled = ? WHERE slug = ?');
        $stmt->execute([$enabled, $m[1]]);
        if ($stmt->rowCount() === 0) {
            json_error('模组不存在', 404, 'not_found');
        }
        json_out(['ok' => true, 'enabled' => (bool)$enabled]);
    }

    if (preg_match('#^mods/([a-z0-9_-]{2,40})$#', $route, $m) && $method === 'DELETE') {
        $pdo = db();
        $stmt = $pdo->prepare('SELECT * FROM mods WHERE slug = ?');
        $stmt->execute([$m[1]]);
        $mod = $stmt->fetch();
        if (!$mod) {
            json_error('模组不存在', 404, 'not_found');
        }
        if ((int)$mod['builtin'] === 1) {
            json_error('内置模组不能删除，可将其禁用', 403, 'forbidden');
        }
        _rrmdir(UPLOAD_MODS_DIR . '/' . $m[1]);
        $pdo->prepare('DELETE FROM mods WHERE slug = ?')->execute([$m[1]]);
        json_out(['ok' => true]);
    }

    if (preg_match('#^mods/([a-z0-9_-]{2,40})/files/(.+)$#', $route, $m) && $method === 'GET') {
        $slug = $m[1];
        $rel = sanitize_relative_path(rawurldecode($m[2]));
        if ($rel === null) {
            json_error('非法路径', 400);
        }
        $stmt = db()->prepare('SELECT * FROM mods WHERE slug = ?');
        $stmt->execute([$slug]);
        $mod = $stmt->fetch();
        if (!$mod) {
            json_error('模组不存在', 404, 'not_found');
        }
        $dir = mod_dir_for($mod);
        if ($dir === null) {
            json_error('模组文件缺失', 404, 'not_found');
        }
        $file = realpath($dir . '/' . $rel);
        if ($file === false || !str_starts_with($file, $dir . DIRECTORY_SEPARATOR) || !is_file($file)) {
            json_error('文件不存在', 404, 'not_found');
        }
        $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        $mime = [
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
            'glsl' => 'text/plain; charset=utf-8',
            'frag' => 'text/plain; charset=utf-8',
            'vert' => 'text/plain; charset=utf-8',
        ][$ext] ?? 'application/octet-stream';
        header('Content-Type: ' . $mime);
        header('Cache-Control: no-cache');
        header('Content-Length: ' . filesize($file));
        readfile($file);
        return true;
    }

    // ---------- 房间 / 联机 ----------
    if ($route === 'rooms' && $method === 'GET') {
        room_cleanup(db());
        $rows = db()->query('SELECT r.*, (SELECT COUNT(*) FROM room_players p WHERE p.room_code = r.code AND p.last_seen > ' . (time() - 15) . ') AS players FROM rooms r ORDER BY r.updated_at DESC LIMIT 100')->fetchAll();
        $rooms = array_map(static function (array $r): array {
            return [
                'code' => $r['code'],
                'name' => $r['name'],
                'seed' => (int)$r['seed'],
                'mode' => $r['mode'],
                'players' => (int)$r['players'],
                'maxPlayers' => (int)$r['max_players'],
                'hasPassword' => $r['password_hash'] !== '',
                'mods' => json_decode((string)$r['mods'], true) ?: [],
                'createdAt' => (int)$r['created_at'],
                'updatedAt' => (int)$r['updated_at'],
            ];
        }, $rows);
        json_out(['ok' => true, 'rooms' => $rooms]);
    }

    if ($route === 'rooms' && $method === 'POST') {
        $body = read_json();
        $name = mb_substr(input_str($body, 'name'), 0, 30);
        if ($name === '') {
            $name = '未命名房间';
        }
        $mode = input_str($body, 'mode', 'survival');
        if (!in_array($mode, ['survival', 'creative'], true)) {
            $mode = 'survival';
        }
        $password = (string)($body['password'] ?? '');
        $seed = input_int($body, 'seed', 0);
        if ($seed === 0) {
            $seed = random_int(1, 999999999);
        }
        $mods = $body['mods'] ?? [];
        if (!is_array($mods)) {
            $mods = [];
        }
        $mods = array_values(array_filter(array_map(static fn($x) => is_string($x) ? $x : '', $mods), static fn($x) => preg_match('/^[a-z0-9_-]{2,40}$/', $x) === 1));
        $pdo = db();
        room_cleanup($pdo);
        $code = make_room_code();
        for ($i = 0; $i < 5; $i++) {
            $stmt = $pdo->prepare('SELECT 1 FROM rooms WHERE code = ?');
            $stmt->execute([$code]);
            if (!$stmt->fetchColumn()) {
                break;
            }
            $code = make_room_code();
        }
        $ins = $pdo->prepare('INSERT INTO rooms (code, name, seed, mode, password_hash, max_players, mods, version, created_at, updated_at) VALUES (?,?,?,?,?,12,?,1,?,?)');
        $ins->execute([
            $code,
            $name,
            $seed,
            $mode,
            $password !== '' ? password_hash($password, PASSWORD_DEFAULT) : '',
            json_encode($mods),
            time(),
            time(),
        ]);
        json_out(['ok' => true, 'room' => [
            'code' => $code,
            'name' => $name,
            'seed' => $seed,
            'mode' => $mode,
            'players' => 0,
            'maxPlayers' => 12,
            'hasPassword' => $password !== '',
            'mods' => $mods,
            'version' => 1,
        ]]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})$#', $route, $m) && $method === 'GET') {
        $room = _room_or_404($m[1]);
        json_out(['ok' => true, 'room' => _room_public($room)]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/join$#', $route, $m) && $method === 'POST') {
        $pdo = db();
        room_cleanup($pdo);
        $room = _room_or_404($m[1]);
        $body = read_json();
        $password = (string)($body['password'] ?? '');
        if ($room['password_hash'] !== '' && !password_verify($password, (string)$room['password_hash'])) {
            json_error('房间密码错误', 403, 'wrong_password');
        }
        $name = mb_substr(preg_replace('/[\x00-\x1f\x7f]/u', '', input_str($body, 'name')) ?: '玩家', 0, 16);
        $playerId = input_str($body, 'playerId');
        if (!preg_match('/^[a-zA-Z0-9_-]{8,40}$/', $playerId)) {
            $playerId = bin2hex(random_bytes(8));
        }
        $online = (int)$pdo->query('SELECT COUNT(*) FROM room_players WHERE room_code = ' . $pdo->quote($room['code']) . ' AND last_seen > ' . (time() - 15))->fetchColumn();
        $already = (int)$pdo->query('SELECT COUNT(*) FROM room_players WHERE room_code = ' . $pdo->quote($room['code']) . ' AND player_id = ' . $pdo->quote($playerId))->fetchColumn();
        if ($already === 0 && $online >= (int)$room['max_players']) {
            json_error('房间人数已满', 409, 'room_full');
        }
        $stmt = $pdo->prepare('INSERT INTO room_players (room_code, player_id, name, x, y, z, yaw, pitch, health, mode, last_seen)
            VALUES (?,?,?,64,80,64,0,0,20,?,?)
            ON CONFLICT(room_code, player_id) DO UPDATE SET name=excluded.name, last_seen=excluded.last_seen');
        $stmt->execute([$room['code'], $playerId, $name, $room['mode'], time()]);
        $blocks = $pdo->prepare('SELECT x,y,z,block FROM room_blocks WHERE room_code = ? LIMIT 50000');
        $blocks->execute([$room['code']]);
        $snapshot = [];
        foreach ($blocks->fetchAll() as $b) {
            $snapshot[] = [(int)$b['x'], (int)$b['y'], (int)$b['z'], $b['block']];
        }
        // 加入事件：让房间内其他玩家看到新玩家
        _push_room_event($pdo, $room['code'], $playerId, 'join', ['name' => $name, 'playerId' => $playerId]);
        json_out([
            'ok' => true,
            'playerId' => $playerId,
            'room' => _room_public($room),
            'blocks' => $snapshot,
            'version' => _room_version($pdo, $room['code']),
        ]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/sync$#', $route, $m) && $method === 'POST') {
        $pdo = db();
        $room = _room_or_404($m[1]);
        $body = read_json();
        $playerId = input_str($body, 'playerId');
        if ($playerId === '') {
            json_error('缺少 playerId', 422);
        }
        $since = input_int($body, 'since', 0);
        $state = $body['state'] ?? null;
        if (is_array($state)) {
            $upd = $pdo->prepare('UPDATE room_players SET x=?, y=?, z=?, yaw=?, pitch=?, health=?, mode=?, last_seen=? WHERE room_code=? AND player_id=?');
            $upd->execute([
                input_float($state, 'x', 0),
                input_float($state, 'y', 64),
                input_float($state, 'z', 0),
                input_float($state, 'yaw', 0),
                input_float($state, 'pitch', 0),
                input_float($state, 'health', 20),
                input_str($state, 'mode', (string)$room['mode']),
                time(),
                $room['code'],
                $playerId,
            ]);
        } else {
            $pdo->prepare('UPDATE room_players SET last_seen = ? WHERE room_code = ? AND player_id = ?')->execute([time(), $room['code'], $playerId]);
        }
        $stmt = $pdo->prepare('SELECT player_id, name, x, y, z, yaw, pitch, health, mode FROM room_players WHERE room_code = ? AND last_seen > ?');
        $stmt->execute([$room['code'], time() - 15]);
        $players = [];
        foreach ($stmt->fetchAll() as $p) {
            $players[] = [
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
        $events = [];
        $ev = $pdo->prepare('SELECT id, player_id, type, payload, created_at FROM room_events WHERE room_code = ? AND id > ? ORDER BY id ASC LIMIT 200');
        $ev->execute([$room['code'], $since]);
        foreach ($ev->fetchAll() as $e) {
            $events[] = [
                'id' => (int)$e['id'],
                'playerId' => $e['player_id'],
                'type' => $e['type'],
                'data' => json_decode((string)$e['payload'], true),
                'at' => (int)$e['created_at'],
            ];
        }
        json_out([
            'ok' => true,
            'version' => _room_version($pdo, $room['code']),
            'players' => $players,
            'events' => $events,
            'serverTime' => time(),
        ]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/edit$#', $route, $m) && $method === 'POST') {
        $pdo = db();
        $room = _room_or_404($m[1]);
        $body = read_json();
        $playerId = input_str($body, 'playerId');
        $block = input_str($body, 'block');
        if (!preg_match('/^[a-z0-9_]{1,40}$/', $block)) {
            json_error('无效的方块名称', 422);
        }
        $x = input_int($body, 'x');
        $y = input_int($body, 'y');
        $z = input_int($body, 'z');
        if (abs($x) > 30000000 || abs($z) > 30000000 || $y < -64 || $y > 512) {
            json_error('坐标超出范围', 422);
        }
        // 简易频率限制
        $recent = $pdo->prepare('SELECT COUNT(*) FROM room_events WHERE room_code=? AND player_id=? AND type="block" AND created_at > ?');
        $recent->execute([$room['code'], $playerId, time() - 2]);
        if ((int)$recent->fetchColumn() > 80) {
            json_error('操作过于频繁', 429, 'rate_limited');
        }
        $stmt = $pdo->prepare('INSERT INTO room_blocks (room_code, x, y, z, block) VALUES (?,?,?,?,?)
            ON CONFLICT(room_code, x, y, z) DO UPDATE SET block = excluded.block');
        $stmt->execute([$room['code'], $x, $y, $z, $block]);
        $eventId = _push_room_event($pdo, $room['code'], $playerId, 'block', ['x' => $x, 'y' => $y, 'z' => $z, 'block' => $block]);
        json_out(['ok' => true, 'id' => $eventId]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/chat$#', $route, $m) && $method === 'POST') {
        $pdo = db();
        $room = _room_or_404($m[1]);
        $body = read_json();
        $playerId = input_str($body, 'playerId');
        $text = mb_substr(trim((string)($body['text'] ?? '')), 0, 200);
        if ($text === '') {
            json_error('消息不能为空', 422);
        }
        $name = '玩家';
        $stmt = $pdo->prepare('SELECT name FROM room_players WHERE room_code=? AND player_id=?');
        $stmt->execute([$room['code'], $playerId]);
        $n = $stmt->fetchColumn();
        if ($n) {
            $name = (string)$n;
        }
        _push_room_event($pdo, $room['code'], $playerId, 'chat', ['name' => $name, 'text' => $text]);
        json_out(['ok' => true]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/leave$#', $route, $m) && $method === 'POST') {
        $pdo = db();
        $room = _room_or_404($m[1]);
        $body = read_json();
        $playerId = input_str($body, 'playerId');
        $stmt = $pdo->prepare('SELECT name FROM room_players WHERE room_code=? AND player_id=?');
        $stmt->execute([$room['code'], $playerId]);
        $name = $stmt->fetchColumn();
        $pdo->prepare('DELETE FROM room_players WHERE room_code=? AND player_id=?')->execute([$room['code'], $playerId]);
        if ($name) {
            _push_room_event($pdo, $room['code'], $playerId, 'leave', ['name' => $name, 'playerId' => $playerId]);
        }
        json_out(['ok' => true]);
    }

    if (preg_match('#^rooms/([A-Z0-9]{4,8})/signal$#', $route, $m)) {
        $pdo = db();
        $room = _room_or_404($m[1]);
        if ($method === 'POST') {
            $body = read_json();
            $from = input_str($body, 'from');
            $to = input_str($body, 'to');
            $type = input_str($body, 'type');
            if (!preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $from) || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $to)) {
                json_error('无效的 peer 标识', 422);
            }
            if (!in_array($type, ['offer', 'answer', 'ice'], true)) {
                json_error('无效的信令类型', 422);
            }
            $payload = $body['payload'] ?? null;
            $ins = $pdo->prepare('INSERT INTO signals (room_code, from_peer, to_peer, type, payload, created_at) VALUES (?,?,?,?,?,?)');
            $ins->execute([$room['code'], $from, $to, $type, json_encode($payload, JSON_UNESCAPED_UNICODE), time()]);
            json_out(['ok' => true, 'id' => (int)$pdo->lastInsertId()]);
        }
        $to = (string)($_GET['to'] ?? '');
        $since = (int)($_GET['since'] ?? 0);
        if (!preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $to)) {
            json_error('无效的 peer 标识', 422);
        }
        $stmt = $pdo->prepare('SELECT id, from_peer, type, payload, created_at FROM signals WHERE room_code=? AND to_peer=? AND id > ? ORDER BY id ASC LIMIT 100');
        $stmt->execute([$room['code'], $to, $since]);
        $signals = [];
        foreach ($stmt->fetchAll() as $s) {
            $signals[] = [
                'id' => (int)$s['id'],
                'from' => $s['from_peer'],
                'type' => $s['type'],
                'payload' => json_decode((string)$s['payload'], true),
                'at' => (int)$s['created_at'],
            ];
        }
        json_out(['ok' => true, 'signals' => $signals]);
    }

    // ---------- 开服包 ----------
    if ($route === 'serverpack' && $method === 'GET') {
        require_once __DIR__ . '/pack.php';
        $path = build_server_pack();
        $size = filesize($path);
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="minecraft-web-server-' . APP_VERSION . '.zip"');
        header('Content-Length: ' . $size);
        header('Cache-Control: no-store');
        readfile($path);
        return true;
    }

    // ---------- 统计 ----------
    if ($route === 'stats' && $method === 'GET') {
        $pdo = db();
        json_out([
            'ok' => true,
            'users' => (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'servers' => (int)$pdo->query('SELECT COUNT(*) FROM servers')->fetchColumn(),
            'mods' => (int)$pdo->query('SELECT COUNT(*) FROM mods')->fetchColumn(),
            'rooms' => (int)$pdo->query('SELECT COUNT(*) FROM rooms')->fetchColumn(),
            'players' => (int)$pdo->query('SELECT COUNT(*) FROM room_players WHERE last_seen > ' . (time() - 15))->fetchColumn(),
            'version' => APP_VERSION,
        ]);
    }

    json_error('接口不存在: ' . $path, 404, 'not_found');
    return true;
}

/* ---------------- 内部辅助 ---------------- */

function _room_or_404(string $code): array
{
    $stmt = db()->prepare('SELECT * FROM rooms WHERE code = ?');
    $stmt->execute([$code]);
    $room = $stmt->fetch();
    if (!$room) {
        json_error('房间不存在或已关闭', 404, 'room_not_found');
    }
    return $room;
}

function _room_public(array $room): array
{
    return [
        'code' => $room['code'],
        'name' => $room['name'],
        'seed' => (int)$room['seed'],
        'mode' => $room['mode'],
        'maxPlayers' => (int)$room['max_players'],
        'hasPassword' => $room['password_hash'] !== '',
        'mods' => json_decode((string)$room['mods'], true) ?: [],
        'version' => (int)$room['version'],
        'createdAt' => (int)$room['created_at'],
    ];
}

function _room_version(PDO $pdo, string $code): int
{
    $stmt = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM room_events WHERE room_code = ?');
    $stmt->execute([$code]);
    return (int)$stmt->fetchColumn();
}

function _push_room_event(PDO $pdo, string $code, string $playerId, string $type, array $data): int
{
    $ins = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
    $ins->execute([$code, $playerId, $type, json_encode($data, JSON_UNESCAPED_UNICODE), time()]);
    $id = (int)$pdo->lastInsertId();
    $pdo->prepare('UPDATE rooms SET version = ?, updated_at = ? WHERE code = ?')->execute([$id, time(), $code]);
    return $id;
}

function _rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $items = scandir($dir);
    if ($items === false) {
        return;
    }
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . '/' . $item;
        if (is_dir($path) && !is_link($path)) {
            _rrmdir($path);
        } else {
            @unlink($path);
        }
    }
    @rmdir($dir);
}
