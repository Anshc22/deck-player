'use strict';
const root = document.getElementById('playQueueModal');
const modal = root.querySelector('.pq-modal');
const list = root.querySelector('.pq-list');
const metaEl = root.querySelector('.pq-meta');
const statusEl = root.querySelector('.pq-status');
const input = document.getElementById('playQueueAddInput');
const addBtn = document.getElementById('playQueueAddBtn');
const autoCb = document.getElementById('playQueueAutoplay');
const selBar = root.querySelector('.pq-sel-bar');
const selCount = root.querySelector('.pq-sel-count');
const previewEl = root.querySelector('.pq-preview');
const previewThumb = root.querySelector('.pq-preview-thumb');
const previewTitle = root.querySelector('.pq-preview-title');
const previewMeta = root.querySelector('.pq-preview-meta');
const previewWatch = root.querySelector('.pq-preview-watch');
const previewBar = root.querySelector('.pq-preview-bar');
const previewBarFill = previewBar ? previewBar.querySelector('i') : null;
const previewUrl = root.querySelector('.pq-preview-url');
const actions = root.querySelector('.actions');

let token = '';
let lastSig = '';
let lastItems = [];
let previewItemId = '';
let dragRowIdx = -1;
let selected = new Set();
const selRange = window.DeckRangeSelection ? window.DeckRangeSelection.create() : null;
const send = (action, value = {}) => window.playQueueWindow.action({ action, token, ...value });

function extractDropEntries(dt) {
  const out = [];
  if (!dt) return out;
  try {
    const catRaw = dt.getData('application/x-deck-category-items');
    if (catRaw) {
      const arr = JSON.parse(catRaw);
      if (Array.isArray(arr)) for (const x of arr) if (x && x.url) out.push({ url: String(x.url), label: String(x.title || x.label || '') });
    }
  } catch (_) {}
  if (!out.length) {
    const deckUrl = dt.getData('application/x-deck-url') || dt.getData('application/x-deck-queue') || dt.getData('application/x-deck-fav') || dt.getData('application/x-deck-recent');
    if (deckUrl && deckUrl.trim()) out.push({ url: deckUrl.trim(), label: '' });
  }
  if (!out.length) {
    const txt = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    const lines = txt.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#') && /^(https?:\/\/|file:\/\/|[a-zA-Z]:[\\/])/.test(s));
    for (const u of lines) out.push({ url: u, label: '' });
  }
  if (!out.length && dt.files && dt.files.length) {
    for (const f of dt.files) {
      const p = (window.playQueueWindow && typeof window.playQueueWindow.pathForFile === 'function' ? window.playQueueWindow.pathForFile(f) : '') || f.path || '';
      if (p) out.push({ url: p, label: f.name || p });
    }
  }
  return out;
}

function showPreview(item) {
  if (!item) { previewItemId = ''; previewEl.hidden = true; return; }
  previewItemId = item.id || '';
  previewEl.hidden = false;
  if (item.thumb) { previewThumb.src = item.thumb; previewThumb.hidden = false; }
  else { previewThumb.hidden = true; }
  previewTitle.textContent = item.label || item.url;
  previewMeta.textContent = [item.channel, item.duration, item.views, item.uploaded].filter(Boolean).join(' · ') || item.sub || '';
  if (previewWatch) {
    previewWatch.textContent = item.watchedText || '';
    previewWatch.classList.toggle('done', !!item.watchedDone);
  }
  if (previewBar && previewBarFill) {
    const hasPct = typeof item.watchedPct === 'number' && item.watchedPct > 0;
    previewBar.hidden = !hasPct;
    previewBar.classList.toggle('done', !!item.watchedDone);
    if (hasPct) previewBarFill.style.width = Math.max(0, Math.min(100, item.watchedPct)) + '%';
  }
  previewUrl.textContent = item.url || '';
}
if (list) list.addEventListener('mouseleave', () => showPreview(null));
document.addEventListener('mouseleave', () => showPreview(null));
window.addEventListener('blur', () => showPreview(null));

function syncSelUi() {
  root.classList.toggle('pq-has-sel', selected.size > 0);
  selBar.hidden = !selected.size;
  selCount.textContent = selected.size + ' selected';
  for (const cb of list.querySelectorAll('.pq-sel')) cb.checked = selected.has(cb.dataset.pqId);
}

function render(state) {
  if (!state) return;
  token = state.token || token;
  for (const [name, value] of Object.entries(state.theme || {})) {
    if (/^--[\w-]+$/.test(name)) document.documentElement.style.setProperty(name, value);
  }
  metaEl.textContent = state.meta || 'Manual queue';
  statusEl.textContent = state.status || '';
  autoCb.checked = !!state.autoplay;

  const items = Array.isArray(state.items) ? state.items : [];
  lastItems = items;
  const valid = new Set(items.map(it => it.id));
  for (const id of [...selected]) if (!valid.has(id)) selected.delete(id);

  const sig = JSON.stringify({ items, index: state.index });
  if (sig !== lastSig) {
    lastSig = sig;
    const top = list.scrollTop;
    list.replaceChildren();
    if (!items.length) {
      previewEl.hidden = true;
      const li = document.createElement('li');
      li.className = 'pq-empty';
      li.textContent = 'Media queue is empty — drop videos/links here, paste a URL above, click + Current, or right-click any video → Add to Media queue.';
      list.appendChild(li);
    } else {
      items.forEach((item, idx) => {
        const li = document.createElement('li');
        li.className = 'pq-row' + (idx === state.index ? ' on' : '');
        li.draggable = true;
        li.dataset.idx = String(idx);
        li.addEventListener('mouseenter', () => showPreview(item));
        li.addEventListener('dragstart', e => {
          dragRowIdx = idx;
          li.classList.add('pq-dragging-row');
          try { e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/x-pq-idx', String(idx)); e.dataTransfer.setData('text/uri-list', item.url); e.dataTransfer.setData('text/plain', item.url); } catch (_) {}
        });
        li.addEventListener('dragover', e => {
          e.preventDefault();
          e.stopPropagation();
          const rect = li.getBoundingClientRect();
          const after = (e.clientY - rect.top) > rect.height / 2;
          li.classList.toggle('pq-over-before', !after);
          li.classList.toggle('pq-over-after', after);
          if (dragRowIdx < 0) root.classList.add('pq-drag-over');
        });
        li.addEventListener('dragleave', () => li.classList.remove('pq-over-before', 'pq-over-after'));
        li.addEventListener('drop', e => {
          const after = li.classList.contains('pq-over-after');
          li.classList.remove('pq-over-before', 'pq-over-after');
          root.classList.remove('pq-drag-over');
          e.preventDefault();
          e.stopPropagation();
          if (dragRowIdx >= 0) {
            const from = dragRowIdx;
            dragRowIdx = -1;
            let to = after ? idx + 1 : idx;
            if (from < to) to--;
            if (from !== to) send('move', { from, to: Math.max(0, Math.min(items.length - 1, to)) });
            return;
          }
          const entries = extractDropEntries(e.dataTransfer);
          if (entries.length) send('addMany', { items: entries, insertAt: after ? idx + 1 : idx });
        });
        li.addEventListener('dragend', () => {
          dragRowIdx = -1;
          li.classList.remove('pq-dragging-row', 'pq-over-before', 'pq-over-after');
        });

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'pq-sel';
        cb.dataset.pqId = item.id;
        cb.checked = selected.has(item.id);
        cb.title = 'Select item (Shift+click for range)';
        cb.addEventListener('click', e => {
          e.stopPropagation();
          if (selRange) selected = selRange.apply(lastItems.map(x => x.id), selected, item.id, cb.checked, e.shiftKey).selected;
          else { if (cb.checked) selected.add(item.id); else selected.delete(item.id); }
          syncSelUi();
        });

        const grip = document.createElement('span');
        grip.className = 'pq-grip';
        grip.textContent = '⠿';
        grip.title = 'Drag to reorder';

        const num = document.createElement('span');
        num.className = 'pq-idx';
        num.textContent = String(idx + 1);

        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'pq-play';
        playBtn.title = item.label || item.url;
        playBtn.onclick = () => send('play', { index: idx });
        if (item.thumb) {
          const img = document.createElement('img');
          img.className = 'pq-thumb';
          img.src = item.thumb;
          img.alt = '';
          img.onerror = () => img.remove();
          playBtn.appendChild(img);
        }
        const copy = document.createElement('span');
        copy.className = 'pq-copy';
        const title = document.createElement('span');
        title.className = 'pq-title';
        title.textContent = item.label || item.url;
        const sub = document.createElement('span');
        sub.className = 'pq-sub';
        sub.textContent = item.sub || '';
        copy.append(title, sub);
        playBtn.appendChild(copy);

        const ctl = document.createElement('span');
        ctl.className = 'pq-ctl';
        const up = document.createElement('button');
        up.type = 'button'; up.textContent = '↑'; up.title = 'Move up'; up.disabled = idx === 0;
        up.onclick = () => send('move', { from: idx, to: idx - 1 });
        const dn = document.createElement('button');
        dn.type = 'button'; dn.textContent = '↓'; dn.title = 'Move down'; dn.disabled = idx === items.length - 1;
        dn.onclick = () => send('move', { from: idx, to: idx + 1 });
        const rm = document.createElement('button');
        rm.type = 'button'; rm.textContent = '×'; rm.title = 'Remove from Media queue';
        rm.onclick = () => send('remove', { index: idx });
        ctl.append(up, dn, rm);

        li.append(cb, grip, num, playBtn, ctl);
        if (typeof item.watchedPct === 'number' && item.watchedPct > 0) {
          const bar = document.createElement('span');
          bar.className = 'pq-row-bar' + (item.watchedDone ? ' done' : '');
          const fill = document.createElement('i');
          fill.style.width = Math.max(0, Math.min(100, item.watchedPct)) + '%';
          bar.appendChild(fill);
          li.appendChild(bar);
        }
        list.appendChild(li);
      });
    }
    list.scrollTop = top;
    if (previewItemId) {
      const curItem = items.find(it => it.id === previewItemId);
      if (curItem) showPreview(curItem);
      else showPreview(null);
    }
  }
  syncSelUi();

  const nextBtn = actions.querySelector('[data-pq-action="next"]');
  const clearBtn = actions.querySelector('[data-pq-action="clear"]');
  if (nextBtn) nextBtn.disabled = !items.length || (state.index >= 0 && state.index + 1 >= items.length);
  if (clearBtn) clearBtn.disabled = !items.length;
}

modal.addEventListener('dragover', e => {
  if (dragRowIdx >= 0) return;
  if (e.dataTransfer) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; root.classList.add('pq-drag-over'); }
});
modal.addEventListener('dragleave', e => { if (!modal.contains(e.relatedTarget)) root.classList.remove('pq-drag-over'); });
modal.addEventListener('drop', e => {
  root.classList.remove('pq-drag-over');
  if (dragRowIdx >= 0) return;
  const entries = extractDropEntries(e.dataTransfer);
  if (entries.length) { e.preventDefault(); send('addMany', { items: entries }); }
});

function submitAdd() {
  const val = String(input.value || '').trim();
  if (!val) return;
  send('addUrl', { url: val });
  input.value = '';
}
addBtn.onclick = submitAdd;
input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitAdd(); } });
autoCb.addEventListener('change', () => send('autoplay', { value: !!autoCb.checked }));
selBar.addEventListener('click', e => {
  if (e.target.closest('[data-pq-action="removeSelected"]') && selected.size) {
    send('removeMany', { ids: [...selected] });
    selected.clear();
    if (selRange) selRange.reset();
    syncSelUi();
  }
});
actions.addEventListener('click', e => {
  const btn = e.target.closest('button[data-pq-action]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.pqAction;
  if (act === 'close') window.playQueueWindow.close();
  else send(act);
});
const minBtn = document.getElementById('playQueueMin');
let isCollapsed = false;
async function toggleCollapsed(force) {
  const next = typeof force === 'boolean' ? force : !isCollapsed;
  isCollapsed = next;
  root.classList.toggle('pq-collapsed', isCollapsed);
  if (minBtn) {
    minBtn.textContent = isCollapsed ? '+' : '−';
    minBtn.title = isCollapsed ? 'Expand Media queue' : 'Minimize Media queue';
    minBtn.setAttribute('aria-label', minBtn.title);
    minBtn.setAttribute('aria-expanded', String(!isCollapsed));
  }
  try { await window.playQueueWindow.setCollapsed(isCollapsed); } catch (_) {}
}
if (minBtn) minBtn.onclick = () => toggleCollapsed();
document.getElementById('playQueueDock').onclick = () => window.playQueueWindow.close('dock');
document.getElementById('playQueueClose').onclick = () => window.playQueueWindow.close();
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
    if (active.value) { active.value = ''; active.dispatchEvent(new Event('input', { bubbles: true })); }
    else active.blur();
    return;
  }
  if (selected && selected.size) {
    selected.clear();
    if (lastState) render(lastState);
    return;
  }
  window.playQueueWindow.close();
});
window.playQueueWindow.onUpdate(render);
window.playQueueWindow.state().then(render);
