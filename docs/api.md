# API 参考

所有接口以站点根路径 + `/api` 开头，返回 JSON（下载接口除外）。请求头可携带 `X-Auth-Token` 进行身份认证。

统一响应：

```json
{ "ok": true, ... }
```

错误响应：

```json
{ "ok": false, "error": "code", "message": "说明" }
```

## 基础

### `GET /api/ping`

健康检查。

```json
{ "ok": true, "app": "mcweb", "version": "1.0.0", "protocol": 1, "rooms": 0, "players": 0, "features": ["relay","websocket","p2p","mods","resourcepacks","shaderpacks"] }
```

### `GET /api/config`

站点配置：版本、基础路径、来源、上传上限、文档列表。

### `GET /api/stats`

用户、服务器、模组、房间数量统计。

### `GET /api/docs`

文档列表：`[{ name, title }]`。

### `GET /api/docs/{name}`

返回文档 Markdown：`{ name, title, markdown }`。

## 账号

### `POST /api/auth/register`

```json
{ "username": "steve", "password": "secret123" }
```

返回 `{ token, user: { id, name } }`。用户名 3-20 位字母 / 数字 / 下划线 / 短横线，密码至少 6 位。

### `POST /api/auth/login`

```json
{ "username": "steve", "password": "secret123" }
```

返回 `{ token, user }`。

### `GET /api/auth/me`

需认证，返回当前用户。

### `POST /api/auth/logout`

注销当前 token。

## 服务器

### `GET /api/servers`

返回服务器列表，登录后会包含 `favorite` 与 `own` 字段。

```json
{ "servers": [{ "id": 1, "name": "本站官方服务器", "address": "self", "official": true, "visits": 0, "favorite": false, "own": false }] }
```

### `POST /api/servers`（需登录）

```json
{ "name": "好友服", "address": "https://mc.example.com", "description": "周末开黑" }
```

地址必须为 `http://`、`https://`、`ws://` 或 `wss://`。

### `DELETE /api/servers/{id}`（需登录）

仅能删除自己添加的非官方服务器。

### `POST /api/servers/{id}/favorite`（需登录）

切换收藏状态，返回 `{ favorite: true|false }`。

### `POST /api/servers/{id}/visit`

访问计数 +1。

## 模组

### `GET /api/mods`

```json
{ "mods": [{ "slug": "lucky-block", "name": "幸运方块", "type": "mod", "version": "1.0.0", "enabled": true, "builtin": true, "manifest": {}, "main": "main.js" }] }
```

### `POST /api/mods/upload`（需登录，multipart/form-data）

字段 `file` 为 zip，最大 25MB。zip 内需包含 `manifest.json`。

### `POST /api/mods/{slug}/toggle`（需登录）

```json
{ "enabled": false }
```

内置模组任何人可切换；用户模组仅所有者可切换。

### `DELETE /api/mods/{slug}`（需登录）

删除用户模组目录与记录，内置模组不可删除。

### `GET /api/mods/{slug}/files/{path}`

读取模组文件，用于前端加载 `main.js`、图片等。支持常见文本 / 图片类型。

## 房间

### `GET /api/rooms`

最近 24 小时、最多 50 个公开房间。

```json
{ "rooms": [{ "code": "ABC123", "name": "房间", "mode": "survival", "seed": 12345, "hasPassword": false, "maxPlayers": 12, "players": 1, "mods": [], "createdAt": 1700000000 }] }
```

### `POST /api/rooms`

```json
{ "name": "房间", "mode": "survival", "seed": "12345", "password": "", "mods": ["lucky-block"] }
```

返回 `{ room }`。无需登录即可创建。

### `GET /api/rooms/{code}`

房间详情，含 `version`（事件版本号）。

### `POST /api/rooms/{code}/join`

```json
{ "playerId": "p1234567890", "name": "Steve", "password": "" }
```

返回：

```json
{
  "playerId": "p1234567890",
  "room": { "code": "ABC123", "players": 1, "version": 10 },
  "players": [{ "id": "...", "name": "Steve", "x": 0, "y": 80, "z": 0, "yaw": 0, "pitch": 0, "health": 20, "mode": "survival" }],
  "blocks": [[0, 64, 0, "stone"]],
  "version": 10
}
```

房间满员返回 `room_full`。

### `POST /api/rooms/{code}/sync`

```json
{
  "playerId": "p1234567890",
  "since": 10,
  "state": { "x": 0, "y": 80, "z": 0, "yaw": 0, "pitch": 0, "health": 20, "mode": "survival" }
}
```

返回 `{ version, players, events, serverTime }`。`events` 会排除自己的事件。

### `POST /api/rooms/{code}/edit`

```json
{ "playerId": "p1234567890", "x": 0, "y": 64, "z": 0, "block": "stone" }
```

写入 `room_blocks` 并生成 `block` 事件。

### `POST /api/rooms/{code}/chat`

```json
{ "playerId": "p1234567890", "text": "大家好" }
```

生成 `chat` 事件，最长 200 字。

### `POST /api/rooms/{code}/leave`

```json
{ "playerId": "p1234567890", "name": "Steve" }
```

### `POST /api/rooms/{code}/signal`

WebRTC 信令预留接口：

```json
{ "from": "p1", "to": "p2", "type": "offer", "payload": {} }
```

### `GET /api/rooms/{code}/signal?to=p2&since=0`

拉取发给指定玩家的信令。

## 开服包

### `GET /api/serverpack`

下载完整项目 zip。`?fresh=1` 强制重新生成。缓存位于 `storage/cache/`。

## 事件类型

`sync` 返回的事件：

| type | data |
| --- | --- |
| `block` | `{ x, y, z, block }` |
| `chat` | `{ name, text }` |
| `join` | `{ name }` |
| `leave` | `{ name }` |

## 限制

- 房间最多 12 人；
- 方块编辑坐标限制：`|x|,|z| <= 30000000`，`-64 <= y <= 512`；
- 单次 sync 最多返回 200 条事件；
- 离线超过 15 秒不计入在线人数。
