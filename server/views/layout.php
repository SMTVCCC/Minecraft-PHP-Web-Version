<?php
/** @var string $base */
/** @var string $assetVersion */
$base = $base ?? '';
$assetVersion = $assetVersion ?? APP_VERSION;
$version = APP_VERSION;
?><!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <meta name="theme-color" content="#0d1117">
    <meta name="description" content="Minecraft Web —— 基于 PHP + WebGL2 的《我的世界》网页版，浏览器直接开玩，支持模组、多人联机与自建服务器。">
    <title>Minecraft Web · 我的世界网页版</title>
    <link rel="icon" href="<?= htmlspecialchars($base) ?>/assets/img/favicon.svg" type="image/svg+xml">
    <link rel="preload" href="<?= htmlspecialchars($base) ?>/assets/fonts/press-start-2p.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="<?= htmlspecialchars($base) ?>/assets/fonts/pixelify-sans.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="<?= htmlspecialchars($base) ?>/assets/css/app.css?v=<?= urlencode($assetVersion) ?>">
</head>
<body>
<div id="app">
    <!-- 3D 游戏画布 -->
    <canvas id="game-canvas" tabindex="0" aria-label="游戏画面"></canvas>

    <!-- 游戏内 HUD -->
    <div id="hud" class="hidden" aria-hidden="true">
        <div class="crosshair" id="crosshair">
            <span></span><span></span>
        </div>

        <div class="hud-top-left">
            <div id="debug-panel" class="debug-panel hidden"></div>
            <div id="fps-pill" class="fps-pill hidden"><span id="fps-value">0</span> FPS</div>
        </div>

        <div class="hud-top-right">
            <div class="hud-mini-btns">
                <button class="hud-mini" id="btn-hud-menu" title="菜单 (Esc)">☰</button>
                <button class="hud-mini" id="btn-hud-players" title="玩家列表 (Tab)">👥</button>
            </div>
            <div id="player-list" class="player-list hidden"></div>
        </div>

        <div class="hud-bottom">
            <div class="status-bars" id="status-bars">
                <div class="status-row">
                    <div class="bar" id="health-bar"></div>
                    <div class="bar right" id="armor-bar"></div>
                </div>
                <div class="status-row">
                    <div class="bar" id="hunger-bar"></div>
                    <div class="bar right" id="air-bar"></div>
                </div>
            </div>
            <div class="hotbar" id="hotbar"></div>
            <div class="hud-hint" id="hud-hint">
                <span id="selected-block-name">草方块</span>
                <span class="hint-sep">·</span>
                <span id="room-badge" class="room-badge hidden"></span>
            </div>
        </div>

        <div class="chat" id="chat-log" aria-live="polite"></div>
        <div class="chat-input-wrap hidden" id="chat-input-wrap">
            <span class="chat-prefix">&gt;</span>
            <input id="chat-input" maxlength="200" autocomplete="off" spellcheck="false" placeholder="输入消息，Enter 发送，/ 开头为指令">
        </div>

        <div class="name-tags" id="name-tags"></div>
        <div class="toast-stack" id="toast-root"></div>
        <div class="screen-fx" id="screen-fx"></div>
    </div>

    <!-- 菜单 / 各类界面 -->
    <div id="screen-root" class="screen-root"></div>
    <div id="modal-root" class="modal-root hidden"></div>

    <!-- 启动加载 -->
    <div id="boot-screen" class="boot-screen">
        <div class="boot-bg">
            <div class="boot-sky"></div>
            <div class="boot-clouds"></div>
            <div class="boot-hills"></div>
        </div>
        <div class="boot-content">
            <div class="boot-logo">
                <div class="logo-cubes" aria-hidden="true">
                    <span class="cube c1"></span><span class="cube c2"></span><span class="cube c3"></span>
                </div>
                <h1 class="logo-title">MINECRAFT<span class="logo-web">WEB</span></h1>
                <p class="logo-sub">我的世界 · 网页版</p>
            </div>
            <div class="boot-bar-wrap">
                <div class="boot-bar"><div class="boot-bar-fill" id="boot-progress"></div></div>
                <p class="boot-status" id="boot-status">正在初始化引擎…</p>
            </div>
            <p class="boot-tip" id="boot-tip">提示：按下 F3 可查看调试信息，双击空格开启飞行。</p>
            <div class="boot-version">v<?= htmlspecialchars($version) ?> · PHP + WebGL2</div>
        </div>
    </div>

    <div id="fatal-error" class="fatal-error hidden">
        <div class="fatal-card">
            <h2>无法启动游戏</h2>
            <p id="fatal-message">当前浏览器不支持 WebGL2，请使用最新版 Chrome / Edge / Firefox。</p>
            <button class="mc-btn" onclick="location.reload()">重新加载</button>
        </div>
    </div>
</div>

<noscript>
    <div class="noscript-warning">本游戏需要启用 JavaScript 才能运行。</div>
</noscript>

<script>
    window.MCWEB_BASE = <?= json_encode($base, JSON_UNESCAPED_SLASHES) ?>;
    window.MCWEB_VERSION = <?= json_encode($version) ?>;
    window.MCWEB_DEBUG = <?= (isset($_GET['debug']) ? 'true' : 'false') ?>;
</script>
<script type="module" src="<?= htmlspecialchars($base) ?>/assets/js/main.js?v=<?= urlencode($assetVersion) ?>"></script>
</body>
</html>
