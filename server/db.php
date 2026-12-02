<?php

declare(strict_types=1);

/**
 * Database layer.
 *
 * `init_db()` opens the SQLite connection (WAL mode) and ensures all tables
 * exist. The resulting PDO handle is cached by `db()` in helpers.php.
 */

require_once __DIR__ . '/bootstrap.php';

function init_db(): PDO
{
    $dsn = 'sqlite:' . STORAGE_DIR . '/mcweb.sqlite';
    $pdo = new PDO($dsn, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);

    // WAL mode for concurrent read/write; journal is not in-memory.
    $pdo->exec('PRAGMA journal_mode=WAL;');
    $pdo->exec('PRAGMA foreign_keys=ON;');
    $pdo->exec('PRAGMA synchronous=NORMAL;');

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at INT NOT NULL DEFAULT (unixepoch())
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS mods (
            id TEXT PRIMARY KEY,
            name TEXT,
            version TEXT,
            type TEXT,
            builtin INTEGER NOT NULL DEFAULT 0,
            owner_id TEXT,
            manifest TEXT,
            created_at INT NOT NULL DEFAULT (unixepoch())
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS mod_files (
            id TEXT,
            mod_id TEXT,
            path TEXT,
            content TEXT,
            PRIMARY KEY (id, mod_id)
        );
SQL);

    // Per-user + per-mod enabled/disabled state.
    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS mod_states (
            user_id TEXT NOT NULL,
            mod_id TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            updated_at INT NOT NULL DEFAULT (unixepoch()),
            PRIMARY KEY (user_id, mod_id)
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS servers (
            id TEXT PRIMARY KEY,
            name TEXT,
            address TEXT,
            favorite INTEGER NOT NULL DEFAULT 0,
            user_id TEXT,
            created_at INT NOT NULL DEFAULT (unixepoch())
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS rooms (
            id TEXT PRIMARY KEY,
            name TEXT,
            created_at INT NOT NULL DEFAULT (unixepoch()),
            last_activity INT NOT NULL DEFAULT (unixepoch())
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS room_players (
            room_id TEXT NOT NULL,
            player_id TEXT NOT NULL,
            name TEXT,
            last_seen INT,
            PRIMARY KEY (room_id, player_id)
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS room_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room_id TEXT NOT NULL,
            type TEXT NOT NULL,
            payload TEXT,
            created_at INT NOT NULL DEFAULT (unixepoch())
        );
SQL);

    $pdo->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS room_blocks (
            room_id TEXT NOT NULL,
            x INT NOT NULL,
            y INT NOT NULL,
            z INT NOT NULL,
            block_name TEXT NOT NULL,
            PRIMARY KEY (room_id, x, y, z)
        );
SQL);

    // Indexes that speed up hot paths.
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_room_events_room ON room_events (room_id, id);');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_servers_user ON servers (user_id);');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_mods_owner ON mods (owner_id);');

    return $pdo;
}
