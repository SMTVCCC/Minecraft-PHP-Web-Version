<?php
namespace VoxelCraft\Api\Service;

use PDO;

class Auth {
    public static function fromHeader(string $header): ?array {
        if (!str_starts_with($header, 'Bearer ')) return null;
        $token = substr($header, 7);
        $row = Db::pdo()->prepare("SELECT t.id, u.id AS user_id, u.email, t.expires_at
                                   FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?");
        $row->execute([$token]);
        $r = $row->fetch(PDO::FETCH_ASSOC);
        if (!$r) return null;
        if ((int)$r['expires_at'] < time()) return null;
        return [
            'id' => (int)$r['user_id'],
            'email' => $r['email'],
            'token' => $token,
        ];
    }

    public static function register(string $email, string $password): array {
        $st = Db::pdo()->prepare("SELECT id FROM users WHERE email = ?");
        $st->execute([$email]);
        if ($st->fetch()) throw new \RuntimeException('email already registered');

        $hash = password_hash($password, PASSWORD_BCRYPT);
        Db::pdo()->prepare("INSERT INTO users (email, pw_hash, created_at) VALUES (?,?,?)")
              ->execute([$email, $hash, time()]);
        $uid = (int)Db::pdo()->lastInsertId();
        $token = self::issueToken($uid);
        return ['id' => $uid, 'email' => $email, 'token' => $token, 'expiresIn' => 2592000];
    }

    public static function login(string $email, string $password): array {
        $st = Db::pdo()->prepare("SELECT id, pw_hash FROM users WHERE email = ?");
        $st->execute([$email]);
        $u = $st->fetch(PDO::FETCH_ASSOC);
        if (!$u || !password_verify($password, $u['pw_hash'])) {
            http_response_code(401);
            throw new \RuntimeException('invalid credentials');
        }
        $token = self::issueToken((int)$u['id']);
        return ['id' => (int)$u['id'], 'email' => $email, 'token' => $token, 'expiresIn' => 2592000];
    }

    public static function logout(?array $auth): void {
        if (!$auth) return;
        Db::pdo()->prepare("DELETE FROM tokens WHERE token = ?")->execute([$auth['token']]);
    }

    private static function issueToken(int $userId): string {
        $token = bin2hex(random_bytes(32));
        Db::pdo()->prepare("INSERT INTO tokens (user_id, token, expires_at) VALUES (?,?,?)")
              ->execute([$userId, $token, time() + 2592000]);
        return $token;
    }
}
