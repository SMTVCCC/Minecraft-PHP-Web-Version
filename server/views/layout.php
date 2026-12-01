<?php
$base = app_base_path();
$version = APP_VERSION;
?><!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Minecraft Web - 浏览器即开即玩的我的世界网页版，支持模组、联机与自建服务器。">
<title>Minecraft Web · 我的世界网页版</title>
<link rel="icon" href="<?= htmlspecialchars($base, ENT_QUOTES) ?>/assets/img/favicon.svg">
<link rel="stylesheet" href="<?= htmlspecialchars($base, ENT_QUOTES) ?>/assets/css/app.css?v=<?= htmlspecialchars($version, ENT_QUOTES) ?>">
</head>
<body>
<div id="app">
  <canvas id="game-canvas" aria-label="游戏画面"></canvas>

  <div id="boot-screen" class="boot-screen">
    <div class="boot-stars"></div>
    <div class="boot-inner">
      <div class="boot-logo">MINECRAFT<span>WEB</span></div>
      <div class="boot-sub">正在生成世界…</div>
      <div class="boot-bar"><div id="boot-progress" class="boot-progress" style="width:0%"></div></div>
      <div id="boot-status" class="boot-status">初始化</div>
    </div>
  </div>

  <div id="screen-root" class="screen-root"></div>

  <div id="hud" class="hud hidden" aria-live="polite">
    <div class="crosshair" id="crosshair"><span></span><span></span></div>
    <div class="break-progress" id="break-progress"><div class="break-progress-fill" id="break-progress-fill"></div></div>
    <div class="hud-top">
      <div class="hud-room" id="room-badge"></div>
      <div class="hud-fps hidden" id="fps-badge"></div>
    </div>
    <div class="hud-hint" id="selected-block-name"></div>
    <div class="hud-bottom">
      <div class="bars">
        <div class="bar left" id="health-bar"></div>
        <div class="bar right" id="hunger-bar"></div>
        <div class="bar air" id="air-bar"></div>
      </div>
      <div class="hotbar" id="hotbar"></div>
    </div>
    <div class="chat-log" id="chat-log"></div>
    <div class="chat-input-wrap hidden" id="chat-input-wrap">
      <span class="chat-prefix">&gt;</span>
      <input id="chat-input" maxlength="200" autocomplete="off" spellcheck="false" placeholder="输入消息或指令，Enter 发送，Esc 取消">
    </div>
    <div class="player-list hidden" id="player-list"></div>
    <div class="debug-panel hidden" id="debug-panel"></div>
    <div class="screen-fx" id="screen-fx"></div>
  </div>

  <div id="modal-root" class="modal-root hidden"></div>
  <div id="global-toasts" class="toast-stack"></div>
  <div id="fatal-error" class="fatal-error hidden">
    <div class="fatal-card">
      <h2>无法启动游戏</h2>
      <p id="fatal-message">发生未知错误。</p>
      <button class="btn primary" onclick="location.reload()">重新加载</button>
    </div>
  </div>
</div>
<script>window.MCWEB_BASE = <?= json_encode($base) ?>; window.MCWEB_VERSION = <?= json_encode($version) ?>;</script>
<script type="module" src="<?= htmlspecialchars($base, ENT_QUOTES) ?>/assets/js/main.js?v=<?= htmlspecialchars($version, ENT_QUOTES) ?>"></script>
</body>
</html>
