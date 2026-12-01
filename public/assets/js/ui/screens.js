/**
 * 主菜单与各功能界面：世界、联机、服务器、模组、设置、帮助。
 */
import { el, qs, escapeHtml, timeAgo, formatPlaytime, copyText } from '../core/util.js';
import { QUALITY_PRESETS, settings, worldThumbnail, listWorlds, deleteWorld, getWorldMeta, applyQualityPreset, saveSettings } from '../core/state.js';
import { screenShell, openModal, confirmDialog, emptyState, toast, renderMarkdown, tag } from './common.js';
import { iconFor } from './icons.js';
import { audio } from '../engine/audio.js';

const SPLASHES = [
  '浏览器直接开玩！', '由 PHP 驱动！', '支持模组热加载！', '也支持多人联机！',
  '100% 无需下载客户端！', '你是第 N 位冒险者', '当心苦力怕！', '挖矿时间到！',
  '光影包已就绪！', '自建服务器一键开服！',
];
const thumbCache = new Map();

function thumbFor(seed) {
  if (!thumbCache.has(seed)) thumbCache.set(seed, worldThumbnail(seed));
  return thumbCache.get(seed);
}

/* =========================================================
   主菜单
   ========================================================= */
export function mainMenu(app) {
  const root = el('div', { class: 'menu-screen' });
  const scene = el('div', { class: 'menu-scene' });
  scene.innerHTML = `
    <div class="sky"></div>
    <div class="stars"></div>
    <div class="sun"></div>
    <div class="clouds"></div>
    <div class="mountains"></div>
    <div class="foreground"></div>
    <div class="particles" id="menu-particles"></div>
    <div class="vignette"></div>`;
  root.appendChild(scene);
  // 漂浮粒子
  const parts = scene.querySelector('#menu-particles');
  for (let i = 0; i < 14; i++) {
    const s = el('span', {});
    s.style.left = Math.random() * 100 + '%';
    s.style.bottom = Math.random() * 40 + '%';
    s.style.animationDuration = 8 + Math.random() * 12 + 's';
    s.style.animationDelay = -Math.random() * 10 + 's';
    s.style.opacity = 0.2 + Math.random() * 0.5;
    parts.appendChild(s);
  }

  const layout = el('div', { class: 'menu-layout' });
  const hero = el('div', { class: 'menu-hero' });
  hero.appendChild(el('div', { class: 'menu-badge' }, [
    el('span', { class: 'dot' }),
    el('span', { text: 'PHP + WebGL2 · 浏览器即开即玩' }),
  ]));
  hero.appendChild(el('h1', { class: 'menu-title', html: 'MINECRAFT<br><span class="accent">WEB 网页版</span>' }));
  hero.appendChild(el('p', {
    class: 'menu-subtitle',
    text: '一个完全运行在浏览器中的体素沙盒世界：无限地形、生存与创造、模组与光影包、多人联机与自建服务器。无需下载，打开网页就能开始冒险。',
  }));
  const meta = el('div', { class: 'menu-meta' });
  meta.appendChild(el('div', { class: 'meta-chip' }, [el('span', { text: '🌍' }), el('span', { text: '实时联机' })]));
  meta.appendChild(el('div', { class: 'meta-chip' }, [el('span', { text: '🧩' }), el('span', { text: '模组热加载' })]));
  meta.appendChild(el('div', { class: 'meta-chip' }, [el('span', { text: '⚡' }), el('span', { text: 'WebGL2 渲染' })]));
  meta.appendChild(el('div', { class: 'meta-chip', id: 'menu-stats' }, [el('span', { text: '…' })]));
  hero.appendChild(meta);
  layout.appendChild(hero);

  const panel = el('div', { class: 'menu-panel' });
  const head = el('div', { class: 'menu-panel-head' }, [
    el('h2', { text: '开始游戏' }),
    accountChip(app),
  ]);
  panel.appendChild(head);

  const buttons = el('div', { class: 'menu-buttons' });
  const lastWorldId = app.getLastWorldId();
  const lastWorld = lastWorldId ? getWorldMeta(lastWorldId) : null;
  if (lastWorld) {
    buttons.appendChild(menuButton('▶', '继续游戏', `${lastWorld.name} · 种子 ${lastWorld.seed}`, () => app.startWorld(lastWorld.id), true));
  }
  buttons.appendChild(menuButton('🌱', '单人游戏', '创建或继续你的世界，支持生存与创造模式', () => app.showScreen('worlds'), !lastWorld));
  buttons.appendChild(menuButton('🌐', '多人联机', '加入房间、输入房间号，与好友实时互动', () => app.showScreen('multiplayer')));
  buttons.appendChild(menuButton('🖥️', '服务器管理', '添加自定义服务器、收藏、开服与下载开服包', () => app.showScreen('servers')));
  buttons.appendChild(menuButton('🧩', '模组与资源包', '模组 / 材质包 / 光影包，支持热加载', () => app.showScreen('mods')));
  buttons.appendChild(menuButton('⚙️', '设置', '画质、帧率上限、渲染距离与操作偏好', () => app.showScreen('settings')));
  buttons.appendChild(menuButton('📖', '帮助与指南', '操作说明、部署文档、模组开发与联机教程', () => app.showScreen('help')));
  panel.appendChild(buttons);
  layout.appendChild(panel);
  root.appendChild(layout);

  const foot = el('div', { class: 'menu-foot' });
  const footLeft = el('div', { class: 'foot-left' }, [
    el('span', { text: `v${window.MCWEB_VERSION || '1.0.0'}` }),
    el('span', { text: '© Minecraft Web · 非官方粉丝项目' }),
    el('span', { class: 'splash-text', text: SPLASHES[Math.floor(Math.random() * SPLASHES.length)] }),
  ]);
  const footRight = el('div', { class: 'foot-right' }, [
    el('span', { class: 'status-dot online' }),
    el('span', { id: 'menu-online', text: '正在连接服务器…' }),
  ]);
  foot.appendChild(footLeft);
  foot.appendChild(footRight);
  root.appendChild(foot);

  app.api.stats().then((s) => {
    const stats = qs('#menu-stats');
    if (stats) stats.innerHTML = `<span>👥</span><span>在线 <b>${s.players}</b> · 房间 <b>${s.rooms}</b> · 模组 <b>${s.mods}</b></span>`;
    const online = qs('#menu-online');
    if (online) online.textContent = `服务器在线 · ${s.rooms} 个房间`;
  }).catch(() => {
    const online = qs('#menu-online');
    if (online) online.textContent = '服务器连接异常';
  });

  return root;
}

function menuButton(icon, title, desc, onClick, primary = false) {
  const btn = el('button', { class: 'menu-btn' + (primary ? ' primary' : ''), onclick: () => { audio.uiClick(); onClick(); } }, [
    el('span', { class: 'mb-icon', text: icon }),
    el('span', { class: 'mb-text' }, [
      el('div', { class: 'mb-title', text: title }),
      el('div', { class: 'mb-desc', text: desc }),
    ]),
    el('span', { class: 'mb-arrow', text: '→' }),
  ]);
  return btn;
}

function accountChip(app) {
  const chip = el('div', { class: 'account-chip', onclick: () => openAccountModal(app) });
  if (app.user) {
    chip.appendChild(el('span', { class: 'avatar', text: app.user.username.slice(0, 1).toUpperCase() }));
    chip.appendChild(el('span', { text: app.user.username }));
  } else {
    chip.appendChild(el('span', { class: 'avatar', text: '?' }));
    chip.appendChild(el('span', { text: '登录 / 注册' }));
  }
  return chip;
}

/* =========================================================
   单人世界
   ========================================================= */
export function worldsScreen(app) {
  const { root, body } = screenShell({
    title: '单人游戏',
    subtitle: '世界数据保存在浏览器本地，随时继续冒险',
    icon: '🌱',
    onBack: () => app.showScreen('menu'),
    actions: [{ label: '+ 新建世界', class: 'primary', onClick: () => openCreateWorldModal(app) }],
  });
  const grid = el('div', { class: 'world-grid' });
  body.appendChild(grid);
  const worlds = listWorlds();

  const create = el('div', { class: 'world-card card create', onclick: () => openCreateWorldModal(app) }, [
    el('div', { class: 'create-inner' }, [
      el('span', { class: 'plus', text: '+' }),
      el('span', { text: '创建新的世界' }),
      el('span', { style: { fontSize: '11.5px', color: 'var(--text-mute)' }, text: '随机地形 · 生存 / 创造' }),
    ]),
  ]);
  grid.appendChild(create);

  for (const w of worlds) {
    const card = el('div', { class: 'world-card card' });
    card.appendChild(el('img', { class: 'world-thumb', src: thumbFor(w.seed), alt: w.name }));
    const info = el('div', { class: 'world-info' });
    info.appendChild(el('h3', { text: w.name }));
    info.appendChild(el('div', { class: 'w-meta' }, [
      el('span', { text: `种子 ${w.seed}` }),
      el('span', { text: w.lastPlayed ? timeAgo(Math.floor(w.lastPlayed / 1000)) : '新世界' }),
    ]));
    info.appendChild(el('div', { class: 'w-meta', style: { marginTop: '4px' }, text: `游玩 ${formatPlaytime(w.playtime || 0)} · ${w.edits || 0} 处改动` }));
    info.appendChild(el('span', { class: 'w-mode ' + (w.mode === 'creative' ? 'creative' : ''), text: w.mode === 'creative' ? '创造模式' : '生存模式' }));
    card.appendChild(info);
    const actions = el('div', { class: 'w-actions' });
    const del = el('button', { class: 'icon-btn w-del', title: '删除世界', text: '🗑', onclick: async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog('删除世界', `确定删除「${w.name}」吗？此操作不可恢复。`, '删除', true);
      if (ok) {
        deleteWorld(w.id);
        app.showScreen('worlds');
        toast('世界已删除', 'info');
      }
    } });
    actions.appendChild(del);
    card.appendChild(actions);
    card.addEventListener('click', () => app.startWorld(w.id));
    grid.appendChild(card);
  }
  if (!worlds.length) {
    const hint = el('div', { style: { gridColumn: '1 / -1' } }, [
      emptyState('🌍', '还没有世界', '点击「创建新的世界」，生成一片属于你的无限地形。'),
    ]);
    grid.appendChild(hint);
  }
  return root;
}

function openCreateWorldModal(app) {
  const name = el('input', { class: 'input', placeholder: '例如：生存冒险', maxlength: '30' });
  const seed = el('input', { class: 'input', placeholder: '留空随机生成', inputmode: 'numeric' });
  const mode = el('select', { class: 'input' }, [
    el('option', { value: 'survival', text: '生存模式 · 收集资源、合成、对抗怪物' }),
    el('option', { value: 'creative', text: '创造模式 · 无限方块、自由飞行' }),
  ]);
  const body = el('div', {}, [
    el('div', { class: 'field' }, [el('label', { text: '世界名称' }), name]),
    el('div', { class: 'field' }, [el('label', { text: '世界种子（可选）' }), seed, el('div', { class: 'form-hint', text: '相同种子会生成相同的地形，方便与朋友分享。' })]),
    el('div', { class: 'field' }, [el('label', { text: '游戏模式' }), mode]),
  ]);
  openModal({
    title: '创建新世界',
    subtitle: '世界将在浏览器中自动保存',
    body,
    actions: [
      { label: '取消', class: 'ghost' },
      {
        label: '创建并进入', class: 'primary',
        onClick: (close) => {
          const meta = app.createWorld({ name: name.value.trim() || '新的世界', seed: seed.value.trim(), mode: mode.value });
          close();
          app.startWorld(meta.id);
        },
      },
    ],
  });
  setTimeout(() => name.focus(), 50);
}

/* =========================================================
   多人联机（房间）
   ========================================================= */
export function multiplayerScreen(app) {
  const server = app.serverContext;
  const title = server ? `联机 · ${server.name}` : '多人联机';
  const subtitle = server ? server.address : '通过中转服务器加入房间，或输入好友分享的房间号';
  const { root, body } = screenShell({
    title, subtitle, icon: '🌐',
    onBack: () => {
      if (server) {
        app.serverContext = null;
        app.showScreen('servers');
      } else {
        app.showScreen('menu');
      }
    },
    actions: [
      { label: '刷新', onClick: () => app.showScreen('multiplayer') },
      { label: '+ 创建房间', class: 'primary', onClick: () => openCreateRoomModal(app) },
    ],
  });

  const tabs = el('div', { class: 'tab-bar' });
  const tabRooms = el('button', { class: 'active', text: '房间列表' });
  const tabCode = el('button', { text: '房间号加入' });
  tabs.appendChild(tabRooms);
  tabs.appendChild(tabCode);
  body.appendChild(tabs);

  const listWrap = el('div', {});
  const codeWrap = el('div', { class: 'hidden' });
  body.appendChild(listWrap);
  body.appendChild(codeWrap);

  tabRooms.onclick = () => {
    tabRooms.classList.add('active');
    tabCode.classList.remove('active');
    listWrap.classList.remove('hidden');
    codeWrap.classList.add('hidden');
  };
  tabCode.onclick = () => {
    tabCode.classList.add('active');
    tabRooms.classList.remove('active');
    codeWrap.classList.remove('hidden');
    listWrap.classList.add('hidden');
  };

  // 房间号加入
  const codeCard = el('div', { class: 'card', style: { padding: '20px', maxWidth: '560px' } });
  codeCard.appendChild(el('h3', { style: { margin: '0 0 6px' }, text: '输入房间号加入' }));
  codeCard.appendChild(el('p', { style: { margin: '0 0 14px', fontSize: '13px', color: 'var(--text-mute)' }, text: '房间号由房主创建后分享，通常为 6 位大写字母与数字。' }));
  const codeRow = el('div', { style: { display: 'flex', gap: '10px' } });
  const codeInput = el('input', { class: 'input', placeholder: '例如：AB3K9P', maxlength: '8', style: { textTransform: 'uppercase', fontFamily: 'var(--font-pixel)', letterSpacing: '3px' } });
  codeRow.appendChild(codeInput);
  codeRow.appendChild(el('button', { class: 'mc-btn primary', text: '加入', onclick: () => {
    const code = codeInput.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) {
      toast('房间号格式不正确', 'warn');
      return;
    }
    joinRoomFlow(app, { code });
  } }));
  codeCard.appendChild(codeRow);
  codeCard.appendChild(el('div', { class: 'form-hint', style: { marginTop: '12px' }, text: server ? `当前服务器：${server.address}` : '当前使用本站官方中转服务器。可在「服务器管理」中添加其他服务器。' }));
  codeWrap.appendChild(codeCard);

  const head = el('div', { class: 'rooms-head' }, [
    el('div', { class: 'rh-left' }, [
      el('span', { class: 'rh-hint', text: server ? '该服务器上的公开房间' : '公开房间 · 实时更新' }),
    ]),
  ]);
  listWrap.appendChild(head);
  const grid = el('div', { class: 'room-grid' });
  listWrap.appendChild(grid);
  grid.appendChild(el('div', { class: 'loading-inline', style: { padding: '24px' } }, [el('span', { class: 'spinner' }), el('span', { text: '加载房间…' })]));

  app.activeApi().rooms().then((data) => {
    grid.innerHTML = '';
    const rooms = data.rooms || [];
    if (!rooms.length) {
      grid.appendChild(emptyState('🏠', '还没有公开房间', '点击右上角「创建房间」，邀请好友一起玩。'));
      return;
    }
    for (const room of rooms) {
      const card = el('div', { class: 'room-card card' });
      card.appendChild(el('h3', {}, [
        el('span', { text: room.name }),
        room.hasPassword ? tag('🔒 密码', 'gold') : null,
      ]));
      card.appendChild(el('div', { class: 'room-meta' }, [
        el('span', { class: 'room-players', text: `👥 ${room.players}/${room.maxPlayers}` }),
        el('span', { text: room.mode === 'creative' ? '创造' : '生存' }),
        el('span', { class: 'room-code', text: room.code }),
      ]));
      card.appendChild(el('div', { class: 'room-meta' }, [
        el('span', { text: `种子 ${room.seed}` }),
        el('span', { text: (room.mods && room.mods.length) ? `${room.mods.length} 个模组` : '原版' }),
        el('span', { text: timeAgo(room.updatedAt || room.createdAt) }),
      ]));
      card.addEventListener('click', () => joinRoomFlow(app, room));
      grid.appendChild(card);
    }
  }).catch((e) => {
    grid.innerHTML = '';
    grid.appendChild(emptyState('⚠️', '加载房间失败', e.message));
  });
  return root;
}

function openCreateRoomModal(app) {
  const name = el('input', { class: 'input', value: `${app.profile.name || '玩家'}的房间`, maxlength: '30' });
  const mode = el('select', { class: 'input' }, [
    el('option', { value: 'survival', text: '生存模式' }),
    el('option', { value: 'creative', text: '创造模式' }),
  ]);
  const password = el('input', { class: 'input', placeholder: '留空则公开房间', type: 'password', maxlength: '32' });
  const seed = el('input', { class: 'input', placeholder: '留空随机', inputmode: 'numeric' });
  const modsWrap = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', maxHeight: '160px', overflowY: 'auto' } });
  const modChecks = [];
  const mods = app.modManager.mods.filter((m) => m.enabled && m.type === 'mod');
  if (!mods.length) modsWrap.appendChild(el('span', { class: 'form-hint', text: '当前没有启用中的玩法模组' }));
  for (const mod of mods) {
    const cb = el('input', { type: 'checkbox', checked: true });
    const label = el('label', { class: 'switch', style: { marginRight: '10px' } }, [cb, el('span', { class: 'track' }), el('span', { text: mod.name, style: { fontSize: '13px' } })]);
    modChecks.push({ slug: mod.slug, cb });
    modsWrap.appendChild(label);
  }
  const body = el('div', {}, [
    el('div', { class: 'field' }, [el('label', { text: '房间名称' }), name]),
    el('div', { class: 'form-row' }, [
      el('div', { class: 'field' }, [el('label', { text: '模式' }), mode]),
      el('div', { class: 'field' }, [el('label', { text: '房间密码（可选）' }), password]),
    ]),
    el('div', { class: 'field' }, [el('label', { text: '世界种子（可选）' }), seed]),
    el('div', { class: 'field' }, [el('label', { text: '启用模组（房间内玩家需要相同模组）' }), modsWrap]),
    el('div', { class: 'form-hint', text: '创建成功后，把房间号分享给好友即可加入。房主退出后房间会保留约 24 小时。' }),
  ]);
  openModal({
    title: '创建联机房间',
    subtitle: '支持中转服务器实时同步',
    body,
    actions: [
      { label: '取消', class: 'ghost' },
      {
        label: '创建房间', class: 'primary',
        onClick: async (close) => {
          try {
            const data = await app.activeApi().createRoom({
              name: name.value.trim() || '未命名房间',
              mode: mode.value,
              password: password.value,
              seed: seed.value.trim(),
              mods: modChecks.filter((m) => m.cb.checked).map((m) => m.slug),
            });
            close();
            app.startJoinRoom({ room: data.room, password: password.value });
          } catch (e) {
            toast(e.message, 'error');
          }
        },
      },
    ],
  });
}

function joinRoomFlow(app, room) {
  const name = el('input', { class: 'input', value: app.profile.name || '玩家', maxlength: '16' });
  const password = el('input', { class: 'input', placeholder: '房间密码', type: 'password', maxlength: '32' });
  const body = el('div', {}, [
    el('div', { class: 'field' }, [el('label', { text: '你的昵称' }), name]),
    room.hasPassword ? el('div', { class: 'field' }, [el('label', { text: '房间密码' }), password]) : null,
    el('div', { class: 'form-hint', text: room.code ? `房间号：${room.code}` : '' }),
  ]);
  openModal({
    title: `加入房间${room.name ? ' · ' + room.name : ''}`,
    subtitle: room.mode === 'creative' ? '创造模式 · 自由建造' : '生存模式 · 小心夜晚',
    body,
    actions: [
      { label: '取消', class: 'ghost' },
      {
        label: '加入游戏', class: 'primary',
        onClick: (close) => {
          const nm = name.value.trim();
          if (!nm) { toast('请输入昵称', 'warn'); return false; }
          app.profile.name = nm;
          app.saveProfile();
          close();
          app.startJoinRoom({ room, password: password.value });
        },
      },
    ],
  });
}

/* =========================================================
   服务器管理
   ========================================================= */
export function serversScreen(app) {
  const { root, body } = screenShell({
    title: '服务器管理',
    subtitle: '添加自定义服务器地址、收藏常用服务器，或下载开服包自建服务器',
    icon: '🖥️',
    onBack: () => app.showScreen('menu'),
    actions: [
      { label: '刷新状态', onClick: () => app.showScreen('servers') },
      { label: '+ 添加服务器', class: 'primary', onClick: () => openAddServerModal(app) },
    ],
  });

  const list = el('div', { class: 'server-list' });
  body.appendChild(list);
  list.appendChild(el('div', { class: 'loading-inline', style: { padding: '20px' } }, [el('span', { class: 'spinner' }), el('span', { text: '加载服务器列表…' })]));

  app.api.servers().then((data) => {
    list.innerHTML = '';
    const servers = data.servers || [];
    for (const server of servers) {
      list.appendChild(serverCard(app, server));
    }
    if (!servers.length) {
      list.appendChild(emptyState('🖥️', '暂无服务器', '添加好友的服务器地址，或使用官方内置服务器。'));
    }
    // 异步探测状态
    for (const server of servers) {
      app.probe(server).then((res) => {
        const dot = qs(`#srv-status-${server.id}`);
        const info = qs(`#srv-ping-${server.id}`);
        if (!dot) return;
        if (res.ok) {
          dot.className = 'status-dot online';
          dot.title = '在线';
          if (info) info.textContent = `${res.ping}ms · ${res.rooms ?? '-'} 房间 · ${res.players ?? '-'} 玩家`;
        } else {
          dot.className = 'status-dot offline';
          dot.title = res.error || '离线';
          if (info) info.textContent = res.error || '无法连接';
        }
      });
    }
  }).catch((e) => {
    list.innerHTML = '';
    list.appendChild(emptyState('⚠️', '加载失败', e.message));
  });

  const guide = el('div', { class: 'card', style: { padding: '20px', marginTop: '22px' } });
  guide.appendChild(el('div', { class: 'section-title', text: '开设自己的服务器' }));
  guide.appendChild(el('p', { style: { color: 'var(--text-dim)', fontSize: '13.5px', lineHeight: '1.8', margin: '0 0 12px' }, html: '本项目提供完整的 PHP 开服包：下载解压后运行 <code>start.sh</code>（Linux/macOS）或 <code>start.bat</code>（Windows）即可拥有自己的网站与 WebSocket 实时服务器。' }));
  const steps = el('div', { style: { display: 'grid', gap: '8px', marginBottom: '16px' } });
  [
    '下载开服包并解压到服务器目录（需要 PHP 8.0+，含 pdo_sqlite / zip / mbstring 扩展）',
    '运行启动脚本，或配置 Nginx / Apache 指向 public 目录',
    '在「服务器管理」中填入你的域名或 IP 地址，即可像官方服务器一样联机',
    '可选：启动 WebSocket 服务获得更低延迟（默认端口 8081）',
  ].forEach((text, i) => {
    steps.appendChild(el('div', { style: { display: 'flex', gap: '10px', fontSize: '13px', color: 'var(--text-dim)', lineHeight: '1.7' } }, [
      el('span', { style: { color: 'var(--green-bright)', fontFamily: 'var(--font-pixel)', fontSize: '10px', paddingTop: '5px' }, text: String(i + 1) }),
      el('span', { text }),
    ]));
  });
  guide.appendChild(steps);
  const guideRow = el('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } });
  const dl = el('a', { class: 'mc-btn primary', href: app.api.serverPackUrl(), download: '', text: '⬇ 下载开服包' });
  guideRow.appendChild(dl);
  guideRow.appendChild(el('button', { class: 'mc-btn', text: '查看部署文档', onclick: () => app.showScreen('help', { doc: 'deploy' }) }));
  guideRow.appendChild(el('button', { class: 'mc-btn ghost', text: '联机教程', onclick: () => app.showScreen('help', { doc: 'multiplayer' }) }));
  guide.appendChild(guideRow);
  body.appendChild(guide);
  return root;
}

function serverCard(app, server) {
  const card = el('div', { class: 'server-card card' });
  const icon = el('div', { class: 'server-ico' + (server.official ? ' official' : ''), text: server.official ? '🏰' : '🧱' });
  card.appendChild(icon);
  const main = el('div', { class: 'server-main' });
  const title = el('h3', {}, [
    el('span', { id: `srv-status-${server.id}`, class: 'status-dot' }),
    el('span', { text: server.name }),
    server.official ? tag('官方', 'green') : null,
    server.favorite ? tag('★ 收藏', 'gold') : null,
    server.mine ? tag('我的', 'blue') : null,
  ]);
  main.appendChild(title);
  main.appendChild(el('div', { class: 's-addr', text: server.address }));
  main.appendChild(el('div', { class: 's-desc', text: server.description || '暂无描述' }));
  main.appendChild(el('div', { class: 's-desc', id: `srv-ping-${server.id}`, style: { color: 'var(--text-mute)' }, text: '检测中…' }));
  card.appendChild(main);

  const actions = el('div', { class: 'server-actions' });
  actions.appendChild(el('button', {
    class: 'icon-btn',
    title: server.favorite ? '取消收藏' : '收藏（需登录）',
    text: server.favorite ? '★' : '☆',
    onclick: async () => {
      if (!(await app.requireAuth('收藏服务器需要先登录'))) return;
      try {
        const res = await app.api.favoriteServer(server.id);
        server.favorite = res.favorite;
        toast(res.favorite ? '已收藏' : '已取消收藏', 'success');
        app.showScreen('servers');
      } catch (e) { toast(e.message, 'error'); }
    },
  }));
  actions.appendChild(el('button', {
    class: 'mc-btn small primary', text: '连接',
    onclick: () => app.connectServer(server),
  }));
  if (server.mine) {
    actions.appendChild(el('button', {
      class: 'icon-btn', title: '删除', text: '🗑',
      onclick: async () => {
        const ok = await confirmDialog('删除服务器', `删除「${server.name}」？`, '删除', true);
        if (!ok) return;
        try {
          await app.api.deleteServer(server.id);
          toast('已删除', 'success');
          app.showScreen('servers');
        } catch (e) { toast(e.message, 'error'); }
      },
    }));
  }
  card.appendChild(actions);
  return card;
}

function openAddServerModal(app) {
  if (!app.user) {
    openAccountModal(app, { message: '添加自定义服务器需要先登录账号' });
    return;
  }
  const name = el('input', { class: 'input', placeholder: '服务器名称' });
  const address = el('input', { class: 'input', placeholder: 'https://mc.example.com 或 ws://1.2.3.4:8080' });
  const region = el('input', { class: 'input', placeholder: '地区 / 标签（可选）', value: '自定义' });
  const desc = el('textarea', { class: 'textarea', placeholder: '服务器简介（可选）', maxlength: '300' });
  const body = el('div', {}, [
    el('div', { class: 'field' }, [el('label', { text: '服务器名称' }), name]),
    el('div', { class: 'field' }, [el('label', { text: '服务器地址' }), address, el('div', { class: 'form-hint', text: '支持 HTTP(S) 站点地址或 WebSocket 地址（ws:// / wss://）。地址必须部署了 Minecraft Web 服务端。' })]),
    el('div', { class: 'field' }, [el('label', { text: '地区 / 标签' }), region]),
    el('div', { class: 'field' }, [el('label', { text: '简介' }), desc]),
  ]);
  openModal({
    title: '添加自定义服务器',
    subtitle: '添加后可收藏，并与好友一起游玩',
    body,
    actions: [
      { label: '取消', class: 'ghost' },
      {
        label: '添加并检测', class: 'primary',
        onClick: async (close) => {
          if (!name.value.trim() || !address.value.trim()) {
            toast('请填写名称和地址', 'warn');
            return false;
          }
          try {
            const data = await app.api.addServer({
              name: name.value.trim(),
              address: address.value.trim(),
              region: region.value.trim() || '自定义',
              description: desc.value.trim(),
            });
            close();
            toast('服务器已添加', 'success');
            app.showScreen('servers');
            app.probe(data.server).then((r) => toast(r.ok ? `连接成功 · ${r.ping}ms` : '检测失败：' + r.error, r.ok ? 'success' : 'warn'));
          } catch (e) {
            toast(e.message, 'error');
          }
        },
      },
    ],
  });
}

/* =========================================================
   模组
   ========================================================= */
export function modsScreen(app, params = {}) {
  const filter = params.filter || 'all';
  const { root, body } = screenShell({
    title: '模组与资源包',
    subtitle: '支持玩法模组、材质包与光影包，修改后可一键热加载',
    icon: '🧩',
    onBack: () => app.showScreen('menu'),
    actions: [
      { label: '↻ 重新加载列表', onClick: () => app.refreshMods(true) },
      { label: '⚡ 应用并热加载', class: 'primary', onClick: () => app.hotReloadMods() },
    ],
  });

  const toolbar = el('div', { class: 'mod-toolbar' });
  const filters = el('div', { class: 'mod-filters' });
  for (const [key, label] of [['all', '全部'], ['mod', '玩法模组'], ['resourcepack', '材质包'], ['shaderpack', '光影包']]) {
    filters.appendChild(el('button', {
      class: filter === key ? 'active' : '', text: label,
      onclick: () => app.showScreen('mods', { filter: key }),
    }));
  }
  toolbar.appendChild(filters);
  toolbar.appendChild(el('span', { class: 'spacer' }));
  toolbar.appendChild(el('button', { class: 'mc-btn small primary', text: '⬆ 上传模组包 (.zip)', onclick: () => openUploadModal(app) }));
  toolbar.appendChild(el('button', { class: 'mc-btn small', text: '📘 模组开发文档', onclick: () => app.showScreen('help', { doc: 'modding' }) }));
  body.appendChild(toolbar);

  const info = el('p', { class: 'form-hint', style: { margin: '-8px 0 16px' }, text: '提示：玩法模组会注册新方块与配方，材质包 / 光影包会实时改变画面。联机时所有玩家需要启用相同的玩法模组。' });
  body.appendChild(info);

  const grid = el('div', { class: 'mod-grid' });
  body.appendChild(grid);
  grid.appendChild(el('div', { class: 'loading-inline', style: { padding: '20px' } }, [el('span', { class: 'spinner' }), el('span', { text: '加载模组…' })]));

  app.api.mods().then((data) => {
    grid.innerHTML = '';
    let mods = data.mods || [];
    app.modManager.mods = mods;
    if (filter !== 'all') mods = mods.filter((m) => m.type === filter);
    if (!mods.length) {
      grid.appendChild(emptyState('🧩', '没有找到模组', '上传一个模组 zip，或切换筛选条件。'));
      return;
    }
    for (const mod of mods) grid.appendChild(modCard(app, mod));
    const errors = app.modManager.errorList;
    if (errors.length) {
      const errBox = el('div', { class: 'card', style: { gridColumn: '1 / -1', padding: '16px' } });
      errBox.appendChild(el('div', { class: 'section-title', text: '兼容性 / 加载问题' }));
      for (const e of errors) {
        errBox.appendChild(el('div', { class: 'mod-error', style: { marginBottom: '6px' }, text: `${e.slug}: ${e.message}` }));
      }
      grid.appendChild(errBox);
    }
  }).catch((e) => {
    grid.innerHTML = '';
    grid.appendChild(emptyState('⚠️', '加载模组失败', e.message));
  });

  return root;
}

function modCard(app, mod) {
  const card = el('div', { class: 'mod-card card' + (mod.enabled ? '' : ' disabled') });
  const head = el('div', { class: 'mod-head' });
  const iconMap = { mod: '🧩', resourcepack: '🎨', shaderpack: '✨' };
  const icon = el('div', { class: 'mod-icon', text: iconMap[mod.type] || '🧩' });
  head.appendChild(icon);
  const title = el('div', { class: 'mod-title' });
  title.appendChild(el('h3', {}, [
    el('span', { text: mod.name }),
    mod.builtin ? tag('内置', 'green') : tag('已上传', 'blue'),
    mod.enabled ? null : tag('已禁用'),
  ]));
  title.appendChild(el('div', { class: 'mod-author', text: `${mod.author || '匿名作者'} · v${mod.version} · API v${mod.apiVersion}` }));
  head.appendChild(title);
  const sw = el('label', { class: 'switch', title: mod.enabled ? '点击禁用' : '点击启用' }, [
    el('input', { type: 'checkbox', checked: mod.enabled, onchange: async (e) => {
      try {
        const enabled = e.target.checked;
        await app.api.toggleMod(mod.slug, enabled);
        mod.enabled = enabled;
        toast(`${mod.name} 已${enabled ? '启用' : '禁用'}`, 'success');
        if (app.game) {
          const ok = await confirmDialog('应用更改', '模组状态已更新，是否立即热加载到当前游戏？（不会刷新页面）', '立即热加载');
          if (ok) app.hotReloadMods();
        } else {
          app.refreshMods(true);
        }
      } catch (err) {
        e.target.checked = !e.target.checked;
        toast(err.message, 'error');
      }
    } }),
    el('span', { class: 'track' }),
  ]);
  head.appendChild(sw);
  card.appendChild(head);
  card.appendChild(el('div', { class: 'mod-desc', text: mod.description || '暂无描述' }));
  const tags = el('div', { class: 'mod-tags' }, [
    tag(mod.type === 'mod' ? '玩法模组' : mod.type === 'resourcepack' ? '材质包' : '光影包', mod.type === 'shaderpack' ? 'gold' : 'green'),
    mod.manifest?.depends?.length ? tag(`依赖 ${mod.manifest.depends.join(',')}`, 'blue') : null,
    mod.manifest?.conflicts?.length ? tag(`冲突 ${mod.manifest.conflicts.join(',')}`, 'gold') : null,
  ]);
  card.appendChild(tags);
  if (mod.error) card.appendChild(el('div', { class: 'mod-error', text: mod.error }));
  const actions = el('div', { class: 'mod-actions' });
  actions.appendChild(el('span', { class: 'mod-ver', text: mod.slug }));
  actions.appendChild(el('span', { class: 'spacer' }));
  if (!mod.builtin) {
    actions.appendChild(el('button', {
      class: 'mc-btn small danger', text: '删除',
      onclick: async () => {
        const ok = await confirmDialog('删除模组', `确定删除「${mod.name}」？`, '删除', true);
        if (!ok) return;
        try {
          await app.api.deleteMod(mod.slug);
          toast('已删除', 'success');
          app.refreshMods(true);
        } catch (e) { toast(e.message, 'error'); }
      },
    }));
  }
  card.appendChild(actions);
  return card;
}

function openUploadModal(app) {
  const zone = el('div', { class: 'upload-zone' }, [
    el('div', { class: 'uz-ico', text: '📦' }),
    el('div', { text: '点击选择或拖拽 .zip 模组包到这里' }),
    el('div', { class: 'uz-hint', text: '最大 25MB · 包内需包含 manifest.json' }),
  ]);
  const input = el('input', { type: 'file', accept: '.zip', style: { display: 'none' } });
  const status = el('div', { class: 'form-hint', style: { marginTop: '10px' } });
  let file = null;
  let progressBar = null;
  const pick = (f) => {
    if (!f) return;
    file = f;
    zone.querySelector('div:nth-child(2)').textContent = `已选择：${f.name}（${(f.size / 1024).toFixed(1)} KB）`;
    status.textContent = '';
  };
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => pick(input.files[0]));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    pick(e.dataTransfer.files[0]);
  });
  const body = el('div', {}, [
    zone, input, status,
    el('div', { class: 'form-hint', style: { marginTop: '14px', lineHeight: '1.7' }, html: '支持类型：<code>mod</code> 玩法模组、<code>resourcepack</code> 材质包、<code>shaderpack</code> 光影包。详见 <b>模组开发文档</b>。' }),
  ]);
  const modal = openModal({
    title: '上传模组 / 资源包',
    subtitle: '上传后自动解包到服务器，并出现在模组列表中',
    body,
    actions: [
      { label: '取消', class: 'ghost' },
      {
        label: '开始上传', class: 'primary',
        onClick: async (close) => {
          if (!file) {
            toast('请选择一个 .zip 文件', 'warn');
            return false;
          }
          const progress = el('div', { class: 'boot-bar', style: { marginTop: '14px' } }, [el('div', { class: 'boot-bar-fill', style: { width: '2%' } })]);
          body.appendChild(progress);
          progressBar = progress.firstChild;
          status.textContent = '正在上传…';
          try {
            await app.api.uploadMod(file, (p) => {
              progressBar.style.width = Math.round(p * 100) + '%';
              status.textContent = `正在上传… ${Math.round(p * 100)}%`;
            });
            status.textContent = '上传完成，正在刷新…';
            toast('上传成功', 'success');
            close();
            app.refreshMods(true);
            if (app.game) {
              const ok = await confirmDialog('应用模组', '模组已安装，是否立即热加载？', '立即热加载');
              if (ok) app.hotReloadMods();
            }
          } catch (e) {
            toast(e.message, 'error');
            status.textContent = e.message;
            return false;
          }
        },
      },
    ],
  });
  return modal;
}

/* =========================================================
   设置
   ========================================================= */
export function settingsScreen(app) {
  const { root, body } = screenShell({
    title: '设置',
    subtitle: '调整画质、性能与操作，修改会立即生效',
    icon: '⚙️',
    onBack: () => {
      if (app.game) app.resumeFromSettings();
      else app.showScreen('menu');
    },
  });
  const grid = el('div', { class: 'settings-grid' });
  body.appendChild(grid);

  // 画质预设
  const gfxCard = el('div', { class: 'settings-card card' });
  gfxCard.appendChild(el('h3', { text: '画质预设' }));
  gfxCard.appendChild(el('p', { class: 'sub', text: '一键切换整体画质与性能策略' }));
  const presets = el('div', { class: 'quality-presets' });
  for (const [key, preset] of Object.entries(QUALITY_PRESETS)) {
    presets.appendChild(el('button', {
      class: 'mc-btn small' + (settings.quality === key ? ' active' : ''),
      title: preset.desc,
      onclick: () => {
        applyQualityPreset(key);
        app.applySettings();
        app.toast(`已切换到「${preset.label}」画质`, 'success');
        app.showScreen('settings');
      },
    }, [el('span', { text: preset.label })]));
  }
  gfxCard.appendChild(presets);
  gfxCard.appendChild(settingRow('渲染距离', '越大视野越远，性能消耗越高', rangeControl(app, 'renderDistance', 2, 16, 1, (v) => `${v} 区块`), true));
  gfxCard.appendChild(settingRow('帧率上限', '限制 FPS 可降低功耗与发热', rangeControl(app, 'maxFps', 30, 240, 10, (v) => (v >= 240 ? '不限制' : `${v}`)), true));
  gfxCard.appendChild(settingRow('分辨率缩放', '降低渲染分辨率可显著提升帧率', rangeControl(app, 'resScale', 0.5, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`), true));
  gfxCard.appendChild(settingRow('视野 FOV', '第一人称视野角度', rangeControl(app, 'fov', 50, 110, 1, (v) => `${v}°`), true));
  gfxCard.appendChild(settingRow('平滑光照', '方块间的环境光遮蔽（AO）', switchControl(app, 'smoothLighting'), true));
  gfxCard.appendChild(settingRow('云层', '天空中的程序化云朵', switchControl(app, 'clouds'), true));
  gfxCard.appendChild(settingRow('后处理特效', '饱和度、对比度与暗角（光影包依赖）', switchControl(app, 'postFx'), true));
  gfxCard.appendChild(settingRow('粒子效果', '方块破坏与爆炸粒子', switchControl(app, 'particles'), true));
  gfxCard.appendChild(settingRow('视角摇晃', '行走时镜头轻微起伏', switchControl(app, 'viewBob'), true));
  grid.appendChild(gfxCard);

  // 操作
  const ctrlCard = el('div', { class: 'settings-card card' });
  ctrlCard.appendChild(el('h3', { text: '操作与界面' }));
  ctrlCard.appendChild(el('p', { class: 'sub', text: '鼠标灵敏度、HUD 与辅助显示' }));
  ctrlCard.appendChild(settingRow('鼠标灵敏度', '调整镜头转动速度', rangeControl(app, 'mouseSensitivity', 0.0008, 0.006, 0.0002, (v) => (v * 1000).toFixed(1)), true));
  ctrlCard.appendChild(settingRow('反转 Y 轴', '鼠标上下操作反向', switchControl(app, 'invertY'), true));
  ctrlCard.appendChild(settingRow('显示 FPS', '在左上角显示帧率', switchControl(app, 'showFps'), true));
  ctrlCard.appendChild(settingRow('显示坐标', '在调试信息中显示坐标', switchControl(app, 'showCoords'), true));
  ctrlCard.appendChild(settingRow('调试面板', '按 F3 也可以切换', switchControl(app, 'showDebug'), true));
  ctrlCard.appendChild(settingRow('准星', '显示屏幕中心准星', switchControl(app, 'crosshair'), true));
  grid.appendChild(ctrlCard);

  // 声音
  const audioCard = el('div', { class: 'settings-card card' });
  audioCard.appendChild(el('h3', { text: '声音' }));
  audioCard.appendChild(el('p', { class: 'sub', text: '程序化音效，无需额外资源文件' }));
  audioCard.appendChild(settingRow('主音量', '方块、脚步与环境音', rangeControl(app, 'volume', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`), true));
  audioCard.appendChild(el('p', { class: 'form-hint', text: '浏览器要求用户交互后才能播放声音，进入游戏后会自动启用。' }));
  grid.appendChild(audioCard);

  // 其他
  const miscCard = el('div', { class: 'settings-card card' });
  miscCard.appendChild(el('h3', { text: '其他' }));
  miscCard.appendChild(el('p', { class: 'sub', text: '账户与数据' }));
  miscCard.appendChild(settingRow('当前账号', app.user ? app.user.username : '未登录（游客）', el('button', {
    class: 'mc-btn small', text: app.user ? '账号管理' : '登录 / 注册',
    onclick: () => openAccountModal(app),
  }), true));
  miscCard.appendChild(settingRow('重置所有设置', '恢复默认画质与操作设置', el('button', {
    class: 'mc-btn small danger', text: '重置',
    onclick: () => {
      app.resetSettings();
      app.showScreen('settings');
      toast('设置已重置', 'success');
    },
  }), true));
  miscCard.appendChild(el('p', { class: 'form-hint', text: '数据保存在浏览器本地（localStorage）。清除浏览器数据会删除单人存档。' }));
  grid.appendChild(miscCard);

  const tips = el('div', { class: 'card', style: { padding: '18px', marginTop: '18px' } });
  tips.appendChild(el('div', { class: 'section-title', text: '快捷键' }));
  tips.appendChild(el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px 20px', fontSize: '12.5px', color: 'var(--text-dim)' }, html: `
    <div><b>W A S D</b> 移动</div><div><b>空格</b> 跳跃 / 上升</div>
    <div><b>Shift</b> 疾跑</div><div><b>Ctrl</b> 潜行</div>
    <div><b>鼠标左键</b> 破坏 / 攻击</div><div><b>鼠标右键</b> 放置 / 使用</div>
    <div><b>鼠标中键</b> 选取方块</div><div><b>滚轮 / 1-9</b> 切换物品</div>
    <div><b>E</b> 背包 / 合成</div><div><b>T</b> 聊天 / 指令</div>
    <div><b>Esc</b> 暂停</div><div><b>F3</b> 调试信息</div>
    <div><b>F1</b> 隐藏 HUD</div><div><b>F11</b> 全屏</div>
    <div><b>双击空格</b> 创造模式飞行</div><div><b>Tab</b> 玩家列表</div>`}));
  body.appendChild(tips);
  return root;
}

function settingRow(name, desc, control, wide = false) {
  return el('div', { class: 'setting-row' }, [
    el('div', { class: 'sr-label' }, [
      el('div', { class: 'sr-name', text: name }),
      desc ? el('div', { class: 'sr-desc', text: desc }) : null,
    ]),
    el('div', { class: 'sr-control' + (wide ? ' wide' : '') }, [control]),
  ]);
}

function rangeControl(app, key, min, max, step, format) {
  const value = Number(settings[key]);
  const pct = ((value - min) / (max - min)) * 100;
  const label = el('span', { class: 'range-value', text: format(value) });
  const input = el('input', {
    type: 'range', min: String(min), max: String(max), step: String(step), value: String(value),
    style: { '--pct': pct + '%' },
  });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    input.style.setProperty('--pct', ((v - min) / (max - min)) * 100 + '%');
    label.textContent = format(v);
    app.updateSetting(key, v);
  });
  return el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', width: '100%' } }, [input, label]);
}

function switchControl(app, key) {
  const input = el('input', { type: 'checkbox', checked: !!settings[key] });
  input.addEventListener('change', () => app.updateSetting(key, input.checked));
  return el('label', { class: 'switch' }, [input, el('span', { class: 'track' })]);
}

/* =========================================================
   帮助
   ========================================================= */
export function helpScreen(app, params = {}) {
  const { root, body } = screenShell({
    title: '帮助与指南',
    subtitle: '安装部署、功能使用、模组开发与联机教程',
    icon: '📖',
    onBack: () => app.showScreen('menu'),
    actions: [{ label: '⬇ 下载开服包', class: 'primary', onClick: () => { window.open(app.api.serverPackUrl(), '_blank'); } }],
  });
  const layout = el('div', { class: 'guide-layout' });
  const nav = el('div', { class: 'guide-nav' });
  const content = el('div', { class: 'markdown card', style: { padding: '26px' } });
  layout.appendChild(nav);
  layout.appendChild(content);
  body.appendChild(layout);
  nav.appendChild(el('div', { class: 'gn-title', text: '文档目录' }));
  content.innerHTML = '<div class="loading-inline"><span class="spinner"></span>加载文档…</div>';

  let docs = [];
  const load = (name) => {
    content.innerHTML = '<div class="loading-inline"><span class="spinner"></span>加载文档…</div>';
    app.api.doc(name).then((d) => {
      content.innerHTML = renderMarkdown(d.markdown || '');
      content.scrollTop = 0;
      body.querySelector('.screen-body')?.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch((e) => {
      content.innerHTML = `<p style="color:#ff9a9a">文档加载失败：${escapeHtml(e.message)}</p>`;
    });
  };

  const controlsCard = el('button', { class: 'gn-title', style: { padding: '8px 12px', background: 'transparent', border: 0, textAlign: 'left', color: 'var(--text-mute)', cursor: 'pointer', fontSize: '11px' }, text: '⌨ 快捷键速查' });
  nav.appendChild(controlsCard);

  app.api.docs().then((d) => {
    docs = d.docs || [];
    for (const doc of docs) {
      const btn = el('button', { text: doc.title, onclick: () => {
        nav.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        load(doc.name);
      } });
      if (doc.name === (params.doc || 'usage')) btn.classList.add('active');
      nav.appendChild(btn);
    }
    load(params.doc || 'usage');
  }).catch(() => load(params.doc || 'usage'));

  takeOver(controlsCard, 'document', () => {
    content.innerHTML = renderMarkdown(`# 快捷键速查

## 移动与视角
- **W / A / S / D**：前后左右移动
- **空格**：跳跃；创造模式双击空格切换飞行
- **Shift**：疾跑；飞行时加速
- **Ctrl**：潜行；飞行时下降
- **鼠标**：转动视角；滚轮切换快捷栏

## 交互
- **左键**：破坏方块 / 攻击生物（按住持续挖掘）
- **右键**：放置方块 / 使用物品 / 打开工作台
- **中键**：选取准星指向的方块
- **1-9**：快速选择快捷栏
- **E**：打开背包与合成
- **T**：聊天；输入 /help 查看指令
- **Q**（可选）：丢弃物品

## 界面
- **Esc**：暂停菜单
- **F3**：调试信息（坐标、FPS、区块）
- **F1**：隐藏 HUD
- **F11**：全屏
- **Tab**：在线玩家列表

## 内置指令
\`/time set day|night\`、\`/gamemode creative|survival\`、\`/tp x y z\`、\`/seed\`、\`/spawn\`、\`/give 物品 数量\`、\`/clear\`、\`/mods\`、\`/reload\`、\`/room\`
`);
  });
  return root;
}

function takeOver(button, marker, fn) {
  button.dataset.marker = marker;
  button.onclick = () => {
    button.parentElement.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
    button.classList.add('active');
    fn();
  };
}

/* =========================================================
   账户
   ========================================================= */
export function openAccountModal(app, opts = {}) {
  if (app.user) {
    const body = el('div', {}, [
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' } }, [
        el('span', { class: 'avatar', style: { width: '42px', height: '42px', fontSize: '17px' }, text: app.user.username.slice(0, 1).toUpperCase() }),
        el('div', {}, [
          el('div', { style: { fontSize: '16px', fontWeight: '600' }, text: app.user.username }),
          el('div', { style: { fontSize: '12px', color: 'var(--text-mute)' }, text: '已登录 · 可收藏服务器与同步偏好' }),
        ]),
      ]),
      opts.message ? el('p', { class: 'form-hint', text: opts.message }) : null,
    ]);
    openModal({
      title: '账号',
      body,
      actions: [
        { label: '关闭', class: 'ghost' },
        {
          label: '退出登录', class: 'danger',
          onClick: async (close) => {
            await app.logout();
            close();
            app.showScreen(app.currentScreen || 'menu');
          },
        },
      ],
    });
    return;
  }
  let mode = 'login';
  const username = el('input', { class: 'input', placeholder: '用户名', autocomplete: 'username', maxlength: '20' });
  const password = el('input', { class: 'input', type: 'password', placeholder: '密码（至少 6 位）', autocomplete: 'current-password', maxlength: '72' });
  const error = el('div', { class: 'form-error' });
  const body = el('div', {}, [
    opts.message ? el('p', { class: 'form-hint', style: { marginTop: 0 }, text: opts.message }) : null,
    el('div', { class: 'field' }, [el('label', { text: '用户名' }), username]),
    el('div', { class: 'field' }, [el('label', { text: '密码' }), password]),
    error,
    el('p', { class: 'form-hint', text: '登录后可以收藏服务器、跨设备同步账号信息。' }),
  ]);
  const title = el('h2', { text: '登录' });
  const modal = openModal({
    title: '登录 / 注册',
    subtitle: '游客也可以直接游玩单人模式与官方服务器',
    body,
    actions: [
      { label: '游客继续', class: 'ghost' },
      {
        label: '登录', class: 'primary',
        onClick: async (close) => {
          error.textContent = '';
          if (!username.value.trim() || !password.value) {
            error.textContent = '请输入用户名与密码';
            return false;
          }
          try {
            if (mode === 'login') await app.login(username.value.trim(), password.value);
            else await app.register(username.value.trim(), password.value);
            close();
            toast(mode === 'login' ? '登录成功' : '注册成功，已自动登录', 'success');
            app.showScreen(app.game ? app.currentScreen : 'menu');
          } catch (e) {
            error.textContent = e.message;
            return false;
          }
        },
      },
    ],
  });
  // 切换登录 / 注册
  const switcher = el('div', { style: { marginTop: '12px', fontSize: '12.5px', color: 'var(--text-mute)' } });
  const switchBtn = el('a', { href: '#', text: '没有账号？立即注册', onclick: (e) => {
    e.preventDefault();
    mode = mode === 'login' ? 'register' : 'login';
    title.textContent = mode === 'login' ? '登录' : '注册新账号';
    modal.root.querySelector('h2').textContent = mode === 'login' ? '登录' : '注册新账号';
    modal.root.querySelector('.mc-btn.primary').textContent = mode === 'login' ? '登录' : '注册并登录';
    switchBtn.textContent = mode === 'login' ? '没有账号？立即注册' : '已有账号？返回登录';
    password.setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
  } });
  switcher.appendChild(switchBtn);
  body.appendChild(switcher);
  setTimeout(() => username.focus(), 50);
  return modal;
}
