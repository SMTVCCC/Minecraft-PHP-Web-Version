# 《我的世界》网页版（PHP + Voxel.js）实施计划

## Context（背景）
用户要求基于 PHP 技术栈开发一个浏览器端直接可玩的《我的世界》网页版，包含：
1. 竭尽实现 MC 核心玩法与美术设计（用户已选择**抓取原版素材**方案，接受非商用 EULA 约束）
2. 模组系统（自定义 JSON 格式，支持热加载、美化包、兼容性管理）
3. 多人联机（**房间制 2-8 人**，PHP WebSocket 中转）
4. 服务器管理（自定义服务器收藏 + 第三方服务器连接 + 可下载服务器包）
5. 性能/兼容性/交付标准（可部署代码包 + 文档 + GitHub 仓库）

工作目录 `/workspace` 目前仅有 `README.md`，需要从零搭建完整项目。

## 总体架构

| 层 | 技术 | 说明 |
|---|---|---|
| 3D 引擎 | **pixiv/three-voxel**（Voxel.js fork）+ Three.js | 体素引擎，按 chunk 自动网格化 |
| 前端构建 | **Vite 5** 单 IIFE bundle，内联贴图 base64 | 构建后 `public/assets/bundle.js` 可直接 PHP 托管 |
| 美术 | 构建期从 GitHub 抓取原版 16×16 贴图 + 程序化兜底 | 用户已接受 EULA 非商用约束 |
| 后端 | **PHP 8.1+ / Slim 4 / PDO SQLite / Ratchet 0.5（WS 中转）** | 房间、存档、模组、收藏服务器 |
| 联机 | 房间制，WS 10Hz tick 广播，服务器权威 | 2-8 人/房 |
| 模组 | 自定义 JSON 清单 + 纹理覆盖，浏览器端热加载 | 兼容性与依赖检测 |
| 服务器包 | `tools/pack-server.sh` 打包可自部署 PHP 中继 | 用户可开设自己的服务器 |

## 阶段划分

### Phase 0 — 仓库骨架与工具
- 根文件：`package.json`、`composer.json`、`vite.config.js`、`Makefile`、`.gitignore`、`.github/workflows/ci.yml`
- 目录：`public/`、`src/`、`api/`、`bin/`、`tools/`、`server-pack/`、`data/`（gitignore）、`docs/`
- `tools/fetch-assets.sh`：从 Mojang/bedrock-samples + destruc7i0n/minecraft-textures 拉取 16×16 PNG 到 `assets/textures/`；失败时调用 `tools/fetch-assets.js --fallback` 程序化生成 16×16 方块贴图，保证构建永远不挂
- `tools/vite.config.js` 关键项：`outDir: 'public/assets'`、`assetsInlineLimit: Infinity`、`output.format: 'iife'`、`inlineDynamicImports: true`

### Phase 1 — 引擎核心（`src/engine/*`、`src/world/*`）
- **chunk 16×16×16**，世界 512×256×512（v1 固定边界，文档中说明）
- `VoxelEngine.js` 封装 `createThree()`；`ChunkManager.js` 脏块重建预算 4 块/帧，按相机距离排序
- 面剔除由 Voxel.js 内置 `setBlock` 完成；LOD：RD>6 跳透明 pass，RD>10 不网格化（雾掩盖）
- 日夜循环：太阳角度 + 天光/雾色 lerp（`Lighting.js`）
- 性能目标：RD=9 时 60fps，2021 年 M1 笔记本 ~300 draw call
- 地形：simplex noise（`Terrain.js`），512×256 高度场

### Phase 2 — 玩家与物理（`src/player/*`、`src/physics/*`）
- AABB 0.6×1.8×0.6，眼高 1.62；三轴分离 sweep 碰撞
- 创造/生存双模式，飞行切换（F），冲刺（Shift），跳跃
- 方块交互：左键破坏（按 `block.hard` 计时 + 250ms 冷却），右键放置（AABB 互斥），射线 20Hz
- 生存：饥饿/血量/摔落伤害/食物恢复
- 背包 UI（E）：36 格 + 合成网格 + 9 格快捷栏

### Phase 3 — 模组系统（`src/mods/*`、`docs/mod-spec.md`）
- `mod.json` 完整 schema：`id / name / version / minEngine / textures / blocks[] / items[] / entities[] / recipes[] / hooks[]`
- 浏览器端 `ModLoader.js`：`fetch` → `semver.satisfies(engine, minEngine)` 校验 → 注册表事务（失败回滚）→ 纹理追加到 atlas → 脏块重网格
- 热加载：`watch(manifestUrl)` 30s 轮询 ETag，delta 应用
- 美化包（resource pack）复用同一 loader，只允许 `textures + lighting` 键
- 示例模组 `data/mods/sample-magic/` 入库，CI 使用

### Phase 4 — 多人联机（`src/multiplayer/*`、`api/Service/WsRelay.php`）
- 房间创建：`POST /api/rooms` → `{room, token}`（30 分钟 HMAC-SHA256 JWT）
- WS 连接：`wss://host/ws?room=<id>&token=<jwt>`；首帧 `hello` 校验
- 消息协议（JSON，10Hz 批量 tick）：`hello / welcome / join / leave / tick / block.set / block.break / entity.spawn / entity.remove / chat / mod.request / mod.reject / ping / pong / error`
- Ratchet App 实现：`open / onMessage / close`，每 100ms 通过 React EventLoop `addPeriodicTimer` 批量 flush tick
- 服务器权威：`block.set` 校验距离（≤5）+ 模组归属；`block.break` 校验 elapsed ≥ hard

### Phase 5 — 服务器管理与服务器包（`api/Controller/ServerPackController.php`、`tools/pack-server.sh`）
- 收藏服务器 CRUD（`favorite_servers` 表 + REST）；客户端同时存 localStorage
- 连接第三方中继：客户端指向任意 `wss://` URL，协议兼容即可
- 服务器包：`tools/pack-server.sh` 把 `api + public + composer.json + bin` 打 tar.gz 到 `server-pack/`，入库；`GET /api/server-pack` 流式下载
- `server-pack/README.md` 给出 `composer install → php bin/init-db.php → php -S :8080 -t public` + `php bin/ws-server.php` 三步部署

### Phase 6 — 设置与性能（`src/settings/*`）
- `State.js` 响应式对象：`renderDistance(5-12) / chunkMeshLod / frameCap(0|30|60|120) / fov / brightness / textureQuality / particles / sound / dayNight`
- 各 key 由对应模块 `subscribe` 消费；`Esc` 打开设置面板
- 持久化 localStorage；`hello.mods` 携带设置供服务器调整 tick 预算

### Phase 7 — PHP 后端端点（完整清单见下）
- 路由：Slim 4 前控制器 `api/index.php`
- 服务：`Db.php`（PDO SQLite 单例 + 迁移）、`Auth.php`（bcrypt + HMAC JWT）、`WorldStore.php`、`RoomManager.php`、`ModLoader.php`、`WsRelay.php`
- 控制器：Auth / World / Room / Mod / FavoriteServer / ServerPack

**端点清单**：
| 方法 | 路径 | 用途 |
|---|---|---|
| POST | /api/auth/register | 注册 → token |
| POST | /api/auth/login | 登录 → 30 天 token |
| POST | /api/auth/logout | 注销 |
| GET | /api/me | 当前用户 |
| POST/GET/GET/DELETE | /api/worlds[?/{id}] | 存档 CRUD |
| POST | /api/rooms | 建房 `{name, max, mods, worldId}` |
| POST/POST/GET | /api/rooms/{r}/[join/leave] | 加/离/查房 |
| POST/GET/GET/DELETE | /api/mods[?/{id}] | 模组 CRUD |
| POST/GET/PATCH/DELETE | /api/favorite-servers[?/{id}] | 收藏服务器 |
| GET | /api/server-pack | 下载服务器包 |
| GET | /healthz | 探活 |

**DB schema**（`api/Db/schema.sql`）：
```
users / tokens / worlds / rooms / favorites / mods / server_versions
```

### Phase 8 — 构建与部署
- 开发：`npm run dev`（Vite 5173，代理 `/api` → 8080）+ `php -S 127.0.0.1:8080 -t public` + `composer run-script ws`
- 生产：nginx + php-fpm + ratchet-supervisor（`docs/deployment.md` 完整 nginx 配置）
- CI：`.github/workflows/ci.yml` 三 job（frontend lint+build / backend composer+smoke / pack）

### Phase 9 — 验证清单
1. 构建产物 ≤ 5MB，浏览器打开显示天空与草地
2. 日夜切换、飞行、冲刺、摔落伤害
3. 方块破坏计时 + 冷却、放置 AABB 互斥
4. 背包 36 格 + 形状无关合成（mod 示例）
5. 饥饿/食物恢复
6. 模组热加载：新方块出现、纹理更新、脏块重网格
7. 2 客户端同房间：互相看到 10Hz 位置 + 共享方块编辑
8. 8 客户端：60fps 维持（RD=9）
9. 聊天 128 截断 + 4 msg/s 限频
10. 收藏服务器 → 连接任意 `wss://` 中继
11. 服务器包 → 干净 VM 部署成功
12. 存档上传下载往返一致
13. 认证完整往返 + 过期 token 401

### Phase 10 — GitHub 推送
- 更新 `README.md`（项目说明 + 快速上手 + 许可声明）
- 更新 `docs/deployment.md`、`docs/mod-spec.md`、`docs/protocol.md`
- `git push` 到用户指定仓库

## 文件结构（关键路径）
```
/workspace
├ public/
│  index.html
│  api/index.php           # Slim 前控制器
│  api/.htaccess
│  assets/                # Vite 构建产物（gitignore）
├ src/
│  main.js
│  engine/{VoxelEngine,ChunkMesh,ChunkManager,Atlas,Lighting}.js
│  world/{World,Terrain,WorldIO}.js
│  player/{Player,Inventory,Hotbar}.js
│  physics/Collision.js
│  blocks/{registry.js,registry.json,mods/}
│  items/{registry.js}
│  entities/{Entity,PlayerEntity,Mob,Projectile}.js
│  mods/{ModLoader,ModRegistry,TexturePackLoader,Recipe}.js
│  multiplayer/{Client,Protocol,RemotePlayers}.js
│  ui/{HUD,InventoryUI,Chat,Settings,Menu}.js
│  settings/{State,storage}.js
│  renderer/Renderer.js
├ api/
│  index.php
│  Controller/{Auth,World,Room,Mod,FavoriteServer,ServerPack}Controller.php
│  Model/{User,World,Room,Mod,FavoriteServer}.php
│  Service/{Auth,WorldStore,RoomManager,ModLoader,WsRelay,Db}.php
│  Db/schema.sql
│  bin/{ws-server.php,init-db.php}
├ bin/ (软链/拷贝自 api/bin)
├ tools/{build.sh,fetch-assets.sh,fetch-assets.js,pack-server.sh,vite-plugin-inline.js}
├ server-pack/{index.php,composer.json,README.md}
├ data/                    # gitignore：db.sqlite, worlds/, mods/, uploads/
├ docs/{deployment.md,protocol.md,mod-spec.md}
├ .github/workflows/ci.yml
├ composer.json, package.json, vite.config.js, Makefile, .gitignore, README.md
```

## 关键文件（实现时重点）
- `/workspace/src/engine/ChunkManager.js` — 性能瓶颈核心
- `/workspace/src/mods/ModLoader.js` — 模组与引擎的集成点
- `/workspace/api/Service/WsRelay.php` — 10Hz tick 批量中继核心
- `/workspace/tools/fetch-assets.sh` + `tools/fetch-assets.js` — 资产抓取 + 程序化兜底
- `/workspace/vite.config.js` — IIFE 内联构建配置

## 验证
按 Phase 9 清单逐项手动验证；CI 自动跑 lint/build/smoke。最终交付：可部署代码包 + 部署文档 + 功能说明 + GitHub 仓库。

## 风险与说明
- **原版素材 EULA**：仓库内仅本地使用，不自动发布到公网 CDN；文档明确非商用许可
- **Voxel.js 固定边界 512×256×512**：v1 不做无限 chunk streaming，作为后续迭代
- **Ratchet 0.5 无内置 Timer**：通过 React EventLoop 的 `addPeriodicTimer` 实现批量 flush
- **模组 hooks 回调**：v1 仅支持 `onPlayerDamage / onBlockPlaced` 两个预置钩子名，自定义 JS 回调通过 `importScripts`-free 的 module map 解析
