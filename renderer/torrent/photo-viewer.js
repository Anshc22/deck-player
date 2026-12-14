'use strict';
(() => {
  const api = window.torrent, cache = new Map();
  const dialog = document.createElement('dialog'); dialog.id = 'photoDialog'; dialog.setAttribute('aria-labelledby', 'photoTitle');
  dialog.innerHTML = '<div class="photo-toolbar"><strong id="photoTitle"></strong><div class="photo-buttons"><button data-photo="prev" title="Previous (Left arrow)">←</button><button data-photo="next" title="Next (Right arrow)">→</button><button data-photo="out" title="Zoom out (-)">−</button><button data-photo="in" title="Zoom in (+)">+</button><button data-photo="fit" title="Fit (F)">Fit</button><button data-photo="actual" title="Actual size (0)">100%</button><button data-photo="left" title="Rotate left">↶</button><button data-photo="right" title="Rotate right (R)">↷</button><button data-photo="copy">Copy image</button><button data-photo="save" title="Save original image (Ctrl+S)">Save original</button><button data-photo="expand" title="Expand viewer">Expand</button><button data-photo="close" aria-label="Close photo viewer">Close</button></div></div><div id="photoStage" tabindex="0" aria-label="Image. Drag to pan; wheel to zoom."><img id="photoImage" draggable="false" alt=""></div><div class="photo-footer"><span id="photoStatus" role="status" aria-live="polite"></span><span>Wheel: zoom · Drag: pan · ← →: previous / next · F: fit · Esc: close</span></div>';
  document.body.append(dialog);
  const stage = dialog.querySelector('#photoStage'), img = dialog.querySelector('#photoImage'), status = dialog.querySelector('#photoStatus'), title = dialog.querySelector('#photoTitle');
  let items = [], index = 0, generation = 0, zoom = 1, rotation = 0, pan = { x: 0, y: 0 }, drag = null, fitted = true, ready = false;
  const HOST_ERROR = 'Screenshot unavailable — the image host returned an error.';
  // The loader reports host failures with an "image host" message; anything
  // else carrying a raw HTTP status is normalized too — never show "HTTP 520".
  function friendly(e) {
    const message = String((e && e.message) || '');
    if (/image host/i.test(message)) return message.slice(0, 240);
    if (/\bHTTP\s*\d{3}\b/.test(message)) return HOST_ERROR;
    return message || 'This image is unavailable.';
  }
  function draw() { img.style.transform = 'translate(-50%, -50%) translate(' + pan.x + 'px,' + pan.y + 'px) rotate(' + rotation + 'deg) scale(' + zoom + ')'; if (ready) status.textContent = (index + 1) + ' / ' + items.length + ' · ' + Math.round(zoom * 100) + '% · ' + img.naturalWidth + ' × ' + img.naturalHeight; }
  function fit() { if (!ready) return; const turned = rotation % 180 !== 0, w = turned ? img.naturalHeight : img.naturalWidth, h = turned ? img.naturalWidth : img.naturalHeight; zoom = Math.min(1, Math.max(.05, (stage.clientWidth - 32) / w), Math.max(.05, (stage.clientHeight - 32) / h)); pan = { x: 0, y: 0 }; fitted = true; draw(); }
  function scale(value, pointer) { if (!ready) return; const next = Math.max(.05, Math.min(8, value)), ratio = next / zoom, rect = stage.getBoundingClientRect(), point = pointer ? { x: pointer.x - rect.left - rect.width / 2, y: pointer.y - rect.top - rect.height / 2 } : { x: 0, y: 0 }; pan = { x: point.x + (pan.x - point.x) * ratio, y: point.y + (pan.y - point.y) * ratio }; zoom = next; fitted = false; draw(); }
  function source(item) { return item.hash ? api.fileThumbnail(item.hash, item.index, true, item.frame || 0, item.frames || 1, item.set || 0) : api.image(item.id, item.index, item.url, true); }
  async function show(n, auto = false, tried = 0) {
    index = (n + items.length) % items.length; const item = items[index], token = ++generation; ready = false; img.hidden = true; img.removeAttribute('src'); title.textContent = item.title || 'Screenshot'; img.alt = title.textContent; status.textContent = 'Loading full image…'; rotation = 0; pan = { x: 0, y: 0 };
    for (const b of dialog.querySelectorAll('[data-photo="save"], [data-photo="copy"]')) b.disabled = true;
    for (const b of dialog.querySelectorAll('[data-photo="prev"], [data-photo="next"]')) b.disabled = items.length < 2;
    const key = item.hash ? item.hash + ':' + item.index + ':' + (item.frame || 0) + '/' + (item.frames || 1) + '/s' + (item.set || 0) : item.id + ':' + item.url;
    let task = cache.get(key);
    if (!task) { task = source(item).then(r => { if (!r.ok || !r.data) throw new Error(r.error || 'This image is unavailable.'); return r.data; }).catch(e => { cache.delete(key); throw e; }); cache.set(key, task); if (cache.size > 8) cache.delete(cache.keys().next().value); }
    try { const data = await task; if (token !== generation || !dialog.open) return; img.onload = () => { if (token !== generation) return; ready = true; img.hidden = false; fit(); for (const b of dialog.querySelectorAll('[data-photo="save"], [data-photo="copy"]')) b.disabled = false; }; img.onerror = () => { if (token === generation) status.textContent = 'This image could not be displayed.'; }; img.src = data; }
    catch (e) {
      if (token !== generation) return;
      status.textContent = friendly(e);
      // Opening on a dead image skips ahead when alternatives exist; stepping
      // onto a dead image manually still shows the friendly message for it.
      // tried bounds the chain so an all-dead list ends on the message.
      if (auto && items.length > 1 && tried + 1 < items.length) show(index + 1, true, tried + 1);
    }
  }
  async function act(action) {
    if (action === 'close') { dialog.close(); return; }
    if (action === 'prev' || action === 'next') { show(index + (action === 'next' ? 1 : -1)); return; }
    if (action === 'expand') { dialog.classList.toggle('photo-expanded'); if (fitted) requestAnimationFrame(fit); return; }
    if (!ready) return;
    if (action === 'fit') fit();
    if (action === 'actual') { zoom = 1; pan = { x: 0, y: 0 }; fitted = false; draw(); }
    if (action === 'in' || action === 'out') scale(zoom * (action === 'in' ? 1.25 : .8));
    if (action === 'left' || action === 'right') { rotation = (rotation + (action === 'right' ? 90 : 270)) % 360; fit(); }
    if (action === 'save' || action === 'copy') {
      const token = generation, b = dialog.querySelector('[data-photo="' + action + '"]'); b.disabled = true;
      try { const r = await (action === 'save' ? api.savePhoto(items[index]) : api.copyPhoto(items[index])); if (!r.ok) throw new Error(r.error); if (token === generation) status.textContent = r.cancelled ? 'Save cancelled.' : action === 'save' ? 'Image copy saved.' : 'Image copied.'; }
      catch (e) { if (token === generation) status.textContent = e.message; } finally { if (token === generation) b.disabled = false; }
    }
  }
  dialog.addEventListener('click', e => { const b = e.target.closest('[data-photo]'); if (b) act(b.dataset.photo); });
  dialog.addEventListener('keydown', e => { const actions = { ArrowLeft: 'prev', ArrowRight: 'next', '+': 'in', '=': 'in', '-': 'out', f: 'fit', F: 'fit', '0': 'actual', r: e.shiftKey ? 'left' : 'right', R: 'left' }; const action = e.ctrlKey && e.key.toLowerCase() === 's' ? 'save' : actions[e.key]; if (action) { e.preventDefault(); e.stopPropagation(); act(action); } });
  stage.addEventListener('wheel', e => { if (ready) { e.preventDefault(); scale(zoom * Math.exp(-e.deltaY * .002), { x: e.clientX, y: e.clientY }); } }, { passive: false });
  stage.addEventListener('pointerdown', e => { if (!ready || e.button !== 0) return; e.preventDefault(); drag = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); });
  stage.addEventListener('pointermove', e => { if (drag) { pan = { x: drag.px + e.clientX - drag.x, y: drag.py + e.clientY - drag.y }; fitted = false; draw(); } });
  const stop = () => { drag = null; stage.classList.remove('dragging'); }; stage.addEventListener('pointerup', stop); stage.addEventListener('lostpointercapture', stop);
  dialog.addEventListener('close', () => { generation++; ready = false; img.onload = null; img.removeAttribute('src'); document.documentElement.classList.remove('photo-open'); stop(); });
  new ResizeObserver(() => { if (dialog.open && fitted) fit(); }).observe(stage);
  const names = { prev: 'Previous image', next: 'Next image', out: 'Zoom out', in: 'Zoom in', left: 'Rotate left', right: 'Rotate right' }; for (const [action, name] of Object.entries(names)) dialog.querySelector('[data-photo="' + action + '"]').setAttribute('aria-label', name);
  window.TorrentPhotos = { open(list, n = 0) { if (!list.length) return; items = list; document.documentElement.classList.add('photo-open'); if (!dialog.open) dialog.showModal(); show(n, true, 0); stage.focus(); } };
})();
