<?php
// VoxelCraft WS relay (Ratchet).
//
// Protocol (JSON over WS):
//   C→S: hello { room, token, clientVersion, uuid, name, mods[] }
//   S→C: welcome { you, room, players[], world, mods[] }
//   S→C: join { id, name } / leave { id }
//   C→S: tick { id, pos[], yaw, pitch, onGround, mode, seq } (10 Hz)
//   S→C: tick.batch { players[{ id, pos[], yaw, pitch }] }
//   C→S: block.set { id, x, y, z, blockId } / block.break { id, x, y, z }
//   C→S: chat { id, name, msg }
//   C→S: ping { t } / S→C: pong { t }
//   S→C: error { code, msg }

// Resolve to the repo root so this script works both in the main tree
// (api/bin/) and inside the server-pack (bin/).
$autoload = null;
foreach ([
    __DIR__ . '/../../vendor/autoload.php',
    __DIR__ . '/../vendor/autoload.php',
    __DIR__ . '/vendor/autoload.php',
] as $candidate) {
    if (file_exists($candidate)) { $autoload = $candidate; break; }
}
if ($autoload === null) {
    fwrite(STDERR, "vendor/autoload.php not found. Run 'composer install' first.\n");
    exit(1);
}
require_once $autoload;

use Ratchet\MessageComponentInterface;
use Ratchet\ConnectionInterface;
use Ratchet\Server\IoServer;
use Ratchet\Http\HttpServer;
use Ratchet\WebSocket\WsServer;
use VoxelCraft\Api\Service\RoomManager;

class WsRelay implements MessageComponentInterface {
    /** @var \SplObjectStorage<ConnectionInterface> */
    private \SplObjectStorage $clients;
    /**
     * roomKey => uuid => state. Each state:
     *   [
     *     'conn' => ConnectionInterface,
     *     'name' => string,
     *     'lastTick' => ?array,
     *   ]
     */
    private array $rooms = [];
    private \React\EventLoop\LoopInterface $loop;

    public function __construct() {
        $this->clients = new \SplObjectStorage();
        RoomManager::init();
    }

    public function setLoop(\React\EventLoop\LoopInterface $loop): void {
        $this->loop = $loop;
        $this->loop->addPeriodicTimer(0.1, function () {
            $this->flushTicks();
        });
    }

    public function onOpen(ConnectionInterface $conn): void {
        $this->clients->attach($conn);
        $conn->userData = ['room' => null, 'uuid' => null, 'state' => []];
    }

    public function onMessage(ConnectionInterface $from, $msg): void {
        $m = json_decode($msg, true);
        if (!is_array($m)) return;
        $type = $m['type'] ?? '';
        $ud = &$from->userData;

        switch ($type) {
            case 'hello':
                $room = $m['room'] ?? '';
                $token = $m['token'] ?? '';
                $r = RoomManager::room($room);
                if (!$r) {
                    $this->send($from, ['type' => 'error', 'code' => 404, 'msg' => 'room not found']);
                    $from->close();
                    return;
                }
                if (!RoomManager::verifyToken($token, $room)) {
                    $this->send($from, ['type' => 'error', 'code' => 401, 'msg' => 'invalid token']);
                    $from->close();
                    return;
                }
                $uuid = $m['uuid'] ?? bin2hex(random_bytes(8));
                $ud['room'] = $room;
                $ud['uuid'] = $uuid;
                $ud['state'] = [
                    'name' => $m['name'] ?? 'anon',
                    'version' => $m['clientVersion'] ?? '1.0.0',
                    'mods' => $m['mods'] ?? [],
                ];

                $rs = &$this->rooms[$room];
                if (count($rs) >= $r->max) {
                    $this->send($from, ['type' => 'error', 'code' => 403, 'msg' => 'room full']);
                    $from->close();
                    return;
                }
                $rs[$uuid] = ['conn' => $from, 'name' => $ud['state']['name'], 'lastTick' => null];

                $this->send($from, [
                    'type' => 'welcome',
                    'you' => $uuid,
                    'room' => $room,
                    'players' => array_map(fn($u) => [
                        'id' => $u['uuid'],
                        'name' => $this->rooms[$room][$u['uuid']]['name'],
                    ], array_map(fn($uuid) => ['uuid' => $uuid], array_keys($rs))),
                    'world' => $r->worldId ? ['id' => $r->worldId] : null,
                    'mods' => $r->mods,
                ]);
                foreach ($rs as $uid => $state) {
                    if ($uid === $uuid) continue;
                    $this->send($state['conn'], ['type' => 'join', 'id' => $uuid, 'name' => $ud['state']['name']]);
                }
                break;

            case 'tick':
                $roomKey = $ud['room'];
                $uuid = $ud['uuid'];
                if (!$roomKey || !$uuid) return;
                if (!isset($this->rooms[$roomKey][$uuid])) return;
                $this->rooms[$roomKey][$uuid]['lastTick'] = $m;
                break;

            case 'block.set':
            case 'block.break':
                $roomKey = $ud['room'];
                $uuid = $ud['uuid'];
                if (!$roomKey || !$uuid) return;
                if (!isset($this->rooms[$roomKey][$uuid])) return;
                if (($m['x'] ?? -1) < 0 || ($m['x'] ?? 0) >= 512 ||
                    ($m['y'] ?? -1) < 0 || ($m['y'] ?? 0) >= 128 ||
                    ($m['z'] ?? -1) < 0 || ($m['z'] ?? 0) >= 512) {
                    $this->send($from, ['type' => 'error', 'code' => 400, 'msg' => 'out of bounds']);
                    return;
                }
                foreach ($this->rooms[$roomKey] as $uid => $state) {
                    if ($uid === $uuid) continue;
                    $this->send($state['conn'], $m);
                }
                break;

            case 'chat':
                $roomKey = $ud['room'];
                $uuid = $ud['uuid'];
                if (!$roomKey || !$uuid) return;
                if (!isset($this->rooms[$roomKey][$uuid])) return;
                $m['msg'] = mb_substr((string)($m['msg'] ?? ''), 0, 128);
                foreach ($this->rooms[$roomKey] as $uid => $state) {
                    if ($uid === $uuid) continue;
                    $this->send($state['conn'], $m);
                }
                break;

            case 'ping':
                $this->send($from, ['type' => 'pong', 't' => $m['t'] ?? 0]);
                break;
        }
    }

    public function onClose(ConnectionInterface $conn): void {
        $ud = $conn->userData;
        $this->clients->detach($conn);
        if ($ud['room'] && $ud['uuid']) {
            $rs = &$this->rooms[$ud['room']] ?? null;
            if ($rs) {
                unset($rs[$ud['uuid']]);
                foreach ($rs as $uid => $state) {
                    $this->send($state['conn'], ['type' => 'leave', 'id' => $ud['uuid']]);
                }
                if (count($rs) === 0) unset($this->rooms[$ud['room']]);
            }
        }
    }

    public function onError(ConnectionInterface $conn, \Throwable $e): void
    {
        // log
    }

    private function flushTicks(): void {
        foreach ($this->rooms as $roomKey => $rs) {
            if (count($rs) === 0) continue;
            $batch = [];
            foreach ($rs as $uuid => $state) {
                if ($state['lastTick']) {
                    $batch[] = [
                        'id' => $uuid,
                        'pos' => $state['lastTick']['pos'] ?? [0, 0, 0],
                        'yaw' => $state['lastTick']['yaw'] ?? 0,
                        'pitch' => $state['lastTick']['pitch'] ?? 0,
                    ];
                }
            }
            if (count($batch) === 0) continue;
            foreach ($rs as $uuid => $state) {
                $this->send($state['conn'], ['type' => 'tick.batch', 'players' => $batch]);
            }
        }
    }

    private function send(ConnectionInterface $to, array $data): void {
        try {
            $to->send(json_encode($data));
        } catch (\Throwable $e) {
            // ignore
        }
    }
}

// Wire up
// Initialize the database before constructing the relay (which rehydrates
// rooms from the rooms table).
VoxelCraft\Api\Service\Db::init(__DIR__ . '/../../data');

$relay = new WsRelay();
$host = getenv('VOXELCRAFT_WS_HOST') ?? '0.0.0.0';
$port = (int)(getenv('VOXELCRAFT_WS_PORT') ?? 8081);

// Ratchet 0.5.x: WsRelay implements MessageComponentInterface. Wrap it
// in WsServer to add the RFC6455 protocol layer on top of HttpServer.
// WsServer requires HttpServerInterface; HttpServer requires
// HttpServerInterface. Use a thin adapter.
class WsRelayHttpAdapter implements \Ratchet\Http\HttpServerInterface {
    private MessageComponentInterface $relay;
    public function __construct(MessageComponentInterface $relay) {
        $this->relay = $relay;
    }
    public function onOpen(\Ratchet\ConnectionInterface $conn, \Psr\Http\Message\RequestInterface $request = null): void {
        $this->relay->onOpen($conn);
    }
    public function onMessage(\Ratchet\ConnectionInterface $conn, $data): void {
        $this->relay->onMessage($conn, $data);
    }
    public function onClose(\Ratchet\ConnectionInterface $conn): void {
        $this->relay->onClose($conn);
    }
    public function onError(\Ratchet\ConnectionInterface $conn, \Throwable $e): void {
        $this->relay->onError($conn, $e);
    }
}

$adapter = new WsRelayHttpAdapter($relay);
// Ratchet 0.5.x: WsServer expects an HttpServerInterface; the adapter
// provides that.
$server = new WsServer($adapter);

$io = IoServer::factory($server, $port, $host);
$relay->setLoop($io->loop);

fwrite(STDOUT, "VoxelCraft WS relay listening on ws://$host:$port\n");
$io->run();
