  // ═══ Player extras: idle cursor in fullscreen, audio menu (AUD), subtitle style ═══
  // · Fullscreen: the cursor hides after 2 s without real mouse movement and
  //   comes back on the next move (Chromium also fires mousemove when the
  //   page changes under a still cursor, so moves are compared by position).
  // · AUD on any native player opens a small audio menu: tracks, volume up
  //   to 200 %, audio delay, mute. One-track files say what that track is.
  // · Subtitles & audio ▸ Subtitle style: font (every font on this PC when
  //   Chromium may list them), size, colour, bold / italic, edge, background,
  //   opacity and position, with a live preview. Stored with the player prefs.

  // ——— idle cursor in fullscreen ———
  const PX = { idleT: 0, x: -1, y: -1 };
  function pxFsVideo() {
    const fs = document.fullscreenElement;
    if (fs && (fs.matches('.nv-wrap, video') || fs.querySelector('.nv-main, video'))) return true;
    if (document.body.classList.contains('winfs') && document.querySelector('.nv-wrap .nv-main, .nv-wrap video')) return true;
    return false;
  }
  function pxIdleArm() {
    clearTimeout(PX.idleT);
    PX.idleT = setTimeout(() => {
      // Keep the cursor while a menu is open or the pointer is on the controls.
      if (!pxFsVideo() || document.querySelector('.pl-menu, .px-aud') || document.querySelector('.nv-bar:hover')) { if (pxFsVideo()) pxIdleArm(); return; }
      document.body.classList.add('px-cursor-idle');
    }, 2000);
  }
  function pxWake() {
    if (document.body.classList.contains('px-cursor-idle')) document.body.classList.remove('px-cursor-idle');
    if ((document.fullscreenElement || document.body.classList.contains('winfs')) && pxFsVideo()) pxIdleArm();
  }
  document.addEventListener('mousemove', (e) => {
    if (e.screenX === PX.x && e.screenY === PX.y) return;   // not a real move
    PX.x = e.screenX; PX.y = e.screenY;
    pxWake();
  }, true);
  document.addEventListener('mousedown', pxWake, true);
  document.addEventListener('fullscreenchange', () => {
    if (pxFsVideo()) pxIdleArm(); else { clearTimeout(PX.idleT); if (document.body.classList.contains('px-cursor-idle')) document.body.classList.remove('px-cursor-idle'); }
  });
  try {
    if (window.deck && typeof window.deck.onWinFs === 'function') {
      window.deck.onWinFs((d) => {
        const isFs = !!(d && (d.on != null ? d.on : d.fullscreen));
        if (isFs) {
          // Run after titlebar updates body.winfs (or arm directly when a video is loaded)
          setTimeout(() => { if (pxFsVideo()) pxIdleArm(); }, 0);
        } else {
          clearTimeout(PX.idleT);
          if (document.body.classList.contains('px-cursor-idle')) document.body.classList.remove('px-cursor-idle');
        }
      });
    }
  } catch (_) {}

  // ——— audio menu (AUD) ———
  function pxSlotVol(i) {
    const st = deckSlotAudio(i);
    const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
    const base = sl ? parseInt(sl.value, 10) : ((slots[i] && typeof slots[i].volume === 'number') ? slots[i].volume : 100);
    return Math.round(base * (base >= 100 && st.boost > 1 ? st.boost : 1));
  }
  function plAudMenu(v, anchor) {
    document.querySelectorAll('.pl-menu').forEach(old => { try { if (typeof old._plCleanup === 'function') old._plCleanup(); } catch (_) {} old.remove(); });
    const i = plSlotOf(v);
    if (i < 0) return null;
    const wrap = v.closest('.nv-wrap');
    const m = document.createElement('div');
    m.className = 'pl-menu px-aud';
    const paint = () => {
      const tracks = subAudioTracks(i);
      const st = deckSlotAudio(i);
      const muted = (function() { try { return !!effectiveMuted(i); } catch (e) { return false; } })();
      const vol = pxSlotVol(i);
      const info = v._deckInfo && v._deckInfo.audio;
      let h = '<div class="px-h">Audio</div>';
      if (!tracks.length) h += '<div class="px-note">' + (v._deckInfo?.audio?.length===0 ? 'This source has no audio track.' : 'Audio tracks are selected by the player; no alternate tracks are available.') + '</div>';
      tracks.forEach((t) => {
        h += '<button type="button" class="px-trk' + (t.on ? ' on' : '') + '" data-trk="' + t.i + '"><i></i><span><b></b><em></em></span></button>';
      });
      if (tracks.length === 1) h += '<div class="px-note">This file has one audio track' + (v._plBridge ? '; Deck plays it through ffmpeg because Chromium cannot decode it.' : '.') + '</div>';
      h += '<div class="pl-m-r"><span>Volume</span><input type="range" data-px="vol" min="0" max="200" step="5" value="' + vol + '"><em>' + vol + '%</em></div>' +
        '<div class="pl-m-r"><span>Audio delay</span><span class="pl-m-step"><button type="button" data-ad="-50">−</button><b>' + (st.delayMs || 0) + ' ms</b><button type="button" data-ad="50">+</button></span></div>' +
        '<div class="pl-m-btns"><button type="button" data-px="mute">' + (muted ? 'Unmute' : 'Mute') + '</button><button type="button" data-px="subs">Subtitles &amp; audio…</button></div>' +
        '<div class="pl-m-keys">Keys: Shift+B next audio track · ↑ ↓ volume (up to 200%)</div>';
      m.innerHTML = h;
      m.querySelectorAll('.px-trk').forEach((b, k) => {
        const t = tracks[k];
        const a = info ? info.find(x => x.n === t.i) : null;
        b.querySelector('b').textContent = t.label || ('Track ' + (k + 1));
        b.querySelector('em').textContent = [t.sub || (a ? a.name : ''), a && a.ch ? a.ch + ' ch' : '', t.tag === 'converted' ? 'played through ffmpeg' : ''].filter(Boolean).join(' · ');
      });
    };
    paint();
    wrap.appendChild(m);
    const close = (e) => { if (!m.isConnected || (!m.contains(e.target) && e.target !== anchor)) { m._plCleanup(); m.remove(); } };
    const cleanup = () => { document.removeEventListener('mousedown', close, true); };
    m._plCleanup = cleanup;
    setTimeout(() => { if (m.isConnected) document.addEventListener('mousedown', close, true); }, 0);
    m.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.trk != null) { subAudioSet(i, +b.dataset.trk); setTimeout(paint, 150); }
      else if (b.dataset.ad) {
        const s = deckSlotAudio(i);
        const ms = Math.max(0, Math.min(500, (s.delayMs || 0) + (+b.dataset.ad)));
        try { deckSetSlotDelay(i, ms); } catch (err) { s.delayMs = ms; deckApplySlotAudio(i); }
        plOsd(v, 'Audio delay ' + ms + ' ms');
        paint();
      } else if (b.dataset.px === 'mute') { try { toggleMute(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:89', err); } paint(); }
      else if (b.dataset.px === 'subs') { cleanup(); m.remove(); try { setActiveSlot(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:90', err); } subOpen(); }
    });
    m.addEventListener('input', (e) => {
      if (e.target.dataset.px !== 'vol') return;
      const want = +e.target.value;
      try { plVol(i, want - pxSlotVol(i)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:95', err); }
      e.target.nextElementSibling.textContent = pxSlotVol(i) + '%';
    });
    return m;
  }

  // ——— subtitle style ———
  // Common Windows / macOS / Linux families first; fonts this PC lacks are
  // left out of the list. Chromium's local font list adds every other font.
  const PX_FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel',
    'Courier New', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Impact', 'Ink Free', 'Lucida Console', 'Lucida Sans Unicode', 'Palatino Linotype',
    'Segoe Print', 'Segoe Script', 'Sitka Text', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Helvetica', 'Helvetica Neue',
    'Avenir', 'Futura', 'Gill Sans', 'Optima', 'Menlo', 'Monaco', 'DejaVu Sans', 'DejaVu Serif', 'Liberation Sans', 'Liberation Serif', 'Noto Sans',
    'Noto Serif', 'Ubuntu', 'Cantarell', 'Roboto', 'Open Sans', 'Inter'];
  const PX_GENERIC = [['', 'Default (system)'], ['sans-serif', 'Sans-serif'], ['serif', 'Serif'], ['monospace', 'Monospace'], ['cursive', 'Handwriting']];
  let pxFontList = null;
  function pxHasFont(f) {
    try {
      const c = pxHasFont.c || (pxHasFont.c = document.createElement('canvas').getContext('2d'));
      const t = 'mmmmmmmmmmlli1WQ@#';
      return ['monospace', 'serif', 'sans-serif'].some((g) => { c.font = '40px ' + g; const a = c.measureText(t).width; c.font = '40px "' + f + '", ' + g; return c.measureText(t).width !== a; });
    } catch (e) { return false; }
  }
  async function pxFonts(ask) {
    if (pxFontList && !ask) return pxFontList;
    const set = new Set(PX_FONTS.filter(pxHasFont));
    if (ask && window.queryLocalFonts) {
      try { (await window.queryLocalFonts()).forEach(f => { if (f.family) set.add(f.family); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:122', e); }
    }
    pxFontList = Array.from(set).sort((a, b) => a.localeCompare(b));
    return pxFontList;
  }
  const PX_EDGES = [['outline', 'Outline'], ['shadow', 'Drop shadow'], ['outline-shadow', 'Outline + shadow'], ['raised', 'Raised'], ['depressed', 'Depressed'], ['glow', 'Soft glow'], ['none', 'None']];
  const PX_DEF = { subFont: '', subScale: 0, subColor: '#ffffff', subBold: false, subItalic: false, subEdge: '', subEdgeColor: '#000000', subBgColor: '#000000', subBgOpacity: 62, subOpacity: 100, subUp: 0, subSpacing: 0 };
  function pxStyle() {
    const c = Object.assign({}, PX_DEF, plCfg());
    const scale = c.subScale || ({ s: 75, m: 100, l: 130, xl: 165 }[c.subSize] || 100);
    const bg = c.subBg !== false;
    const edge = c.subEdge || (bg ? 'none' : 'outline-shadow');
    const ec = c.subEdgeColor || '#000';
    const shadow = {
      none: 'none',
      outline: '-1px -1px 0 ' + ec + ',1px -1px 0 ' + ec + ',-1px 1px 0 ' + ec + ',1px 1px 0 ' + ec + ',0 0 2px ' + ec,
      shadow: '2px 2px 3px ' + ec,
      'outline-shadow': '0 0 3px ' + ec + ',0 0 3px ' + ec + ',0 1px 2px ' + ec,
      raised: '-1px -1px 0 #fff8,1px 1px 0 ' + ec + ',2px 2px 0 ' + ec,
      depressed: '1px 1px 0 #fff8,-1px -1px 0 ' + ec,
      glow: '0 0 6px ' + ec + ',0 0 10px ' + ec
    }[edge] || 'none';
    const hex = (h, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || '') || [0, '000000']; const n = parseInt(m[1], 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (a / 100).toFixed(2) + ')'; };
    const fam = c.subFont ? (/^(sans-serif|serif|monospace|cursive)$/.test(c.subFont) ? c.subFont : '"' + String(c.subFont).replace(/["\\]/g, '') + '", system-ui, sans-serif') : 'system-ui, "Segoe UI", sans-serif';
    return {
      c, css: 'font-size:' + scale + '%;font-family:' + fam + ';color:' + hex(c.subColor, c.subOpacity) + ';font-weight:' + (c.subBold ? 700 : 400) + ';font-style:' + (c.subItalic ? 'italic' : 'normal') +
        ';text-shadow:' + shadow + ';background:' + (bg ? hex(c.subBgColor, c.subBgOpacity) : 'transparent') + ';line-height:1.25;letter-spacing:' + ((c.subSpacing || 0) / 10) + 'px'
    };
  }
  plSubStyleApply = function() {
    let st = document.getElementById('plCueStyle');
    if (!st) { st = document.createElement('style'); st.id = 'plCueStyle'; document.head.appendChild(st); }
    st.textContent = '.nv-main::cue{' + pxStyle().css + '}';
    // Position: raise the lines (re-applied to every text track).
    try { document.querySelectorAll('.nv-main').forEach((v) => { for (let k = 0; v.textTracks && k < v.textTracks.length; k++) plCueLines(v.textTracks[k]); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:156', e); }
  };
  try { plSubStyleApply = deckHookable('captionStyle', plSubStyleApply); } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:158', e); }   // hooks: 01a
  try { const __cueLines = plCueLines; plCueLines = function(tt) { try { if (!(plCfg().subUp > 0) && tt && tt.cues) { for (let k = 0; k < tt.cues.length; k++) tt.cues[k].line = 'auto'; return; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:159', e); } return __cueLines.apply(this, arguments); }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:159', e); }
  function pxStyleHtml() {
    const c = pxStyle().c;
    const sw = ['#ffffff', '#ffff00', '#ffd23f', '#00ffff', '#7CFC00', '#ff79c6', '#ff4040', '#d0d0d0'];
    return '<section class="sub-sec px-style"><div class="sub-sec-t">Subtitle style <button type="button" class="px-reset" data-pxs="reset">Reset</button></div>' +
      '<div class="px-prev"><span>The quick brown fox jumps over the lazy dog</span></div>' +
      '<div class="px-grid">' +
        '<div class="px-f"><span class="px-l">Font</span><select data-pxs="subFont"><option value="">Loading fonts…</option></select><div class="px-fontnote"></div></div>' +
        '<div class="px-f"><span class="px-l">Size</span><span class="px-rng"><input type="range" data-pxs="subScale" min="50" max="250" step="5"><em></em></span></div>' +
        '<div class="px-f"><span class="px-l">Text color</span><span class="px-sw">' + sw.map(x => '<button type="button" data-col="' + x + '" aria-label="Subtitle color ' + x + '" style="background:' + x + '" title="' + x + '"></button>').join('') + '<input type="color" data-pxs="subColor" title="Any color"></span></div>' +
        '<div class="px-f"><span class="px-l">Text opacity</span><span class="px-rng"><input type="range" data-pxs="subOpacity" min="20" max="100" step="5"><em></em></span></div>' +
        '<div class="px-f"><span class="px-l">Style</span><span class="px-tg"><button type="button" data-tg="subBold" aria-pressed="false"><b>B</b> Bold</button><button type="button" data-tg="subItalic" aria-pressed="false"><i>I</i> Italic</button></span></div>' +
        '<div class="px-f"><span class="px-l">Letter spacing</span><span class="px-rng"><input type="range" data-pxs="subSpacing" min="-10" max="40" step="2"><em></em></span></div>' +
        '<div class="px-f"><span class="px-l">Edge</span><span class="px-row"><select data-pxs="subEdge">' + PX_EDGES.map(e => '<option value="' + e[0] + '">' + e[1] + '</option>').join('') + '</select><input type="color" data-pxs="subEdgeColor" title="Edge color"></span></div>' +
        '<div class="px-f"><span class="px-l">Background</span><span class="px-row"><select data-pxs="subBg"><option value="1">Box</option><option value="0">None</option></select><input type="color" data-pxs="subBgColor" title="Background color"></span></div>' +
        '<div class="px-f"><span class="px-l">Background opacity</span><span class="px-rng"><input type="range" data-pxs="subBgOpacity" min="0" max="100" step="5"><em></em></span></div>' +
        '<div class="px-f"><span class="px-l">Position</span><span class="px-rng"><input type="range" data-pxs="subUp" min="0" max="8" step="1"><em></em></span></div>' +
      '</div></section>';
  }
  async function pxStyleWire(sec) {
    sec.querySelectorAll('.px-f').forEach(row => {
      const label = row.querySelector('.px-l')?.textContent;
      if (!label) return;
      row.querySelectorAll('input, select').forEach(field => {
        field.setAttribute('aria-label', 'Subtitle ' + label.toLowerCase() + (field.type === 'color' && label !== 'Text color' ? ' color' : ''));
      });
    });
    const sel = sec.querySelector('[data-pxs="subFont"]');
    const fillFonts = (list) => {
      const cur = pxStyle().c.subFont || '';
      sel.innerHTML = PX_GENERIC.map(g => '<option value="' + escHtml(g[0]) + '">' + escHtml(g[1]) + '</option>').join('') + '<optgroup label="Fonts on this PC (' + list.length + ')"></optgroup>';
      const og = sel.querySelector('optgroup');
      list.forEach((f) => { const o = document.createElement('option'); o.value = f; o.textContent = f; o.style.fontFamily = '"' + f + '"'; og.appendChild(o); });
      if (cur && !sel.querySelector('option[value="' + CSS.escape(cur) + '"]')) { const o = document.createElement('option'); o.value = cur; o.textContent = cur; og.appendChild(o); }
      sel.value = cur;
    };
    const note = sec.querySelector('.px-fontnote');
    const sync = () => {
      const s = pxStyle(), c = s.c;
      sec.querySelector('.px-prev span').style.cssText = s.css.replace(/font-size:[^;]+;/, 'font-size:' + Math.round(18 * (c.subScale || ({ s: 75, m: 100, l: 130, xl: 165 }[c.subSize] || 100)) / 100) + 'px;');
      const val = { subScale: c.subScale || ({ s: 75, m: 100, l: 130, xl: 165 }[c.subSize] || 100), subColor: c.subColor, subOpacity: c.subOpacity, subSpacing: c.subSpacing || 0, subEdge: c.subEdge || (c.subBg !== false ? 'none' : 'outline-shadow'), subEdgeColor: c.subEdgeColor, subBg: c.subBg !== false ? '1' : '0', subBgColor: c.subBgColor, subBgOpacity: c.subBgOpacity, subUp: c.subUp || 0 };
      Object.keys(val).forEach((k) => { const el = sec.querySelector('[data-pxs="' + k + '"]'); if (el && document.activeElement !== el) el.value = val[k]; });
      const unit = { subScale: '%', subOpacity: '%', subBgOpacity: '%', subSpacing: '', subUp: '' };
      sec.querySelectorAll('.px-rng input').forEach((r) => { const k = r.dataset.pxs; r.nextElementSibling.textContent = k === 'subUp' ? (+r.value ? '+' + r.value + ' lines' : 'Bottom') : k === 'subSpacing' ? (r.value / 10).toFixed(1) + ' px' : r.value + unit[k]; });
      sec.querySelectorAll('[data-tg]').forEach(b => { const on = !!c[b.dataset.tg]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      sec.querySelectorAll('[data-col]').forEach(b => { const on = String(c.subColor).toLowerCase() === b.dataset.col; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      // Keep the dialog's quick Size / Background controls in step.
      try { const bd = sec.closest('.sub-modal'); const q = bd && bd.querySelector('#subBg'); if (q) q.checked = c.subBg !== false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:206', e); }
    };
    const set = (patch) => { plSubStyle(patch); sync(); };
    sec.addEventListener('input', (e) => {
      const k = e.target.dataset.pxs;
      if (!k || k === 'subFont' || k === 'subEdge' || k === 'subBg') return;
      set({ [k]: e.target.type === 'range' ? +e.target.value : e.target.value });
    });
    sec.addEventListener('change', (e) => {
      const k = e.target.dataset.pxs;
      if (k === 'subFont') set({ subFont: e.target.value });
      else if (k === 'subEdge') set({ subEdge: e.target.value });
      else if (k === 'subBg') set({ subBg: e.target.value === '1' });
    });
    sec.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.col) set({ subColor: b.dataset.col });
      else if (b.dataset.tg) set({ [b.dataset.tg]: !pxStyle().c[b.dataset.tg] });
      else if (b.dataset.pxs === 'reset') set(Object.assign({}, PX_DEF, { subSize: 'm', subBg: true }));
    });
    // Every installed font: Chromium lists them after a click (user gesture).
    sel.addEventListener('mousedown', async () => {
      if (sel._all || !window.queryLocalFonts) return;
      sel._all = true;
      const list = await pxFonts(true);
      if (list.length > sel.querySelectorAll('optgroup option').length) { fillFonts(list); note.textContent = ''; }
    });
    fillFonts(await pxFonts(false));
    if (window.queryLocalFonts) note.textContent = 'Open the list to load every font on this PC.';
    sync();
  }
  try {
    const __subOpenPx = subOpen;
    subOpen = function() {
      const bd = __subOpenPx.apply(this, arguments);
      try {
        if (bd && !bd.querySelector('.px-style')) {
          // The quick Size select gives way to the full style section.
          const size = bd.querySelector('#subSize'); if (size && size.closest('.sub-ctl')) size.closest('.sub-ctl').remove();
          const first = bd.querySelector('.sub-sec');
          first.insertAdjacentHTML('afterend', pxStyleHtml());
          pxStyleWire(bd.querySelector('.px-style'));
          const bg = bd.querySelector('#subBg');
          if (bg) bg.addEventListener('change', () => { try { const s = bd.querySelector('[data-pxs="subBg"]'); if (s) s.value = bg.checked ? '1' : '0'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:250', e); } });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:252', e); }
      return bd;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:255', e); }
  try { plSubStyleApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:256', e); }
  try { Object.assign(window.__deck25, { pxStyle: () => pxStyle(), pxFonts: () => pxFonts(false), pxIdle: () => document.body.classList.contains('px-cursor-idle'), audMenu: (i) => { const v = screens[i] && screens[i].querySelector('.nv-main'); return v ? !!plAudMenu(v, null) : false; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('110-player-extras:257', e); }
