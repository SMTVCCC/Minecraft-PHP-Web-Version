/**
 * 通用 UI 组件：Toast、模态框、屏幕外壳、Markdown 渲染。
 */
import { el, escapeHtml, qs } from '../core/util.js';

/* ---------------- Toast ---------------- */
let toastRoot = null;
function ensureToastRoot() {
  if (!toastRoot) {
    toastRoot = qs('#global-toasts');
    if (!toastRoot) {
      toastRoot = el('div', { id: 'global-toasts', class: 'toast-stack' });
      toastRoot.style.position = 'fixed';
      toastRoot.style.zIndex = '160';
      document.getElementById('app')?.appendChild(toastRoot);
    }
  }
  return toastRoot;
}

export function toast(message, type = 'info', duration = 2800) {
  const root = ensureToastRoot();
  const icons = { info: 'ℹ️', success: '✅', error: '⛔', warn: '⚠️' };
  const node = el('div', { class: `toast ${type}` }, [
    el('span', { text: icons[type] || icons.info }),
    el('span', { text: String(message) }),
  ]);
  root.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 260);
  }, duration);
}

/* ---------------- Modal ---------------- */
let activeModal = null;
let activeModalClose = null;

export function closeModal() {
  if (activeModalClose) activeModalClose();
}

/**
 * 打开模态框。
 * @returns {close:Function, root:HTMLElement}
 */
export function openModal({ title = '', subtitle = '', body = null, actions = [], wide = false, onClose = null, closable = true }) {
  const root = qs('#modal-root');
  root.innerHTML = '';
  root.classList.remove('hidden');
  const modal = el('div', { class: 'modal' + (wide ? ' wide' : '') });
  const head = el('div', {}, [
    el('h2', { text: title }),
    subtitle ? el('p', { class: 'modal-sub', text: subtitle }) : null,
  ]);
  modal.appendChild(head);
  if (body) {
    const content = el('div', { class: 'modal-body' });
    content.appendChild(typeof body === 'string' ? el('div', { html: body }) : body);
    modal.appendChild(content);
  }
  const footer = el('div', { class: 'modal-actions' });
  const close = (value) => {
    root.classList.add('hidden');
    root.innerHTML = '';
    activeModal = null;
    activeModalClose = null;
    onClose?.(value);
  };
  for (const action of actions) {
    const btn = el('button', {
      class: 'mc-btn ' + (action.class || ''),
      text: action.label,
      onclick: () => {
        if (action.onClick) {
          const result = action.onClick(close, modal);
          if (result === false) return;
        }
        if (action.close !== false) close(action.value);
      },
    });
    footer.appendChild(btn);
  }
  if (!actions.length) {
    footer.appendChild(el('button', { class: 'mc-btn', text: '关闭', onclick: () => close() }));
  }
  modal.appendChild(footer);
  root.appendChild(modal);
  activeModal = modal;
  activeModalClose = close;
  // 点击遮罩关闭
  root.onclick = (e) => {
    if (e.target === root && closable) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && closable) {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  const oldClose = close;
  activeModalClose = (v) => {
    document.removeEventListener('keydown', onKey, true);
    oldClose(v);
  };
  return { close: activeModalClose, root: modal };
}

export function confirmDialog(title, message, okText = '确认', danger = false) {
  return new Promise((resolve) => {
    openModal({
      title,
      body: el('p', { style: { color: 'var(--text-dim)', lineHeight: '1.7', margin: '0' }, text: message }),
      actions: [
        { label: '取消', class: 'ghost', value: false },
        { label: okText, class: danger ? 'danger' : 'primary', value: true },
      ],
      onClose: (v) => resolve(!!v),
    });
  });
}

/* ---------------- 屏幕外壳 ---------------- */
export function screenShell({ title, subtitle = '', icon = '', onBack = null, actions = [], className = '' }) {
  const root = el('div', { class: 'screen ' + className });
  root.appendChild(el('div', { class: 'screen-bg' }));
  const header = el('div', { class: 'screen-header' });
  if (onBack) {
    header.appendChild(el('button', { class: 'back-btn', onclick: onBack }, ['← 返回']));
  }
  header.appendChild(el('div', { class: 'screen-title' }, [
    el('h1', {}, [icon ? el('span', { text: icon }) : null, el('span', { text: title })]),
    subtitle ? el('p', { text: subtitle }) : null,
  ]));
  const actionWrap = el('div', { class: 'screen-actions' });
  for (const a of actions) {
    actionWrap.appendChild(el('button', {
      class: 'mc-btn small ' + (a.class || ''),
      text: a.label,
      onclick: a.onClick,
    }));
  }
  if (actions.length) header.appendChild(actionWrap);
  root.appendChild(header);
  const body = el('div', { class: 'screen-body' });
  body.appendChild(el('div', { class: 'screen-inner' }));
  root.appendChild(body);
  return { root, body: body.firstChild, bodyOuter: body, header, actionWrap };
}

export function emptyState(icon, title, desc, action = null) {
  const wrap = el('div', { class: 'empty-state' }, [
    el('div', { class: 'big-ico', text: icon }),
    el('h3', { text: title }),
    desc ? el('p', { text: desc }) : null,
    action || null,
  ]);
  return wrap;
}

/* ---------------- Markdown ---------------- */
export function renderMarkdown(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inCode = false;
  let codeLang = '';
  let codeLines = [];
  let listType = null;
  let inTable = false;
  let tableRows = [];

  const flushList = () => {
    if (listType) {
      html += `</${listType}>`;
      listType = null;
    }
  };
  const flushTable = () => {
    if (!inTable) return;
    inTable = false;
    if (tableRows.length) {
      html += '<table><thead><tr>';
      for (const cell of tableRows[0]) html += `<th>${inline(cell)}</th>`;
      html += '</tr></thead><tbody>';
      for (let i = 2; i < tableRows.length; i++) {
        html += '<tr>';
        for (const cell of tableRows[i]) html += `<td>${inline(cell)}</td>`;
        html += '</tr>';
      }
      html += '</tbody></table>';
    }
    tableRows = [];
  };
  const inline = (s) => {
    let out = escapeHtml(s);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return out;
  };

  for (const raw of lines) {
    const line = raw;
    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLang = line.trim().slice(3);
        codeLines = [];
      } else {
        inCode = false;
        html += `<pre><code class="lang-${escapeHtml(codeLang)}">${escapeHtml(codeLines.join('\n'))}</code></pre>`;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushList();
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      tableRows.push(cells);
      inTable = true;
      continue;
    }
    flushTable();
    if (/^\s*$/.test(line)) {
      flushList();
      continue;
    }
    if (/^\s*###\s+/.test(line)) {
      flushList();
      html += `<h3>${inline(line.replace(/^\s*###\s+/, ''))}</h3>`;
      continue;
    }
    if (/^\s*##\s+/.test(line)) {
      flushList();
      html += `<h2>${inline(line.replace(/^\s*##\s+/, ''))}</h2>`;
      continue;
    }
    if (/^\s*#\s+/.test(line)) {
      flushList();
      html += `<h1>${inline(line.replace(/^\s*#\s+/, ''))}</h1>`;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushList();
      html += `<blockquote>${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      if (listType !== 'ul') {
        flushList();
        html += '<ul>';
        listType = 'ul';
      }
      html += `<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`;
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      if (listType !== 'ol') {
        flushList();
        html += '<ol>';
        listType = 'ol';
      }
      html += `<li>${inline(line.replace(/^\s*\d+\.\s+/, ''))}</li>`;
      continue;
    }
    if (/^\s*---\s*$/.test(line)) {
      flushList();
      html += '<hr>';
      continue;
    }
    flushList();
    html += `<p>${inline(line)}</p>`;
  }
  flushList();
  flushTable();
  if (inCode && codeLines.length) html += `<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`;
  return html;
}

/* ---------------- 其他 ---------------- */
export function tag(text, cls = '') {
  return el('span', { class: 'tag ' + cls, text });
}

export function initials(name) {
  const s = String(name || '?').trim();
  return s ? s.slice(0, 2).toUpperCase() : '?';
}

export function loadingSpinner(label = '加载中…') {
  return el('div', { class: 'loading-inline' }, [el('span', { class: 'spinner' }), el('span', { text: label })]);
}

export function debounce(fn, ms = 300) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
