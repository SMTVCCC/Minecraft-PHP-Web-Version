(function () {
  function grid(ctx, TILE, base, lines, glow) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = lines;
    for (var y = 0; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    for (var x = 0; x < TILE; x += 4) ctx.fillRect(x, 0, 1, TILE);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, TILE, 2);
    ctx.fillRect(0, 0, 2, TILE);
  }

  MCL.overrideTexture('stone', function (ctx, rng, TILE) {
    grid(ctx, TILE, '#22262e', '#2f3947', '#45d9ff');
    ctx.fillStyle = '#45d9ff';
    for (var i = 0; i < 6; i++) ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 2, 2);
  });

  MCL.overrideTexture('cobblestone', function (ctx, rng, TILE) {
    grid(ctx, TILE, '#2a2230', '#3b2f47', '#ff4fd8');
    ctx.fillStyle = '#ff4fd8';
    ctx.fillRect(3, 3, 4, 3);
    ctx.fillRect(9, 8, 4, 4);
  });

  MCL.overrideTexture('grass_top', function (ctx, rng, TILE) {
    grid(ctx, TILE, '#14522e', '#1c6b3c', '#57ff9a');
    ctx.fillStyle = '#57ff9a';
    for (var i = 0; i < 18; i++) ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 1, 1);
  });

  MCL.overrideTexture('grass_side', function (ctx, rng, TILE) {
    ctx.fillStyle = '#1b2a1c';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#57ff9a';
    ctx.fillRect(0, 0, TILE, 3);
    ctx.fillStyle = '#14522e';
    for (var x = 0; x < TILE; x++) {
      var h = 3 + Math.floor(rng() * 3);
      ctx.fillRect(x, 3, 1, h);
    }
  });

  MCL.overrideTexture('planks', function (ctx, rng, TILE) {
    ctx.fillStyle = '#3a2348';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#8a4fd1';
    for (var y = 0; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    ctx.fillStyle = '#ff5fd2';
    ctx.fillRect(1, 1, TILE - 2, 1);
  });

  MCL.overrideTexture('water', function (ctx, rng, TILE) {
    ctx.fillStyle = 'rgba(20, 180, 220, 0.72)';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgba(120, 255, 255, 0.75)';
    for (var i = 0; i < 14; i++) {
      ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 3, 1);
    }
  });

  MCL.overrideTexture('diamond_ore', function (ctx, rng, TILE) {
    grid(ctx, TILE, '#22262e', '#2f3947', '#45d9ff');
    ctx.fillStyle = '#7bffef';
    for (var i = 0; i < 5; i++) {
      var x = 2 + Math.floor(rng() * 11);
      var y = 2 + Math.floor(rng() * 11);
      ctx.fillRect(x, y, 2, 2);
    }
  });

  MCL.overrideTexture('brick', function (ctx, rng, TILE) {
    ctx.fillStyle = '#2b1630';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#ff4f9a';
    for (var y = 0; y < TILE; y += 4) {
      ctx.fillRect(0, y, TILE, 1);
      var off = (y / 4) % 2 ? 4 : 0;
      for (var x = off; x < TILE; x += 8) ctx.fillRect(x, y, 1, 4);
    }
  });

  MCL.overrideTexture('glowstone', function (ctx, rng, TILE) {
    ctx.fillStyle = '#3b2a10';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#ffe27a';
    for (var i = 0; i < 26; i++) {
      ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 2, 2);
    }
    ctx.fillStyle = '#fff6c2';
    ctx.fillRect(5, 5, 3, 3);
  });

  MCL.overrideTexture('item_diamond', function (ctx, rng, TILE) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = '#7bffef';
    ctx.fillRect(5, 4, 6, 2);
    ctx.fillRect(4, 6, 8, 4);
    ctx.fillStyle = '#d6fffb';
    ctx.fillRect(6, 5, 2, 2);
    ctx.fillStyle = '#22a99f';
    ctx.fillRect(6, 10, 4, 2);
  });

  MCL.toast('霓虹材质包已加载');
})();
