# Minecraft Web · 我的世界网页版

基于 **PHP + WebGL2** 的《我的世界》风格网页游戏。浏览器打开即玩，支持单人世界、模组与资源包、多人联机、自建服务器。

## 特性

- **体素世界**：无限区块、值噪声地形、平原/森林/沙漠/雪原/海洋生物群系、洞穴、矿石、树木、花草、昼夜循环、云与星空。
- **玩法**：生存 / 创造模式，破坏与放置方块，挖掘进度，AABB 物理与碰撞，游泳、飞行、疾跑、潜行，生命/饥饿/氧气，摔落与溺水伤害，僵尸/猪/羊，背包、快捷栏、合成与工作台。
- **渲染**：自研 WebGL2 引擎，三批次区块网格（实体/镂空/透明）、环境光遮蔽、天空与日月星、粒子、选中框、后处理，全部贴图与音效程序化生成，无外部资源依赖。
- **模组系统**：玩法模组 / 材质包 / 光影包，`manifest.json` + `main.js`，支持方块、物品、配方、事件、指令、贴图覆盖、动态光影，热加载与依赖/冲突管理。
- **多人联机**：HTTP 短轮询中转（默认）+ 纯 PHP WebSocket 低延迟服务，房间、密码、玩家位置、方块与聊天实时同步，内置公开房间列表。
- **服务器管理**：添加 / 收藏 / 连接自定义服务器，一键下载完整开服包，含部署文档与启动脚本。
- **性能设置**：画质预设、渲染距离、帧率上限、分辨率缩放、FOV、平滑光照、云、后处理、粒子等。
- **兼容性**：Chrome / Edge / Firefox 最新两个大版本，适配主流桌面分辨率。

## 快速开始

```bash
# 需要 PHP 8.0+，并启用 pdo_sqlite / zip / mbstring
chmod +x start.sh
./start.sh
# 打开 http://localhost:8000
```

Windows 双击 `start.bat`。

手动启动：

```bash
mkdir -p storage/mods storage/cache storage/tmp
PHP_CLI_SERVER_WORKERS=8 php -S 0.0.0.0:8000 -t public public/router.php
# 可选：低延迟联机
php bin/wsserver.php 0.0.0.0 8081
```

## 文档

- [功能使用说明](docs/usage.md)
- [安装与部署](docs/deploy.md)
- [模组开发指南](docs/modding.md)
- [多人联机与开服](docs/multiplayer.md)
- [API 参考](docs/api.md)
- [常见问题](docs/faq.md)

部署后也可在游戏内「帮助与指南」离线查看。

## 目录结构

```text
public/           Web 根目录（index.php、assets、router.php、.htaccess）
server/           PHP 后端（API、SQLite、模组、开服包、页面模板）
packs/builtin/    内置模组：lucky-block、neon-resourcepack、aurora-shader
bin/wsserver.php  纯 PHP WebSocket 服务
docs/             中文文档
storage/          运行期数据（SQLite、上传模组、缓存）
start.sh/.bat     一键启动脚本
```

## 技术说明

- 后端无框架，PHP 8 + PDO SQLite；REST API + SPA 前端控制器。
- 前端原生 ES Modules + WebGL2，无第三方运行时依赖；像素字体本地内置。
- 联机默认 HTTP 轮询，兼容性最好；自建 WebSocket 服务与 HTTP 共用数据库，可混合同房。
- 模组从 `/api/mods/{slug}/files/` 动态加载，上传与内置模组使用同一套加载器。

## 许可

仅供学习与技术演示。Minecraft 是 Mojang Studios 的商标，本项目为非官方粉丝作品，与 Mojang 无关联。
