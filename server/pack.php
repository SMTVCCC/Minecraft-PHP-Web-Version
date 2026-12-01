<?php
declare(strict_types=1);

function build_server_pack(bool $fresh = false): ?string
{
    if (!class_exists('ZipArchive')) {
        return null;
    }
    $file = CACHE_DIR . '/minecraft-web-server-' . APP_VERSION . '.zip';
    if (!$fresh && is_file($file) && (time() - filemtime($file) < 3600)) {
        return $file;
    }
    @unlink($file);
    $zip = new ZipArchive();
    if ($zip->open($file, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        return null;
    }
    $root = ROOT_DIR;
    $exclude = ['storage', 'dist', '.git', 'node_modules', '.uploads'];
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );
    foreach ($items as $item) {
        $rel = str_replace('\\', '/', substr($item->getPathname(), strlen($root) + 1));
        $top = explode('/', $rel)[0];
        if (in_array($top, $exclude, true)) {
            continue;
        }
        if (str_ends_with($rel, '.log') || str_contains($rel, '.sqlite')) {
            continue;
        }
        if ($item->isDir()) {
            $zip->addEmptyDir($rel);
        } else {
            $zip->addFile($item->getPathname(), $rel);
        }
    }
    $zip->close();
    return $file;
}
