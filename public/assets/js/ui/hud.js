import { el, qs, escapeHtml, clamp } from '../core/util.js';
import { itemIcon } from './icons.js';

export class Hud {
  constructor(app) {
    this.app = app;
    this.root = qs('#hud');
    this.healthBar = qs('#health-bar');
    this.hungerBar = qs('#hunger-bar');
    this.airBar = qs('#air-bar');
    this.hotbar = qs('#hotbar');
    this.chatLog = qs('#chat-log');
    this.chatWrap = qs('#chat-input-wrap');
    this.chatInput = qs('#chat-input');
    this.playerList = qs('#player-list');
    this.debugPanel = qs('#debug-panel');
    this.roomBadge = qs('#room-badge');
    this.fpsBadge = qs('#fps-badge');
    this.selectedName = qs('#selected-block-name');
    this.breakBar = qs('#break-progress');
    this.breakFill = qs('#break-progress-fill');
    this.screenFx = qs('#screen-fx');
    this.crosshair = qs('#crosshair');
    this.hint = qs('#hud-hint');
    this.barCache = '';
    this.hotbarCache = '';
    this.chatOpen = false;
    this.onChatSend = null;
    this.onChatClose = null;
    this.onSelectSlot = null;
    this.fpsTimer = 0;
    this.damageTimer = 0;
    this.bound = false;
  }

  bind(handlers = {}) {
    this.onChatSend = handlers.onChatSend || this.onChatSend;
    this.onChatClose = handlers.onChatClose || this.onChatClose;
    this.onSelectSlot = handlers.onSelectSlot || this.onSelectSlot;
    if (this.bound) return;
    this.bound = true;
    this.hotbar.addEventListener('mousedown', (event) => {
      const slot = event.target.closest('.hot-slot');
      if (!slot) return;
      event.preventDefault();
      const index = Number(slot.dataset.index);
      if (Number.isFinite(index) && this.onSelectSlot) this.onSelectSlot(index);
    });
    this.chatInput.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') {
        const text = this.chatInput.value.trim();
        this.closeChat();
        if (text && this.onChatSend) this.onChatSend(text);
      } else if (event.key === 'Escape') {
        this.closeChat();
      }
    });
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
    this.closeChat(true);
    this.playerList.classList.add('hidden');
  }

  setRoomBadge(text) {
    if (!text) {
      this.roomBadge.classList.add('hidden');
      this.roomBadge.textContent = '';
      return;
    }
    this.roomBadge.classList.remove('hidden');
    this.roomBadge.textContent = text;
  }

  openChat(prefill = '') {
    this.chatOpen = true;
    this.chatWrap.classList.remove('hidden');
    this.chatLog.classList.add('visible');
    this.chatInput.value = prefill;
    setTimeout(() => this.chatInput.focus(), 10);
  }

  closeChat(silent = false) {
    if (!this.chatOpen && this.chatWrap.classList.contains('hidden')) return;
    this.chatOpen = false;
    this.chatWrap.classList.add('hidden');
    this.chatInput.value = '';
    this.chatInput.blur();
    if (!silent && this.onChatClose) this.onChatClose();
  }

  isChatOpen() {
    return this.chatOpen;
  }

  addChat(text, type = '') {
    if (!text) return;
    const line = el('div', { class: `chat-line ${type}`, html: escapeHtml(text) });
    this.chatLog.append(line);
    while (this.chatLog.children.length > 9) this.chatLog.firstChild.remove();
    this.chatLog.classList.add('visible');
    clearTimeout(this.chatTimer);
    this.chatTimer = setTimeout(() => {
      if (!this.chatOpen) this.chatLog.classList.remove('visible');
    }, 9000);
  }

  setBreakProgress(value) {
    if (value === null || value === undefined || value < 0) {
      this.breakBar.classList.add('hidden');
      this.breakFill.style.width = '0%';
      return;
    }
    this.breakBar.classList.remove('hidden');
    this.breakFill.style.width = `${Math.round(clamp(value, 0, 1) * 100)}%`;
  }

  flashDamage() {
    this.screenFx.classList.add('damage');
    clearTimeout(this.damageTimer);
    this.damageTimer = setTimeout(() => this.screenFx.classList.remove('damage'), 240);
  }

  togglePlayerList(force = null) {
    const show = force === null ? this.playerList.classList.contains('hidden') : !!force;
    this.playerList.classList.toggle('hidden', !show);
  }

  update(game, dt = 0) {
    const player = game.player;
    if (!player) return;
    const settings = this.app.settings;

    if (settings.showFps) {
      this.fpsBadge.classList.remove('hidden');
      this.fpsTimer += dt;
      if (this.fpsTimer > 0.4) {
        this.fpsTimer = 0;
        this.fpsBadge.textContent = `${Math.round(game.fps)} FPS`;
      }
    } else {
      this.fpsBadge.classList.add('hidden');
    }

    this.crosshair.classList.toggle('hidden', !settings.crosshair);

    if (this.hint) {
      const locked = !!document.pointerLockElement;
      const blocked = this.app.inventory.isOpen || this.chatOpen || this.app.game?.paused;
      this.hint.textContent = locked || blocked ? '' : '点击画面锁定鼠标 · Esc 暂停 · E 背包 · T 聊天';
    }

    const mode = player.mode === 'creative' ? 'creative' : 'survival';
    const barKey = `${Math.ceil(player.health)}|${Math.ceil(player.hunger)}|${Math.ceil(player.air)}|${mode}`;
    if (barKey !== this.barCache) {
      this.barCache = barKey;
      this.healthBar.innerHTML = this.#pips(player.health, 20, 10, 'heart');
      this.hungerBar.innerHTML = mode === 'creative' ? '' : this.#pips(player.hunger, 20, 10, 'food');
      this.hungerBar.classList.toggle('hidden', mode === 'creative');
      const showAir = player.air < 9.9;
      this.airBar.classList.toggle('hidden', !showAir);
      this.airBar.innerHTML = showAir ? this.#pips(player.air, 10, 10, 'air') : '';
    }

    const inv = player.inventory;
    const sig = inv.slots.slice(0, 9).map((s) => (s ? `${s.name}x${s.count}` : '-')).join(',') + `|${inv.selected}`;
    if (sig !== this.hotbarCache) {
      this.hotbarCache = sig;
      this.#renderHotbar(player);
    }

    const heldName = player.selectedName;
    const targetName = game.target && game.target.block ? game.target.block.display : '';
    const label = targetName || (heldName ? (this.app.registry.any(heldName) || {}).display || heldName : '');
    this.selectedName.textContent = label;

    this.setBreakProgress(game.breakProgress > 0 ? game.breakProgress : null);

    if (game.playerListDirty) {
      game.playerListDirty = false;
      this.#renderPlayerList(game);
    }

    if (settings.showCoords) {
      this.debugPanel.classList.remove('hidden');
      this.debugPanel.textContent = game.debugText || '';
    } else {
      this.debugPanel.classList.add('hidden');
    }
  }

  #pips(value, max, count, kind) {
    const step = max / count;
    let html = '';
    for (let i = 0; i < count; i++) {
      const filled = value - i * step;
      const cls = filled >= step ? 'full' : filled >= step * 0.5 ? 'half' : 'empty';
      html += `<span class="pip ${kind} ${cls}"></span>`;
    }
    return html;
  }

  #renderHotbar(player) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 9; i++) {
      const slot = player.inventory.slots[i];
      const node = el('div', { class: `hot-slot ${player.inventory.selected === i ? 'active' : ''}`, dataset: { index: i } });
      node.append(el('span', { class: 'hot-key', text: String(i + 1) }));
      if (slot) {
        node.append(itemIcon(this.app.registry, this.app.atlas, slot.name));
        if (slot.count > 1) node.append(el('span', { class: 'hot-count', text: String(slot.count) }));
      }
      frag.append(node);
    }
    this.hotbar.innerHTML = '';
    this.hotbar.append(frag);
  }

  #renderPlayerList(game) {
    const selfId = game.transport ? game.transport.playerId : '';
    const players = [{ id: selfId, name: this.app.profile.name, self: true }, ...(game.remotePlayers || [])];
    const rows = players.map((p) => `<div class="player-row ${p.self ? 'self' : ''}"><span class="player-dot"></span>${escapeHtml(p.name || '玩家')}${p.self ? '（你）' : ''}</div>`).join('');
    this.playerList.innerHTML = `<div class="player-list-title">在线玩家 · ${players.length}</div>${rows}`;
  }
}
