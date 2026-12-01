<?php
/**
 * Minecraft Web - 纯 PHP WebSocket 联机服务器
 *
 * 用法：
 *   php bin/wsserver.php [监听地址] [端口]
 *   php bin/wsserver.php 0.0.0.0 8081
 *
 * 协议（JSON 文本帧）：
 *   客户端 -> 服务端：join / state / edit / chat / leave / ping
 *   服务端 -> 客户端：welcome / players / block / chat / join / leave / error / pong
 *
 * 与 HTTP 中转共用同一 SQLite 数据库，因此 WS 与 HTTP 玩家可以混合同房。
 */
declare(strict_types=1);

require __DIR__ . '/../server/bootstrap.php';

error_reporting(E_ALL & ~E_DEPRECATED);
set_exception_handler(static function (Throwable $e): void {
    fwrite(STDERR, '[ws] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine() . PHP_EOL);
});

$host = (string)($argv[1] ?? '0.0.0.0');
$port = (int)($argv[2] ?? 8081);

$server = @stream_socket_server("tcp://{$host}:{$port}", $errno, $errstr);
if ($server === false) {
    fwrite(STDERR, "无法监听 {$host}:{$port} - {$errstr} ({$errno})\n");
    exit(1);
}
stream_set_blocking($server, false);

$pdo = db();
$clients = [];      // id => ['sock','buf','handshake','room','playerId','name','editTimes']
$nextId = 0;
$lastCleanup = 0;
$lastPlayers = 0;
$lastPoll = 0;
$roomPolled = [];   // room => last forwarded event id
$clientLastSeen = [];

echo "[ws] Minecraft Web WebSocket 服务已启动：ws://{$host}:{$port}\n";
echo "[ws] 房间数据与 HTTP 中转共享，可混合同房。Ctrl+C 停止。\n";

/* ---------------- 协议工具 ---------------- */

function ws_encode(string $data, int $opcode = 0x1): string
{
    $len = strlen($data);
    $head = chr(0x80 | $opcode);
    if ($len < 126) {
        $head .= chr($len);
    } elseif ($len < 65536) {
        $head .= chr(126) . pack('n', $len);
    } else {
        $head .= chr(127) . pack('J', $len);
    }
    return $head . $data;
}

function ws_send($sock, array $msg): void
{
    $payload = json_encode($msg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        return;
    }
    @fwrite($sock, ws_encode($payload));
}

function ws_send_raw($sock, string $data, int $opcode): void
{
    @fwrite($sock, ws_encode($data, $opcode));
}

/**
 * 从缓冲区解析所有完整帧。
 */
function ws_parse_frames(string &$buf, array &$frames): void
{
    while (strlen($buf) >= 2) {
        $b1 = ord($buf[0]);
        $b2 = ord($buf[1]);
        $opcode = $b1 & 0x0f;
        $masked = ($b2 & 0x80) !== 0;
        $len = $b2 & 0x7f;
        $offset = 2;
        if ($len === 126) {
            if (strlen($buf) < 4) {
                return;
            }
            $len = unpack('n', substr($buf, 2, 2))[1];
            $offset = 4;
        } elseif ($len === 127) {
            if (strlen($buf) < 10) {
                return;
            }
            $len = unpack('J', substr($buf, 2, 8))[1];
            $offset = 10;
        }
        if ($len > 2 * 1024 * 1024) {
            // 超大帧：丢弃并断开
            $buf = '';
            $frames[] = ['opcode' => 0x8, 'payload' => ''];
            return;
        }
        $maskLen = $masked ? 4 : 0;
        if (strlen($buf) < $offset + $maskLen + $len) {
            return;
        }
        $mask = '';
        if ($masked) {
            $mask = substr($buf, $offset, 4);
            $offset += 4;
        }
        $payload = substr($buf, $offset, $len);
        if ($masked && $len > 0) {
            for ($i = 0; $i < $len; $i++) {
                $payload[$i] = chr(ord($payload[$i]) ^ ord($mask[$i % 4]));
            }
        }
        $buf = substr($buf, $offset + $len);
        $frames[] = ['opcode' => $opcode, 'payload' => $payload];
    }
}

function ws_handshake($sock, string $request): bool
{
    if (!preg_match('/Sec-WebSocket-Key:\s*([^\r\n]+)/i', $request, $m)) {
        return false;
    }
    $accept = base64_encode(sha1(trim($m[1]) . '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', true));
    $response = "HTTP/1.1 101 Switching Protocols\r\n"
        . "Upgrade: websocket\r\n"
        . "Connection: Upgrade\r\n"
        . "Sec-WebSocket-Accept: {$accept}\r\n\r\n";
    return @fwrite($sock, $response) !== false;
}

function ws_players(PDO $pdo, string $room): array
{
    $stmt = $pdo->prepare('SELECT player_id, name, x, y, z, yaw, pitch, health, mode FROM room_players WHERE room_code = ? AND last_seen > ?');
    $stmt->execute([$room, time() - 15]);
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
    return $players;
}

function ws_broadcast(array &$clients, string $room, array $msg, int $exceptId = 0, bool $debugOnly = false): void
{
    foreach ($clients as $id => $c) {
        if ($id === $exceptId || !$c['handshake'] || $c['room'] !== $room) {
            continue;
        }
        ws_send($c['sock'], $msg);
    }
}

function ws_disconnect(array &$clients, int $id, PDO $pdo, string $reason = ''): void
{
    if (!isset($clients[$id])) {
        return;
    }
    $c = $clients[$id];
    $room = $c['room'];
    $pid = $c['playerId'];
    $name = $c['name'];
    @fclose($c['sock']);
    unset($clients[$id]);
    if ($room !== null && $pid !== '') {
        try {
            $pdo->prepare('DELETE FROM room_players WHERE room_code = ? AND player_id = ?')->execute([$room, $pid]);
            if ($name !== '') {
                $ins = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
                $ins->execute([$room, $pid, 'leave', json_encode(['name' => $name, 'playerId' => $pid], JSON_UNESCAPED_UNICODE), time()]);
            }
            ws_broadcast($clients, $room, ['type' => 'leave', 'playerId' => $pid, 'name' => $name]);
        } catch (Throwable $e) {
            fwrite(STDERR, '[ws] leave 处理失败: ' . $e->getMessage() . PHP_EOL);
        }
    }
    if ($reason !== '') {
        echo "[ws] 断开 #{$id} {$reason}\n";
    }
}

/* ---------------- 主循环 ---------------- */
while (true) {
    $read = [$server];
    $sockToId = [];
    foreach ($clients as $id => $c) {
        $read[] = $c['sock'];
        $sockToId[(int)$c['sock']] = $id;
    }
    $write = null;
    $except = null;
    $num = @stream_select($read, $write, $except, 0, 200000);
    if ($num === false) {
        break;
    }
    if ($num > 0) {
        foreach ($read as $sock) {
            if ($sock === $server) {
                $conn = @stream_socket_accept($server, 0);
                if ($conn !== false) {
                    stream_set_blocking($conn, false);
                    $id = ++$nextId;
                    $clients[$id] = [
                        'sock' => $conn,
                        'buf' => '',
                        'handshake' => false,
                        'room' => null,
                        'playerId' => '',
                        'name' => '',
                        'editTimes' => [],
                    ];
                    $clientLastSeen[$id] = time();
                }
                continue;
            }
            $id = $sockToId[(int)$sock] ?? null;
            if ($id === null || !isset($clients[$id])) {
                continue;
            }
            $data = @fread($sock, 65536);
            if ($data === '' || $data === false) {
                if (feof($sock)) {
                    ws_disconnect($clients, $id, $pdo);
                }
                continue;
            }
            $clientLastSeen[$id] = time();
            $clients[$id]['buf'] .= $data;

            // HTTP 升级握手
            if (!$clients[$id]['handshake']) {
                $pos = strpos($clients[$id]['buf'], "\r\n\r\n");
                if ($pos === false) {
                    if (strlen($clients[$id]['buf']) > 16384) {
                        ws_disconnect($clients, $id, $pdo, '握手过大');
                    }
                    continue;
                }
                $request = substr($clients[$id]['buf'], 0, $pos + 4);
                $clients[$id]['buf'] = substr($clients[$id]['buf'], $pos + 4);
                if (!ws_handshake($sock, $request)) {
                    ws_disconnect($clients, $id, $pdo, '握手失败');
                    continue;
                }
                $clients[$id]['handshake'] = true;
            }

            // 解析业务帧
            $frames = [];
            ws_parse_frames($clients[$id]['buf'], $frames);
            foreach ($frames as $frame) {
                $opcode = $frame['opcode'];
                if ($opcode === 0x8) {
                    ws_disconnect($clients, $id, $pdo);
                    break;
                }
                if ($opcode === 0x9) {
                    ws_send_raw($sock, $frame['payload'], 0xA);
                    continue;
                }
                if ($opcode !== 0x1 && $opcode !== 0x2) {
                    continue;
                }
                $msg = json_decode($frame['payload'], true);
                if (!is_array($msg) || !isset($msg['type'])) {
                    ws_send($sock, ['type' => 'error', 'message' => '消息格式错误']);
                    continue;
                }
                $type = (string)$msg['type'];

                if ($type === 'join') {
                    $code = strtoupper(trim((string)($msg['room'] ?? '')));
                    if (!preg_match('/^[A-Z0-9]{4,8}$/', $code)) {
                        ws_send($sock, ['type' => 'error', 'message' => '房间号格式不正确']);
                        ws_disconnect($clients, $id, $pdo);
                        break;
                    }
                    $stmt = $pdo->prepare('SELECT * FROM rooms WHERE code = ?');
                    $stmt->execute([$code]);
                    $room = $stmt->fetch();
                    if (!$room) {
                        ws_send($sock, ['type' => 'error', 'message' => '房间不存在或已关闭']);
                        ws_disconnect($clients, $id, $pdo);
                        break;
                    }
                    $password = (string)($msg['password'] ?? '');
                    if ((string)$room['password_hash'] !== '' && !password_verify($password, (string)$room['password_hash'])) {
                        ws_send($sock, ['type' => 'error', 'message' => '房间密码错误']);
                        ws_disconnect($clients, $id, $pdo);
                        break;
                    }
                    $pid = (string)($msg['playerId'] ?? '');
                    if (!preg_match('/^[a-zA-Z0-9_-]{8,40}$/', $pid)) {
                        $pid = bin2hex(random_bytes(8));
                    }
                    $name = preg_replace('/[\x00-\x1f\x7f]/u', '', (string)($msg['name'] ?? '玩家')) ?: '玩家';
                    $name = mb_substr($name, 0, 16);

                    // 同一玩家重复连接：踢掉旧连接
                    foreach ($clients as $otherId => $other) {
                        if ($otherId !== $id && $other['room'] === $code && $other['playerId'] === $pid) {
                            ws_send($other['sock'], ['type' => 'error', 'message' => '该玩家已在其他窗口连接']);
                            ws_disconnect($clients, $otherId, $pdo);
                        }
                    }

                    $onlineStmt = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ? AND last_seen > ?');
                    $onlineStmt->execute([$code, time() - 15]);
                    $online = (int)$onlineStmt->fetchColumn();
                    $existsStmt = $pdo->prepare('SELECT COUNT(*) FROM room_players WHERE room_code = ? AND player_id = ?');
                    $existsStmt->execute([$code, $pid]);
                    $already = (int)$existsStmt->fetchColumn();
                    if ($already === 0 && $online >= (int)$room['max_players']) {
                        ws_send($sock, ['type' => 'error', 'message' => '房间人数已满']);
                        ws_disconnect($clients, $id, $pdo);
                        break;
                    }

                    $up = $pdo->prepare('INSERT INTO room_players (room_code, player_id, name, x, y, z, yaw, pitch, health, mode, last_seen)
                        VALUES (?,?,?,64,80,64,0,0,20,?,?)
                        ON CONFLICT(room_code, player_id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen');
                    $up->execute([$code, $pid, $name, $room['mode'], time()]);

                    $blocksStmt = $pdo->prepare('SELECT x,y,z,block FROM room_blocks WHERE room_code = ? LIMIT 50000');
                    $blocksStmt->execute([$code]);
                    $blocks = [];
                    foreach ($blocksStmt->fetchAll() as $b) {
                        $blocks[] = [(int)$b['x'], (int)$b['y'], (int)$b['z'], $b['block']];
                    }
                    $verStmt = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM room_events WHERE room_code = ?');
                    $verStmt->execute([$code]);
                    $version = (int)$verStmt->fetchColumn();
                    $roomPublic = [
                        'code' => $room['code'],
                        'name' => $room['name'],
                        'seed' => (int)$room['seed'],
                        'mode' => $room['mode'],
                        'maxPlayers' => (int)$room['max_players'],
                        'hasPassword' => $room['password_hash'] !== '',
                        'mods' => json_decode((string)$room['mods'], true) ?: [],
                        'version' => $version,
                    ];
                    $clients[$id]['room'] = $code;
                    $clients[$id]['playerId'] = $pid;
                    $clients[$id]['name'] = $name;
                    if (!isset($roomPolled[$code])) {
                        $roomPolled[$code] = $version;
                    }
                    ws_send($sock, [
                        'type' => 'welcome',
                        'playerId' => $pid,
                        'room' => $roomPublic,
                        'blocks' => $blocks,
                        'players' => ws_players($pdo, $code),
                        'version' => $version,
                    ]);
                    $joinStmt = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
                    $joinStmt->execute([$code, $pid, 'join', json_encode(['name' => $name, 'playerId' => $pid], JSON_UNESCAPED_UNICODE), time()]);
                    ws_broadcast($clients, $code, ['type' => 'join', 'playerId' => $pid, 'name' => $name], $id);
                    echo "[ws] {$name}({$pid}) 加入房间 {$code}\n";
                    continue;
                }

                if ($clients[$id]['room'] === null) {
                    ws_send($sock, ['type' => 'error', 'message' => '请先加入房间']);
                    continue;
                }
                $code = (string)$clients[$id]['room'];
                $pid = (string)$clients[$id]['playerId'];

                if ($type === 'state') {
                    $up = $pdo->prepare('UPDATE room_players SET x=?, y=?, z=?, yaw=?, pitch=?, health=?, mode=?, last_seen=? WHERE room_code=? AND player_id=?');
                    $up->execute([
                        (float)($msg['x'] ?? 0),
                        (float)($msg['y'] ?? 64),
                        (float)($msg['z'] ?? 0),
                        (float)($msg['yaw'] ?? 0),
                        (float)($msg['pitch'] ?? 0),
                        (float)($msg['health'] ?? 20),
                        (string)($msg['mode'] ?? 'survival'),
                        time(),
                        $code,
                        $pid,
                    ]);
                    continue;
                }

                if ($type === 'edit') {
                    $block = (string)($msg['block'] ?? '');
                    if (!preg_match('/^[a-z0-9_]{1,40}$/', $block)) {
                        continue;
                    }
                    $x = (int)($msg['x'] ?? 0);
                    $y = (int)($msg['y'] ?? 0);
                    $z = (int)($msg['z'] ?? 0);
                    if (abs($x) > 30000000 || abs($z) > 30000000 || $y < -64 || $y > 512) {
                        continue;
                    }
                    $now = microtime(true);
                    $times = array_values(array_filter($clients[$id]['editTimes'], static fn($t) => $now - $t < 2));
                    if (count($times) > 80) {
                        ws_send($sock, ['type' => 'error', 'message' => '操作过于频繁，已限流']);
                        continue;
                    }
                    $times[] = $now;
                    $clients[$id]['editTimes'] = $times;
                    $up = $pdo->prepare('INSERT INTO room_blocks (room_code, x, y, z, block) VALUES (?,?,?,?,?)
                        ON CONFLICT(room_code, x, y, z) DO UPDATE SET block = excluded.block');
                    $up->execute([$code, $x, $y, $z, $block]);
                    $ins = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
                    $ins->execute([$code, $pid, 'block', json_encode(['x' => $x, 'y' => $y, 'z' => $z, 'block' => $block], JSON_UNESCAPED_UNICODE), time()]);
                    ws_broadcast($clients, $code, ['type' => 'block', 'playerId' => $pid, 'x' => $x, 'y' => $y, 'z' => $z, 'block' => $block], $id);
                    continue;
                }

                if ($type === 'chat') {
                    $text = mb_substr(trim((string)($msg['text'] ?? '')), 0, 200);
                    if ($text === '') {
                        continue;
                    }
                    $name = (string)$clients[$id]['name'];
                    $ins = $pdo->prepare('INSERT INTO room_events (room_code, player_id, type, payload, created_at) VALUES (?,?,?,?,?)');
                    $ins->execute([$code, $pid, 'chat', json_encode(['name' => $name, 'text' => $text], JSON_UNESCAPED_UNICODE), time()]);
                    ws_broadcast($clients, $code, ['type' => 'chat', 'playerId' => $pid, 'name' => $name, 'text' => $text], $id);
                    continue;
                }

                if ($type === 'leave') {
                    ws_disconnect($clients, $id, $pdo);
                    break;
                }

                if ($type === 'ping') {
                    ws_send($sock, ['type' => 'pong', 'time' => time()]);
                }
            }
        }
    }

    $now = time();

    // 清理超时客户端
    foreach ($clients as $id => $c) {
        if (($clientLastSeen[$id] ?? $now) < $now - 90) {
            ws_disconnect($clients, $id, $pdo, '心跳超时');
        }
    }

    // 广播玩家位置（每 0.5 秒）
    if (microtime(true) - $lastPlayers >= 0.5) {
        $lastPlayers = microtime(true);
        $rooms = [];
        foreach ($clients as $c) {
            if ($c['room'] !== null) {
                $rooms[$c['room']] = true;
            }
        }
        foreach (array_keys($rooms) as $roomCode) {
            $players = ws_players($pdo, $roomCode);
            ws_broadcast($clients, $roomCode, ['type' => 'players', 'players' => $players]);
        }
    }

    // 将 HTTP 中转产生的事件转发给 WS 客户端（每 0.4 秒）
    if (microtime(true) - $lastPoll >= 0.4) {
        $lastPoll = microtime(true);
        $rooms = [];
        $wsIds = [];
        foreach ($clients as $c) {
            if ($c['room'] !== null) {
                $rooms[$c['room']] = true;
                $wsIds[$c['room']][$c['playerId']] = true;
            }
        }
        foreach (array_keys($rooms) as $roomCode) {
            try {
                if (!isset($roomPolled[$roomCode])) {
                    $stmt = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM room_events WHERE room_code = ?');
                    $stmt->execute([$roomCode]);
                    $roomPolled[$roomCode] = (int)$stmt->fetchColumn();
                }
                $stmt = $pdo->prepare('SELECT id, player_id, type, payload FROM room_events WHERE room_code = ? AND id > ? ORDER BY id ASC LIMIT 100');
                $stmt->execute([$roomCode, $roomPolled[$roomCode]]);
                foreach ($stmt->fetchAll() as $e) {
                    $roomPolled[$roomCode] = max($roomPolled[$roomCode], (int)$e['id']);
                    if (isset($wsIds[$roomCode][$e['player_id']])) {
                        continue; // WS 玩家的事件已在发生时直接广播
                    }
                    $data = json_decode((string)$e['payload'], true) ?: [];
                    if ($e['type'] === 'block') {
                        ws_broadcast($clients, $roomCode, [
                            'type' => 'block',
                            'playerId' => $e['player_id'],
                            'x' => (int)($data['x'] ?? 0),
                            'y' => (int)($data['y'] ?? 0),
                            'z' => (int)($data['z'] ?? 0),
                            'block' => (string)($data['block'] ?? 'air'),
                        ]);
                    } elseif ($e['type'] === 'chat') {
                        ws_broadcast($clients, $roomCode, [
                            'type' => 'chat',
                            'playerId' => $e['player_id'],
                            'name' => (string)($data['name'] ?? '玩家'),
                            'text' => (string)($data['text'] ?? ''),
                        ]);
                    } elseif ($e['type'] === 'join') {
                        ws_broadcast($clients, $roomCode, ['type' => 'join', 'playerId' => $e['player_id'], 'name' => (string)($data['name'] ?? '玩家')]);
                    } elseif ($e['type'] === 'leave') {
                        ws_broadcast($clients, $roomCode, ['type' => 'leave', 'playerId' => $e['player_id'], 'name' => (string)($data['name'] ?? '玩家')]);
                    }
                }
            } catch (Throwable $e) {
                fwrite(STDERR, '[ws] 事件轮询失败: ' . $e->getMessage() . PHP_EOL);
            }
        }
    }

    // 清理过期房间 / 玩家
    if ($now - $lastCleanup >= 15) {
        $lastCleanup = $now;
        try {
            room_cleanup($pdo);
        } catch (Throwable $e) {
            fwrite(STDERR, '[ws] 清理失败: ' . $e->getMessage() . PHP_EOL);
        }
    }
}
