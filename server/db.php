<?php
declare(strict_types=1);

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . STORAGE_DIR . '/mcweb.sqlite');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA busy_timeout = 5000');
    db_migrate($pdo);
    return $pdo;
}

function db_migrate(PDO $pdo): void
{
    $pdo->exec('CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS tokens (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS servers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        description TEXT DEFAULT \'\',
        official INTEGER DEFAULT 0,
        owner_id INTEGER,
        visits INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS favorites (
        user_id INTEGER NOT NULL,
        server_id INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, server_id)
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS mods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        version TEXT DEFAULT \'1.0.0\',
        type TEXT DEFAULT \'mod\',
        api_version TEXT DEFAULT \'1\',
        description TEXT DEFAULT \'\',
        author TEXT DEFAULT \'\',
        manifest TEXT DEFAULT \'{}\',
        enabled INTEGER DEFAULT 1,
        builtin INTEGER DEFAULT 0,
        owner_id INTEGER,
        file_dir TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        mode TEXT DEFAULT \'survival\',
        seed INTEGER NOT NULL,
        password_hash TEXT DEFAULT \'\',
        mods TEXT DEFAULT \'[]\',
        max_players INTEGER DEFAULT 12,
        owner_id INTEGER,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS room_players (
        room_code TEXT NOT NULL,
        player_id TEXT NOT NULL,
        name TEXT NOT NULL,
        x REAL DEFAULT 0,
        y REAL DEFAULT 80,
        z REAL DEFAULT 0,
        yaw REAL DEFAULT 0,
        pitch REAL DEFAULT 0,
        health REAL DEFAULT 20,
        mode TEXT DEFAULT \'survival\',
        last_seen INTEGER NOT NULL,
        PRIMARY KEY (room_code, player_id)
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS room_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT NOT NULL,
        player_id TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_room_events ON room_events(room_code, id)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS room_blocks (
        room_code TEXT NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        z INTEGER NOT NULL,
        block TEXT NOT NULL,
        PRIMARY KEY (room_code, x, y, z)
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS signals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT NOT NULL,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )');

    $count = (int)$pdo->query('SELECT COUNT(*) FROM servers')->fetchColumn();
    if ($count === 0) {
        $stmt = $pdo->prepare('INSERT INTO servers (name, address, description, official, owner_id, visits, created_at) VALUES (?,?,?,?,?,?,?)');
        $stmt->execute(['本站官方服务器', 'self', '与当前站点同源的官方房间服务器，开箱即用。', 1, null, 0, time()]);
    }

    db_sync_builtin_mods($pdo);
}

function db_sync_builtin_mods(PDO $pdo): void
{
    $dirs = glob(PACKS_DIR . '/builtin/*', GLOB_ONLYDIR) ?: [];
    foreach ($dirs as $dir) {
        $manifestFile = $dir . '/manifest.json';
        if (!is_file($manifestFile)) {
            continue;
        }
        $raw = (string)@file_get_contents($manifestFile);
        $manifest = json_decode($raw, true);
        if (!is_array($manifest)) {
            continue;
        }
        $slug = (string)($manifest['id'] ?? basename($dir));
        if (!preg_match('/^[a-z0-9_-]{2,40}$/', $slug)) {
            continue;
        }
        $existing = $pdo->prepare('SELECT id FROM mods WHERE slug = ?');
        $existing->execute([$slug]);
        if ($existing->fetchColumn()) {
            continue;
        }
        $enabled = (($manifest['type'] ?? 'mod') === 'mod') ? 1 : 0;
        $stmt = $pdo->prepare('INSERT INTO mods (slug, name, version, type, api_version, description, author, manifest, enabled, builtin, owner_id, file_dir, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,1,NULL,?,?)');
        $stmt->execute([
            $slug,
            (string)($manifest['name'] ?? $slug),
            (string)($manifest['version'] ?? '1.0.0'),
            (string)($manifest['type'] ?? 'mod'),
            (string)($manifest['apiVersion'] ?? '1'),
            (string)($manifest['description'] ?? ''),
            (string)($manifest['author'] ?? ''),
            $raw,
            $enabled,
            $dir,
            time(),
        ]);
    }
}
