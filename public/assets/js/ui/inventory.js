/**
 * 背包 / 合成界面。
 */
import { el, qs } from '../core/util.js';
import { iconFor } from './icons.js';
import { audio } from '../engine/audio.js';

export class InventoryUI {
  constructor(app) {
    this.app = app;
    this.overlay = null;
    this.cursor = null;
    this.cursorEl = null;
    this.game = null;
    this.filter = 'all';
    this.onMove = (e) => this.moveCursor(e);
  }

  isOpen() {
    return !!this.overlay;
  }

  open(game) {
    this.close(false);
    this.game = game;
    const overlay = el('div', { class: 'inv-screen' });
    const win = el('div', { class: 'inv-window' });
    const header = el('div', { class: 'inv-header' }, [
      el('h2', {}, [el('span', { text: '🎒' }), el('span', { text: game.mode === 'creative' ? '创造模式物品栏' : '背包与合成' })]),
      el('button', { class: 'inv-close', text: '✕', onclick: () => this.close() }),
    ]);
    win.appendChild(header);
    const body = el('div', { class: 'inv-body' });
    const left = el('div', { class: 'inv-left' });
    const right = el('div', { class: 'inv-right' });
    body.appendChild(left);
    body.appendChild(right);
    win.appendChild(body);
    overlay.appendChild(win);
    qs('#screen-root').appendChild(overlay);
    this.overlay = overlay;
    this.left = left;
    this.right = right;
    document.addEventListener('mousemove', this.onMove);
    this.refresh();
  }

  close(notify = true) {
    if (!this.overlay) return;
    if (this.cursor) {
      const left = this.game.player.addItem(this.cursor.name, this.cursor.count);
      if (left > 0) this.app.toast('背包已满，部分物品丢失', 'warn');
      this.cursor = null;
    }
    this.removeCursorEl();
    document.removeEventListener('mousemove', this.onMove);
    this.overlay.remove();
    this.overlay = null;
    const game = this.game;
    this.game = null;
    if (notify && game) game.closeInventory();
    else this.app.onInventoryClosed?.();
  }

  refresh() {
    if (!this.overlay || !this.game) return;
    const p = this.game.player;
    const reg = this.game.registry;
    const atlas = this.game.atlas;
    this.left.innerHTML = '';
    this.right.innerHTML = '';

    if (this.game.mode === 'creative') {
      this.left.appendChild(el('p', { class: 'inv-label', text: '创造物品 · 点击获取一组' }));
      const palette = el('div', { class: 'inv-grid', style: { gridTemplateColumns: 'repeat(9, 44px)' } });
      const names = [];
      for (const b of reg.blocks) if (b.name !== 'air' && b.renderType !== 'none') names.push(b.name);
      for (const item of reg.items.values()) names.push(item.name);
      for (const name of names) {
        const slot = el('div', { class: 'slot', title: this.app.itemDisplayName(name) });
        slot.appendChild(el('img', { class: 'item-icon', src: iconFor(reg, atlas, name, 48) }));
        slot.addEventListener('click', () => {
          const def = reg.any(name);
          const count = def?.stack && def.stack <= 1 ? 1 : 64;
          const left = p.addItem(name, count);
          if (left > 0) this.app.toast('背包已满', 'warn');
          audio.uiClick();
          this.app.onInventoryChanged();
          this.refresh();
        });
        palette.appendChild(slot);
      }
      this.left.appendChild(palette);
      this.left.appendChild(el('p', { class: 'inv-label', style: { marginTop: '18px' }, text: '背包' }));
    }

    // 27 格存储
    const storage = el('div', { class: 'inv-grid storage' });
    for (let i = 9; i < 36; i++) {
      storage.appendChild(this.makeSlot(p.inventory.slots[i], i, reg, atlas));
    }
    this.left.appendChild(storage);
    this.left.appendChild(el('p', { class: 'inv-label', text: '快捷栏' }));
    const hotbar = el('div', { class: 'inv-grid' });
    for (let i = 0; i < 9; i++) {
      hotbar.appendChild(this.makeSlot(p.inventory.slots[i], i, reg, atlas));
    }
    this.left.appendChild(hotbar);
    this.left.appendChild(el('p', {
      class: 'inv-hint',
      text: '左键拿起 / 放下整组物品 · 右键拿取一半 · 关闭界面（E）时自动放回背包',
    }));

    // 合成
    if (this.game.mode === 'survival') {
      this.right.appendChild(el('p', { class: 'inv-label', text: '合成配方 · 点击一键合成' }));
      const list = el('div', { class: 'recipe-list' });
      for (const recipe of reg.recipes) {
        const can = p.canCraft(recipe);
        const item = el('div', { class: 'recipe-item' + (can ? '' : ' locked') });
        item.appendChild(el('img', { src: iconFor(reg, atlas, recipe.result.name, 32), alt: recipe.result.name }));
        item.appendChild(el('span', { class: 'ri-name', text: `${this.app.itemDisplayName(recipe.result.name)} ×${recipe.result.count}` }));
        const need = Object.entries(recipe.ingredients).map(([n, c]) => `${this.app.itemDisplayName(n)}×${c}`).join(' + ');
        item.appendChild(el('span', { class: 'ri-need', text: need }));
        item.title = need;
        item.addEventListener('click', () => {
          if (!p.canCraft(recipe)) {
            this.app.toast('材料不足：' + need, 'warn');
            return;
          }
          if (p.craft(recipe)) {
            audio.craft();
            this.app.toast(`合成成功：${this.app.itemDisplayName(recipe.result.name)} ×${recipe.result.count}`, 'success');
            this.app.onInventoryChanged();
            this.refresh();
          }
        });
        list.appendChild(item);
      }
      this.right.appendChild(list);
    } else {
      this.right.appendChild(el('p', { class: 'inv-label', text: '提示' }));
      this.right.appendChild(el('p', {
        class: 'inv-hint',
        text: '创造模式下可以直接从左侧物品栏获取任意方块与物品，无需消耗材料。生存模式需收集材料后在此合成。',
      }));
    }

    this.renderCursor();
  }

  makeSlot(item, index, reg, atlas) {
    const slot = el('div', { class: 'slot' + (item ? '' : ' empty') });
    if (item) {
      slot.appendChild(el('img', { class: 'item-icon', src: iconFor(reg, atlas, item.name, 48), alt: item.name }));
      if (item.count > 1) slot.appendChild(el('span', { class: 'count', text: String(item.count) }));
      slot.title = `${this.app.itemDisplayName(item.name)} ×${item.count}`;
    }
    slot.addEventListener('click', (e) => {
      e.stopPropagation();
      this.clickSlot(index, e.button === 2);
    });
    slot.addEventListener('contextmenu', (e) => { e.preventDefault(); this.clickSlot(index, true); });
    return slot;
  }

  clickSlot(index, rightClick) {
    const p = this.game.player;
    const slots = p.inventory.slots;
    const current = slots[index];
    if (this.cursor && current && current.name === this.cursor.name) {
      const max = p.stackMax(current.name);
      const space = max - current.count;
      const move = Math.min(space, this.cursor.count);
      current.count += move;
      this.cursor.count -= move;
      if (this.cursor.count <= 0) this.cursor = null;
    } else if (this.cursor && !current) {
      const amount = rightClick ? Math.ceil(this.cursor.count / 2) : this.cursor.count;
      slots[index] = { name: this.cursor.name, count: amount };
      this.cursor.count -= amount;
      if (this.cursor.count <= 0) this.cursor = null;
    } else if (!this.cursor && current) {
      if (rightClick && current.count > 1) {
        const take = Math.ceil(current.count / 2);
        this.cursor = { name: current.name, count: take };
        current.count -= take;
      } else {
        this.cursor = { name: current.name, count: current.count };
        slots[index] = null;
      }
    } else if (this.cursor && current) {
      const a = current;
      slots[index] = { name: this.cursor.name, count: this.cursor.count };
      this.cursor = { name: a.name, count: a.count };
    }
    audio.uiClick();
    this.app.onInventoryChanged();
    this.refresh();
  }

  renderCursor() {
    if (!this.cursor) {
      this.removeCursorEl();
      return;
    }
    if (!this.cursorEl) {
      this.cursorEl = el('div', { class: 'cursor-stack' });
      document.body.appendChild(this.cursorEl);
    }
    this.cursorEl.innerHTML = '';
    const img = el('img', { src: iconFor(this.game.registry, this.game.atlas, this.cursor.name, 40) });
    img.style.width = '40px';
    img.style.height = '40px';
    this.cursorEl.appendChild(img);
    if (this.cursor.count > 1) {
      const c = el('span', { class: 'count', text: String(this.cursor.count) });
      c.style.position = 'absolute';
      c.style.right = '0';
      c.style.bottom = '0';
      c.style.fontFamily = 'var(--font-pixel)';
      c.style.fontSize = '10px';
      c.style.textShadow = '1px 1px 0 #000';
      this.cursorEl.appendChild(c);
    }
  }

  removeCursorEl() {
    if (this.cursorEl) {
      this.cursorEl.remove();
      this.cursorEl = null;
    }
  }

  moveCursor(e) {
    if (this.cursorEl) {
      this.cursorEl.style.left = e.clientX + 'px';
      this.cursorEl.style.top = e.clientY + 'px';
    }
  }
}
