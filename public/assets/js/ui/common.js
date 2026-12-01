import { el, qs, escapeHtml } from '../core/util.js';

export function toast(message, type = 'info', ms = 2600) {
  const stack = qs('#global-toasts');
  if (!stack) return;
  const node = el('div', { class: `toast ${type}`, html: `<span class="toast-dot"></span><span>${escapeHtml(message)}</span>` });
  stack.append(node);
  requestAnimationFrame(() => node.classList.add('in'));
  const remove = () => {
    node.classList.remove('in');
    setTimeout(() => node.remove(), 220);
  };
  node.addEventListener('click', remove);
  setTimeout(remove, ms);
}

export function isModalOpen() {
  const root = qs('#modal-root');
  return !!(root && !root.classList.contains('hidden'));
}

export function openModal(content, options = {}) {
  const root = qs('#modal-root');
  if (!root) return () => {};
  root.innerHTML = '';
  const backdrop = el('div', { class: 'modal-backdrop' });
  const panel = el('div', { class: `modal-panel ${options.size || ''}` });
  if (options.title) {
    panel.append(el('div', { class: 'modal-head' },
      el('h3', { text: options.title }),
      el('button', { class: 'icon-btn modal-close', title: '关闭', html: '&times;', onclick: () => close() }),
    ));
  }
  const body = el('div', { class: 'modal-body' });
  if (typeof content === 'string') body.innerHTML = content;
  else if (content) body.append(content);
  panel.append(body);
  if (options.footer) panel.append(el('div', { class: 'modal-foot' }, options.footer));
  root.append(backdrop, panel);
  root.classList.remove('hidden');
  backdrop.addEventListener('click', () => close());
  let closed = false;
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey, true);
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    root.classList.add('hidden');
    root.innerHTML = '';
    if (typeof options.onClose === 'function') options.onClose();
  };
  return close;
}

export function closeModal() {
  const root = qs('#modal-root');
  if (!root) return;
  root.classList.add('hidden');
  root.innerHTML = '';
}

export function confirmDialog(title, message, options = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      close();
      resolve(value);
    };
    const close = openModal(
      el('div', {},
        el('p', { class: 'modal-text', text: message || '' }),
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn ghost', text: options.cancelText || '取消', onclick: () => finish(false) }),
          el('button', {
            class: `btn ${options.danger ? 'danger' : 'primary'}`,
            text: options.okText || '确定',
            onclick: () => finish(true),
          }),
        ),
      ),
      { title, onClose: () => resolve(false) },
    );
  });
}

export function promptDialog(title, message, options = {}) {
  return new Promise((resolve) => {
    const input = el('input', {
      class: 'input',
      type: options.type || 'text',
      value: options.value || '',
      placeholder: options.placeholder || '',
    });
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      close();
      resolve(value);
    };
    const close = openModal(
      el('div', {},
        message ? el('p', { class: 'modal-text', text: message }) : null,
        input,
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn ghost', text: '取消', onclick: () => finish(null) }),
          el('button', { class: 'btn primary', text: options.okText || '确定', onclick: () => finish(input.value) }),
        ),
      ),
      { title, onClose: () => resolve(null) },
    );
    setTimeout(() => input.focus(), 30);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(input.value);
    });
  });
}

export function markdownToHtml(markdown) {
  const lines = escapeHtml(String(markdown || '')).split('\n');
  const out = [];
  let inCode = false;
  let codeLines = [];
  let listType = '';

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = '';
    }
  };

  const inline = (text) => text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inCode) {
        out.push(`<pre class="code"><code>${codeLines.join('\n')}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    if (/^\s*$/.test(line)) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = heading[1].length + 1;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      closeList();
      out.push('<hr>');
      continue;
    }
    if (/^\s*&gt;\s?/.test(line)) {
      closeList();
      out.push(`<blockquote>${inline(line.replace(/^\s*&gt;\s?/, ''))}</blockquote>`);
      continue;
    }
    const ordered = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (ordered) {
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(ordered[2])}</li>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  if (inCode) out.push(`<pre class="code"><code>${codeLines.join('\n')}</code></pre>`);
  closeList();
  return out.join('\n');
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
