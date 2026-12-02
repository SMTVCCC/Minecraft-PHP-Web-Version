# VoxelCraft WS Protocol (v1)

All frames are JSON. Clients and server share the same codec.

## Connection

```
POST /api/rooms  { name, max, worldId?, mods[] }
  → 201 { room, token, expiresIn: 1800 }

ws(s)://host:8081/ws?room=<room>&token=<jwt>
  → first frame MUST be `hello`
```

## C→S messages

| type | payload | notes |
|---|---|---|
| `hello` | `{ room, token, clientVersion, uuid, name, mods[] }` | sent on connect |
| `tick` | `{ id, pos[], yaw, pitch, onGround, mode, seq }` | 10 Hz |
| `block.set` | `{ id, x, y, z, blockId }` | server-authoritative |
| `block.break` | `{ id, x, y, z }` | |
| `entity.spawn` | `{ type, x, y, z, data }` | server only |
| `chat` | `{ id, name, msg }` | 128-char cap, 4 msg/s |
| `mod.request` | `{ url, sha256 }` | server proxies fetch |
| `ping` | `{ t }` | 5 s interval |

## S→C messages

| type | payload | notes |
|---|---|---|
| `welcome` | `{ you, room, players[], world, mods[] }` | after valid `hello` |
| `join` | `{ id, name }` | broadcast on each join |
| `leave` | `{ id, reason }` | broadcast on each leave |
| `tick.batch` | `{ players[{ id, pos[], yaw, pitch }] }` | every 100 ms |
| `block.set` | same as C→S | relayed to others |
| `block.break` | same as C→S | relayed to others |
| `entity.remove` | `{ uuid }` | |
| `chat` | `{ id, name, msg }` | relayed to others |
| `mod.reject` | `{ url, reason }` | |
| `pong` | `{ t }` | reply to `ping` |
| `error` | `{ code, msg }` | 400/401/403/404/409 |

## Token format

`HMAC-SHA256(payload)` where `payload = base64(json({ room, max, exp }))`.
30-minute expiry. Verified by the relay on every `hello`.

## Error codes

| code | meaning |
|---|---|
| 400 | bad message / out-of-bounds edit |
| 401 | invalid / expired token |
| 403 | room full |
| 404 | room not found |
| 409 | duplicate block edit |
