import { el, escapeHtml } from '../core/util.js';
import { openModal } from './common.js';
import { itemIcon } from './icons.js';

export class InventoryUI {
  constructor(app) {
    this.app = app;
    this.game = null;
    this.closeFn = null;
    this.tab = 'inventory';
    this.selectedSlot = null;
    this.onClose = null;
  }

  get isOpen() {
    return !!this.closeFn;
  }

  show(game, onClose = null) {
    if (this.closeFn) return;
    this.game = game;
    this.onClose = onClose;
    this.tab = 'inventory';
    this.selectedSlot = null;
    this.closeFn = openModal(this.#build(), {
      size: 'wide',
      onClose: () => {
        this.closeFn = null;
        this.game = null;
        if (this.onClose) this.onClose();
      },
    });
  }

  hide() {
    if (this.closeFn) this.closeFn();
  }

  #player() {
    return this.game ? this.game.player : null;
  }

  #build() {
    const player = this.#player();
    if (!player) return el('div');
    const root = el('div', { class: 'inventory-ui' });
    const tabBar = el('div', { class: 'tab-bar' },
      el('button', {
        class: `tab ${this.tab === 'inventory' ? 'active' : ''}`,
        text: '物品栏',
        onclick: () => { this.tab = 'inventory'; this.#refresh(); },
      }),
      el('button', {
        class: `tab ${this.tab === 'craft' ? 'active' : ''}`,
        text: '合成',
        onclick: () => { this.tab = 'craft'; this.#refresh(); },
      }),
      player.mode === 'creative' ? el('button', {
        class: `tab ${this.tab === 'creative' ? 'active' : ''}`,
        text: '创造物品',
        onclick: () => { this.tab = 'creative'; this.#refresh(); },
      }) : null,
      el('span', { class: 'tab-hint', text: player.mode === 'creative' ? '创造模式' : '生存模式' }),
    );
    const body = el('div', { class: 'inventory-body' });
    if (this.tab === 'inventory') body.append(this.#inventoryPanel(player));
    else if (this.tab === 'craft') body.append(this.#craftPanel(player));
    else body.append(this.#creativePanel(player));
    root.append(tabBar, body);
    return root;
  }

  #refresh() {
    if (!this.closeFn) return;
    const body = this.closeFnNode();
    if (!body) return;
    body.replaceWith(this.#build());
  }

  closeFnNode() {
    const panel = document.querySelector('#modal-root .modal-body');
    return panel ? panel.firstElementChild : null;
  }

  #inventoryPanel(player) {
    const wrap = el('div', { class: 'inv-wrap' });
    const grid = el('div', { class: 'inv-grid' });
    for (let i = 9; i < 36; i++) grid.append(this.#slot(player, i));
    const hotbar = el('div', { class: 'inv-hotbar' });
    for (let i = 0; i < 9; i++) hotbar.append(this.#slot(player, i));
    const skin = this.app.profile.skin || '#4a90d9';
    const side = el('div', { class: 'inv-side' },
      el('div', { class: 'inv-avatar' },
        el('div', { class: 'inv-avatar-head', style: `background:${skin}` }),
        el('div', { class: 'inv-avatar-body', style: `background:${skin}` }),
      ),
      el('div', { class: 'inv-name', text: this.app.profile.name }),
      el('div', { class: 'inv-stat', html: `<span>生命</span><b>${Math.ceil(player.health)} / 20</b>` }),
      el('div', { class: 'inv-stat', html: `<span>饥饿</span><b>${Math.ceil(player.hunger)} / 20</b>` }),
      el('div', { class: 'inv-stat', html: `<span>模式</span><b>${player.mode === 'creative' ? '创造' : '生存'}</b>` }),
      el('p', { class: 'inv-tip', text: '点击槽位选中，再点击另一个槽位交换物品。' }),
    );
    wrap.append(el('div', { class: 'inv-main' }, grid, hotbar), side);
    return wrap;
  }

  #slot(player, index) {
    const slot = player.inventory.slots[index];
    const node = el('div', {
      class: `inv-slot ${player.inventory.selected === index ? 'active' : ''} ${this.selectedSlot === index ? 'selected' : ''}`,
      title: slot ? (this.app.registry.any(slot.name) || {}).display || slot.name : '',
    });
    if (slot) {
      node.append(itemIcon(this.app.registry, this.app.atlas, slot.name));
      if (slot.count > 1) node.append(el('span', { class: 'slot-count', text: String(slot.count) }));
    }
    node.addEventListener('click', () => this.#clickSlot(index));
    node.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.#clickSlot(index, true);
    });
    return node;
  }

  #clickSlot(index, quick = false) {
    const player = this.#player();
    if (!player) return;
    const slots = player.inventory.slots;
    if (quick) {
      if (slots[index] && index >= 9) {
        for (let i = 0; i < 9; i++) {
          if (!slots[i]) {
            slots[i] = slots[index];
            slots[index] = null;
            break;
          }
        }
      }
      this.#refresh();
      return;
    }
    if (this.selectedSlot === null) {
      if (!slots[index]) return;
      this.selectedSlot = index;
    } else if (this.selectedSlot === index) {
      player.inventory.selected = index < 9 ? index : player.inventory.selected;
      this.selectedSlot = null;
    } else {
      const a = this.selectedSlot;
      [slots[a], slots[index]] = [slots[index], slots[a]];
      this.selectedSlot = null;
    }
    this.#refresh();
  }

  #craftPanel(player) {
    const wrap = el('div', { class: 'craft-panel' });
    const recipes = this.app.registry.recipes;
    const grid = el('div', { class: 'recipe-grid' });
    for (const recipe of recipes) {
      const result = this.app.registry.any(recipe.result.name) || { display: recipe.result.name };
      const canCraft = Object.entries(recipe.ingredients).every(([name, need]) => player.countItem(name) >= need);
      const card = el('div', { class: `recipe-card ${canCraft ? '' : 'disabled'}` });
      const head = el('div', { class: 'recipe-head' },
        itemIcon(this.app.registry, this.app.atlas, recipe.result.name),
        el('div', { class: 'recipe-title' }, el('b', { text: result.display }), el('span', { text: `×${recipe.result.count}` })),
      );
      const ings = el('div', { class: 'recipe-ings' });
      for (const [name, need] of Object.entries(recipe.ingredients)) {
        const info = this.app.registry.any(name) || { display: name };
        const have = player.countItem(name);
        ings.append(el('div', { class: `ingredient ${have >= need ? 'ok' : 'missing'}` },
          itemIcon(this.app.registry, this.app.atlas, name),
          el('span', { text: `${info.display} ${have}/${need}` }),
        ));
      }
      const btn = el('button', {
        class: 'btn small primary',
        text: '合成',
        disabled: !canCraft,
        onclick: () => {
          if (player.craft(recipe)) {
            this.app.audio.play('craft');
            this.app.toast(`已合成 ${result.display} ×${recipe.result.count}`);
            this.#refresh();
          } else {
            this.app.toast('材料不足或背包已满', 'error');
          }
        },
      });
      card.append(head, ings, btn);
      grid.append(card);
    }
    wrap.append(grid);
    return wrap;
  }

  #creativePanel(player) {
    const wrap = el('div', { class: 'creative-panel' });
    const search = el('input', { class: 'input', placeholder: '搜索方块或物品…' });
    const list = el('div', { class: 'creative-grid' });
    const names = [];
    for (const block of this.app.registry.blocks) {
      if (block.name !== 'air') names.push(block.name);
    }
    for (const item of this.app.registry.items.values()) {
      if (!item.isBlock) names.push(item.name);
    }
    const render = (filter = '') => {
      list.innerHTML = '';
      const keyword = filter.trim().toLowerCase();
      for (const name of names) {
        const info = this.app.registry.any(name) || { display: name };
        if (keyword && !info.display.toLowerCase().includes(keyword) && !name.includes(keyword)) continue;
        const cell = el('div', { class: 'creative-item', title: info.display });
        cell.append(itemIcon(this.app.registry, this.app.atlas, name));
        cell.append(el('span', { text: info.display }));
        cell.addEventListener('click', () => {
          const slot = player.inventory.selected;
          const existing = player.inventory.slots[slot];
          const stack = this.app.registry.item(name);
          const count = stack && stack.stack === 1 ? 1 : 64;
          if (!existing || existing.name === name) {
            player.inventory.slots[slot] = { name, count: Math.min(64, (existing ? existing.count : 0) + count) };
          } else {
            const empty = player.inventory.slots.findIndex((s) => !s);
            if (empty >= 0) player.inventory.slots[empty] = { name, count };
            else player.inventory.slots[slot] = { name, count };
          }
          this.app.audio.play('click');
          this.#refresh();
        });
        list.append(cell);
      }
      if (!list.children.length) list.append(el('p', { class: 'empty', text: '没有匹配的物品' }));
    };
    search.addEventListener('input', () => render(search.value));
    wrap.append(search, el('p', { class: 'inv-tip', text: '点击物品放入当前快捷栏槽位。' }), list);
    render();
    return wrap;
  }
}
