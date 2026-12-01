import { el, qs, escapeHtml, timeAgo, copyText } from '../core/util.js';
import { listWorlds, QUALITY_PRESETS, profile } from '../core/state.js';
import { toast, confirmDialog, openModal, markdownToHtml } from './common.js';
import { icon } from './icons.js';

const TYPE_LABELS = {
  mod: '模组',
  resourcepack: '材质包',
  shaderpack: '光影包',
};

export class Screens {
  constructor(app) {
    this.app = app;
    this.root = qs('#screen-root');
    this.backTo = null;
    this.docsCache = new Map();
  }

  hide() {
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
  }

  #mount(node) {
    this.root.innerHTML = '';
    this.root.append(node);
    this.root.classList.remove('hidden');
  }

  #screen({ title, subtitle = '', body, back = null, wide = false, cls = '' }) {
    const panel = el('div', { class: `screen-panel ${wide ? 'wide' : ''} ${cls}` });
    const head = el('div', { class: 'screen-head' });
    if (back) {
      const backBtn = el('button', { class: 'icon-btn back-btn', title: '返回', html: icon('back', 20) });
      backBtn.addEventListener('click', back);
      head.append(backBtn);
    }
    head.append(el('div', { class: 'screen-title' },
      el('h1', { text: title }),
      subtitle ? el('p', { text: subtitle }) : null,
    ));
    panel.append(head);
    const bodyNode = el('div', { class: 'screen-body' });
    if (body) bodyNode.append(body);
    panel.append(bodyNode);
    return el('div', { class: `screen ${cls}` }, panel);
  }

  #btn(label, iconName, onclick, cls = 'primary') {
    const button = el('button', { class: `btn ${cls}` });
    if (iconName) button.innerHTML = icon(iconName, 18);
    button.append(el('span', { text: label }));
    if (onclick) button.addEventListener('click', onclick);
    return button;
  }

  #field(label, input, hint = '') {
    const wrap = el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), input);
    if (hint) wrap.append(el('span', { class: 'field-hint', text: hint }));
    return wrap;
  }

  #tag(text, cls = '') {
    return el('span', { class: `tag ${cls}`, text });
  }

  /* ---------------- 主菜单 ---------------- */
  showMainMenu() {
    const worlds = listWorlds();
    const lastId = this.app.lastWorldId();
    const last = worlds.find((w) => w.id === lastId) || worlds[0] || null;
    const wrap = el('div', { class: 'menu-screen' });

    const account = el('div', { class: 'account-chip' });
    if (this.app.user) {
      account.append(el('span', { class: 'account-dot online' }));
      account.append(el('span', { class: 'account-name', text: this.app.user.name }));
      const out = el('button', { class: 'link-btn', text: '退出', onclick: () => this.app.logout() });
      account.append(out);
    } else {
      account.append(el('span', { class: 'account-dot' }));
      account.append(el('span', { class: 'account-name', text: this.app.profile.name }));
      const login = el('button', { class: 'link-btn', text: '登录 / 注册', onclick: () => this.showAuth() });
      account.append(login);
    }
    wrap.append(account);

    const brand = el('div', { class: 'menu-brand' },
      el('div', { class: 'menu-logo' }, 'MINECRAFT', el('span', { text: 'WEB' })),
      el('div', { class: 'menu-tagline', text: '浏览器里的方块世界 · 即开即玩' }),
      el('div', { class: 'menu-pills' },
        this.#tag('PHP 8 + WebGL2', 'accent'),
        this.#tag('模组 / 材质 / 光影'),
        this.#tag('多人联机'),
      ),
    );

    const menu = el('div', { class: 'menu-actions' });
    const playLabel = last ? '继续游戏' : '单人游戏';
    const play = this.#btn(playLabel, 'play', () => {
      if (last) this.app.startWorld(last);
      else this.showWorlds();
    }, 'primary big');
    menu.append(play);
    menu.append(this.#btn('单人游戏', 'home', () => this.showWorlds(), 'ghost'));
    menu.append(this.#btn('多人游戏', 'users', () => this.showMultiplayer(), 'ghost'));
    menu.append(this.#btn('服务器列表', 'server', () => this.showServers(), 'ghost'));
    menu.append(this.#btn('模组中心', 'mods', () => this.showMods(), 'ghost'));
    menu.append(this.#btn('设置', 'settings', () => this.showSettings(), 'ghost'));
    menu.append(this.#btn('帮助与文档', 'book', () => this.showDocs('usage'), 'ghost'));

    if (last) {
      menu.append(el('div', { class: 'menu-last' },
        el('span', { class: 'menu-last-label', text: '上次游玩' }),
        el('b', { text: last.name }),
        el('span', { text: `${last.mode === 'creative' ? '创造' : '生存'} · ${timeAgo(last.lastPlayedAt)}` }),
      ));
    }

    const version = window.MCWEB_VERSION || '1.0.0';
    const footer = el('div', { class: 'menu-footer' },
      el('span', { text: `Minecraft Web v${version}` }),
      el('span', { class: 'dot-sep' }),
      el('button', { class: 'link-btn', text: '部署文档', onclick: () => this.showDocs('deploy') }),
      el('span', { class: 'dot-sep' }),
      el('button', { class: 'link-btn', text: '玩法说明', onclick: () => this.showDocs('usage') }),
    );

    wrap.append(brand, menu, footer);
    this.#mount(wrap);
  }

  /* ---------------- 单人世界 ---------------- */
  showWorlds() {
    const worlds = listWorlds();
    const body = el('div', { class: 'worlds-layout' });

    const nameInput = el('input', { class: 'input', placeholder: '世界名称', maxlength: 32, value: '新的世界' });
    const seedInput = el('input', { class: 'input', placeholder: '种子（可选）' });
    const modeSelect = el('select', { class: 'input' },
      el('option', { value: 'survival', text: '生存模式' }),
      el('option', { value: 'creative', text: '创造模式' }),
    );
    const createBtn = this.#btn('创建世界', 'plus', () => {
      const meta = this.app.createWorld({
        name: nameInput.value.trim() || '新的世界',
        seed: seedInput.value.trim(),
        mode: modeSelect.value,
      });
      if (meta) this.app.startWorld(meta);
    });
    const creator = el('div', { class: 'panel create-panel' },
      el('h2', { text: '创建新的世界' }),
      el('div', { class: 'form-grid' },
        this.#field('世界名称', nameInput),
        this.#field('种子', seedInput, '留空则随机生成'),
        this.#field('游戏模式', modeSelect),
      ),
      el('div', { class: 'panel-actions' }, createBtn),
    );

    const list = el('div', { class: 'world-list' });
    if (!worlds.length) {
      list.append(el('div', { class: 'empty-state' },
        el('p', { text: '还没有世界，先创建一个吧。' }),
        el('p', { class: 'muted', text: '世界数据保存在浏览器 localStorage 中。' }),
      ));
    }
    for (const world of worlds) {
      const card = el('div', { class: 'world-card' });
      const info = el('div', { class: 'world-info' },
        el('div', { class: 'world-name', text: world.name }),
        el('div', { class: 'world-meta' },
          this.#tag(world.mode === 'creative' ? '创造' : '生存', 'accent'),
          this.#tag(`种子 ${world.seed}`),
          el('span', { text: `上次游玩 ${timeAgo(world.lastPlayedAt)}` }),
        ),
      );
      const actions = el('div', { class: 'world-actions' });
      const play = this.#btn('进入', 'play', () => this.app.startWorld(world), 'primary small');
      const del = el('button', { class: 'icon-btn danger', title: '删除世界', html: icon('trash', 17) });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('删除世界', `确定删除「${world.name}」？此操作无法撤销。`, { danger: true, okText: '删除' });
        if (ok) {
          this.app.deleteWorld(world.id);
          this.showWorlds();
        }
      });
      actions.append(play, del);
      card.append(info, actions);
      list.append(card);
    }
    body.append(creator, el('div', { class: 'panel list-panel' }, el('h2', { text: '我的世界' }), list));
    this.#mount(this.#screen({
      title: '单人游戏',
      subtitle: '选择一个世界继续冒险',
      body,
      wide: true,
      back: () => this.showMainMenu(),
    }));
  }

  /* ---------------- 多人 ---------------- */
  showMultiplayer() {
    const body = el('div', { class: 'mp-layout' });
    const nameInput = el('input', { class: 'input', placeholder: '房间名称', maxlength: 40, value: `${this.app.profile.name} 的房间` });
    const seedInput = el('input', { class: 'input', placeholder: '种子（可选）' });
    const modeSelect = el('select', { class: 'input' },
      el('option', { value: 'survival', text: '生存模式' }),
      el('option', { value: 'creative', text: '创造模式' }),
    );
    const passwordInput = el('input', { class: 'input', type: 'password', placeholder: '房间密码（可选）' });
    const createBtn = this.#btn('创建并进入', 'plus', () => {
      this.app.createRoom({
        name: nameInput.value.trim() || '未命名房间',
        seed: seedInput.value.trim(),
        mode: modeSelect.value,
        password: passwordInput.value,
      });
    });
    const creator = el('div', { class: 'panel' },
      el('h2', { text: '创建房间' }),
      el('div', { class: 'form-grid two' },
        this.#field('房间名称', nameInput),
        this.#field('种子', seedInput),
        this.#field('模式', modeSelect),
        this.#field('密码', passwordInput, '留空表示公开房间'),
      ),
      el('div', { class: 'panel-actions' },
        createBtn,
        el('span', { class: 'muted small', text: `将加载已启用模组：${this.app.modManager.enabledMods().map((m) => m.name).join('、') || '无'}` }),
      ),
    );

    const addressInput = el('input', { class: 'input', placeholder: 'https://example.com 或 ws://example.com:8081' });
    const joinAddr = this.#btn('连接', 'link', () => {
      const address = addressInput.value.trim();
      if (!address) {
        toast('请输入服务器地址', 'error');
        return;
      }
      this.app.connectAddress(address);
    }, 'ghost');
    const addressPanel = el('div', { class: 'panel' },
      el('h2', { text: '通过地址加入' }),
      el('div', { class: 'inline-form' }, addressInput, joinAddr),
      el('p', { class: 'muted small', text: '支持本站或第三方 Minecraft Web 服务器；ws:// 地址需要对应 WebSocket 服务端。' }),
    );

    const roomList = el('div', { class: 'room-list' });
    roomList.append(el('div', { class: 'loading-line', text: '正在加载房间列表…' }));
    const refresh = el('button', { class: 'icon-btn', title: '刷新', html: icon('refresh', 18) });
    refresh.addEventListener('click', () => this.app.refreshRooms(roomList));
    const roomsPanel = el('div', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: '公开房间' }), refresh),
      roomList,
    );

    body.append(creator, addressPanel, roomsPanel);
    this.#mount(this.#screen({
      title: '多人游戏',
      subtitle: '与好友在同一个方块世界冒险',
      body,
      wide: true,
      back: () => this.showMainMenu(),
    }));
    this.app.refreshRooms(roomList);
  }

  renderRooms(container, rooms, onJoin) {
    container.innerHTML = '';
    if (!rooms || !rooms.length) {
      container.append(el('div', { class: 'empty-state', text: '暂时没有公开房间，创建一个吧。' }));
      return;
    }
    for (const room of rooms) {
      const card = el('div', { class: 'room-card' },
        el('div', { class: 'room-info' },
          el('div', { class: 'room-name' }, room.name,
            room.hasPassword ? el('span', { class: 'lock', title: '需要密码', text: '🔒' }) : null,
          ),
          el('div', { class: 'room-meta' },
            this.#tag(room.mode === 'creative' ? '创造' : '生存', 'accent'),
            el('span', { text: `${room.players}/${room.maxPlayers} 人` }),
            el('span', { text: `房间码 ${room.code}` }),
          ),
        ),
        el('div', { class: 'room-actions' },
          el('button', { class: 'btn small primary', text: '加入', onclick: () => onJoin(room) }),
          el('button', {
            class: 'icon-btn', title: '复制房间码', html: icon('link', 16),
            onclick: async () => {
              await copyText(room.code);
              toast('房间码已复制');
            },
          }),
        ),
      );
      container.append(card);
    }
  }

  showServerRooms(address, rooms) {
    const body = el('div', { class: 'panel' });
    const list = el('div', { class: 'room-list' });
    const create = this.#btn('在该服务器创建房间', 'plus', () => this.app.createRoomOn(address));
    body.append(el('div', { class: 'panel-head' }, el('h2', { text: '房间列表' }), create), list);
    this.renderRooms(list, rooms, (room) => this.app.joinExternalRoom(address, room));
    this.#mount(this.#screen({
      title: '服务器房间',
      subtitle: address,
      body,
      wide: true,
      back: () => this.showServers(),
    }));
  }

  /* ---------------- 服务器 ---------------- */
  async showServers() {
    const body = el('div', { class: 'servers-layout' });
    const nameInput = el('input', { class: 'input', placeholder: '服务器名称', maxlength: 40 });
    const addressInput = el('input', { class: 'input', placeholder: 'https://example.com 或 ws://example.com:8081' });
    const descInput = el('input', { class: 'input', placeholder: '简介（可选）' });
    const addBtn = this.#btn('添加服务器', 'plus', () => {
      if (!this.app.user) {
        toast('请先登录后添加服务器', 'error');
        this.showAuth();
        return;
      }
      this.app.addServer({
        name: nameInput.value.trim(),
        address: addressInput.value.trim(),
        description: descInput.value.trim(),
      }).then(() => this.showServers()).catch(() => {});
    });
    const addPanel = el('div', { class: 'panel' },
      el('h2', { text: '添加自定义服务器' }),
      el('div', { class: 'form-grid' },
        this.#field('名称', nameInput),
        this.#field('地址', addressInput, 'http(s):// 或 ws(s):// 开头'),
        this.#field('简介', descInput),
      ),
      el('div', { class: 'panel-actions' }, addBtn),
    );

    const list = el('div', { class: 'server-list' });
    list.append(el('div', { class: 'loading-line', text: '正在加载服务器…' }));
    body.append(addPanel, el('div', { class: 'panel' }, el('h2', { text: '服务器列表' }), list));
    this.#mount(this.#screen({
      title: '服务器',
      subtitle: '收藏、连接或添加你自己的服务器',
      body,
      wide: true,
      back: () => this.showMainMenu(),
    }));

    try {
      const res = await this.app.api.servers();
      list.innerHTML = '';
      const servers = res.servers || [];
      if (!servers.length) list.append(el('div', { class: 'empty-state', text: '还没有服务器。' }));
      for (const server of servers) {
        const card = el('div', { class: 'server-card' });
        card.append(el('div', { class: 'server-info' },
          el('div', { class: 'server-name' }, server.name,
            server.official ? this.#tag('官方', 'accent') : null,
            server.favorite ? this.#tag('已收藏', 'star') : null,
          ),
          el('div', { class: 'server-address', text: server.address === 'self' ? '本站（同源）' : server.address }),
          server.description ? el('p', { class: 'muted small', text: server.description }) : null,
          el('div', { class: 'server-meta', text: `访问 ${server.visits} 次` }),
        ));
        const actions = el('div', { class: 'server-actions' });
        if (server.address !== 'self') {
          const fav = el('button', { class: 'icon-btn', title: '收藏', html: icon('star', 17) });
          fav.addEventListener('click', () => this.app.favoriteServer(server.id).then(() => this.showServers()));
          actions.append(fav);
        }
        actions.append(el('button', {
          class: 'btn small primary',
          text: server.address === 'self' ? '进入' : '连接',
          onclick: () => this.app.connectServer(server),
        }));
        if (server.own) {
          const del = el('button', { class: 'icon-btn danger', title: '删除', html: icon('trash', 16) });
          del.addEventListener('click', async () => {
            const ok = await confirmDialog('删除服务器', `确定删除「${server.name}」？`, { danger: true, okText: '删除' });
            if (ok) {
              await this.app.deleteServer(server.id);
              this.showServers();
            }
          });
          actions.append(del);
        }
        card.append(actions);
        list.append(card);
      }
    } catch (error) {
      list.innerHTML = '';
      list.append(el('div', { class: 'empty-state', text: error.message || '加载服务器失败' }));
    }
  }

  /* ---------------- 模组 ---------------- */
  async showMods() {
    const body = el('div', { class: 'mods-layout' });
    const fileInput = el('input', { type: 'file', accept: '.zip', style: 'display:none' });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (file) this.app.uploadMod(file);
    });
    const uploadBtn = this.#btn('上传模组', 'upload', () => {
      if (!this.app.user) {
        toast('上传模组需要先登录', 'error');
        this.showAuth();
        return;
      }
      fileInput.click();
    }, 'ghost');
    const reloadBtn = this.#btn('热重载', 'refresh', async () => {
      await this.app.reloadMods();
      this.showMods();
    });
    const head = el('div', { class: 'panel-head' },
      el('h2', { text: '已安装的扩展' }),
      el('div', { class: 'inline-actions' }, reloadBtn, uploadBtn),
    );
    const list = el('div', { class: 'mod-list' });
    list.append(el('div', { class: 'loading-line', text: '正在加载模组…' }));
    const errors = this.app.modManager.errors;
    const errorBox = el('div', { class: 'mod-errors' });
    if (errors && errors.length) {
      for (const message of errors) errorBox.append(el('div', { class: 'mod-error', text: message }));
    }
    const help = el('div', { class: 'panel info-panel' },
      el('h2', { text: '扩展说明' }),
      el('p', { class: 'muted', text: '支持模组（mod）、材质包（resourcepack）与光影包（shaderpack）。上传 zip 包，包内需包含 manifest.json。' }),
      el('div', { class: 'inline-actions' },
        el('button', { class: 'btn ghost small', text: '模组开发指南', onclick: () => this.showDocs('modding') }),
        el('button', { class: 'btn ghost small', text: '下载示例说明', onclick: () => this.showDocs('api') }),
      ),
    );
    body.append(head, errorBox, list, help);
    this.#mount(this.#screen({
      title: '模组中心',
      subtitle: '管理模组、材质包与光影包',
      body,
      wide: true,
      back: () => this.showMainMenu(),
    }));

    try {
      const res = await this.app.api.mods();
      list.innerHTML = '';
      const mods = res.mods || [];
      if (!mods.length) list.append(el('div', { class: 'empty-state', text: '暂无模组。' }));
      for (const mod of mods) {
        const card = el('div', { class: `mod-card ${mod.enabled ? '' : 'disabled'}` });
        const iconBox = el('div', { class: `mod-icon ${mod.type}` }, el('span', { text: TYPE_LABELS[mod.type] || '模组' }));
        const info = el('div', { class: 'mod-info' },
          el('div', { class: 'mod-name' }, mod.name,
            el('span', { class: 'mod-version', text: `v${mod.version}` }),
            mod.builtin ? this.#tag('内置', 'accent') : null,
          ),
          el('p', { class: 'mod-desc', text: mod.description || '暂无描述' }),
          el('div', { class: 'mod-meta' },
            this.#tag(TYPE_LABELS[mod.type] || mod.type),
            el('span', { text: mod.author || '未知作者' }),
            el('span', { text: `API ${mod.apiVersion}` }),
          ),
        );
        const actions = el('div', { class: 'mod-actions' });
        const toggle = el('label', { class: 'switch', title: mod.enabled ? '停用' : '启用' },
          el('input', {
            type: 'checkbox',
            checked: mod.enabled,
            onchange: (event) => this.app.toggleMod(mod.slug, event.target.checked),
          }),
          el('span', { class: 'switch-slider' }),
        );
        actions.append(toggle);
        if (!mod.builtin && mod.own) {
          const del = el('button', { class: 'icon-btn danger', title: '删除', html: icon('trash', 16) });
          del.addEventListener('click', async () => {
            const ok = await confirmDialog('删除模组', `确定删除「${mod.name}」？`, { danger: true, okText: '删除' });
            if (ok) this.app.deleteMod(mod.slug);
          });
          actions.append(del);
        }
        card.append(iconBox, info, actions);
        list.append(card);
      }
    } catch (error) {
      list.innerHTML = '';
      list.append(el('div', { class: 'empty-state', text: error.message || '加载模组失败' }));
    }
  }

  /* ---------------- 设置 ---------------- */
  showSettings(returnTo = null) {
    this.backTo = returnTo;
    const settings = this.app.settings;
    const body = el('div', { class: 'settings-layout' });

    const presetRow = el('div', { class: 'preset-row' });
    for (const [key, preset] of Object.entries(QUALITY_PRESETS)) {
      const card = el('button', {
        class: `preset-card ${settings.quality === key ? 'active' : ''}`,
        onclick: () => {
          this.app.applyQualityPreset(key);
          this.showSettings(returnTo);
        },
      },
      el('b', { text: preset.label }),
      el('span', { text: preset.desc }),
      );
      presetRow.append(card);
    }

    const slider = (label, key, min, max, step, unit = '') => {
      const output = el('span', { class: 'slider-value', text: `${settings[key]}${unit}` });
      const input = el('input', {
        class: 'range',
        type: 'range',
        min,
        max,
        step,
        value: settings[key],
      });
      input.addEventListener('input', () => {
        output.textContent = `${input.value}${unit}`;
      });
      input.addEventListener('change', () => {
        this.app.updateSetting(key, Number(input.value));
      });
      return el('div', { class: 'setting-row' },
        el('div', { class: 'setting-label' }, el('span', { text: label }), output),
        input,
      );
    };

    const toggle = (label, key, hint = '') => {
      const input = el('input', {
        type: 'checkbox',
        checked: !!settings[key],
        onchange: (event) => this.app.updateSetting(key, event.target.checked),
      });
      return el('label', { class: 'setting-row toggle-row' },
        el('div', { class: 'setting-label' }, el('span', { text: label }), hint ? el('small', { text: hint }) : null),
        el('span', { class: 'switch' }, input, el('span', { class: 'switch-slider' })),
      );
    };

    const video = el('div', { class: 'panel settings-panel' },
      el('h2', { text: '画面与性能' }),
      slider('渲染距离', 'renderDistance', 2, 16, 1, ' 区块'),
      slider('分辨率缩放', 'resScale', 0.5, 1.5, 0.05, '×'),
      slider('帧率上限', 'maxFps', 30, 240, 10, ' FPS'),
      slider('视野 FOV', 'fov', 50, 110, 1, '°'),
      toggle('平滑光照', 'smoothLighting'),
      toggle('云层', 'clouds'),
      toggle('粒子效果', 'particles'),
      toggle('后处理与光影', 'postFx', '允许光影包改变画面色调'),
    );

    const control = el('div', { class: 'panel settings-panel' },
      el('h2', { text: '控制与界面' }),
      slider('鼠标灵敏度', 'sensitivity', 0.3, 2.5, 0.1, '×'),
      slider('音量', 'volume', 0, 1, 0.05),
      toggle('显示 FPS', 'showFps'),
      toggle('显示坐标', 'showCoords'),
      toggle('准星', 'crosshair'),
      toggle('视角摇晃', 'viewBob'),
      toggle('反转 Y 轴', 'invertY'),
      el('div', { class: 'panel-actions' },
        el('button', { class: 'btn ghost', text: '恢复默认设置', onclick: () => { this.app.resetSettings(); this.showSettings(returnTo); } }),
      ),
    );

    const nameInput = el('input', { class: 'input', value: this.app.profile.name, maxlength: 16 });
    const skinInput = el('input', { class: 'input color-input', type: 'color', value: this.app.profile.skin });
    const profilePanel = el('div', { class: 'panel settings-panel' },
      el('h2', { text: '玩家资料' }),
      el('div', { class: 'form-grid two' },
        this.#field('玩家名称', nameInput),
        this.#field('皮肤颜色', skinInput),
      ),
      el('div', { class: 'panel-actions' },
        el('button', {
          class: 'btn primary small',
          text: '保存资料',
          onclick: () => {
            this.app.saveProfile(nameInput.value.trim() || 'Steve', skinInput.value);
            toast('玩家资料已保存');
          },
        }),
      ),
    );

    const rendererInfo = el('div', { class: 'panel info-panel' },
      el('h2', { text: '运行信息' }),
      el('p', { class: 'muted', text: `渲染器：WebGL2 · 版本 v${window.MCWEB_VERSION || '1.0.0'} · 服务端：${this.app.api.base || '同源'}` }),
      el('p', { class: 'muted small', text: '提示：降低渲染距离和分辨率缩放可以显著提升帧率。' }),
    );

    body.append(el('div', { class: 'panel' }, el('h2', { text: '画质预设' }), presetRow));
    body.append(video, control, profilePanel, rendererInfo);
    this.#mount(this.#screen({
      title: '设置',
      subtitle: '画质、性能、控制与资料',
      body,
      back: () => {
        if (returnTo === 'pause') this.showPause();
        else this.showMainMenu();
      },
    }));
  }

  /* ---------------- 文档 ---------------- */
  async showDocs(name = 'usage') {
    const sidebar = el('div', { class: 'docs-sidebar' });
    const content = el('div', { class: 'docs-content' }, el('div', { class: 'loading-line', text: '正在加载文档…' }));
    const body = el('div', { class: 'docs-layout' }, sidebar, content);
    this.#mount(this.#screen({
      title: '帮助与文档',
      subtitle: '玩法、部署、模组与联机说明',
      body,
      wide: true,
      back: () => this.showMainMenu(),
    }));

    let docs = [];
    try {
      const res = await this.app.api.docs();
      docs = res.docs || [];
    } catch {
      docs = [
        { name: 'usage', title: '功能使用说明' },
        { name: 'deploy', title: '安装与部署' },
        { name: 'modding', title: '模组开发指南' },
        { name: 'multiplayer', title: '多人联机与开服' },
        { name: 'api', title: 'API 参考' },
        { name: 'faq', title: '常见问题' },
      ];
    }
    sidebar.innerHTML = '';
    for (const doc of docs) {
      const button = el('button', {
        class: `docs-nav ${doc.name === name ? 'active' : ''}`,
        text: doc.title,
        onclick: () => this.showDocs(doc.name),
      });
      sidebar.append(button);
    }
    try {
      let doc = this.docsCache.get(name);
      if (!doc) {
        doc = await this.app.api.doc(name);
        this.docsCache.set(name, doc);
      }
      content.innerHTML = markdownToHtml(doc.markdown || '');
    } catch (error) {
      content.innerHTML = `<div class="empty-state"><p>文档加载失败：${escapeHtml(error.message || '未知错误')}</p><p class="muted">请确认 docs 目录存在且可读。</p></div>`;
    }
  }

  /* ---------------- 暂停 / 死亡 / 加载 ---------------- */
  showPause() {
    const body = el('div', { class: 'pause-body' },
      el('div', { class: 'pause-hint', text: '游戏已暂停' }),
    );
    const actions = el('div', { class: 'pause-actions' },
      this.#btn('继续游戏', 'play', () => this.app.resumeGame(), 'primary big'),
      this.#btn('设置', 'settings', () => this.showSettings('pause'), 'ghost'),
      this.#btn('保存并退出', 'logout', () => this.app.quitToMenu(), 'ghost'),
    );
    const wrap = el('div', { class: 'pause-screen' },
      el('div', { class: 'pause-panel' },
        el('h1', { text: '游戏暂停' }),
        body,
        actions,
      ),
    );
    this.#mount(wrap);
  }

  showDeath(cause = '你倒下了') {
    const wrap = el('div', { class: 'death-screen' },
      el('div', { class: 'death-panel' },
        el('h1', { text: '你死了！' }),
        el('p', { class: 'death-cause', text: cause }),
        el('div', { class: 'pause-actions' },
          this.#btn('重生', 'refresh', () => this.app.respawn(), 'primary big'),
          this.#btn('返回主菜单', 'home', () => this.app.quitToMenu(), 'ghost'),
        ),
      ),
    );
    this.#mount(wrap);
  }

  showLoading(text = '正在连接…') {
    const wrap = el('div', { class: 'loading-screen' },
      el('div', { class: 'loading-panel' },
        el('div', { class: 'spinner' }),
        el('h2', { text }),
        el('p', { class: 'muted', text: '请稍候' }),
      ),
    );
    this.#mount(wrap);
  }

  showAppError(title, message) {
    const wrap = el('div', { class: 'loading-screen' },
      el('div', { class: 'loading-panel' },
        el('h1', { text: title }),
        el('p', { class: 'death-cause', text: message || '发生未知错误' }),
        el('p', { class: 'muted small', text: '建议使用 Chrome / Edge / Firefox 最新版本，并在浏览器设置中开启硬件加速。' }),
        el('div', { class: 'pause-actions' },
          this.#btn('返回主菜单', 'home', () => this.showMainMenu(), 'ghost'),
          this.#btn('重新加载页面', 'refresh', () => location.reload(), 'primary'),
        ),
      ),
    );
    this.#mount(wrap);
  }

  /* ---------------- 登录 / 注册 ---------------- */
  showAuth(mode = 'login') {
    const box = el('div', { class: 'auth-box' });
    const render = (current) => {
      box.innerHTML = '';
      const tabs = el('div', { class: 'tab-bar' },
        el('button', { class: `tab ${current === 'login' ? 'active' : ''}`, text: '登录', onclick: () => render('login') }),
        el('button', { class: `tab ${current === 'register' ? 'active' : ''}`, text: '注册', onclick: () => render('register') }),
      );
      const username = el('input', { class: 'input', placeholder: '用户名（3-20 位）', autocomplete: 'username' });
      const password = el('input', { class: 'input', type: 'password', placeholder: '密码（至少 6 位）', autocomplete: current === 'login' ? 'current-password' : 'new-password' });
      const message = el('p', { class: 'form-error' });
      const submit = el('button', {
        class: 'btn primary block',
        text: current === 'login' ? '登录' : '注册并登录',
        onclick: async () => {
          message.textContent = '';
          try {
            if (current === 'login') await this.app.login(username.value.trim(), password.value);
            else await this.app.register(username.value.trim(), password.value);
            close();
            this.showMainMenu();
          } catch (error) {
            message.textContent = error.message || '操作失败';
          }
        },
      });
      password.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') submit.click();
      });
      box.append(tabs,
        el('p', { class: 'muted small', text: '账号用于上传模组、收藏服务器与同步房间归属，游戏本体不强制登录。' }),
        username, password, message, submit,
      );
    };
    render(mode);
    const close = openModal(box, { title: '账号', size: 'narrow' });
  }
}
