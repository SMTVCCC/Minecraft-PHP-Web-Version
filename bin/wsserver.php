<?php
declare(strict_types=1);

/**
 * Minecraft Web 纯 PHP WebSocket 联机服务
 * 启动：php bin/wsserver.php
 * 环境变量：WS_HOST（默认 0.0.0.0）、WS_PORT（默认 8081）
 */

$host = getenv('WS_HOST') ?: '0.0.0.0';
$port = (int)(getenv('WS_PORT') ?: 8081);

$server = @stream_socket_server("tcp://{$host}:{$port}", $errno, $errstr);
if (!$server) {
    fwrite(STDERR, "无法启动 WebSocket 服务：{$errstr} ({$errno})\n");
    exit(1);
}
stream_set_blocking($server, false);

echo "Minecraft Web WebSocket 服务已启动：ws://{$host}:{$port}\n";
echo "按 Ctrl+C 停止。前端可在“多人游戏 → 通过地址加入”填入该地址。\n";

/** @var array<int, array<string, mixed>> $clients */
$clients = [];
$maxClients = 200;
$lastBroadcast = 0;

function ws_encode(string $payload, int $opcode = 0x1): string
{
    $len = strlen($payload);
    $header = chr(0x80 | $opcode);
    if ($len < 126) {
        $header .= chr($len);
    } elseif ($len < 65536) {
        $header .= chr(126) . pack('n', $len);
    } else {
        $header .= chr(127) . pack('J', $len);
    }
    return $header . $payload;
}

/**
 * @return array{0:int,1:string,2:int}|null [opcode, payload, consumed]
 */
function ws_decode(string $buffer): ?array
{
    $len = strlen($buffer);
    if ($len < 2) {
        return null;
    }
    $b1 = ord($buffer[0]);
    $b2 = ord($buffer[1]);
    $opcode = $b1 & 0x0f;
    $masked = ($b2 & 0x80) !== 0;
    $payloadLen = $b2 & 0x7f;
    $offset = 2;
    if ($payloadLen === 126) {
        if ($len < 4) return null;
        $payloadLen = unpack('n', substr($buffer, 2, 2))[1];
        $offset = 4;
    } elseif ($payloadLen === 127) {
        if ($len < 10) return null;
        $payloadLen = unpack('J', substr($buffer, 2, 8))[1];
        $offset = 10;
    }
    if ($payloadLen > 65536) {
        return null;
    }
    $mask = '';
    if ($masked) {
        if ($len < $offset + 4) return null;
        $mask = substr($buffer, $offset, 4);
        $offset += 4;
    }
    if ($len < $offset + $payloadLen) {
        return null;
    }
    $payload = substr($buffer, $offset, $payloadLen);
    if ($masked) {
        $unmasked = '';
        for ($i = 0; $i < $payloadLen; $i++) {
            $unmasked .= $payload[$i] ^ $mask[$i % 4];
        }
        $payload = $unmasked;
    }
    return [$opcode, $payload, $offset + $payloadLen];
}

function safe_name(string $name): string
{
    $name = preg_replace('/[\x00-\x1f\x7f]/u', '', trim($name)) ?: '玩家';
    return mb_substr($name, 0, 16);
}

function room_list(array $clients, string $room): array
{
    $players = [];
    foreach ($clients as $client) {
        if (!$client['joined'] || $client['room'] !== $room) {
            continue;
        }
        $players[] = [
            'id' => $client['playerId'],
            'name' => $client['name'],
            'x' => $client['x'],
            'y' => $client['y'],
            'z' => $client['z'],
            'yaw' => $client['yaw'],
            'pitch' => $client['pitch'],
            'health' => $client['health'],
            'mode' => $client['mode'],
        ];
    }
    return $players;
}

function send_raw(array &$client, string $payload): void
{
    if (!is_resource($client['socket'])) {
        return;
    }
    $client['out'] .= $payload;
}

function send_json(array &$client, array $data): void
{
    send_raw($client, ws_encode(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)));
}

function broadcast_room(array &$clients, string $room, array $data, ?string $exceptId = null): void
{
    $payload = ws_encode(json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    foreach ($clients as &$client) {
        if (!$client['joined'] || $client['room'] !== $room) {
            continue;
        }
        if ($exceptId !== null && $client['playerId'] === $exceptId) {
            continue;
        }
        send_raw($client, $payload);
    }
    unset($client);
}

$debug = (bool)(getenv('WS_DEBUG') ?: false);

function ws_log(string $message, bool $debug = true): void
{
    if ($debug) {
        fwrite(STDOUT, '[' . date('H:i:s') . '] ' . $message . "\n");
    }
}

function close_client(array &$clients, int $id, string $reason = 'leave'): void
{
    if (!isset($clients[$id])) {
        return;
    }
    $client = $clients[$id];
    if ($client['joined']) {
        broadcast_room($clients, $client['room'], [
            'type' => 'leave',
            'playerId' => $client['playerId'],
            'name' => $client['name'],
        ], $client['playerId']);
    }
    if (is_resource($client['socket'])) {
        send_raw($client, ws_encode('', 0x8));
        @fclose($client['socket']);
    }
    unset($clients[$id]);
}

while (true) {
    $read = [$server];
    $write = [];
    foreach ($clients as $id => $client) {
        if (!is_resource($client['socket'])) {
            unset($clients[$id]);
            continue;
        }
        $read[] = $client['socket'];
        if ($client['out'] !== '') {
            $write[] = $client['socket'];
        }
    }
    $except = null;
    $ready = @stream_select($read, $write, $except, 0, 200000);
    if ($ready === false) {
        break;
    }

    if (in_array($server, $read, true)) {
        while (($socket = @stream_socket_accept($server, 0)) !== false) {
            if (count($clients) >= $maxClients) {
                @fclose($socket);
                continue;
            }
            stream_set_blocking($socket, false);
            $clients[(int)$socket] = [
                'socket' => $socket,
                'buffer' => '',
                'out' => '',
                'handshake' => false,
                'joined' => false,
                'room' => '',
                'playerId' => '',
                'name' => '玩家',
                'x' => 0, 'y' => 80, 'z' => 0,
                'yaw' => 0, 'pitch' => 0, 'health' => 20,
                'mode' => 'survival',
                'lastSeen' => time(),
            ];
            ws_log('accept #' . (int)$socket, $debug);
        }
    }

    foreach ($read as $socket) {
        if ($socket === $server) continue;
        $id = (int)$socket;
        if (!isset($clients[$id])) continue;
        $chunk = @fread($socket, 65536);
        if ($chunk === '' || $chunk === false) {
            if (feof($socket)) close_client($clients, $id);
            continue;
        }
        $clients[$id]['buffer'] .= $chunk;
        $clients[$id]['lastSeen'] = time();

        if (!$clients[$id]['handshake']) {
            $pos = strpos($clients[$id]['buffer'], "\r\n\r\n");
            if ($pos === false) {
                if (strlen($clients[$id]['buffer']) > 16384) close_client($clients, $id);
                continue;
            }
            $headers = substr($clients[$id]['buffer'], 0, $pos);
            $clients[$id]['buffer'] = substr($clients[$id]['buffer'], $pos + 4);
            if (!preg_match('/Sec-WebSocket-Key:\s*(\S+)/i', $headers, $m)) {
                close_client($clients, $id);
                continue;
            }
            $accept = base64_encode(sha1($m[1] . '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', true));
            $response = "HTTP/1.1 101 Switching Protocols\r\n"
                . "Upgrade: websocket\r\n"
                . "Connection: Upgrade\r\n"
                . "Sec-WebSocket-Accept: {$accept}\r\n\r\n";
            @fwrite($socket, $response);
            $clients[$id]['handshake'] = true;
            ws_log('handshake #' . $id, $debug);
        }

        while (true) {
            if (!isset($clients[$id])) break;
            $frame = ws_decode($clients[$id]['buffer']);
            if ($frame === null) {
                if (strlen($clients[$id]['buffer']) > 131072) close_client($clients, $id);
                break;
            }
            [$opcode, $payload, $consumed] = $frame;
            $clients[$id]['buffer'] = substr($clients[$id]['buffer'], $consumed);
            if ($opcode === 0x8) {
                close_client($clients, $id);
                break;
            }
            if ($opcode === 0x9) {
                send_raw($clients[$id], ws_encode($payload, 0xA));
                continue;
            }
            if ($opcode !== 0x1) {
                continue;
            }
            $data = json_decode($payload, true);
            if (!is_array($data)) continue;
            $type = (string)($data['type'] ?? '');
            $client = &$clients[$id];

            if ($type === 'join') {
                $room = strtoupper(preg_replace('/[^A-Za-z0-9_-]/', '', (string)($data['room'] ?? 'MAIN')) ?: 'MAIN');
                $room = substr($room, 0, 12);
                $playerId = (string)($data['playerId'] ?? '');
                if (!preg_match('/^[A-Za-z0-9_-]{6,40}$/', $playerId)) {
                    $playerId = 'p' . bin2hex(random_bytes(5));
                }
                if ($client['joined'] && $client['room'] !== $room) {
                    broadcast_room($clients, $client['room'], [
                        'type' => 'leave', 'playerId' => $client['playerId'], 'name' => $client['name'],
                    ], $client['playerId']);
                }
                $client['joined'] = true;
                $client['room'] = $room;
                $client['playerId'] = $playerId;
                $client['name'] = safe_name((string)($data['name'] ?? '玩家'));
                $client['mode'] = ($data['mode'] ?? 'survival') === 'creative' ? 'creative' : 'survival';
                send_json($client, [
                    'type' => 'welcome',
                    'playerId' => $playerId,
                    'room' => $room,
                    'players' => room_list($clients, $room),
                    'blocks' => [],
                ]);
                broadcast_room($clients, $room, [
                    'type' => 'join',
                    'playerId' => $playerId,
                    'name' => $client['name'],
                ], $playerId);
                ws_log('join ' . $playerId . ' room ' . $room, $debug);
                unset($client);
                continue;
            }

            if (!$client['joined']) {
                unset($client);
                continue;
            }

            if ($type === 'state') {
                $client['x'] = (float)($data['x'] ?? 0);
                $client['y'] = (float)($data['y'] ?? 80);
                $client['z'] = (float)($data['z'] ?? 0);
                $client['yaw'] = (float)($data['yaw'] ?? 0);
                $client['pitch'] = (float)($data['pitch'] ?? 0);
                $client['health'] = (float)($data['health'] ?? 20);
                $client['mode'] = ($data['mode'] ?? 'survival') === 'creative' ? 'creative' : 'survival';
            } elseif ($type === 'edit') {
                $block = (string)($data['block'] ?? 'air');
                if (!preg_match('/^[a-z0-9_]{1,40}$/', $block)) {
                    unset($client);
                    continue;
                }
                broadcast_room($clients, $client['room'], [
                    'type' => 'edit',
                    'playerId' => $client['playerId'],
                    'x' => (int)($data['x'] ?? 0),
                    'y' => (int)($data['y'] ?? 0),
                    'z' => (int)($data['z'] ?? 0),
                    'block' => $block,
                ], $client['playerId']);
            } elseif ($type === 'chat') {
                $text = mb_substr(trim((string)($data['text'] ?? '')), 0, 200);
                if ($text === '') {
                    unset($client);
                    continue;
                }
                broadcast_room($clients, $client['room'], [
                    'type' => 'chat',
                    'playerId' => $client['playerId'],
                    'name' => $client['name'],
                    'text' => $text,
                ]);
            }
            unset($client);
        }
    }

    foreach ($write as $socket) {
        $id = (int)$socket;
        if (!isset($clients[$id])) continue;
        if ($clients[$id]['out'] === '') continue;
        $written = @fwrite($socket, $clients[$id]['out']);
        ws_log('flush #' . $id . ' bytes=' . var_export($written, true) . ' pending=' . strlen($clients[$id]['out']), $debug);
        if ($written === false) {
            close_client($clients, $id);
            continue;
        }
        $clients[$id]['out'] = substr($clients[$id]['out'], $written);
    }

    $now = microtime(true);
    if ($now - $lastBroadcast > 0.25) {
        $lastBroadcast = $now;
        $rooms = [];
        foreach ($clients as $client) {
            if ($client['joined']) $rooms[$client['room']] = true;
        }
        foreach (array_keys($rooms) as $room) {
            broadcast_room($clients, $room, ['type' => 'players', 'players' => room_list($clients, $room)]);
        }
        foreach ($clients as $id => $client) {
            if (time() - $client['lastSeen'] > 45) close_client($clients, $id);
        }
    }
}
