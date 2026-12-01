(function () {
  MCL.registerBlock({
    name: 'lucky_block',
    display: '幸运方块',
    tiles: { top: 'lucky_block_top', bottom: 'lucky_block_top', side: 'lucky_block_side' },
    hardness: 0.8,
    tool: 'pickaxe',
    flags: 1 | 2,
    sound: 'stone',
  });

  MCL.overrideTexture('lucky_block', function (ctx, rng, TILE) {
    ctx.fillStyle = '#d8a92c';
    ctx.fillRect(0, 0, TILE, TILE);
    for (var i = 0; i < 34; i++) {
      ctx.fillStyle = rng() > 0.5 ? '#f2c84b' : '#b88a1c';
      ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 1, 1);
    }
    ctx.fillStyle = '#8c6610';
    ctx.fillRect(0, 0, TILE, 1);
    ctx.fillRect(0, TILE - 1, TILE, 1);
    ctx.fillRect(0, 0, 1, TILE);
    ctx.fillRect(TILE - 1, 0, 1, TILE);
    ctx.fillStyle = '#5b3f08';
    ctx.fillRect(5, 4, 6, 2);
    ctx.fillRect(9, 5, 2, 3);
    ctx.fillRect(7, 8, 2, 2);
    ctx.fillRect(7, 12, 2, 2);
  });

  MCL.registerRecipe({
    id: 'lucky_block',
    result: { name: 'lucky_block', count: 1 },
    ingredients: { gold_ore: 1, glowstone: 2, coal: 2 },
  });

  var pool = ['diamond', 'gold_ore', 'iron_ore', 'apple', 'torch', 'wood_pickaxe', 'stone_sword', 'planks', 'coal', 'glowstone'];

  MCL.on('blockBreak', function (payload) {
    if (!payload || payload.block !== 'lucky_block') return;
    var item = pool[Math.floor(Math.random() * pool.length)];
    var count = item === 'diamond' || item === 'glowstone' ? 1 : 2 + Math.floor(Math.random() * 3);
    payload.player.addItem(item, count);
    MCL.chat('[幸运方块] 你获得了 ' + item + ' ×' + count);
    MCL.toast('幸运方块：' + item + ' ×' + count);
  });

  MCL.command('lucky', function (args, ctx) {
    ctx.player.addItem('lucky_block', 8);
    MCL.toast('已获得幸运方块 ×8');
  });
})();
