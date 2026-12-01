<?php
/**
 * 生成完整的“开服包” zip：包含 PHP 服务端、前端静态资源、WebSocket 服务、文档与启动脚本。
 */
declare(strict_types=1);

function build_server_pack(): string
{
    $cacheDir = STORAGE_DIR . '/cache';
    if (!is_dir($cacheDir)) {
        @mkdir($cacheDir, 0775, true);
    }
    $zipPath = $cacheDir . '/minecraft-web-server-' . APP_VERSION . '.zip';
    $fresh = isset($_GET['fresh']) && $_GET['fresh'] === '1';
    if (!$fresh && is_file($zipPath) && filesize($zipPath) > 1024 && filemtime($zipPath) >= _pack_newest_mtime()) {
        return $zipPath;
    }
    @unlink($zipPath);
    $zip = new ZipArchive();
    if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        json_error('无法创建开服包，请检查 storage 目录写权限', 500, 'pack_error');
    }
    $rootName = 'minecraft-web';
    $skipDirs = ['.git', 'dist', 'storage/cache', 'storage/tmp'];
    $iterator = new RecursiveIteratorIterator(
        new RecursiveCallbackFilterIterator(
            new RecursiveDirectoryIterator(ROOT_DIR, FilesystemIterator::SKIP_DOTS),
            static function (SplFileInfo $file) use ($skipDirs): bool {
                $rel = str_replace('\\', '/', substr($file->getPathname(), strlen(ROOT_DIR) + 1));
                if ($file->isDir()) {
                    foreach ($skipDirs as $skip) {
                        if ($rel === $skip || str_starts_with($rel, $skip . '/')) {
                            return false;
                        }
                    }
                    return $rel !== '.git';
                }
                return !str_ends_with($file->getFilename(), '.sqlite') && !str_ends_with($file->getFilename(), '.sqlite-wal') && !str_ends_with($file->getFilename(), '.sqlite-shm');
            }
        ),
        RecursiveIteratorIterator::SELF_FIRST
    );
    $added = 0;
    foreach ($iterator as $file) {
        /** @var SplFileInfo $file */
        $rel = str_replace('\\', '/', substr($file->getPathname(), strlen(ROOT_DIR) + 1));
        if ($rel === '' || str_starts_with($rel, '.git')) {
            continue;
        }
        $zipName = $rootName . '/' . $rel;
        if ($file->isDir()) {
            $zip->addEmptyDir($zipName);
        } else {
            if ($file->getSize() > 30 * 1024 * 1024) {
                continue;
            }
            $zip->addFile($file->getPathname(), $zipName);
            $added++;
        }
    }
    // 运行时目录占位
    foreach (['storage', 'storage/mods', 'storage/cache', 'storage/tmp'] as $dir) {
        $zip->addEmptyDir($rootName . '/' . $dir);
    }
    $zip->addFromString($rootName . '/storage/.gitkeep', '');
    $zip->addFromString($rootName . '/storage/mods/.gitkeep', '');
    $zip->addFromString($rootName . '/storage/cache/.gitkeep', '');
    $zip->addFromString($rootName . '/storage/tmp/.gitkeep', '');
    $zip->close();
    if ($added === 0) {
        json_error('开服包构建失败：未找到项目文件', 500, 'pack_error');
    }
    return $zipPath;
}

function _pack_newest_mtime(): int
{
    static $mtime = null;
    if ($mtime !== null) {
        return $mtime;
    }
    $mtime = 0;
    $paths = [
        ROOT_DIR . '/public',
        ROOT_DIR . '/server',
        ROOT_DIR . '/packs',
        ROOT_DIR . '/bin',
        ROOT_DIR . '/docs',
    ];
    foreach ($paths as $path) {
        if (!is_dir($path)) {
            continue;
        }
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($path, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if ($file->isFile()) {
                $mtime = max($mtime, $file->getMTime());
            }
        }
    }
    return $mtime;
}
