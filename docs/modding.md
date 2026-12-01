# 模组开发指南

Minecraft Web 的模组是包含 `manifest.json` 与入口脚本的 `.zip` 包。支持三类：

| type | 说明 | 典型用途 |
| --- | --- | --- |
| `mod` | 玩法模组 | 新方块、物品、配方、指令、事件 |
| `resourcepack` | 材质包 | 覆盖原版方块 / 物品贴图 |
| `shaderpack` | 光影包 | 调整后处理：饱和度、对比度、暗角、色调 |

## 1. 最小模组

目录结构：

```text
my-mod/
├── manifest.json
└── main.js
```

`manifest.json`：

```json
{
  "id": "my-awesome-mod",
  "name": "我的超棒模组",
  "version": "1.0.0",
  "type": "mod",
  "apiVersion": 1,
  "author": "你的名字",
  "description": "一句话介绍这个模组。",
  "main": "main.js"
}
```

- `id`：2–40 位小写字母、数字、下划线、短横线，必须唯一。
- `apiVersion`：当前固定为 `1`。
- `type`：`mod` / `resourcepack` / `shaderpack`。

`main.js`：

```js
export default function init(MCL) {
  MCL.registerBlock({
    name: 'ruby_block',
    display: '红宝石块',
    tiles: { all: 'stone' },   // 复用原版贴图
    hardness: 2.5,
    tool: 'pickaxe',
    light: 0,
  });

  MCL.registerItem({
    name: 'ruby',
    display: '红宝石',
    icon: 'item_diamond',
    stack: 64,
  });

  MCL.registerRecipe({
    id: 'ruby_block',
    result: { name: 'ruby_block', count: 1 },
    ingredients: { ruby: 4 },
  });

  MCL.command('ruby', (args, game) => {
    game.player.addItem('ruby', 1);
    game.hooks.onInventoryChange?.();
    return { message: '获得红宝石 ×1' };
  });

  MCL.on('blockBreak', ({ block }, game) => {
    if (block?.name === 'ruby_block') {
      MCL.toast('你挖到了红宝石块！', 'success');
    }
  });
}
```

打包为 zip（`manifest.json` 在 zip 根目录或单层文件夹内均可），在「模组与资源包」页上传。

## 2. MCL API 参考

### 2.1 注册内容

```js
MCL.registerBlock({
  name, display, tiles, hardness, tool, drops, light, sound,
  solid, opaque, cutout, transparent, replaceable, cross, liquid, damage
});
```

- `tiles`：字符串或 `{ all, top, bottom, side, east, west, north, south }`。
- `tiles` / 物品 `icon` 的贴图名若不存在，会显示紫黑棋盘占位图；可用 `overrideTexture` 提供。
- `hardness`：破坏耗时基数；`9999` 表示不可破坏。
- `drops`：掉落物名称，`null` 表示不掉落。
- `light`：0–15 自发光等级。

```js
MCL.registerItem({
  name, display, icon, stack, kind, tool, damage, food
});
```

- `kind`：`item` / `tool` / `food`。
- `tool`：`{ kind: 'pickaxe'|'axe'|'shovel'|'sword', speed }`。
- `food`：进食回复的饥饿值。

```js
MCL.registerRecipe({
  id, result: { name, count }, ingredients: { 物品名: 数量 }
});
```

### 2.2 贴图覆盖

```js
// 使用绘制函数（16×16 canvas）
MCL.overrideTexture('stone', (ctx, rng, size) => {
  ctx.fillStyle = '#224466';
  ctx.fillRect(0, 0, size, size);
});

// 使用图片
MCL.overrideTexture('grass_top', 'textures/grass.png');

// 使用 data URL
MCL.overrideTexture('dirt', 'data:image/png;base64,...');
```

也可以在 manifest 中声明：

```json
{
  "textures": {
    "stone": "textures/stone.png",
    "grass_top": "textures/grass.png"
  }
}
```

支持的贴图名包括所有方块面贴图（如 `grass_top`、`grass_side`、`stone`、`cobblestone`、`planks`、`glass`）与物品图标（如 `item_diamond`、`tool_wood_pick`）。

### 2.3 事件

```js
MCL.on('gameStart', (game) => {});
MCL.on('tick', (dt, game) => {});
MCL.on('blockBreak', ({ x, y, z, block }, game) => {});
MCL.on('blockPlace', ({ x, y, z, block }, game) => {});
MCL.on('chat', ({ text }, game) => {});
MCL.on('worldReady', (game) => {});
MCL.on('afterRender', (game) => {});
```

- 事件回调返回 `false` 可取消对应操作（例如 `blockBreak` 返回 `false` 阻止破坏）。
- `tick` 每帧触发，`dt` 为秒。
- 回调抛出的异常会被捕获并记录到模组错误列表，不会让游戏崩溃。

### 2.4 指令与通知

```js
MCL.command('hello', (args, game) => {
  MCL.chat('你好，世界！');
  return { message: '指令执行完成' };
});

MCL.toast('提示信息', 'success'); // info / success / warn / error
MCL.chat('系统消息');
MCL.log('调试输出');
```

### 2.5 光影

```js
MCL.shader.set({
  saturation: 1.2,
  contrast: 1.08,
  vignette: 0.35,
  tint: [0.35, 0.95, 0.85],
  tintAmount: 0.08,
});
```

光影包只需在 `main.js` 中调用 `MCL.shader.set`，可在 `tick` 中动态修改。

### 2.6 工具

```js
MCL.util.clamp(v, min, max);
MCL.util.random(min, max);
MCL.version;     // 游戏版本
MCL.apiVersion;  // 1
MCL.game;        // 当前游戏实例（可能为 null）
MCL.world;       // 世界
MCL.player;      // 本地玩家
MCL.settings;    // 画质设置
```

## 3. 兼容性管理

- **依赖**：manifest 中 `"depends": ["other-mod-id"]`，缺少依赖时模组会被标记错误并跳过加载。
- **冲突**：`"conflicts": ["bad-mod-id"]`，同时启用时会被阻止。
- **API 版本**：`apiVersion > 1` 的模组会被拒绝加载。
- 加载失败原因会显示在「模组与资源包」页面。

## 4. 热加载

「模组与资源包」页的「热加载」会：

1. 重新拉取模组列表并执行所有启用模组。
2. 重建方块 / 物品 / 配方注册表。
3. 重建纹理图集。
4. 重建当前世界（保留已保存的编辑记录）。
5. 不刷新页面。

联机房间中禁用热加载，以免与其他玩家不同步。

## 5. 调试建议

- 打开浏览器控制台查看 `[mod:<id>]` 日志与异常。
- 使用 `/reload` 指令在游戏内快速重载（仅单人）。
- 先用原版贴图名验证逻辑，再逐步替换贴图。
- 避免在 `tick` 中做大量计算或创建大量对象。

## 6. 内置示例

项目自带三个示例，可直接参考或修改：

- `packs/builtin/lucky-block`：玩法模组（新方块、配方、指令、事件）。
- `packs/builtin/neon-resourcepack`：材质包（程序化覆盖贴图）。
- `packs/builtin/aurora-shader`：光影包（动态色调）。
