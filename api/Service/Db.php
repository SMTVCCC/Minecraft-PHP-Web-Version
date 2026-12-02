<?php
namespace VoxelCraft\Api\Service;

use PDO;

class Db {
    private static ?PDO $pdo = null;
    private static string $dataDir = '';

    public static function init(string $dataDir): PDO {
        if (self::$pdo) return self::$pdo;
        self::$dataDir = $dataDir;
        if (!is_dir($dataDir)) mkdir($dataDir, 0755, true);
        $file = $dataDir . '/db.sqlite';
        self::$pdo = new PDO('sqlite:' . $file);
        self::$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $schema = file_get_contents(__DIR__ . '/../Db/schema.sql');
        self::$pdo->exec($schema);
        return self::$pdo;
    }

    public static function pdo(): PDO {
        if (!self::$pdo) throw new \RuntimeException('DB not initialized');
        return self::$pdo;
    }

    public static function dataDir(): string {
        return self::$dataDir;
    }
}
