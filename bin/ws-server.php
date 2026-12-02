<?php
// VoxelCraft WS relay entry point (main tree and server-pack).
// Loads the autoloader, then executes the relay class + bootstrap defined
// in api/bin/ws-server.php in the same process.
//
// The relay is constructed in the global namespace of api/bin/ws-server.php
// and wrapped with a Ratchet 0.5.x-compatible HttpServerInterface adapter
// (since Ratchet 0.5's WsServer expects an HttpServerInterface, not a
// MessageComponentInterface).

$root = __DIR__;
for ($i = 0; $i < 3; $i++) {
    if (file_exists($root . '/vendor/autoload.php')) break;
    $parent = dirname($root);
    if ($parent === $root) break;
    $root = $parent;
}
require_once $root . '/vendor/autoload.php';

$target = $root . '/api/bin/ws-server.php';
if (!file_exists($target)) {
    $target = __DIR__ . '/../api/bin/ws-server.php';
}
if (!file_exists($target)) {
    fwrite(STDERR, "api/bin/ws-server.php not found under $root\n");
    exit(1);
}

// Read the target source and strip the parts that don't belong in this
// execution context (the autoloader lookup + the original use block +
// the original WsServer bootstrap tail).
$src = file_get_contents($target);
// Strip the PHP open tag
$src = preg_replace('/^<\?php\s*$/m', '', $src, 1);
// Strip the autoload-lookup block
$src = preg_replace('/^\/\/ Resolve to the repo root.*?require_once \$autoload;\s*/ms', '', $src, 1);
// Strip the original "use ..." block (we redeclare below)
$src = preg_replace('/^use .*?;/m', '', $src, 1);
// Strip the original WsServer bootstrap (from "// Wire up" to end of file)
$src = preg_replace('/^\/\/ Wire up.*$/ms', '', $src, 1);

// Prepend the imports
$src = "use Ratchet\\MessageComponentInterface;\nuse Ratchet\\ConnectionInterface;\nuse Ratchet\\Server\\IoServer;\nuse Ratchet\\WebSocket\\WsServer;\nuse VoxelCraft\\Api\\Service\\RoomManager;\n" . $src;

// Eval the WsRelay class definition
eval('?>' . $src);

// Now the Ratchet 0.5.x-compatible bootstrap: use an HttpServerInterface
// adapter, then hand that to WsServer.
VoxelCraft\Api\Service\Db::init($root . '/data');

$relay = new WsRelay();
$host = getenv('VOXELCRAFT_WS_HOST') ?? '0.0.0.0';
$port = (int)(getenv('VOXELCRAFT_WS_PORT') ?? 8081);

$adapter = new class($relay) implements \Ratchet\Http\HttpServerInterface {
    private \Ratchet\MessageComponentInterface $relay;
    public function __construct(\Ratchet\MessageComponentInterface $relay) {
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
};

$server = new \Ratchet\WebSocket\WsServer($adapter);

$io = \Ratchet\Server\IoServer::factory($server, $port, $host);
$relay->setLoop($io->loop);

fwrite(STDOUT, "VoxelCraft WS relay listening on ws://$host:$port\n");
$io->run();
