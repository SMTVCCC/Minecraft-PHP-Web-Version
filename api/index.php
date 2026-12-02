<?php
// VoxelCraft HTTP front controller.
// Routes all /api/* requests to a small router (no framework).
// Endpoints: see docs/protocol.md and api/Controller/*.
//
// Guard: when invoked via public/api/index.php proxy, the proxy defines
// VOXELCRAFT_PUBLIC_PROXY before requiring this file. The router code in
// this file is idempotent — it can be safely re-entered.

error_reporting(E_ALL);
ini_set('display_errors', '1');

require_once __DIR__ . '/../vendor/autoload.php';
require_once __DIR__ . '/Service/Db.php';
require_once __DIR__ . '/Service/Auth.php';
require_once __DIR__ . '/Service/RoomManager.php';
require_once __DIR__ . '/Service/Stores.php';

use VoxelCraft\Api\Service\Db;
use VoxelCraft\Api\Service\WorldStore;
use VoxelCraft\Api\Service\FavServer;
use VoxelCraft\Api\Service\ModService;
use VoxelCraft\Api\Service\RoomManager;

Db::init(__DIR__ . '/../data');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$base = '/api';
$rest = preg_replace('#^' . $base . '#', '', $path);
if ($rest === '') $rest = null;

$body = json_decode(file_get_contents('php://input'), true) ?? [];
$auth = VoxelCraft\Api\Service\Auth::fromHeader($_SERVER['HTTP_AUTHORIZATION'] ?? '');

try {
    // Health
    if ($rest === '/healthz' || $rest === '/healthz/') {
        echo json_encode(['ok' => true, 'time' => time()]);
        exit;
    }
    // Auth
    if ($rest === '/auth/register' && $method === 'POST') {
        $email = $body['email'] ?? '';
        $password = $body['password'] ?? '';
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { http_response_code(400); echo json_encode(['error' => 'invalid email']); exit; }
        if (strlen($password) < 6) { http_response_code(400); echo json_encode(['error' => 'password too short']); exit; }
        $u = VoxelCraft\Api\Service\Auth::register($email, $password);
        echo json_encode($u);
        exit;
    }
    if ($rest === '/auth/login' && $method === 'POST') {
        $email = $body['email'] ?? '';
        $password = $body['password'] ?? '';
        $u = VoxelCraft\Api\Service\Auth::login($email, $password);
        echo json_encode($u);
        exit;
    }
    if ($rest === '/auth/logout' && $method === 'POST') {
        VoxelCraft\Api\Service\Auth::logout($auth);
        echo json_encode(['ok' => true]);
        exit;
    }
    if ($rest === '/me' && $method === 'GET') {
        if (!$auth) { http_response_code(401); echo json_encode(['error' => 'unauthorized']); exit; }
        echo json_encode(['id' => $auth['id'], 'email' => $auth['email']]);
        exit;
    }

    // Worlds
    if ($rest === '/worlds' && $method === 'POST') {
        $name = $body['name'] ?? 'world';
        $data = $body['data'] ?? '';
        $format = $body['format'] ?? 'json';
        $id = WorldStore::create($name, $data, $format);
        echo json_encode(['id' => $id]);
        exit;
    }
    if ($rest === '/worlds' && $method === 'GET') {
        echo json_encode(WorldStore::list());
        exit;
    }
    if (preg_match('#^/worlds/(\d+)$#', $rest, $m) && $method === 'GET') {
        $w = WorldStore::get($m[1]);
        if (!$w) { http_response_code(404); echo json_encode(['error' => 'not found']); exit; }
        echo json_encode($w);
        exit;
    }
    if (preg_match('#^/worlds/(\d+)$#', $rest, $m) && $method === 'DELETE') {
        WorldStore::delete($m[1]);
        echo json_encode(['ok' => true]);
        exit;
    }

    // Rooms
    if ($rest === '/rooms' && $method === 'POST') {
        $name = $body['name'] ?? 'room';
        $max = (int)($body['max'] ?? 8);
        $worldId = $body['worldId'] ?? null;
        $mods = $body['mods'] ?? [];
        $r = RoomManager::create($name, $max, $worldId, $mods);
        echo json_encode($r);
        exit;
    }
    if (preg_match('#^/rooms/([^/]+)/join$#', $rest, $m) && $method === 'POST') {
        $token = RoomManager::joinToken($m[1], $body['token'] ?? '');
        if (!$token) { http_response_code(403); echo json_encode(['error' => 'invalid token']); exit; }
        echo json_encode(['token' => $token]);
        exit;
    }
    if (preg_match('#^/rooms/([^/]+)$#', $rest, $m) && $method === 'GET') {
        $info = RoomManager::info($m[1]);
        if (!$info) { http_response_code(404); echo json_encode(['error' => 'not found']); exit; }
        echo json_encode($info);
        exit;
    }

    // Mods
    if ($rest === '/mods' && $method === 'POST') {
        $m = ModService::install($body);
        echo json_encode($m);
        exit;
    }
    if ($rest === '/mods' && $method === 'GET') {
        echo json_encode(ModService::list());
        exit;
    }
    if (preg_match('#^/mods/([^/]+)$#', $rest, $m) && $method === 'GET') {
        $mod = ModService::get($m[1]);
        if (!$mod) { http_response_code(404); echo json_encode(['error' => 'not found']); exit; }
        echo json_encode($mod);
        exit;
    }
    if (preg_match('#^/mods/([^/]+)$#', $rest, $m) && $method === 'DELETE') {
        ModService::remove($m[1]);
        echo json_encode(['ok' => true]);
        exit;
    }

    // Favorite servers
    if ($rest === '/favorite-servers' && $method === 'POST') {
        $id = FavServer::create($body);
        echo json_encode(['id' => $id]);
        exit;
    }
    if ($rest === '/favorite-servers' && $method === 'GET') {
        echo json_encode(FavServer::list());
        exit;
    }
    if (preg_match('#^/favorite-servers/(\d+)$#', $rest, $m) && $method === 'PATCH') {
        FavServer::update($m[1], $body);
        echo json_encode(['ok' => true]);
        exit;
    }
    if (preg_match('#^/favorite-servers/(\d+)$#', $rest, $m) && $method === 'DELETE') {
        FavServer::delete($m[1]);
        echo json_encode(['ok' => true]);
        exit;
    }

    // Server pack download
    if ($rest === '/server-pack' && $method === 'GET') {
        $file = __DIR__ . '/../server-pack/voxelcraft-server-1.0.0.tar.gz';
        if (!file_exists($file)) { http_response_code(404); echo json_encode(['error' => 'not built']); exit; }
        header('Content-Type: application/gzip');
        header('Content-Disposition: attachment; filename="voxelcraft-server.tar.gz"');
        readfile($file);
        exit;
    }

    http_response_code(404);
    echo json_encode(['error' => 'not found', 'path' => $rest]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}
