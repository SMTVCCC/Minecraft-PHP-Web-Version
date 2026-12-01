/**
 * 游戏内 HUD：血条、饥饿、快捷栏、聊天、玩家列表、暂停 / 死亡界面。
 */
import { el, qs, escapeHtml } from '../core/util.js';
import { iconFor } from './icons.js';

const HEART_SVG = `<svg viewBox="0 0 16 16"><path d="M3 2h3v1h1v1h2V3h1V2h3v1h1v1h1v4h-1v2h-1v2h-1v1h-1v1h-1v1H8v1H6v-1H5v-1H4v-1H3v-2H2V8H1V4h1V3h1z" fill="currentColor"/></svg>`;
const FOOD_SVG = `<svg viewBox="0 0 16 16"><path d="M4 1h5v3h1v1h1v1h1v4h-1v2h-1v1h-1v2H6v-2H5v-1H4v-2H3V4h1z" fill="currentColor"/></svg>`;
const AIR_SVG = `<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6" cy="6" r="1.4" fill="currentColor"/></svg>`;

export class Hud {
  constructor(app) {
    this.app = app;
    this.root = qs('#hud');
    this.chatLog = qs('#chat-log');
    this.chatWrap = qs('#chat-input-wrap');
    this.chatInput = qs('#chat-input');
    this.hotbarEl = qs('#hotbar');
    this.healthEl = qs('#health-bar');
    this.hungerEl = qs('#hunger-bar');
    this.airEl = qs('#air-bar');
    this.selectedName = qs('#selected-block-name');
    this.roomBadge = qs('#room-badge');
    this.debugEl = qs('#debug-panel');
    this.fpsPill = qs('#fps-pill');
    this.fpsValue = qs('#fps-value');
    this.playerListEl = qs('#player-list');
    this.nameTagRoot = qs('#name-tags');
    this.toastRoot = qs('#toast-root');
    this.screenFx = qs('#screen-fx');
    this.crosshairEl = qs('#crosshair');
    this.hudVisible = true;
    this.lastHotbarSig = '';
    this.breakBar = null;
    this.chatLines = [];
    this.chatInputOpen = false;
    this.playerListVisible = false;
    this.initBars();
    this.initChat();
    this.initButtons();
    this.createBreakBar();
  }

  initBars() {
    this.healthEl.innerHTML = '';
    this.hungerEl.innerHTML = '';
    this.airEl.innerHTML = '';
    this.healthPips = [];
    this.hungerPips = [];
    for (let i = 0; i < 10; i++) {
      const pip = this.#pip(HEART_SVG, '#e04b4b');
      this.healthPips.push(pip);
      this.healthEl.appendChild(pip.el);
    }
    for (let i = 0; i < 10; i++) {
      const pip = this.#pip(FOOD_SVG, '#c98a3c');
      this.hungerPips.push(pip);
      this.hungerEl.appendChild(pip.el);
    }
    for (let i = 0; i < 10; i++) {
      const pip = this.#pip(AIR_SVG, '#7fd0ff', true);
      this.airEl.appendChild(pip.el);
    }
  }

  #pip(svg, color, outline = false) {
    const elWrap = el('div', { class: 'pip' });
    elWrap.innerHTML = `<div class="pip-empty" style="color:#2b2b2b">${svg}</div><div class="pip-fill" style="color:${color}">${svg}</div>`;
    return { el: elWrap, fill: elWrap.querySelector('.pip-fill') };
  }

  initChat() {
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.chatInput.value.trim();
        this.chatInput.value = '';
        this.closeChatInput();
        if (text) this.app.onChatSubmit(text);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeChatInput();
        this.app.onChatCancel?.();
      }
    });
  }

  initButtons() {
    qs('#btn-hud-menu')?.addEventListener('click', () => this.app.pauseGame());
    qs('#btn-hud-players')?.addEventListener('click', () => this.togglePlayerList());
    this.root.addEventListener('keydown', (e) => e.stopPropagation());
  }

  createBreakBar() {
    const cross = qs('#crosshair');
    if (!cross) return;
    this.breakBar = el('div', { class: 'break-progress' }, [el('div', { class: 'break-progress-fill' })]);
    cross.appendChild(this.breakBar);
    this.breakFill = this.breakBar.firstChild;
  }

  show() {
    this.root.classList.remove('hidden');
    this.root.setAttribute('aria-hidden', 'false');
  }

  hide() {
    this.root.classList.add('hidden');
    this.root.setAttribute('aria-hidden', 'true');
  }

  setHudVisible(visible) {
    this.hudVisible = visible;
    this.root.style.opacity = visible ? '1' : '0';
  }

  setGame(game) {
    this.game = game;
  }

  update(data) {
    if (!this.game) return;
    const hotbarSig = data.slots.map((s) => (s ? s.name + s.count : '-')).join(',') + '|' + data.selected;
    if (hotbarSig !== this.lastHotbarSig) {
      this.lastHotbarSig = hotbarSig;
      this.renderHotbar(data.slots, data.selected);
    }
    this.updateBars(data);
    if (this.selectedName) this.selectedName.textContent = data.targetName || (data.slots[data.selected] ? this.app.itemDisplayName(data.slots[data.selected].name) : '空手');
    if (this.roomBadge) {
      this.roomBadge.textContent = data.roomCode ? `房间 ${data.roomCode} · ${data.players}人` : '';
      this.roomBadge.classList.toggle('hidden', !data.roomCode);
    }
    const showFps = this.app.settings.showFps || this.app.settings.showDebug;
    this.fpsPill?.classList.toggle('hidden', !showFps);
    if (this.fpsValue) this.fpsValue.textContent = data.fps;
    this.debugEl.classList.toggle('hidden', !this.app.settings.showDebug);
    if (this.app.settings.showDebug) this.renderDebug(data);
    if (data.breakProgress !== undefined) this.setBreakProgress(data.breakProgress);
    if (this.playerListVisible) this.renderPlayerList(data);
    if (this.crosshairEl) this.crosshairEl.style.display = this.app.settings.crosshair === false ? 'none' : '';
  }

  updateBars(data) {
    const health = Math.max(0, Math.min(20, data.health));
    const hunger = Math.max(0, Math.min(20, data.hunger));
    this.healthPips.forEach((p, i) => {
      const v = health - i * 2;
      p.fill.style.width = v >= 2 ? '100%' : v >= 1 ? '50%' : '0%';
    });
    this.hungerPips.forEach((p, i) => {
      const v = hunger - i * 2;
      p.fill.style.width = v >= 2 ? '100%' : v >= 1 ? '50%' : '0%';
    });
    const air = Math.max(0, Math.min(10, data.air));
    this.airEl.style.display = air < 9.9 ? '' : 'none';
    const airPips = this.airEl.children;
    for (let i = 0; i < airPips.length; i++) {
      airPips[i].style.opacity = air > i ? '1' : '0.15';
    }
    this.healthEl.style.display = data.mode === 'creative' ? 'none' : '';
    this.hungerEl.style.display = data.mode === 'creative' ? 'none' : '';
  }

  renderHotbar(slots, selected) {
    if (!this.game) return;
    this.hotbarEl.innerHTML = '';
    slots.forEach((item, i) => {
      const slot = el('div', { class: 'slot' + (item ? '' : ' empty') + (i === selected ? ' active' : '') });
      slot.appendChild(el('span', { class: 'slot-key', text: String(i + 1) }));
      if (item) {
        const img = el('img', { class: 'item-icon', src: iconFor(this.game.registry, this.game.atlas, item.name, 48), alt: item.name });
        slot.appendChild(img);
        if (item.count > 1) slot.appendChild(el('span', { class: 'count', text: String(item.count) }));
      }
      slot.addEventListener('click', () => {
        if (!this.game) return;
        this.game.player.setSelected(i);
        this.app.onHotbarChange?.();
      });
      this.hotbarEl.appendChild(slot);
    });
  }

  renderDebug(data) {
    const [x, y, z] = data.coords;
    const time = data.dayTime;
    const hh = String(Math.floor(time * 24)).padStart(2, '0');
    const mm = String(Math.floor((time * 24 % 1) * 60)).padStart(2, '0');
    const dirs = ['北 -Z', '东 +X', '南 +Z', '西 -X'];
    const yaw = this.game?.player.yaw || 0;
    const idx = Math.round(((yaw / (Math.PI / 2)) % 4 + 4)) % 4;
    const lines = [
      `<b>Minecraft Web</b> v${window.MCWEB_VERSION || '1.0.0'}`,
    ];
    if (this.app.settings.showCoords !== false) {
      lines.push(`XYZ: ${x.toFixed(2)} / ${y.toFixed(2)} / ${z.toFixed(2)}`);
    }
    lines.push(
      `区块: ${Math.floor(x / 16)}, ${Math.floor(z / 16)}  |  朝向: ${dirs[idx]}`,
      `生物群系: ${this.game?.world.sampler.column(Math.floor(x), Math.floor(z)).biome || '-'}`,
      `时间: ${hh}:${mm}  |  模式: ${data.mode === 'creative' ? '创造' : '生存'}`,
      `FPS: ${data.fps}  |  区块: ${data.visibleChunks}/${data.chunkCount}`,
      `绘制: ${data.drawCalls}  |  三角面: ${(data.triangles / 1000).toFixed(1)}k`,
      `房间: ${data.roomCode || '单人'}  |  玩家: ${data.players}`,
      `已加载模组: ${this.app?.modManager?.enabledMods.length ?? 0}`,
    );
    this.debugEl.innerHTML = lines.join('\n');
  }

  setBreakProgress(p) {
    if (!this.breakBar) return;
    this.breakBar.style.opacity = p > 0 ? '1' : '0';
    this.breakFill.style.width = Math.round(p * 100) + '%';
  }

  pushChat({ text, who, cls = '' }) {
    const line = el('div', { class: 'line ' + cls });
    if (who) {
      line.appendChild(el('span', { class: 'who', text: who + ': ' }));
      line.appendChild(document.createTextNode(text));
    } else {
      line.textContent = text;
    }
    this.chatLog.appendChild(line);
    this.chatLines.push({ el: line, at: Date.now() });
    if (this.chatLines.length > 30) {
      const old = this.chatLines.shift();
      old.el.remove();
    }
    setTimeout(() => {
      if (!this.chatLines.some((l) => l.el === line)) return;
      line.classList.add('fade');
      setTimeout(() => line.remove(), 420);
      this.chatLines = this.chatLines.filter((l) => l.el !== line);
    }, 12000);
  }

  openChatInput(prefix = '') {
    this.chatInputOpen = true;
    this.chatWrap.classList.remove('hidden');
    this.chatInput.value = prefix;
    setTimeout(() => {
      this.chatInput.focus();
      const len = this.chatInput.value.length;
      this.chatInput.setSelectionRange(len, len);
    }, 10);
  }

  closeChatInput() {
    this.chatInputOpen = false;
    this.chatWrap.classList.add('hidden');
    this.chatInput.blur();
    this.chatInput.value = '';
    this.app.onChatClosed?.();
  }

  togglePlayerList(force) {
    this.playerListVisible = force !== undefined ? force : !this.playerListVisible;
    this.playerListEl.classList.toggle('hidden', !this.playerListVisible);
    if (this.playerListVisible && this.game) {
      this.renderPlayerList({ roomCode: this.game.roomCode, players: this.game.remotePlayers.length + 1 });
    }
  }

  renderPlayerList() {
    if (!this.game) return;
    const rows = [];
    rows.push(el('div', { class: 'pl-row' }, [
      el('span', { class: 'pl-color', style: { background: '#9bd44a' } }),
      el('span', { text: this.game.playerName || this.app.profile.name || '我' }),
      el('span', { class: 'pl-me', text: '（我）' }),
    ]));
    for (const p of this.game.remotePlayers) {
      rows.push(el('div', { class: 'pl-row' }, [
        el('span', { class: 'pl-color', style: { background: '#4aa3ff' } }),
        el('span', { text: p.name }),
      ]));
    }
    this.playerListEl.innerHTML = '';
    this.playerListEl.appendChild(el('h4', { text: `在线玩家 · ${rows.length}` }));
    for (const r of rows) this.playerListEl.appendChild(r);
  }

  flashDamage() {
    this.screenFx.classList.remove('damage');
    void this.screenFx.offsetWidth;
    this.screenFx.classList.add('damage');
    setTimeout(() => this.screenFx.classList.remove('damage'), 450);
  }

  setUnderwater(on) {
    this.screenFx.classList.toggle('underwater', !!on);
  }

  /* ---------------- 暂停 ---------------- */
  showPause({ roomCode = null, onResume, onSettings, onExit, onCopyRoom, onDisconnect }) {
    this.hidePause();
    const overlay = el('div', { class: 'pause-screen', id: 'pause-screen' });
    const card = el('div', { class: 'pause-card card' });
    card.appendChild(el('h2', { text: '游戏暂停' }));
    card.appendChild(el('p', { class: 'pause-sub', text: roomCode ? `房间 ${roomCode} · 联机中` : '单人游戏' }));
    const actions = el('div', { class: 'pause-actions' });
    actions.appendChild(el('button', { class: 'mc-btn primary', text: '继续游戏', onclick: onResume }));
    actions.appendChild(el('button', { class: 'mc-btn', text: '设置', onclick: onSettings }));
    if (roomCode && onCopyRoom) actions.appendChild(el('button', { class: 'mc-btn ghost', text: '复制房间号 / 邀请好友', onclick: onCopyRoom }));
    if (roomCode) actions.appendChild(el('button', { class: 'mc-btn ghost', text: '保存并退出到主菜单', onclick: onExit }));
    else actions.appendChild(el('button', { class: 'mc-btn ghost', text: '保存并退出到主菜单', onclick: onExit }));
    if (onDisconnect) actions.appendChild(el('button', { class: 'mc-btn danger small', text: '断开连接', onclick: onDisconnect }));
    card.appendChild(actions);
    card.appendChild(el('div', { class: 'pause-stats' }, [
      el('span', { text: '按 Esc 返回游戏' }),
    ]));
    overlay.appendChild(card);
    qs('#screen-root').appendChild(overlay);
    this.pauseOverlay = overlay;
  }

  hidePause() {
    if (this.pauseOverlay) {
      this.pauseOverlay.remove();
      this.pauseOverlay = null;
    }
  }

  /* ---------------- 死亡 ---------------- */
  showDeath(cause, onRespawn, onExit) {
    this.hideDeath();
    const overlay = el('div', { class: 'pause-screen', id: 'death-screen' });
    const card = el('div', { class: 'pause-card card' });
    card.appendChild(el('h2', { text: '你死了！', style: { color: '#ff8c8c' } }));
    card.appendChild(el('p', { class: 'pause-sub', text: cause ? `死因：${cause}` : '' }));
    const actions = el('div', { class: 'pause-actions' });
    actions.appendChild(el('button', { class: 'mc-btn primary', text: '重生', onclick: onRespawn }));
    actions.appendChild(el('button', { class: 'mc-btn ghost', text: '返回主菜单', onclick: onExit }));
    card.appendChild(actions);
    overlay.appendChild(card);
    qs('#screen-root').appendChild(overlay);
    this.deathOverlay = overlay;
  }

  hideDeath() {
    if (this.deathOverlay) {
      this.deathOverlay.remove();
      this.deathOverlay = null;
    }
  }

  /* ---------------- 加载 ---------------- */
  showLoading(title = '加载中…', subtitle = '') {
    this.hideLoading();
    const overlay = el('div', { class: 'pause-screen', id: 'loading-screen' });
    const card = el('div', { class: 'pause-card card' }, [
      el('h2', { text: title }),
      el('p', { class: 'pause-sub', text: subtitle }),
      el('div', { class: 'boot-bar', style: { margin: '0 auto', width: '80%' } }, [
        el('div', { class: 'boot-bar-fill', id: 'loading-bar', style: { width: '8%' } }),
      ]),
      el('p', { class: 'boot-status', id: 'loading-status', text: '准备中…' }),
    ]);
    overlay.appendChild(card);
    qs('#screen-root').appendChild(overlay);
    this.loadingOverlay = overlay;
  }

  updateLoading(progress, text) {
    const bar = qs('#loading-bar');
    const status = qs('#loading-status');
    if (bar) bar.style.width = Math.round(Math.max(0.03, Math.min(1, progress)) * 100) + '%';
    if (status && text) status.textContent = text;
  }

  hideLoading() {
    if (this.loadingOverlay) {
      this.loadingOverlay.remove();
      this.loadingOverlay = null;
    }
  }

  getNameTagRoot() {
    return this.nameTagRoot;
  }

  clearChat() {
    this.chatLog.innerHTML = '';
    this.chatLines = [];
  }
}
