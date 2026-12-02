<?php
namespace VoxelCraft\Api\Service;

use PDO;
use VoxelCraft\Api\Model\Room;

// In-memory room registry + JWT-like token.
// The same process must run as the WS relay (single-process model).
// For multi-process deploys, persist rooms to SQLite and use the same.
class RoomManager {
    /** @var array<string, Room> */
    private static array $rooms = [];
    private static string $secret = '';

    public static function init(): void {
        if (self::$secret === '') {
            // Use a fixed secret (override via env)
            self::$secret = getenv('VOXELCRAFT_SECRET') ?: 'voxelcraft-dev-secret';
            // Rehydrate rooms from DB
            $st = Db::pdo()->query("SELECT room, name, max, world_id, mods FROM rooms WHERE closed_at IS NULL");
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
                self::$rooms[$row['room']] = Room::fromRow($row);
            }
        }
    }

    public static function create(string $name, int $max, ?int $worldId, array $mods): array {
        self::init();
        $room = substr(bin2hex(random_bytes(6)), 0, 12);
        self::$rooms[$room] = new Room($room, $name, $max, $worldId, $mods);
        Db::pdo()->prepare("INSERT INTO rooms (room, name, max, world_id, mods, created_at) VALUES (?,?,?,?,?,?)")
              ->execute([$room, $name, $max, $worldId, json_encode($mods), time()]);
        $token = self::signToken($room, $max);
        return [
            'room' => $room,
            'name' => $name,
            'max' => $max,
            'token' => $token,
            'expiresIn' => 1800,
        ];
    }

    public static function joinToken(string $room, string $token): ?string {
        self::init();
        $r = self::$rooms[$room] ?? null;
        if (!$r) return null;
        if (!self::verifyToken($token, $room)) return null;
        return $token;
    }

    public static function info(string $room): ?array {
        self::init();
        $r = self::$rooms[$room] ?? null;
        if (!$r) return null;
        return [
            'room' => $room,
            'name' => $r->name,
            'max' => $r->max,
            'worldId' => $r->worldId,
            'mods' => $r->mods,
            'members' => count($r->members),
            'created_at' => $r->createdAt,
        ];
    }

    public static function room(string $room): ?Room {
        self::init();
        return self::$rooms[$room] ?? null;
    }

    public static function signToken(string $room, int $max): string {
        self::init();
        $payload = base64_encode(json_encode(['room' => $room, 'max' => $max, 'exp' => time() + 1800]));
        $sig = hash_hmac('sha256', $payload, self::$secret);
        return $payload . '.' . $sig;
    }

    public static function verifyToken(string $token, string $room): bool {
        self::init();
        $parts = explode('.', $token);
        if (count($parts) !== 2) return false;
        [$payload, $sig] = $parts;
        $expect = hash_hmac('sha256', $payload, self::$secret);
        if (!hash_equals($expect, $sig)) return false;
        $data = json_decode(base64_decode($payload), true);
        if (!is_array($data)) return false;
        if (($data['exp'] ?? 0) < time()) return false;
        if (($data['room'] ?? '') !== $room) return false;
        return true;
    }

    public static function &rooms(): array { return self::$rooms; }
}
