/**
 * 霓虹材质包 —— 内置资源包示例。
 * 通过 MCL.overrideTexture 覆盖原版贴图，无需任何图片文件。
 */
export default function init(MCL) {
  const T = 16;
  const px = (ctx, color, x, y, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const fill = (ctx, color) => px(ctx, color, 0, 0, T, T);

  const neonStone = (base, edge, glow) => (ctx, rng) => {
    fill(ctx, base);
    const shades = [base, glow, base];
    for (let i = 0; i < 90; i++) {
      px(ctx, shades[Math.floor(rng() * shades.length)], Math.floor(rng() * T), Math.floor(rng() * T));
    }
    px(ctx, edge, 0, 0, T, 1);
    px(ctx, edge, 0, T - 1, T, 1);
    px(ctx, edge, 0, 0, 1, T);
    px(ctx, edge, T - 1, 0, 1, T);
    for (let i = 0; i < 5; i++) {
      const x = 2 + Math.floor(rng() * 11);
      const y = 2 + Math.floor(rng() * 11);
      px(ctx, glow, x, y, 2, 1);
    }
  };

  MCL.overrideTexture('stone', neonStone('#1b2b45', '#39e6ff', '#2f7fb8'));
  MCL.overrideTexture('cobblestone', neonStone('#232f45', '#ff4fd8', '#3b4d70'));
  MCL.overrideTexture('dirt', neonStone('#2a1f3a', '#a45cff', '#3d2b55'));
  MCL.overrideTexture('planks', (ctx, rng) => {
    fill(ctx, '#22283f');
    for (let y = 0; y < T; y += 4) {
      px(ctx, '#39e6ff', 0, y, T, 1);
      px(ctx, '#2c3a5e', 0, y + 2, T, 1);
    }
    for (let i = 0; i < 18; i++) {
      px(ctx, '#5ff0ff', Math.floor(rng() * T), Math.floor(rng() * T));
    }
  });
  MCL.overrideTexture('grass_top', (ctx, rng) => {
    fill(ctx, '#0e7a52');
    for (let i = 0; i < 120; i++) {
      px(ctx, ['#19c07e', '#7bffd0', '#0e7a52'][Math.floor(rng() * 3)], Math.floor(rng() * T), Math.floor(rng() * T));
    }
    for (let i = 0; i < 10; i++) {
      px(ctx, '#b6ffe8', Math.floor(rng() * T), Math.floor(rng() * T), 2, 1);
    }
  });
  MCL.overrideTexture('grass_side', (ctx, rng) => {
    fill(ctx, '#2a1f3a');
    for (let x = 0; x < T; x++) {
      const depth = 3 + Math.floor(rng() * 3);
      for (let y = 0; y < depth; y++) px(ctx, y < 2 ? '#19c07e' : '#0e7a52', x, y);
    }
    px(ctx, '#39e6ff', 0, 3, T, 1);
    for (let i = 0; i < 20; i++) {
      px(ctx, '#3d2b55', Math.floor(rng() * T), 5 + Math.floor(rng() * 10));
    }
  });
  MCL.overrideTexture('sand', (ctx, rng) => {
    fill(ctx, '#4a3d2a');
    for (let i = 0; i < 80; i++) {
      px(ctx, ['#7a6540', '#ffe066', '#4a3d2a'][Math.floor(rng() * 3)], Math.floor(rng() * T), Math.floor(rng() * T));
    }
  });
  MCL.overrideTexture('glass', (ctx) => {
    ctx.clearRect(0, 0, T, T);
    ctx.fillStyle = 'rgba(57,230,255,0.12)';
    ctx.fillRect(0, 0, T, T);
    px(ctx, 'rgba(120,245,255,0.9)', 0, 0, T, 1);
    px(ctx, 'rgba(120,245,255,0.9)', 0, T - 1, T, 1);
    px(ctx, 'rgba(120,245,255,0.9)', 0, 0, 1, T);
    px(ctx, 'rgba(120,245,255,0.9)', T - 1, 0, 1, T);
  });

  MCL.toast('霓虹材质包已加载', 'info');
}
