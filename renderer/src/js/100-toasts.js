  // === Toasts: status messages pop top-right instead of sitting inline ===
  // A MutationObserver watches #errorLine (the single status channel every
  // feature already writes to): settled text becomes a toast that slides in
  // from the top right, lingers, and fades out. Rapid progress updates
  // collapse into the final message (700ms settle). errorLine itself is
  // visually hidden (CSS), so users only ever see the toast — but its
  // textContent is untouched, so anything reading it (PALETTE, QA, tests,
  // diagnostics) keeps working.
  // deckToast(text, kind) posts directly. Kinds: info | ok | err.
  const TOAST_MAX = 4, TOAST_MS = 4600, TOAST_SETTLE = 700;
  function toastKindOf(text) {
    const t = String(text || '');
    if (/fail|error|blocked|denied|can\u0027t|couldn\u0027t|unable|invalid|expired|crash|refused|went wrong|not (found|playable|available)|no (transcript|captions|results|match)|empty/i.test(t)) return 'err';
    if (/^(saved|done|complete|restored|updated|applied|pinned|queued|works|\u2713|on|off)\b|saved\.|copied|restored\.|success|works \u2014/i.test(t)) return 'ok';
    return 'info';
  }
  function toastBox() {
    let box = document.getElementById('deckToasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'deckToasts';
      document.body.appendChild(box);
    }
    return box;
  }
  // deckToast(text, kind, opts): kinds info | ok | err. opts { avatar, platform }
  // renders the channel avatar + platform icon beside the text (alerts).
  function deckToast(text, kind, opts) {
    try {
      text = String(text || '').trim();
      if (!text) return false;
      opts = (opts && typeof opts === 'object') ? opts : {};
      const box = toastBox();
      // Refresh the duplicate instead of stacking it.
      const dup = Array.from(box.children).find(el => el._toastText === text);
      if (dup) {
        try { clearTimeout(dup._toastT); } catch (e) {}
        dup.classList.remove('out');
        dup._toastT = setTimeout(() => dismissToast(dup), TOAST_MS);
        return true;
      }
      while (box.children.length >= TOAST_MAX) box.firstChild.remove();
      const el = document.createElement('div');
      el.className = 'deck-toast ' + (kind || toastKindOf(text));
      el._toastText = text;
      let html = '';
      try {
        if (opts.avatar && /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(opts.avatar)) html += '<img class="toast-av" alt="" src="' + String(opts.avatar).replace(/"/g, '') + '">';
        if (opts.platform && typeof deckPlatSvg === 'function') {
          const svg = deckPlatSvg(opts.platform, 'toast-plat');
          if (svg) html += '<span class="toast-plat">' + svg + '</span>';
        }
      } catch (e) {}
      html += '<span class="toast-tx"></span>';
      el.innerHTML = html;
      el.querySelector('.toast-tx').textContent = text;
      box.appendChild(el);
      // Two frames so the transition runs.
      requestAnimationFrame(() => requestAnimationFrame(() => { try { el.classList.add('in'); } catch (e) {} }));
      el._toastT = setTimeout(() => dismissToast(el), el.classList.contains('err') ? TOAST_MS + 2400 : TOAST_MS);
      return true;
    } catch (e) { return false; }
  }
  function dismissToast(el) {
    try {
      if (!el || !el.isConnected) return;
      try { clearTimeout(el._toastT); } catch (e) {}
      el.classList.add('out');
      setTimeout(() => { try { el.remove(); } catch (e) {} }, 350);
    } catch (e) {}
  }
  let toastLast = '', toastTimer = 0;
  function toastWatch() {
    try {
      const el = document.getElementById('errorLine');
      if (!el) return;
      const flush = () => {
        try {
          const t = (el.textContent || '').trim();
          if (!t || t === toastLast) return;
          toastLast = t;
          deckToast(t);
        } catch (e) {}
      };
      new MutationObserver(() => {
        try {
          const t = (el.textContent || '').trim();
          if (!t || t === toastLast) return;
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => {
            const now = (el.textContent || '').trim();
            if (!now || now === toastLast) return;
            toastLast = now;
            deckToast(now);
          }, TOAST_SETTLE);
        } catch (e) {}
      }).observe(el, { childList: true, characterData: true, subtree: true });
      flush();   // boot messages written before the watcher started (e.g. safe-mode notice)
    } catch (e) {}
  }
  setTimeout(toastWatch, 1500);
  // Toasts never block what is under them: they are click-through and fade
  // almost out while the pointer is over (or right next to) the stack.
  (function() {
    let raf = 0, lx = -1, ly = -1;
    const check = () => {
      raf = 0;
      try {
        const box = document.getElementById('deckToasts');
        if (!box || !box.firstChild) return;
        const r = box.getBoundingClientRect();
        const near = lx >= r.left - 24 && lx <= r.right + 24 && ly >= r.top - 24 && ly <= r.bottom + 24;
        box.classList.toggle('ghost', near);
      } catch (e) {}
    };
    document.addEventListener('mousemove', (e) => { lx = e.clientX; ly = e.clientY; if (!raf) raf = requestAnimationFrame(check); }, { passive: true });
    document.addEventListener('mouseleave', () => { lx = ly = -1; if (!raf) raf = requestAnimationFrame(check); });
  })();
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Notifications: test toast', run: () => deckToast('Deck notifications slide in here — they fade away when your pointer comes near.'), hay: 'toast notification test preview' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      toast: (t, k, o) => deckToast(t, k, o),
      toastKind: (t) => toastKindOf(t)
    });
  } catch (e) {}
