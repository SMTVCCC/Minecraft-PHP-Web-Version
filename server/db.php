<?php
/**
 * 数据库层：SQLite 初始化、建表、内置数据同步。
 */
declare(strict_types=1);

const DB_SCHEMA_VERSION = 1;

/**
 * 每次读取后立即关闭游标。
 * SQLite 在同一连接上仍持有未结束的 SELECT 游标时，后续写入可能返回
 * SQLITE_BUSY_SNAPSHOT（表现为 database is locked），高并发下会导致
 * 登录、收藏、上传等写请求随机失败。统一在语句层关闭游标可根治。
 */
class McwebStatement extends PDOStatement
{
    public function fetch(int $mode = PDO::FETCH_DEFAULT, int $cursorOrientation = PDO::FETCH_ORI_NEXT, int $cursorOffset = 0): mixed
    {
        $row = parent::fetch($mode, $cursorOrientation, $cursorOffset);
        parent::closeCursor();
        return $row;
    }

    public function fetchColumn(int $column = 0): mixed
    {
        $value = parent::fetchColumn($column);
        parent::closeCursor();
        return $value;
    }

    public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array
    {
        $rows = parent::fetchAll($mode, ...$args);
        parent::closeCursor();
        return $rows;
    }
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT => 8,
        PDO::ATTR_STATEMENT_CLASS => [McwebStatement::class],
    ]);
    $pdo->exec('PRAGMA busy_timeout = 8000');
    $pdo->exec('PRAGMA synchronous = NORMAL');
    $pdo->exec('PRAGMA foreign_keys = ON');

    // WAL 是持久属性，已有连接不应反复切换日志模式（避免并发请求互相抢写锁）。
    $mode = strtolower((string)$pdo->query('PRAGMA journal_mode')->fetchColumn());
    if ($mode !== 'wal') {
        try {
            $pdo->exec('PRAGMA journal_mode = WAL');
        } catch (Throwable $e) {
            // 另一个进程正在初始化时可能短暂占用，后续请求会再次尝试。
        }
    }

    // 建表与内置数据只在版本落后时执行一次，避免每个 HTTP 请求都做写操作。
    if ((int)$pdo->query('PRAGMA user_version')->fetchColumn() < DB_SCHEMA_VERSION) {
        $lock = @fopen(STORAGE_DIR . '/.init.lock', 'c');
        $locked = $lock ? @flock($lock, LOCK_EX) : false;
        try {
            if ((int)$pdo->query('PRAGMA user_version')->fetchColumn() < DB_SCHEMA_VERSION) {
                db_migrate($pdo);
                db_sync_builtin_mods($pdo);
                $pdo->exec('PRAGMA user_version = ' . DB_SCHEMA_VERSION);
            }
        } finally {
            if ($locked && $lock) {
                flock($lock, LOCK_UN);
            }
            if ($lock) {
                fclose($lock);
            }
        }
    }
    return $pdo;
}

function db_migrate(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS servers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '自定义',
    is_official INTEGER NOT NULL DEFAULT 0,
    plays INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites (
    user_id INTEGER NOT NULL,
    server_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, server_id)
);
CREATE TABLE IF NOT EXISTS mods (
    slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    type TEXT NOT NULL,
    api_version TEXT NOT NULL DEFAULT '1',
    description TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    manifest TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    builtin INTEGER NOT NULL DEFAULT 0,
    owner_id INTEGER,
    file_dir TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    seed INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT 'survival',
    password_hash TEXT NOT NULL DEFAULT '',
    max_players INTEGER NOT NULL DEFAULT 8,
    mods TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS room_players (
    room_code TEXT NOT NULL,
    player_id TEXT NOT NULL,
    name TEXT NOT NULL,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 64,
    z REAL NOT NULL DEFAULT 0,
    yaw REAL NOT NULL DEFAULT 0,
    pitch REAL NOT NULL DEFAULT 0,
    health REAL NOT NULL DEFAULT 20,
    mode TEXT NOT NULL DEFAULT 'survival',
    last_seen INTEGER NOT NULL,
    PRIMARY KEY (room_code, player_id)
);
CREATE TABLE IF NOT EXISTS room_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    player_id TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_events ON room_events(room_code, id);
CREATE TABLE IF NOT EXISTS room_blocks (
    room_code TEXT NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    z INTEGER NOT NULL,
    block TEXT NOT NULL,
    PRIMARY KEY (room_code, x, y, z)
);
CREATE INDEX IF NOT EXISTS idx_room_players ON room_players(room_code, last_seen);
CREATE TABLE IF NOT EXISTS signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    from_peer TEXT NOT NULL,
    to_peer TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_signals ON signals(room_code, to_peer, id);
SQL);

    // 官方服务器占位记录（address=self 表示当前站点）
    $stmt = $pdo->query('SELECT COUNT(*) FROM servers WHERE is_official = 1');
    if ((int)$stmt->fetchColumn() === 0) {
        $ins = $pdo->prepare('INSERT INTO servers (owner_id, name, address, description, region, is_official, plays, created_at) VALUES (NULL, ?, ?, ?, ?, 1, 0, ?)');
        $ins->execute([
            '官方推荐服务器',
            'self',
            '当前站点内置服务器，支持 HTTP 房间中转与 WebSocket 低延迟加速。',
            '官方',
            time(),
        ]);
    }
}

/**
 * 扫描 packs/builtin 下的内置模组并同步到数据库（保留启用状态）。
 */
function db_sync_builtin_mods(PDO $pdo): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    $base = PACKS_DIR . '/builtin';
    if (!is_dir($base)) {
        return;
    }
    $now = time();
    foreach (scandir($base) as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $dir = $base . '/' . $entry;
        $manifestPath = $dir . '/manifest.json';
        if (!is_file($manifestPath)) {
            continue;
        }
        $raw = file_get_contents($manifestPath);
        $manifest = json_decode((string)$raw, true);
        if (!is_array($manifest)) {
            continue;
        }
        $slug = (string)($manifest['id'] ?? $entry);
        if (!preg_match('/^[a-z0-9][a-z0-9_-]{1,39}$/', $slug)) {
            continue;
        }
        $stmt = $pdo->prepare('SELECT slug FROM mods WHERE slug = ?');
        $stmt->execute([$slug]);
        $exists = $stmt->fetchColumn();
        if ($exists) {
            $upd = $pdo->prepare('UPDATE mods SET name=?, version=?, type=?, api_version=?, description=?, author=?, manifest=?, builtin=1, file_dir=? WHERE slug=?');
            $upd->execute([
                (string)($manifest['name'] ?? $slug),
                (string)($manifest['version'] ?? '1.0.0'),
                (string)($manifest['type'] ?? 'mod'),
                (string)($manifest['apiVersion'] ?? '1'),
                (string)($manifest['description'] ?? ''),
                (string)($manifest['author'] ?? ''),
                (string)$raw,
                $dir,
                $slug,
            ]);
        } else {
            // 玩法模组默认启用；材质包与光影包默认关闭，由玩家按需开启
            $enabled = (($manifest['type'] ?? 'mod') === 'mod') ? 1 : 0;
            $ins = $pdo->prepare('INSERT INTO mods (slug, name, version, type, api_version, description, author, manifest, enabled, builtin, owner_id, file_dir, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,NULL,?,?)');
            $ins->execute([
                $slug,
                (string)($manifest['name'] ?? $slug),
                (string)($manifest['version'] ?? '1.0.0'),
                (string)($manifest['type'] ?? 'mod'),
                (string)($manifest['apiVersion'] ?? '1'),
                (string)($manifest['description'] ?? ''),
                (string)($manifest['author'] ?? ''),
                (string)$raw,
                $enabled,
                $dir,
                $now,
            ]);
        }
    }
}
