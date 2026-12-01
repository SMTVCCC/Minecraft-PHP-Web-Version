/**
 * 幸运方块 —— 内置示例玩法模组。
 * 演示 MCL 模组 API：注册方块 / 配方 / 指令 / 事件钩子 / 通知。
 */
export default function init(MCL) {
  MCL.registerBlock({
    name: 'lucky_block',
    display: '幸运方块',
    tiles: { top: 'lucky_block_top', bottom: 'lucky_block_top', side: 'lucky_block_side' },
    hardness: 0.35,
    sound: 'glass',
    light: 8,
    drops: 'lucky_block',
  });

  MCL.registerRecipe({
    id: 'lucky_block',
    result: { name: 'lucky_block', count: 1 },
    ingredients: { raw_gold: 4, diamond: 1 },
  });

  MCL.command('lucky', (args, game) => {
    if (!game) return { message: '该指令只能在游戏中使用' };
    const count = Math.max(1, Math.min(64, Number(args[0]) || 1));
    game.player.addItem('lucky_block', count);
    game.hooks.onInventoryChange?.();
    return { message: `已获得幸运方块 ×${count}` };
  });

  const rewards = [
    'diamond', 'gold_ore', 'raw_gold', 'iron_ore', 'raw_iron',
    'apple', 'torch', 'glass', 'obsidian', 'glowstone', 'coal',
  ];

  MCL.on('blockBreak', ({ block }, game) => {
    if (!game || !block || block.name !== 'lucky_block') return;
    // 在方块真正被移除之后结算奖励
    setTimeout(() => {
      const roll = Math.random();
      if (roll < 0.1) {
        MCL.toast('幸运方块：这次空空如也…', 'warn');
        return;
      }
      if (roll < 0.22) {
        const drops = ['diamond', 'raw_gold', 'glowstone'];
        for (let i = 0; i < 3; i++) {
          game.player.addItem(drops[Math.floor(Math.random() * drops.length)], 1);
        }
        game.hooks.onInventoryChange?.();
        MCL.toast('幸运方块：大丰收！获得 3 件稀有物品', 'success');
        return;
      }
      const item = rewards[Math.floor(Math.random() * rewards.length)];
      const count = 1 + Math.floor(Math.random() * 3);
      game.player.addItem(item, count);
      game.hooks.onInventoryChange?.();
      MCL.toast(`幸运方块：获得 ${item} ×${count}`, 'success');
    }, 40);
  });
}
