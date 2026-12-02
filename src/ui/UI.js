// UI: main menu, HUD, inventory, chat, settings panel.
import { state, set as setSetting } from '../settings/State.js';

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null) continue;
    e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return e;
}

export class Menu {
  constructor({ ui }) { this.ui = ui; }

  _clear() { this.ui.innerHTML = ''; }

  showMain(game) {
    this._clear();
    const panel = el('div', { class: 'panel main-menu', style: {
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.4)', color: 'white', zIndex: 100,
    } },
      el('div', {},
        el('h1', { style: { fontSize: 48, fontFamily: 'monospace', textShadow: '2px 2px 0 #000' } }, 'VOXELCRAFT'),
        el('button', { onclick: () => this._startSinglePlayer(game) }, 'Single Player'),
        el('button', { onclick: () => this._showRoomDialog(game) }, 'Multiplayer'),
        el('button', { onclick: () => this._showMods(game) }, 'Mods'),
        el('button', { onclick: () => this._showSettings(game) }, 'Settings'),
      ),
    );
    this.ui.appendChild(panel);
  }

  _startSinglePlayer(game) {
    this._clear();
    game.player.creative = true;
    game.menu.showPaused = () => this.showMain(game);
    game.player.onGround = false;
    game.engine.renderer.domElement.requestPointerLock();
    game._resumeLoop?.();
  }

  _showRoomDialog(game) {
    this._clear();
    const name = el('input', { placeholder: 'Room name', value: 'My World' });
    const max = el('input', { placeholder: 'Max players (2-8)', value: '8' });
    const status = el('div', {}, '');
    const panel = el('div', { class: 'panel' },
      el('h2', {}, 'Create Room'),
      name, max, status,
      el('button', { onclick: async () => {
        try {
          const room = await game.mp.createRoom({ name: name.value, max: parseInt(max.value, 10) || 8 });
          status.textContent = `room ${room} created — joining…`;
          this._clear();
          game.engine.renderer.domElement.requestPointerLock();
        } catch (e) {
          status.textContent = 'error: ' + e.message;
        }
      } }, 'Create & Join'),
      el('button', { onclick: () => this.showMain(game) }, 'Cancel'),
    );
    this.ui.appendChild(panel);
  }

  _showMods(game) {
    this._clear();
    const list = el('div', { style: { maxHeight: 300, overflow: 'auto' } });
    const registry = game.registry;
    for (const [id, m] of registry.mods.entries()) {
      list.appendChild(el('div', {},
        el('b', {}, `${m.manifest.name} v${m.manifest.version}`),
        ' — ', m.manifest.description ?? '',
      ));
    }
    list.appendChild(el('button', { onclick: async () => {
      const loaded = await game.loader.loadAllSampleMods();
      this._showMods(game);
    } }, 'Load sample mods'));
    const panel = el('div', { class: 'panel' },
      el('h2', {}, 'Mods'),
      list,
      el('button', { onclick: () => this.showMain(game) }, 'Back'),
    );
    this.ui.appendChild(panel);
  }

  _showSettings(game) {
    this._clear();
    const renderDist = el('input', { type: 'range', min: '5', max: '12', value: state.renderDistance.toString() });
    const frameCap = el('input', { type: 'range', min: '0', max: '120', step: '30', value: state.frameCap.toString() });
    const fov = el('input', { type: 'range', min: '45', max: '110', value: state.fov.toString() });
    const bright = el('input', { type: 'range', min: '0.5', max: '2', step: '0.1', value: state.brightness.toString() });
    renderDist.oninput = () => setSetting('renderDistance', parseInt(renderDist.value, 10));
    frameCap.oninput = () => setSetting('frameCap', parseInt(frameCap.value, 10));
    fov.oninput = () => setSetting('fov', parseInt(fov.value, 10));
    bright.oninput = () => setSetting('brightness', parseFloat(bright.value));
    const dayNight = el('input', { type: 'checkbox', checked: state.dayNight ? 'true' : '' });
    dayNight.onchange = () => setSetting('dayNight', dayNight.checked);

    const panel = el('div', { class: 'panel' },
      el('h2', {}, 'Settings'),
      el('label', {}, 'Render distance ', el('span', {}, state.renderDistance.toString()), ' '),
      renderDist,
      el('label', {}, 'Frame cap ', el('span', {}, state.frameCap.toString()), ' fps'),
      frameCap,
      el('label', {}, 'FOV ', el('span', {}, state.fov.toString()), '°'),
      fov,
      el('label', {}, 'Brightness ', el('span', {}, state.brightness.toString())),
      bright,
      el('label', {}, dayNight, ' Day/Night cycle'),
      el('button', { onclick: () => this.showMain(game) }, 'Back'),
    );
    this.ui.appendChild(panel);
  }
}

export class HUD {
  constructor({ ui, player, registry }) {
    this.ui = ui;
    this.player = player;
    this.registry = registry;
    this._build();
  }

  _build() {
    this.root = el('div', { style: {
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
      pointerEvents: 'none', zIndex: 50, color: 'white', fontFamily: 'monospace',
    } });
    // Crosshair
    this.crosshair = el('div', { style: {
      position: 'absolute', left: '50%', top: '50%',
      width: 20, height: 20, margin: -10,
      background: 'rgba(255,255,255,0.7)',
      clipPath: 'polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%)',
    } });
    // Hotbar
    this.hotbar = el('div', { style: {
      position: 'absolute', bottom: 8, left: '50%',
      transform: 'translateX(-50%)',
      display: 'flex', gap: 4, pointerEvents: 'auto',
    } });
    this._slots = [];
    for (let i = 0; i < 9; i++) {
      const s = el('div', { style: {
        width: 36, height: 36, border: '2px solid #333', background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 11, color: '#fff',
      } }, (i + 1).toString());
      s.dataset.slot = i;
      s.onclick = () => this.player.selectSlot(i);
      this.hotbar.appendChild(s);
      this._slots.push(s);
    }
    // Health/hunger bar
    this.bar = el('div', { style: {
      position: 'absolute', bottom: 50, left: '50%', transform: 'translateX(-50%)',
      display: 'flex', gap: 12,
    } },
      el('span', {}, `♥ ${this.player.health.toFixed(0)}`),
      el('span', {}, `🍗 ${this.player.hunger.toFixed(0)}`),
    );
    // Status
    this.status = el('div', { style: {
      position: 'absolute', top: 8, left: 8, fontSize: 12, opacity: 0.8,
    } });
    // Chat log
    this.chatLog = el('div', { style: {
      position: 'absolute', bottom: 90, left: 8, maxWidth: 300,
      fontSize: 12, opacity: 0.9,
    } });
    this.root.appendChild(this.crosshair);
    this.root.appendChild(this.hotbar);
    this.root.appendChild(this.bar);
    this.root.appendChild(this.status);
    this.root.appendChild(this.chatLog);
    this.ui.appendChild(this.root);

    // Refresh hotbar periodically
    setInterval(() => this._refreshHotbar(), 500);
  }

  _refreshHotbar() {
    for (let i = 0; i < 9; i++) {
      const s = this.player.inventory[i];
      const b = s ? this.registry.blockById(s.id) : null;
      this._slots[i].textContent = b?.name ?? (s?.count ? `x${s.count}` : '');
      this._slots[i].style.opacity = s ? '1' : '0.5';
    }
    this.bar.children[0].textContent = `♥ ${Math.ceil(this.player.health).toString()}`;
    this.bar.children[1].textContent = `🍗 ${Math.ceil(this.player.hunger).toString()}`;
  }

  show() { this.root.style.display = 'block'; }
  hide() { this.root.style.display = 'none'; }
  showStatus(msg) { this.status.textContent = msg; }
  showChat(msg) {
    const l = el('div', {}, msg);
    this.chatLog.appendChild(l);
    while (this.chatLog.children.length > 8) this.chatLog.removeChild(this.chatLog.firstChild);
  }
}

export class Settings {
  constructor({ ui, state, engine }) {
    this.ui = ui;
    this.state = state;
    this.engine = engine;
  }
}

export class Chat {
  constructor({ ui }) { this.ui = ui; }
}
