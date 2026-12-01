# Minecraft Web · 我的世界网页版

基于 PHP + WebGL2 的《我的世界》网页版，浏览器打开即可游玩。包含体素世界生成、生存 / 创造模式、背包合成、生物、昼夜循环、模组与材质光影系统、多人联机、服务器管理与开服包下载。

## 功能

- **核心玩法**：程序化地形、生物群系、洞穴矿石、树木、水体、昼夜循环、生存与创造、生命 / 饥饿 / 氧气、掉落伤害、怪物 AI、方块破坏与放置、粒子与音效。
- **UI**：像素风主菜单、HUD、快捷栏、背包、合成、聊天、暂停 / 死亡界面、设置与文档中心，适配 1366×768 与 1920×1080。
- **模组系统**：支持模组 / 材质包 / 光影包，`manifest.json` + `main.js`，注册方块、物品、配方、指令与事件；支持热重载与依赖 / 冲突检查。
- **多人联机**：HTTP 房间中转（SQLite 持久化方块）与纯 PHP WebSocket 服务，实时同步玩家、方块与聊天，支持房间密码。
- **服务器管理**：官方服务器、自定义地址添加 / 收藏 / 连接、开服指导、一键下载开服包。
- **性能设置**：流畅 / 均衡 / 高清预设，渲染距离、分辨率缩放、帧率上限、FOV、音量、界面开关。
- **兼容性**：Chrome / Edge / Firefox 最近两个大版本，桌面主流分辨率。

## 环境要求

- PHP 8.0+，扩展：`pdo_sqlite`、`sqlite3`、`zip`、`mbstring`
- 支持 WebGL2 的现代桌面浏览器

## 快速开始

```bash
# Linux / macOS
chmod +x start.sh
./start.sh

# Windows
start.bat
```

打开 <http://127.0.0.1:8080>。

手动启动：

```bash
php -S 0.0.0.0:8080 -t public public/router.php
```

可选 WebSocket 联机服务：

```bash
php bin/wsserver.php   # 默认 ws://0.0.0.0:8081
```

## 目录结构

```text
bin/wsserver.php       WebSocket 服务
docs/                  使用、部署、模组、联机、API、FAQ 文档
packs/builtin/         内置幸运方块 / 霓虹材质 / 极光光影
public/                站点根目录（前端入口与静态资源）
server/                后端 API、数据库、开服包与视图
storage/               SQLite、缓存、上传模组（运行时自动创建）
start.sh / start.bat   启动脚本
```

## 内置扩展

- **幸运方块**（mod）：可合成的新方块，挖掘随机掉落资源，指令 `/lucky`。
- **霓虹材质包**（resourcepack）：替换石头、草、木板、水、矿石等贴图。
- **极光光影**（shaderpack）：画面色调、饱和与极光叠加，指令 `/aurora`。

## 文档

- [功能使用说明](docs/usage.md)
- [安装与部署](docs/deploy.md)
- [模组开发指南](docs/modding.md)
- [多人联机与开服](docs/multiplayer.md)
- [API 参考](docs/api.md)
- [常见问题](docs/faq.md)

站内「帮助与文档」页面可直接阅读以上内容。

## 部署要点

将 Web 根目录指向 `public/`，其余请求回落到 `public/index.php`；确保 `storage/` 对 Web 用户可写。Nginx / Apache 示例、子目录部署、systemd 与反向代理配置见部署文档。

## 技术说明

- 后端无框架，PDO + SQLite，REST API 与 SPA 前端控制器。
- 前端原生 ES Modules + WebGL2，自研区块网格、AO、天空着色、实体与粒子渲染。
- 贴图为程序化生成，无第三方运行时依赖。

## 许可

本项目为学习与演示用途，与 Mojang / Microsoft 无关，不使用其官方素材。你可以自由修改并部署。
