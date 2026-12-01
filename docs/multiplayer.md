# 多人联机与开服

Minecraft Web 提供两种联机方式，二者共用同一套房间与方块数据：

1. **HTTP 短轮询中转（默认）**：无需额外端口，部署最简单，适合大多数场景。
2. **WebSocket 直连（可选）**：由 `bin/wsserver.php` 提供低延迟实时同步。

> 项目同时保留了 WebRTC P2P 的信令接口（`/api/rooms/{code}/signal`），当前版本默认使用中转联机，P2P 作为后续扩展点。

## 1. 加入房间

1. 主菜单 →「多人联机」。
2. 浏览公开房间并点击卡片，或切换到「输入房间号」标签输入 6 位房间号。
3. 填写昵称；有密码的房间需输入密码。
4. 点击「加入游戏」。

进入房间后：

- 房间内其他玩家会实时显示与移动。
- 方块修改、聊天对所有玩家同步。
- 暂停菜单可「复制房间号 / 邀请好友」。

## 2. 创建房间

1. 「多人联机」→ 右上角「创建房间」。
2. 填写房间名称、模式（生存 / 创造）、可选密码与种子。
3. 勾选需要启用的玩法模组（房间内玩家需要安装相同模组）。
4. 创建成功后会自动进入房间，把房间号发给好友即可。

房间在无人后保留约 24 小时。玩家 15 秒无心跳会被视为离线。

## 3. 自建服务器

### 3.1 下载开服包

主菜单 →「服务器管理」或「帮助与指南」→「下载开服包」，会得到包含完整项目、启动脚本与文档的 zip。

### 3.2 部署

```bash
unzip minecraft-web-server-1.0.0.zip -d minecraft-web
cd minecraft-web
chmod +x start.sh
./start.sh 8000
```

此时：

- HTTP 游戏服务：`http://服务器IP:8000`
- WebSocket 服务：`ws://服务器IP:8081`（`start.sh` 默认同时启动）

也可只启动 HTTP，然后手动启动 WebSocket：

```bash
WITH_WS=0 ./start.sh 8000
php bin/wsserver.php 0.0.0.0 8081
```

### 3.3 使用自建服务器

1. 玩家打开**自己的**游戏站点（或任意已部署的 Minecraft Web 站点）。
2. 进入「服务器管理」→「+ 添加服务器」。
3. 填写：
   - 名称：例如「我的服」
   - 地址：`http://服务器IP:8000` 或 `ws://服务器IP:8081`
   - 描述（可选）
4. 保存后点击「连接」，通过探测后会进入该服务器的房间列表。
5. 可收藏常用服务器。

### 3.4 端口说明

| 端口 | 服务 | 说明 |
| --- | --- | --- |
| 8000 | HTTP | 页面 + REST API + 轮询联机 |
| 8081 | WebSocket | 可选，低延迟实时联机 |

请确保防火墙放行对应端口。HTTPS 站点连接 WebSocket 时必须使用 `wss://`，参见「安装部署」中的反向代理配置。

## 4. 联机协议概要

### 4.1 HTTP 中转

- `POST /api/rooms/{code}/join`：加入并获取玩家 ID、房间快照。
- `POST /api/rooms/{code}/sync`：提交自己的位置，拉取玩家列表与增量事件。
- `POST /api/rooms/{code}/edit`：修改方块。
- `POST /api/rooms/{code}/chat`：发送聊天。
- `POST /api/rooms/{code}/leave`：离开房间。

客户端默认每 160ms 轮询一次，网络不稳定时自动重试。

### 4.2 WebSocket

连接 `ws://host:8081` 后发送 JSON 文本帧：

```json
{ "type": "join", "room": "AB3K9P", "name": "Steve", "password": "" }
```

服务端返回：

```json
{
  "type": "welcome",
  "playerId": "xxxx",
  "room": { "code": "AB3K9P", "name": "房间", "seed": 123, "mode": "survival", "mods": [] },
  "blocks": [[x, y, z, "stone"]],
  "players": [],
  "version": 1
}
```

之后客户端发送：

```json
{ "type": "state", "x": 0, "y": 64, "z": 0, "yaw": 0, "pitch": 0, "health": 20 }
{ "type": "edit", "x": 1, "y": 64, "z": 1, "block": "stone" }
{ "type": "chat", "text": "你好" }
```

服务端广播 `players` / `block` / `chat` / `join` / `leave`。WS 与 HTTP 玩家可以混合同房：WS 服务会把事件写入数据库，也会把 HTTP 玩家产生的事件转发给 WS 客户端。

## 5. 房间容量与限制

- 单房间默认最多 12 人。
- 方块修改频率限制约 80 次 / 2 秒 / 玩家。
- 聊天单条最多 200 字符。
- 房间数据写入 SQLite，建议定期备份 `storage/mcweb.sqlite`。

## 6. 常见问题

- **加入房间提示房间不存在**：房间已过期（约 24 小时）或房间号输入错误。
- **其他玩家不动**：检查网络、服务器时间与 `/api/rooms` 是否正常；轮询模式下延迟约 150–300ms 属正常。
- **WebSocket 连接失败**：确认 8081 端口已放行；HTTPS 页面需使用 `wss://`。
- **玩家看到的方块不同步**：确认房间内玩家使用相同模组；模组方块名在缺失模组的客户端会显示为占位。
