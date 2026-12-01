# API 参考

所有接口以 `/api` 开头，返回 JSON。失败时 HTTP 状态码非 2xx，并返回：

```json
{ "ok": false, "error": "code", "message": "可读错误信息" }
```

认证使用请求头：

```http
X-Auth-Token: <token>
```

也支持 `mcweb_token` Cookie。除注册 / 登录 / 公开信息外，写操作通常需要认证。

## 基础

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/ping` | 服务信息、版本、房间与在线人数 |
| GET | `/api/config` | 站点配置（origin、上传限制等） |
| GET | `/api/stats` | 用户、服务器、模组、房间统计 |
| GET | `/api/docs` | 文档列表 |
| GET | `/api/docs/{name}` | 获取 Markdown 文档 |

`/api/ping` 响应示例：

```json
{
  "ok": true,
  "app": "mcweb",
  "version": "1.0.0",
  "protocol": 1,
  "rooms": 3,
  "players": 5,
  "features": ["relay", "websocket", "p2p", "mods", "resourcepacks", "shaderpacks"]
}
```

第三方客户端可用 `app === "mcweb"` 判断服务器身份。

## 认证

| 方法 | 路径 | 请求体 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{ username, password }` | 注册并返回 token |
| POST | `/api/auth/login` | `{ username, password }` | 登录并返回 token |
| POST | `/api/auth/logout` | — | 注销当前 token |
| GET | `/api/auth/me` | — | 当前用户信息 |

## 服务器

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/servers` | 服务器列表（含收藏状态） |
| POST | `/api/servers` | 添加服务器 `{ name, address, description }` |
| DELETE | `/api/servers/{id}` | 删除自己添加的服务器 |
| POST | `/api/servers/{id}/favorite` | 切换收藏 |
| POST | `/api/servers/{id}/visit` | 记录访问次数 |

官方服务器地址为 `self`，代表当前站点。

## 模组

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/mods` | 模组列表（含 manifest） |
| POST | `/api/mods/upload` | 上传 zip（multipart 字段 `file`，需登录） |
| POST | `/api/mods/{slug}/toggle` | 启用 / 禁用 `{ enabled }` |
| DELETE | `/api/mods/{slug}` | 删除上传的模组（内置不可删） |
| GET | `/api/mods/{slug}/files/{path}` | 读取模组文件 |

上传限制：zip ≤ 25MB，解压 ≤ 40MB / 300 文件；允许 `json/js/mjs/css/png/jpg/jpeg/webp/txt/md/glsl/frag/vert`。

## 房间与联机

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/rooms` | 公开房间列表 |
| POST | `/api/rooms` | 创建房间 `{ name, mode, password, seed, mods }` |
| GET | `/api/rooms/{code}` | 房间详情 |
| POST | `/api/rooms/{code}/join` | 加入 `{ name, password, playerId }` |
| POST | `/api/rooms/{code}/sync` | 同步 `{ playerId, since, state }` |
| POST | `/api/rooms/{code}/edit` | 修改方块 `{ playerId, x, y, z, block }` |
| POST | `/api/rooms/{code}/chat` | 聊天 `{ playerId, text }` |
| POST | `/api/rooms/{code}/leave` | 离开 `{ playerId }` |
| POST | `/api/rooms/{code}/signal` | 发送 WebRTC 信令 `{ from, to, type, payload }` |
| GET | `/api/rooms/{code}/signal?to=&since=` | 拉取信令 |

`join` 响应包含 `playerId`、`room`、`blocks`（`[x,y,z,block]` 数组）与 `version`。

`sync` 响应：

```json
{
  "ok": true,
  "version": 42,
  "players": [{ "id": "...", "name": "Steve", "x": 0, "y": 64, "z": 0, "yaw": 0, "pitch": 0, "health": 20, "mode": "survival" }],
  "events": [
    { "id": 42, "playerId": "...", "type": "block", "data": { "x": 1, "y": 64, "z": 1, "block": "stone" }, "at": 1700000000 }
  ],
  "serverTime": 1700000000
}
```

事件类型：`block`、`chat`、`join`、`leave`。客户端应使用 `since` 做增量拉取。

错误码：

- `room_not_found`：房间不存在或已过期。
- `wrong_password`：房间密码错误。
- `room_full`：房间人数已满。
- `rate_limited`：操作过于频繁。
- `unauthorized`：需要登录。

## 开服包

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/serverpack` | 下载完整服务器包（zip） |
| GET | `/api/serverpack?fresh=1` | 忽略缓存重新打包 |

## CORS

`/api/*` 默认返回：

```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, X-Auth-Token
```

因此第三方站点或自建服务器页面可以直接调用其他 Minecraft Web 服务器的 API。
