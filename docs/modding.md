# 模组开发指南

Minecraft Web 支持三类扩展：

| 类型 | `manifest.type` | 说明 |
| --- | --- | --- |
| 模组 | `mod` | 注册方块、物品、配方、指令与事件 |
| 材质包 | `resourcepack` | 覆盖方块 / 物品贴图 |
| 光影包 | `shaderpack` | 调整画面色调与后处理氛围 |

## 1. 包结构

```text
my-mod.zip
└── my-mod/
    ├── manifest.json
    ├── main.js
    └── textures/ (可选)
```

zip 根目录可以包含一层文件夹，也可以直接放 `manifest.json`。上传后服务端会解压到 `storage/mods/`。

## 2. manifest.json

```json
{
  "id": "my-mod",
  "name": "我的模组",
  "version": "1.0.0",
  "type": "mod",
  "apiVersion": "1",
  "description": "一句话描述",
  "author": "你的名字",
  "main": "main.js",
  "dependencies": [],
  "conflicts": []
}
```

- `id`：2-40 位小写字母、数字、下划线或短横线，全局唯一。
- `main`：入口脚本，默认 `main.js`。
- `dependencies`：需要先加载的模组 id 列表。
- `conflicts`：与哪些模组互斥。
- `apiVersion`：当前为 `1`。

材质包还可声明：

```json
"textures": {
  "stone": "textures/stone.png",
  "grass_top": "textures/grass.png"
}
```

## 3. 入口脚本

入口脚本以普通脚本执行，可直接使用全局 `MCL` 对象，无需 import / export。加载顺序为：材质包 → 光影包 → 模组。

```js
MCL.registerBlock({
  name: 'ruby_block',
  display: '红宝石块',
  tiles: { all: 'ruby_block' },
  hardness: 1.2,
  tool: 'pickaxe',
  flags: 1 | 2,          // SOLID | OPAQUE
  drops: 'ruby',
});

MCL.registerItem({ name: 'ruby', display: '红宝石', icon: 'item_ruby' });
MCL.registerRecipe({
  id: 'ruby_block',
  result: { name: 'ruby_block', count: 1 },
  ingredients: { ruby: 9 },
});

MCL.overrideTexture('ruby_block', function (ctx, rng, TILE) {
  ctx.fillStyle = '#c02040';
  ctx.fillRect(0, 0, TILE, TILE);
  ctx.fillStyle = '#ff6b8a';
  ctx.fillRect(3, 3, TILE - 6, TILE - 6);
});

MCL.overrideTexture('item_ruby', 'textures/ruby.png');

MCL.on('blockBreak', function (data) {
  if (data.block === 'ruby_block') {
    data.player.addItem('ruby', 1);
    MCL.toast('获得红宝石');
  }
});

MCL.command('ruby', function (args, ctx) {
  ctx.player.addItem('ruby', 8);
});
```

### 方块 flags

| 值 | 含义 |
| --- | --- |
| 1 | SOLID 可碰撞 |
| 2 | OPAQUE 不透明 |
| 4 | LIQUID 液体 |
| 8 | CROSS 十字形（花草、火把） |
| 16 | CUTOUT 镂空（树叶） |
| 32 | GLASS 透明（玻璃、冰、水） |
| 64 | REPLACEABLE 可被替换（空气、水） |

方块名会自动注册同名物品，物品图标默认使用方块名对应的贴图。

## 4. MCL API

### 注册

- `MCL.registerBlock(def)`
- `MCL.registerItem(def)`
- `MCL.registerRecipe(def)`
- `MCL.overrideTexture(tile, painterOrUrl)`
  - `painter`：`(ctx, rng, TILE) => void`
  - 字符串：相对模组目录的图片路径或绝对 URL

### 事件

```js
const off = MCL.on('blockBreak', handler);
```

| 事件 | 参数 |
| --- | --- |
| `blockBreak` | `{ x, y, z, block, player, game }` |
| `blockPlace` | `{ x, y, z, block, player, game }` |
| `chat` | `{ text, player, game }` |
| `tick` | `{ dt, game, player, world }` |

`MCL.on` 返回取消订阅函数。

### 指令

```js
MCL.command('name', function (args, context) {
  // context: { game, player, world }
});
```

玩家输入 `/name ...` 时会优先匹配模组指令。

### 其他

- `MCL.toast(message)`：右下角提示
- `MCL.chat(message)`：聊天栏系统消息
- `MCL.shader.set({ css, aurora, fog, name })`：光影包使用
- `MCL.shader.get()`
- `MCL.util.clamp / lerp / rand`
- `MCL.mod`：当前模组信息

## 5. 材质包

```js
// 覆盖石头与草方块
MCL.overrideTexture('stone', function (ctx, rng, TILE) { /* ... */ });
MCL.overrideTexture('grass_top', 'textures/grass.png');
```

可用贴图名与默认方块贴图一致，例如 `stone`、`dirt`、`grass_top`、`grass_side`、`log_side`、`leaves`、`water`、`glass`、`item_diamond` 等。

引用外部图片时会以 `crossOrigin="anonymous"` 加载，服务端需返回 CORS 头（内置模组文件接口已支持）。

## 6. 光影包

```js
MCL.shader.set({
  name: '黄昏',
  css: 'saturate(1.2) contrast(1.08) hue-rotate(-10deg) brightness(1.02)',
  aurora: false,
  fog: [0.35, 0.45, 0.6],
});
```

`css` 会作为画布滤镜应用；`aurora: true` 会叠加极光渐变。设置中关闭“后处理与光影”可禁用滤镜。

## 7. 热加载

在「模组中心」启用 / 停用后会自动重新加载全部扩展：

- 材质与光影立即生效；
- 方块、物品、配方会重建注册表，并重映射已有世界的方块 id；
- 新注册的方块在已有世界中可直接使用，但旧存档中不存在的方块会保持原样。

## 8. 调试建议

- 打开浏览器控制台查看 `429` / CORS / 脚本异常；
- 模组中心会显示依赖缺失、API 版本不兼容等错误；
- 优先使用内置模组作为模板：`packs/builtin/lucky-block`、`packs/builtin/neon-resourcepack`、`packs/builtin/aurora-shader`。

## 9. 限制

- 上传 zip 不超过 25MB，解压后不超过 40MB 且文件数不超过 300；
- 仅允许 `json/js/mjs/css/png/jpg/jpeg/webp/txt/md/glsl/frag/vert` 文件；
- 单个模组无法修改服务端逻辑，网络同步为方块编辑级别的广播。
