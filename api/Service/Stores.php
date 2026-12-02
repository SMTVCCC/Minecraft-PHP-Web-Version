<?php
namespace VoxelCraft\Api\Service;

use PDO;

class WorldStore {
    public static function create(string $name, string $data, string $format): int {
        Db::pdo()->prepare("INSERT INTO worlds (name, data, format, updated_at) VALUES (?,?,?,?)")
              ->execute([$name, $data, $format, time()]);
        return (int)Db::pdo()->lastInsertId();
    }

    public static function list(): array {
        $st = Db::pdo()->query("SELECT id, name, format, updated_at, LENGTH(data) AS size FROM worlds ORDER BY updated_at DESC");
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['size'] = (int)$r['size'];
            $r['updated_at'] = (int)$r['updated_at'];
        }
        return $rows;
    }

    public static function get(string $id): ?array {
        $st = Db::pdo()->prepare("SELECT id, name, data, format, updated_at FROM worlds WHERE id = ?");
        $st->execute([$id]);
        $r = $st->fetch(PDO::FETCH_ASSOC);
        if (!$r) return null;
        $r['id'] = (int)$r['id'];
        $r['updated_at'] = (int)$r['updated_at'];
        return $r;
    }

    public static function delete(string $id): void {
        Db::pdo()->prepare("DELETE FROM worlds WHERE id = ?")->execute([$id]);
    }
}

class FavServer {
    public static function create(array $body): int {
        Db::pdo()->prepare("INSERT INTO favorites (user_id, name, ws_url, http_url, notes, created_at) VALUES (?,?,?,?,?,?)")
              ->execute([
                null,
                $body['name'] ?? 'server',
                $body['wsUrl'] ?? '',
                $body['httpUrl'] ?? '',
                $body['notes'] ?? '',
                time(),
              ]);
        return (int)Db::pdo()->lastInsertId();
    }

    public static function list(): array {
        $rows = Db::pdo()->query("SELECT * FROM favorites ORDER BY created_at DESC")
                 ->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['created_at'] = (int)$r['created_at'];
        }
        return $rows;
    }

    public static function update(string $id, array $body): void {
        if (isset($body['name'])) {
            Db::pdo()->prepare("UPDATE favorites SET name = ? WHERE id = ?")->execute([$body['name'], $id]);
        }
        if (isset($body['notes'])) {
            Db::pdo()->prepare("UPDATE favorites SET notes = ? WHERE id = ?")->execute([$body['notes'], $id]);
        }
    }

    public static function delete(string $id): void {
        Db::pdo()->prepare("DELETE FROM favorites WHERE id = ?")->execute([$id]);
    }
}

class ModService {
    public static function install(array $body): array {
        $id = $body['id'] ?? '';
        if (!preg_match('#^[a-z0-9._-]+$#', $id)) throw new \RuntimeException('invalid mod id');
        $data = json_encode([
            'id' => $id,
            'name' => $body['name'] ?? $id,
            'version' => $body['version'] ?? '0.0.1',
            'blocks' => $body['blocks'] ?? [],
            'items' => $body['items'] ?? [],
            'entities' => $body['entities'] ?? [],
            'recipes' => $body['recipes'] ?? [],
        ]);
        Db::pdo()->prepare("INSERT INTO mods (id, name, version, data, installed_at) VALUES (?,?,?,?,?)
                           ON CONFLICT(id) DO UPDATE SET version=excluded.version, data=excluded.data, installed_at=excluded.installed_at")
              ->execute([$id, $body['name'] ?? $id, $body['version'] ?? '0.0.1', $data, time()]);
        return ModService::get($id);
    }

    public static function list(): array {
        $rows = Db::pdo()->query("SELECT id, name, version, installed_at FROM mods ORDER BY installed_at DESC")
                 ->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) { $r['installed_at'] = (int)$r['installed_at']; }
        return $rows;
    }

    public static function get(string $id): ?array {
        $st = Db::pdo()->prepare("SELECT id, data, installed_at FROM mods WHERE id = ?");
        $st->execute([$id]);
        $r = $st->fetch(PDO::FETCH_ASSOC);
        if (!$r) return null;
        $r['data'] = json_decode($r['data'], true);
        $r['installed_at'] = (int)$r['installed_at'];
        return $r;
    }

    public static function remove(string $id): void {
        Db::pdo()->prepare("DELETE FROM mods WHERE id = ?")->execute([$id]);
    }
}
