/**
 * 极光光影 —— 内置光影包示例。
 * 通过 MCL.shader.set 调整后处理参数，并在 tick 中让色调缓慢流动。
 */
export default function init(MCL) {
  MCL.shader.set({
    saturation: 1.22,
    contrast: 1.08,
    vignette: 0.38,
    tint: [0.35, 0.95, 0.85],
    tintAmount: 0.07,
  });

  let acc = 0;
  MCL.on('tick', (dt) => {
    acc += dt || 0;
    if (acc < 0.08) return;
    acc = 0;
    const t = performance.now() / 1000;
    // 在青绿与紫色之间缓慢流动
    const mix = (Math.sin(t * 0.25) + 1) / 2;
    MCL.shader.set({
      tint: [0.3 + mix * 0.25, 0.9, 0.85 - mix * 0.15],
      tintAmount: 0.06 + Math.sin(t * 0.5) * 0.02,
    });
  });

  MCL.toast('极光光影已启用', 'info');
}
