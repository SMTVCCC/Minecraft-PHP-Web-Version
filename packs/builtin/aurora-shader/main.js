(function () {
  MCL.shader.set({
    name: '极光光影',
    css: 'saturate(1.24) contrast(1.06) brightness(1.03) hue-rotate(-8deg)',
    aurora: true,
    fog: [0.22, 0.42, 0.6],
  });

  var tick = 0;
  MCL.on('tick', function (payload) {
    tick += (payload && payload.dt) || 0;
  });

  MCL.command('aurora', function (args, ctx) {
    var enabled = !(MCL.shader.get().enabled);
    if (enabled) {
      MCL.shader.set({
        name: '极光光影',
        css: 'saturate(1.24) contrast(1.06) brightness(1.03) hue-rotate(-8deg)',
        aurora: true,
        fog: [0.22, 0.42, 0.6],
      });
      MCL.toast('极光光影已开启');
    } else {
      MCL.shader.set({ enabled: false, css: '', aurora: false, name: '原版' });
      MCL.toast('极光光影已关闭');
    }
  });
})();
