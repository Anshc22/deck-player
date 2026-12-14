  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("media-extras",run,["library","queue","related","vod","playlists","transcript","airecap"]);else run();})(function(){
  // ═══ Pack-new2: thumbnails, spoiler blur, multi-chat send, stream detect,
  // ═══ new platforms, torrent subs, REST/CLI, disk manager, onboarding, touch v2 ═══
  // All helpers are deck190*-prefixed. Every hook is guarded. Pure cores are
  // exposed on window.__deck190 for the offline QA suite.

  function deck190Say(msg) { try { errorLine.textContent = String(msg); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:6', e); } }
  function deck190Read(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : v; } catch (e) { return def; } }
  function deck190ReadJSON(k, def) { try { const v = localStorage.getItem(k); if (v == null) return def; const o = JSON.parse(v); return o == null ? def : o; } catch (e) { return def; } }
  function deck190WriteJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:9', e); } }

  // ═════════ A. Thumbnail maker: frame + title overlay → PNG ═════════
  async function deck190ThumbFrame(slot) {
    // Returns an <img> of the slot's current frame, or throws.
    try {
      const fr = (typeof screens !== 'undefined' && screens[slot]) || null;
      if (!fr) throw new Error('empty slot');
      const media = fr.querySelector('.nv-main') || fr.querySelector('video');
      if (media && media.videoWidth) {
        const cv = document.createElement('canvas');
        cv.width = media.videoWidth; cv.height = media.videoHeight;
        cv.getContext('2d').drawImage(media, 0, 0);
        const img = new Image();
        img.src = cv.toDataURL('image/png');
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
        return img;
      }
      // Embeds: capture the slot rectangle from the window.
      const box = (fr.querySelector('.screen') || fr).getBoundingClientRect();
      if (!window.deck || !window.deck.captureSlot) throw new Error('capture unavailable');
      const r = await window.deck.captureSlot({ x: box.x, y: box.y, width: box.width, height: box.height });
      if (!r || !r.ok || !r.dataUrl) throw new Error((r && r.error) || 'capture failed');
      const img = new Image();
      img.src = r.dataUrl;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      return img;
    } catch (e) { throw e; }
  }
  function deck190ThumbPaint(cv, img, title, sub, pos) {
    const ctx = cv.getContext('2d');
    cv.width = img.naturalWidth || img.width; cv.height = img.naturalHeight || img.height;
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const t = String(title || '').slice(0, 90), s = String(sub || '').slice(0, 90);
    if (!t && !s) return;
    const fs = Math.max(18, Math.round(cv.width / 22));
    ctx.font = '700 ' + fs + 'px system-ui, sans-serif';
    const lines = [];
    if (t) lines.push({ text: t, fs });
    if (s) lines.push({ text: s, fs: Math.round(fs * 0.62) });
    const pad = Math.round(fs * 0.55);
    const blockH = lines.reduce((a, l) => a + l.fs * 1.25, 0) + pad;
    const y0 = (pos === 'top') ? 0 : cv.height - blockH;
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(0, y0, cv.width, blockH);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    let y = y0 + pad / 2;
    lines.forEach((l) => {
      ctx.font = '700 ' + l.fs + 'px system-ui, sans-serif';
      let txt = l.text;
      while (ctx.measureText(txt).width > cv.width - pad * 2 && txt.length > 4) txt = txt.slice(0, -2);
      if (txt !== l.text) txt = txt.slice(0, -1) + '…';
      ctx.fillText(txt, pad, y);
      y += l.fs * 1.25;
    });
    // Accent bar on the left edge.
    try {
      let accent = '#ffb64a';
      try { const a = getComputedStyle(document.documentElement).getPropertyValue('--focus'); if (a && a.trim()) accent = a.trim(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:68', e); }
      ctx.fillStyle = accent;
      ctx.fillRect(0, y0, Math.max(3, Math.round(cv.width / 220)), blockH);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:71', e); }
  }
  async function deck190ThumbOpen(slot) {
    try {
      slot = (typeof slot === 'number') ? slot : (typeof activeSlot === 'number' ? activeSlot : 0);
      const s = (typeof slots !== 'undefined' && slots[slot]) || null;
      if (!s) { deck190Say('Slot ' + (slot + 1) + ' is empty — load something first.'); return false; }
      if (typeof msModal !== 'function') return false;
      deck190Say('Grabbing the frame…');
      let img = null;
      try { img = await deck190ThumbFrame(slot); }
      catch (e) { deck190Say('Thumbnail failed: ' + String((e && e.message) || e).slice(0, 90)); return false; }
      let label = s.label || '';
      try { if (typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(s.url, label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:84', e); }
      const bd = msModal('deck190Thumb', '<h2>Thumbnail maker — slot ' + (slot + 1) + '</h2>' +
        '<div class="deck190-thumb-prev"><canvas id="deck190ThumbCv"></canvas></div>' +
        '<label>Title<input type="text" id="deck190ThumbTitle" maxlength="90" autocomplete="off"></label>' +
        '<label>Subtitle<input type="text" id="deck190ThumbSub" maxlength="90" autocomplete="off" placeholder="Optional — channel, episode…"></label>' +
        '<div class="row"><label>Banner</label><span class="set-actions"><button type="button" class="pin-btn" id="deck190ThumbTop">Top</button><button type="button" class="pin-btn" id="deck190ThumbBottom">Bottom</button></span></div>' +
        '<div class="actions"><button type="button" id="deck190ThumbCopy">Copy image</button><button type="button" id="deck190ThumbSave" class="primary">Save PNG…</button><button type="button" id="deck190ThumbX">Close</button></div>', 'ms-modal');
      const cv = bd.querySelector('#deck190ThumbCv');
      const ti = bd.querySelector('#deck190ThumbTitle'), si = bd.querySelector('#deck190ThumbSub');
      ti.value = String(label).slice(0, 90);
      try {
        let ch = '';
        if (typeof parseUrl === 'function') { const p = parseUrl(s.url); ch = (p && (p.channel || p.handle)) || ''; }
        if (ch) si.value = '@' + ch;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:98', e); }
      let pos = 'bottom';
      const paint = () => { try { deck190ThumbPaint(cv, img, ti.value, si.value, pos); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:100', e); } };
      ti.addEventListener('input', paint); si.addEventListener('input', paint);
      const mark = (id, p) => bd.querySelector(id).addEventListener('click', () => { pos = p; paint(); });
      mark('#deck190ThumbTop', 'top'); mark('#deck190ThumbBottom', 'bottom');
      paint();
      bd.querySelector('#deck190ThumbX').addEventListener('click', () => bd.remove());
      bd.querySelector('#deck190ThumbSave').addEventListener('click', async () => {
        try {
          paint();
          const b64 = cv.toDataURL('image/png').split(',')[1];
          const base = String(ti.value || s.label || ('slot' + (slot + 1))).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'thumbnail';
          const r = (window.deck && window.deck.saveRecording) ? await window.deck.saveRecording({ data: b64, name: base + '-thumb', ext: '.png' }) : null;
          if (r && r.ok) { deck190Say('Thumbnail saved' + (r.file ? ' → ' + r.file : '') + '.'); bd.remove(); }
          else if (r && r.cancelled) deck190Say('Thumbnail not saved (cancelled).');
          else deck190Say('Save failed: ' + ((r && r.error) || 'no bridge'));
        } catch (e) { deck190Say('Save failed.'); }
      });
      bd.querySelector('#deck190ThumbCopy').addEventListener('click', async () => {
        try {
          paint();
          const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
          if (!blob) throw new Error('encode');
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          deck190Say('Thumbnail copied — paste it anywhere.');
        } catch (e) { deck190Say('Copy needs clipboard permission — Save PNG instead.'); }
      });
      deck190Say('');
      return true;
    } catch (e) { return false; }
  }

  // ═════════ B. Spoiler-safe titles (setting + keywords, blur until hover) ═════════
  const DECK190_SP_KEY = 'deck_spoiler_v1';
  function deck190SpoilerCfg() {
    const o = deck190ReadJSON(DECK190_SP_KEY, null);
    if (o && typeof o === 'object') return { on: !!o.on, words: Array.isArray(o.words) ? o.words : [], useBlocked: o.useBlocked !== false };
    return { on: false, words: [], useBlocked: true };
  }
  // Pure core for QA.
  function deck190SpoilerMatch(text, cfg, blockedWords) {
    try {
      if (!cfg || !cfg.on) return false;
      const t = String(text || '').toLowerCase();
      if (!t) return false;
      const words = [];
      (cfg.words || []).forEach(w => { w = String(w || '').trim().toLowerCase(); if (w) words.push(w); });
      if (cfg.useBlocked !== false && Array.isArray(blockedWords)) blockedWords.forEach(w => { w = String(w || '').trim().toLowerCase(); if (w) words.push(w); });
      return words.some(w => w && t.indexOf(w) >= 0);
    } catch (e) { return false; }
  }
  function deck190BlockedWords() {
    try { if (typeof deckBlocked === 'function') return deckBlocked().keywords || []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:151', e); }
    return [];
  }
  let deck190SpoilerApplied = false;
  function deck190SpoilerSweep() {
    try {
      const cfg = deck190SpoilerCfg();
      const bw = cfg.on && cfg.useBlocked !== false ? deck190BlockedWords() : [];
      const hasWords = !!(cfg.on && ((cfg.words && cfg.words.length) || (cfg.useBlocked !== false && bw.length)));
      if (!hasWords) {
        if (!deck190SpoilerApplied) return;
        document.querySelectorAll('.deck190-spoiler').forEach(r => r.classList.remove('deck190-spoiler'));
        deck190SpoilerApplied = false;
        return;
      }
      let anyHit = false;
      const sels = [
        ['#queueList .queue-item', '.q-label'],
        ['#wlList .continue-card', '.cc-label'],
        ['#continueReel .continue-card, #continueList .continue-card', '.cc-label'],
        ['#relatedPanel .rel-item, #relatedList .rel-item', '.rel-label,.rel-title'],
        ['#vodGrid .vod-card', '.vod-t'],
        ['#homeShelf .dk-home-card, .dk-empty .dk-home-card', '.dk-home-t,.dk-home-card']
      ];
      sels.forEach(([rowSel, textSel]) => {
        let rows = null;
        try { rows = document.querySelectorAll(rowSel); } catch (e) { return; }
        rows.forEach((row) => {
          try {
            let txt = '';
            try {
              const el = row.querySelector(textSel);
              txt = ((el && el.textContent) || row.textContent || '').slice(0, 300);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:180', e); }
            // Thumbnails carry the title in tooltips too.
            try { if (!txt) txt = String(row.title || row.getAttribute('data-tip') || '').slice(0, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:182', e); }
            const hit = deck190SpoilerMatch(txt, cfg, bw);
            if (hit) anyHit = true;
            row.classList.toggle('deck190-spoiler', hit);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:184', e); }
        });
      });
      deck190SpoilerApplied = anyHit;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:187', e); }
  }
  deckEvery(2500, deck190SpoilerSweep);
  setTimeout(deck190SpoilerSweep, 2000);
  function deck190SpoilerSettings() {
    try {
      const mk = (typeof deck189mkRow === 'function') ? deck189mkRow : null;
      const row = (anchorId, id, labelHtml, controlHtml, hint) => {
        try {
          if (document.getElementById(id)) return document.getElementById(id);
          if (mk) return mk(anchorId, id, labelHtml, controlHtml, hint);
          return null;
        } catch (e) { return null; }
      };
      const on = row('setBlockKeywords', 'setSpoilerOn', 'Spoiler-safe titles',
        '<input type="checkbox" id="setSpoilerOn">', 'Blur matching titles + thumbnails until hovered.');
      if (on) {
        const cfg = deck190SpoilerCfg();
        on.checked = cfg.on;
        on.onchange = () => {
          const c = deck190SpoilerCfg(); c.on = on.checked;
          deck190WriteJSON(DECK190_SP_KEY, c);
          deck190SpoilerSweep();
          deck190Say('Spoiler blur ' + (on.checked ? 'on.' : 'off.'));
        };
      }
      const words = row('setSpoilerOn', 'setSpoilerWords', 'Spoiler keywords',
        '<input type="text" id="setSpoilerWords" placeholder="e.g. final, winner, ending" autocomplete="off">', 'Comma-separated. Matches titles anywhere.');
      if (words) {
        const cfg = deck190SpoilerCfg();
        words.value = (cfg.words || []).join(', ');
        words.onchange = () => {
          const c = deck190SpoilerCfg();
          c.words = String(words.value || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 200);
          deck190WriteJSON(DECK190_SP_KEY, c);
          deck190SpoilerSweep();
        };
      }
      const ub = row('setSpoilerWords', 'setSpoilerBlocked', 'Also use blocked words',
        '<input type="checkbox" id="setSpoilerBlocked">', 'Settings ▸ Video filters keywords count as spoilers too.');
      if (ub) {
        ub.checked = deck190SpoilerCfg().useBlocked !== false;
        ub.onchange = () => {
          const c = deck190SpoilerCfg(); c.useBlocked = ub.checked;
          deck190WriteJSON(DECK190_SP_KEY, c);
          deck190SpoilerSweep();
        };
      }
      // Auto subtitles default (Subtitles section).
      const as = row('setSubsKey', 'setTorSubAuto', 'Auto-fetch subtitles for local videos',
        '<input type="checkbox" id="setTorSubAuto">', 'No sidecar found? Search OpenSubtitles by filename once per video (needs the key above).');
      if (as) {
        as.checked = deck190Read('deck_torsub_auto', '1') !== '0';
        as.onchange = () => { try { localStorage.setItem('deck_torsub_auto', as.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:240', e); } };
      }
      // Automation API (Integrations section).
      const anchor = document.getElementById('obsOpenBtn');
      const anchorRow = anchor && anchor.closest ? anchor.closest('.row') : (anchor && anchor.parentElement);
      if (anchorRow && !document.getElementById('setRestApi')) {
        const r1 = document.createElement('div');
        r1.className = 'row';
        r1.innerHTML = '<label for="setRestApi">Local automation API <small class="set-hint">REST + events on 127.0.0.1 for Node-RED / Home Assistant / CLI. Token-gated, this PC only. Applies on next launch.</small></label><input type="checkbox" id="setRestApi">';
        anchorRow.insertAdjacentElement('afterend', r1);
        const box = document.createElement('div');
        box.className = 'row set-info';
        box.innerHTML = '<span class="hint" id="deck190RestState">Automation API: checking…</span><span class="set-actions"><button type="button" class="pin-btn" id="deck190RestToken">Copy token</button></span>';
        r1.insertAdjacentElement('afterend', box);
        const cb = r1.querySelector('#setRestApi');
        cb.checked = appSettings.restApi !== false;
        let editVersion = 0;
        const sync = async () => {
          const version = editVersion;
          try {
            let on = true, port = 0;
            try {
              const saved = (window.deck && window.deck.getSettings) ? await window.deck.getSettings() : null;
              if (saved && saved.restApi === false) on = false;
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:261', e); }
            try {
              if (window.deck && window.deck.restInfo) { const r = await window.deck.restInfo(); if (r && r.ok) port = r.port || 0; }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:264', e); }
            if (version !== editVersion) return;
            cb.checked = on;
            const st = box.querySelector('#deck190RestState');
            if (st) st.textContent = 'Automation API: ' + (port ? ('listening on 127.0.0.1:' + port) : 'off this launch') + '. Saved for next launch: ' + (on ? 'on.' : 'off.');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:268', e); }
        };
        cb.onchange = () => {
          editVersion++;
          box.querySelector('#deck190RestState').textContent = 'Unsaved: Save to turn the automation API ' + (cb.checked ? 'on' : 'off') + ' on next launch.';
        };
        deckSettingsReadNative(() => ({ restApi: cb.checked }));
        const refresh = () => { editVersion++; void sync(); };
        document.getElementById('settingsBtn')?.addEventListener('click', refresh);
        document.getElementById('settingsCancel')?.addEventListener('click', refresh);
        document.getElementById('settingsSave')?.addEventListener('deck-settings-saved', refresh);
        const tok = box.querySelector('#deck190RestToken');
        if (tok) tok.addEventListener('click', async () => {
          try {
            const r = (window.deck && window.deck.restToken) ? await window.deck.restToken() : null;
            if (r && r.ok && r.token) {
              try { await navigator.clipboard.writeText(r.token); deck190Say('API token copied — keep it secret.'); }
              catch (e) { deck190Say('Token: ' + r.token.slice(0, 8) + '… (clipboard blocked, see profile/deck-rest-token)'); }
            } else deck190Say('Token unavailable in this window.');
          } catch (e) { deck190Say('Token unavailable.'); }
        });
        sync();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:287', e); }
  }
  setTimeout(deck190SpoilerSettings, 900);
  try {
    const sb = document.getElementById('settingsBtn');
    if (sb) sb.addEventListener('click', () => setTimeout(deck190SpoilerSettings, 80));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:293', e); }

  // ═════════ C. Send to all chats (multiselect slots, confirm, stagger) ═════════
  function deck190SendableSlots() {
    const out = [];
    try {
      const n = (typeof layoutCount === 'number' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        const s = (typeof slots !== 'undefined' && slots[i]) || null;
        if (!s || !s.url || !s.parsed) continue;
        const k = s.parsed.kind;
        let name = s.label || s.url;
        try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(s.url, name); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:305', e); }
        if (k === 'twitch' && s.parsed.channel) {
          const ok = !!(window.deck && window.deck.twitchSend) && !(typeof appSettings !== 'undefined' && appSettings.chatReadOnly);
          out.push({ slot: i, platform: 'twitch', channel: s.parsed.channel, name, ok, why: ok ? '' : 'no Twitch bridge / read-only' });
        } else if ((k === 'youtube' || k === 'youtube-channel') && s.parsed.id) {
          let live = false;
          try { live = (typeof deckYtSlotLive === 'function') ? !!deckYtSlotLive(s) : false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:311', e); }
          const ok = live && !!(window.deck && window.deck.youtubeSend) && !(typeof appSettings !== 'undefined' && appSettings.chatReadOnly);
          out.push({ slot: i, platform: 'youtube', videoId: s.parsed.id, name, ok, why: ok ? '' : (live ? 'no YouTube bridge' : 'chat is only writable while live') });
        } else if (k === 'kick' && s.parsed.channel) {
          const ok = !!(window.deck && window.deck.kickSend) && !(typeof appSettings !== 'undefined' && appSettings.chatReadOnly);
          out.push({ slot: i, platform: 'kick', channel: s.parsed.channel, name, ok, why: ok ? '' : 'no Kick bridge / read-only' });
        } else if (k === 'kick-vod') {
          out.push({ slot: i, platform: 'kick', name, ok: false, why: 'VOD chat is read-only' });
        } else {
          out.push({ slot: i, platform: k, name, ok: false, why: 'no sendable chat here' });
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:320', e); }
    return out;
  }
  async function deck190MultiSend() {
    try {
      if (typeof msModal !== 'function') return false;
      const rows = deck190SendableSlots();
      if (!rows.length) { deck190Say('No loaded slots to message.'); return false; }
      const bd = msModal('deck190MS', '<h2>Send to all chats</h2>' +
        '<p class="hint">One message, every checked chat. Sends go out ~1s apart so providers don\u2019t flag them. Offline chats and VODs are read-only and stay unchecked.</p>' +
        '<div class="ev-list" id="deck190MSList">' + rows.map((r, k) =>
          '<div class="tg-row" data-k="' + k + '"><input type="checkbox" data-ms="1"' + (r.ok ? ' checked' : ' disabled') + ' aria-label="Send to slot ' + (r.slot + 1) + '">' +
          '<b></b><em>' + (r.ok ? '' : '') + '</em></div>').join('') + '</div>' +
        '<label>Message<div class="row" style="gap:6px;margin-top:4px"><input type="text" id="deck190MSMsg" maxlength="450" autocomplete="off" placeholder="Say it once…" style="flex:1"><button type="button" id="deck190MSEmote" title="Emote picker (7TV / BTTV / FFZ / Channel)">😀</button></div></label>' +
        '<div class="ms-empty" id="deck190MSOut" style="display:none"></div>' +
        '<div class="actions"><button type="button" id="deck190MSX">Close</button><button type="button" class="primary" id="deck190MSGo">Review &amp; send</button></div>', 'ms-modal');
      try {
        const emBtn = bd.querySelector('#deck190MSEmote');
        if (emBtn && typeof deckEmotePickerOpen === 'function') {
          emBtn.addEventListener('click', () => deckEmotePickerOpen(bd.querySelector('#deck190MSMsg')));
        }
      } catch (_e) { deckDebugCatch('190-pack-new2', _e); }
      bd.querySelectorAll('.tg-row').forEach((row) => {
        const r = rows[+row.dataset.k];
        row.querySelector('b').textContent = 'Slot ' + (r.slot + 1) + ' · ' + String(r.name).slice(0, 44);
        row.querySelector('em').textContent = (r.platform === 'twitch' ? 'Twitch #' + r.channel : r.platform === 'kick' && r.channel ? 'Kick #' + r.channel : r.platform === 'youtube' ? 'YouTube live' : r.platform) + (r.ok ? '' : ' — ' + r.why);
      });
      try {
        const seed = document.getElementById('chatSendInput');
        if (seed && seed.value.trim()) bd.querySelector('#deck190MSMsg').value = seed.value.trim().slice(0, 450);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:344', e); }
      bd.querySelector('#deck190MSX').addEventListener('click', () => bd.remove());
      const go = bd.querySelector('#deck190MSGo');
      let armed = null;
      go.addEventListener('click', async () => {
        try {
          const msg = bd.querySelector('#deck190MSMsg').value.trim();
          const picked = [];
          bd.querySelectorAll('.tg-row').forEach((row) => {
            const box = row.querySelector('[data-ms]');
            if (box && box.checked && !box.disabled) picked.push(rows[+row.dataset.k]);
          });
          const out = bd.querySelector('#deck190MSOut');
          if (!msg) { deck190Say('Type the message first.'); return; }
          if (!picked.length) { deck190Say('Check at least one sendable chat.'); return; }
          if (!armed) {
            armed = { msg, picked };
            out.style.display = '';
            out.textContent = 'Send "' + msg.slice(0, 80) + '" to ' + picked.length + ' chat' + (picked.length === 1 ? '' : 's') + ' (' + picked.map(r => 'slot ' + (r.slot + 1)).join(', ') + ')? Click Review & send again to confirm.';
            go.textContent = 'Confirm send to ' + picked.length;
            return;
          }
          go.disabled = true;
          let ok = 0;
          for (const t of armed.picked) {
            try {
              let r = null;
              if (t.platform === 'twitch') r = await window.deck.twitchSend(t.channel, armed.msg);
              else if (t.platform === 'kick') r = await window.deck.kickSend(t.channel, armed.msg);
              else if (t.platform === 'youtube') r = await window.deck.youtubeSend(t.videoId, armed.msg);
              if (r && r.ok) ok++;
              else {
                const d = document.createElement('div');
                d.textContent = 'Slot ' + (t.slot + 1) + ': ' + ((r && r.error) || 'failed');
                out.appendChild(d);
              }
            } catch (e) {
              const d = document.createElement('div');
              d.textContent = 'Slot ' + (t.slot + 1) + ': failed';
              out.appendChild(d);
            }
            await new Promise(res => setTimeout(res, 1200));
          }
          deck190Say(ok === armed.picked.length ? ('Sent to ' + ok + ' chat' + (ok === 1 ? '' : 's') + '.') : ('Sent to ' + ok + '/' + armed.picked.length + ' — see the list.'));
          try { const inp = document.getElementById('chatSendInput'); if (inp && inp.value.trim() === armed.msg) inp.value = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:387', e); }
          bd.remove();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:389', e); }
      });
      setTimeout(() => { try { bd.querySelector('#deck190MSMsg').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:391', e); } }, 60);
      return true;
    } catch (e) { return false; }
  }
  // "Send to all" button beside the chat send bar.
  function deck190SendAllBtn() {
    try {
      const bar = document.getElementById('chatSend');
      if (!bar || document.getElementById('sendAllBtn')) return;
      const sendBtn = document.getElementById('chatSendBtn');
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'sendAllBtn'; b.textContent = '⇶';
      b.title = 'Send to all chats… (review before anything goes out)';
      b.style.cssText = 'background:transparent;border:1px solid var(--line);border-radius:6px;color:var(--text);cursor:pointer;font-size:calc(14px * var(--font-scale, 1) * var(--ui-scale, 1));padding:2px 7px;';
      b.addEventListener('click', () => deck190MultiSend());
      if (sendBtn && sendBtn.parentElement) sendBtn.parentElement.insertBefore(b, sendBtn.nextSibling);
      else bar.appendChild(b);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:408', e); }
  }
  setTimeout(deck190SendAllBtn, 1500);
  setTimeout(deck190SendAllBtn, 5000);

  // ═════════ D. Website slot: Detect stream → play natively ═════════
  try {
    if (typeof deckWebsiteBuild === 'function') {
      const __deck190WebBuild = deckWebsiteBuild;
      deckWebsiteBuild = function(parsed) {
        const root = __deck190WebBuild.apply(this, arguments);
        try {
          if (!root || root.querySelector('[data-web-action="detect"]')) return root;
          const reload = root.querySelector('[data-web-action="reload"]');
          const b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('data-web-action', 'detect');
          b.setAttribute('data-no-action-icon', '');
          b.setAttribute('aria-label', 'Detect stream');
          b.title = 'Detect stream — find the page\u2019s video file and play it natively';
          b.innerHTML = (typeof deckIcon === 'function' ? deckIcon('film') : '▶');
          if (reload && reload.parentElement) reload.insertAdjacentElement('afterend', b);
          b.addEventListener('click', (e) => {
            try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:430', err); }
            try {
              const wv = root.querySelector('webview');
              let url = '';
              try { url = (wv && wv.getURL && wv.getURL()) || ''; } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:434', err); }
              if (!url) { deck190Say('No page loaded here yet.'); return; }
              let i = -1;
              try { i = deckWebSlotOfEl(wv); } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:437', err); }
              deck190DetectStream(url, i);
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:439', err); }
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:441', e); }
        return root;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:445', e); }
  async function deck190DetectStream(url, slot) {
    try {
      if (typeof deckUniversalResolve !== 'function') {
        if (typeof deckWebsiteVideo === 'function') deckWebsiteVideo(url, slot);
        return false;
      }
      deck190Say('Detecting the stream… (page text, yt-dlp, network sniff)');
      let r = null;
      try { r = await deckUniversalResolve(url); } catch (e) { r = null; }
      if (!r) { deck190Say('Nothing playable detected on this page.'); return false; }
      if (r.t === 'direct') {
        deck190Say('Direct stream found — playing natively.');
        try {
          if (typeof deckWebsiteVideo === 'function') deckWebsiteVideo(url, slot);
          else if (typeof loadUrl === 'function') loadUrl(url, slot);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:461', e); }
        return true;
      }
      deck190Say('No direct stream — the page itself plays here (embed).');
      return false;
    } catch (e) { return false; }
  }

  // ═════════ E. New platforms: Odysee, PeerTube, SOOP/Afreeca, Floatplane, Nebula ═════════
  const DECK190_KINDS = { odysee: 1, peertube: 1, afreeca: 1, floatplane: 1, nebula: 1 };
  const DECK190_NAME = { odysee: 'Odysee', peertube: 'PeerTube', afreeca: 'SOOP', floatplane: 'Floatplane', nebula: 'Nebula' };
  const DECK190_COLOR = { odysee: '#8b3dff', peertube: '#e07b1a', afreeca: '#0a5cc2', floatplane: '#00b2ff', nebula: '#14c8a4' };
  const DECK190_KNOWN = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'music.youtube.com', 'twitch.tv', 'clips.twitch.tv', 'kick.com', 'rumble.com', 'soundcloud.com', 'on.soundcloud.com', 'vimeo.com', 'player.vimeo.com', 'dailymotion.com', 'dai.ly', 'geo.dailymotion.com', 'instagram.com', 'open.spotify.com', 'tiktok.com', 'x.com', 'twitter.com', 'destiny.gg', 'bandcamp.com', 'odysee.com', 'afreecatv.com', 'play.afreecatv.com', 'sooplive.co.kr', 'play.sooplive.co.kr', 'floatplane.com', 'nebula.tv'];
  // Pure core for QA.
  function deck190Parse2(raw) {
    let url = null;
    try { url = new URL(String(raw || '').trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.replace(/^www\.|^m\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'odysee.com' || host.endsWith('.odysee.com')) {
      let m = url.pathname.match(/\/\$\/embed\/([^/?#]+)/);
      if (m) return { kind: 'odysee', id: decodeURIComponent(m[1]), label: 'Odysee · ' + decodeURIComponent(m[1]).slice(0, 30) };
      if (parts[0] && parts[0].startsWith('@') && parts[1]) {
        const slug = parts[0] + '/' + parts[1].split(':')[0];
        return { kind: 'odysee', id: slug, label: 'Odysee · ' + parts[1].split(':')[0].replace(/[-_]+/g, ' ').slice(0, 34) };
      }
      return null;
    }
    if (host === 'afreecatv.com' || host === 'play.afreecatv.com' || host === 'sooplive.co.kr' || host === 'play.sooplive.co.kr') {
      const bid = (parts[0] && !/^(live|station|player|embed|vod|search)$/i.test(parts[0])) ? parts[0] : (url.searchParams.get('broadcaster') || url.searchParams.get('bjid') || '');
      if (/^[A-Za-z0-9_]{2,32}$/.test(bid)) return { kind: 'afreeca', channel: bid, playHost: host.indexOf('soop') >= 0 ? 'play.sooplive.co.kr' : 'play.afreecatv.com', label: 'SOOP · ' + bid };
      return null;
    }
    if (host === 'floatplane.com') {
      const m = url.pathname.match(/^\/(?:channel|watch)\/([^/?#]+)/);
      if (m) return { kind: 'floatplane', id: decodeURIComponent(m[1]), label: 'Floatplane · login-walled' };
      return null;
    }
    if (host === 'nebula.tv') {
      const m = url.pathname.match(/^\/(?:videos|myse\/[^/]+\/)\/?([^/?#]+)/);
      const q = url.searchParams.get('v');
      const id = (m && m[1]) || q || '';
      if (id && !/^(videos|watch|search|library|originals)$/i.test(id)) return { kind: 'nebula', id: decodeURIComponent(id), label: 'Nebula · login-walled' };
      return null;
    }
    // PeerTube: any other instance with a /videos/... or /w/... path.
    if (DECK190_KNOWN.indexOf(host) < 0 && !host.endsWith('.bandcamp.com')) {
      const m = url.pathname.match(/(?:\/videos\/(?:watch|embed)\/|\/w\/)([A-Za-z0-9-]+)/);
      if (m && m[1].length >= 8) return { kind: 'peertube', host, id: m[1], label: 'PeerTube · ' + host };
    }
    return null;
  }
  try {
    const __parse190 = parseUrl;
    parseUrl = function(raw) {
      try { const p = deck190Parse2(raw); if (p) return p; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:517', e); }
      return __parse190.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:520', e); }
  function deck190SlotOfEl(el) {
    try {
      for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16); k++) {
        if (typeof screens !== 'undefined' && screens[k] && el && screens[k].contains(el)) return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:526', e); }
    return -1;
  }
  function deck190Card(wrapEl, title, note, openUrl, pageUrl) {
    try {
      const d = document.createElement('div');
      d.className = 'mp-card deck190-card';
      const b = document.createElement('b'); b.textContent = title;
      const sp = document.createElement('span'); sp.textContent = note || '';
      d.appendChild(b); d.appendChild(sp);
      if (openUrl) {
        const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Open in browser';
        btn.addEventListener('click', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(openUrl); else window.open(openUrl, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:538', e); } });
        d.appendChild(btn);
      }
      if (pageUrl && pageUrl !== openUrl) {
        const q = document.createElement('button'); q.type = 'button'; q.textContent = 'Add page…'; q.title = 'Add to Media library or Media queue';
        q.addEventListener('click', (e) => {
          e.stopPropagation();
          try {
            if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(q, pageUrl, title);
            else deckQueueReport([deckQueueAddItem(pageUrl, title)], '"' + String(title).slice(0, 50) + '"');
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:543', err); }
        });
        d.appendChild(q);
      }
      wrapEl.appendChild(d);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:547', e); }
  }
  function deck190Label(i, title, author, thumb) {
    try {
      const s = (typeof slots !== 'undefined' && slots[i]) || null;
      if (!s) return;
      try { if (typeof deckVinfoSet === 'function') deckVinfoSet(s.url, { title: title || null, channel: author || null, thumb: thumb || null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:553', e); }
      if (title && (!s.label || (s.parsed && s.label === s.parsed.label) || s.label === s.url)) s.label = String(title).slice(0, 120);
      if (thumb) s.thumb = thumb;
      try { updateSlotPicker(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:556', e); }
      try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:557', e); }
      try { if (typeof deckPaintSlotLabels === 'function') deckPaintSlotLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:558', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:559', e); }
  }
  async function deck190PeertubeResolve(wrapEl, parsed) {
    const v = wrapEl.querySelector('.nv-main');
    try {
      if (!window.deck || !window.deck.peertubeResolve) { deck190Card(wrapEl, 'PeerTube needs the desktop bridge.', 'Restart Deck fully, then reload.', null, parsed.src || ('https://' + parsed.host + '/w/' + parsed.id)); return; }
      const r = await window.deck.peertubeResolve({ host: parsed.host, id: parsed.id });
      const i = deck190SlotOfEl(v);
      if (!r || !r.ok) {
        // Instance API unreachable: fall back to the instance's own embed.
        if (i >= 0 && typeof screens !== 'undefined' && screens[i] && screens[i].contains(wrapEl)) {
          const f = document.createElement('iframe');
          f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
          f.allowFullscreen = true;
          f.src = 'https://' + parsed.host + '/videos/embed/' + encodeURIComponent(parsed.id);
          f.className = 'pt-embed';
          wrapEl.replaceWith(f);
          try { if (typeof wireHealth === 'function') wireHealth(i, f); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:576', e); }
          deck190Say('PeerTube: instance API unreachable — showing the instance player.');
        } else deck190Card(wrapEl, 'PeerTube: ' + ((r && r.error) || 'unreachable') + '.', '', null, 'https://' + parsed.host + '/w/' + parsed.id);
        return;
      }
      if (r.hls) {
        try { deckAttachHlsVideo(v, r.hls, 'PeerTube'); } catch (e) { v.src = r.mp4 || ''; }
      } else if (r.mp4) {
        try { v.src = r.mp4; const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:584', e); }
      }
      try {
        if (parsed._resumeStart && v) v.addEventListener('loadedmetadata', () => { try { v.currentTime = parsed._resumeStart; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:587', e); } }, { once: true });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:588', e); }
      deck190Label(i, r.title, r.author, r.thumb);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:590', e); }
  }
  async function deck190OdyseeMeta(i, parsed) {
    try {
      if (!window.deck || !window.deck.odyseeMeta) return;
      const r = await window.deck.odyseeMeta({ url: 'https://odysee.com/' + (parsed.id || '') });
      if (!r || !r.ok) return;
      try {
        const s = (typeof slots !== 'undefined' && slots[i]) || null;
        if (!s || deck190SlotOfEl((typeof screens !== 'undefined' && screens[i]) || null) < 0) { /* slot moved on; label by URL below */ }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:600', e); }
      deck190Label(i, r.title, r.author, r.thumb);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:602', e); }
  }
  try {
    const __build190 = buildIframe;
    buildIframe = function(parsed, muted) {
      try {
        if (parsed && DECK190_KINDS[parsed.kind]) {
          const k = parsed.kind;
          if (k === 'peertube') {
            const wrapEl = (typeof deckBuildNativePlayer === 'function')
              ? deckBuildNativePlayer({ src: null, muted, urlKey: null, label: parsed.label })
              : document.createElement('div');
            try { wrapEl.classList.add('pt-wrap'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:614', e); }
            setTimeout(() => { try { deck190PeertubeResolve(wrapEl, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:615', e); } }, 30);
            return wrapEl;
          }
          if (k === 'odysee') {
            const f = document.createElement('iframe');
            f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
            f.allowFullscreen = true;
            f.src = 'https://odysee.com/$/embed/' + encodeURIComponent(parsed.id);
            return f;
          }
          if (k === 'afreeca') {
            const f = document.createElement('iframe');
            f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
            f.allowFullscreen = true;
            f.src = 'https://' + (parsed.playHost || 'play.afreecatv.com') + '/' + encodeURIComponent(parsed.channel) + '/embed';
            return f;
          }
          // Floatplane / Nebula: login-walled, no public player — an honest
          // card with browser + queue actions instead of a dead embed.
          const wrapEl = document.createElement('div');
          wrapEl.className = 'nv-wrap deck190-wallcard';
          try {
            const v = document.createElement('video');
            v.className = 'nv-main'; v.muted = !!muted; v.playsInline = true;
            v.style.cssText = 'width:100%;height:100%;background:#000';
            wrapEl.appendChild(v);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:641', e); }
          const title = parsed.kind === 'floatplane' ? 'Floatplane needs its site login' : 'Nebula needs its site login';
          const note = 'Deck can\u2019t play ' + DECK190_NAME[k] + ' without your signed-in session. Open the page in your browser, or queue the link as a reminder.';
          const page = k === 'floatplane' ? 'https://www.floatplane.com/' : 'https://nebula.tv/';
          setTimeout(() => { try { deck190Card(wrapEl, title, note, page, null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:645', e); } }, 30);
          return wrapEl;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:648', e); }
      return __build190.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:651', e); }
  // Metadata for Odysee embeds after load.
  try {

    deckHook('loadUrl', '190-pack-new2-__load190', function(next, args) { const __load190 = function() { return next(Array.from(arguments)); }; return (function(raw, slot) {
      const r = __load190.apply(this, arguments);
      try {
        const p = (typeof parseUrl === 'function') ? parseUrl(String(raw || '')) : null;
        if (p && p.kind === 'odysee') {
          const at = (typeof slot === 'number') ? slot : (typeof activeSlot === 'number' ? activeSlot : 0);
          setTimeout(() => { try { deck190OdyseeMeta(at, p); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:661', e); } }, 600);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:663', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:666', e); }
  // Platform identity: colors + grouping keys, chained after 161's patches.
  try {
    const __kc190 = kindColor;
    kindColor = function(kind) { try { if (kind && DECK190_COLOR[kind]) return DECK190_COLOR[kind]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:670', e); } return __kc190.apply(this, arguments); };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:671', e); }
  try {
    const __po190 = deckPlatOf;
    deckPlatOf = function(url) {
      try { const k = (parseUrl(String(url || '')) || {}).kind; if (k && DECK190_KINDS[k]) return k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:675', e); }
      return __po190.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:678', e); }
  try {
    const __canon190 = deckCanonUrl;
    deckCanonUrl = function(raw) {
      try {
        const p = (typeof parseUrl === 'function') ? parseUrl(String(raw || '').trim()) : null;
        if (p && DECK190_KINDS[p.kind]) {
          if (p.kind === 'odysee') return 'od:' + String(p.id || '').toLowerCase();
          if (p.kind === 'peertube') return 'pt:' + String(p.host || '').toLowerCase() + '/' + String(p.id || '');
          if (p.kind === 'afreeca') return 'af:' + String(p.channel || '').toLowerCase();
          return 'raw:' + String(raw).trim().toLowerCase();
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:690', e); }
      return __canon190.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:693', e); }

  // ═════════ F. Torrent auto-subtitles (filename search, once per video) ═════════
  const DECK190_SUB_TRIED = {};
  function deck190TorSubAuto() { try { return deck190Read('deck_torsub_auto', '1') !== '0'; } catch (e) { return true; } }
  function deck190SubCfg() {
    try {
      const o = deck190ReadJSON('deck_subs_v1', null);
      return { key: o && o.key, user: o && o.user, pass: o && o.pass, lang: (o && o.lang) || 'en', saveSidecar: !!(o && o.saveSidecar) };
    } catch (e) { return {}; }
  }
  async function deck190TorSubTick() {
    try {
      if (!deck190TorSubAuto()) return;
      if (typeof subAttachText !== 'function' || typeof subQueryFrom !== 'function' || typeof subSearchUrl !== 'function') return;
      if (!window.deck || !window.deck.fetchJson || !window.deck.subsOsDownload) return;
      const cfg = deck190SubCfg();
      if (!cfg.key) return; // OpenSubtitles needs the key; siblings are handled by subAuto.
      const n = (typeof layoutCount === 'number' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        try {
          const s = (typeof slots !== 'undefined' && slots[i]) || null;
          if (!s || !s.url) continue;
          const kind = (s.parsed && s.parsed.kind) || '';
          if (!(kind.indexOf('local') === 0 || kind === 'direct')) continue;
          const fr = (typeof screens !== 'undefined' && screens[i]) || null;
          const v = fr ? (fr.querySelector('.nv-main') || fr.querySelector('video')) : null;
          if (!v || !v._plFile) continue; // local files only (incl. finished torrent videos)
          if (v.querySelector && v.querySelector('track')) continue;
          if (v.textTracks && v.textTracks.length) continue;
          const key = String(s.url);
          if (DECK190_SUB_TRIED[key]) continue;
          // Give sidecars / embedded tracks a chance to attach first.
          try {
            const age = Date.now() - (v._deck190SubAt || (v._deck190SubAt = Date.now()));
            if (age < 8000) continue;
          } catch (e) { continue; }
          DECK190_SUB_TRIED[key] = 1;
          const base = String(v._plFile || '').split(/[\\/]/).pop() || '';
          if (base.length < 4) continue;
          let q = null;
          try { q = subQueryFrom(base); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:734', e); }
          if (!q || !q.q) continue;
          let url = '';
          try { url = subSearchUrl(q.q, cfg.lang, q.season, q.episode, 1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:737', e); }
          if (!url) continue;
          let list = [];
          try {
            const r = await window.deck.fetchJson(url, { 'Api-Key': cfg.key, 'User-Agent': 'Deck v1.2' });
            const d = r && r.data;
            list = ((d && d.data) || []).slice(0, 5);
          } catch (e) { continue; }
          if (!list.length) continue;
          const it = list[0];
          const fid = (it && it.attributes && it.attributes.files && it.attributes.files[0] && it.attributes.files[0].file_id) || (it && it.file_id) || null;
          if (!fid) continue;
          let tgt = { url: s.url, alt: v._plFile };
          try {
            const r = await window.deck.subsOsDownload({ fileId: fid, key: cfg.key, user: cfg.user, pass: cfg.pass, saveNextTo: cfg.saveSidecar ? (tgt.alt || tgt.url) : null, lang: cfg.lang });
            if (r && r.ok && r.text) {
              try { subAttachText(i, r.text, base, cfg.lang, /\.vtt$/i.test(base), { key: 'os190:' + fid, kind: 'download' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:753', e); }
              deck190Say('Subtitles auto-attached for ' + base.slice(0, 40) + '.');
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:756', e); }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:757', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:759', e); }
  }
  setInterval(deck190TorSubTick, 15000);

  // ═════════ G. REST + CLI: remote commands + state push ═════════
  function deck190Snapshot() {
    try {
      if (typeof deckStateSnapshot === 'function') return deckStateSnapshot();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:767', e); }
    try {
      return {
        layoutCount: (typeof layoutCount === 'number' ? layoutCount : 0),
        activeSlot: (typeof activeSlot === 'number' ? activeSlot : 0),
        slots: ((typeof slots !== 'undefined' && slots) || []).slice(0, (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16)).map(s => s ? { url: s.url, label: s.label || '' } : null),
        updatedAt: Date.now()
      };
    } catch (e) { return null; }
  }
  let deck190LastPushSig = '', deck190LastPushAt = 0;
  function deck190PushState(force) {
    try {
      if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) return false;
      if (!window.deck || !window.deck.restPush) return false;
      const snap = deck190Snapshot();
      if (!snap) return false;
      const now = Date.now();
      const sig = JSON.stringify([snap.layoutCount, snap.activeSlot, (snap.slots || []).map(s => s ? [s.url, s.paused, Math.floor((s.t || 0) / 2)] : null)]);
      if (!force && sig === deck190LastPushSig && now - deck190LastPushAt < 30000) return false;
      deck190LastPushSig = sig;
      deck190LastPushAt = now;
      window.deck.restPush(snap);
      return true;
    } catch (e) { return false; }
  }
  setInterval(() => deck190PushState(false), 5000);
  setTimeout(() => deck190PushState(true), 8000);
  try {
    const __deck190Remote = (typeof deckHandleRemoteCmd === 'function') ? deckHandleRemoteCmd : null;
    if (__deck190Remote) {
      deckHandleRemoteCmd = function(cmd) {
        try {
          if (cmd && typeof cmd.type === 'string') {
            const slot = (typeof cmd.slot === 'number') ? Math.max(0, Math.min((typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16) - 1, cmd.slot | 0)) : (typeof activeSlot === 'number' ? activeSlot : 0);
            if (cmd.type === 'play') {
              if (!cmd.url) { deck190Say('play needs a url.'); return true; }
              try { input.value = cmd.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:797', e); }
              try { loadUrl(cmd.url, slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:798', e); }
              deck190PushState();
              return true;
            }
            if (cmd.type === 'pause') {
              try { if (typeof deckPlayActive === 'function') deckPlayActive('pause'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:803', e); }
              deck190PushState();
              return true;
            }
            if (cmd.type === 'toggle-mute') {
              try {
                const s = slots[slot];
                if (s && !s.muted && typeof toggleMute === 'function') toggleMute(slot);
                else if (s && s.muted && typeof toggleMute === 'function') toggleMute(slot);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:812', e); }
              deck190PushState();
              return true;
            }
            if (cmd.type === 'slot') {
              try { setActiveSlot(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:817', e); }
              return true;
            }
            if (cmd.type === 'next') {
              try {
                if (typeof ytQueue !== 'undefined' && ytQueue.length && (ytQueueIndex + 1) < ytQueue.length) playQueueIndex(ytQueueIndex + 1);
                else if (typeof deckAutoplayNext === 'function') deckAutoplayNext(slot);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:824', e); }
              deck190PushState();
              return true;
            }
            if (cmd.type === 'prev') {
              try {
                if (typeof ytQueue !== 'undefined' && ytQueue.length && ytQueueIndex > 0) playQueueIndex(ytQueueIndex - 1);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:831', e); }
              deck190PushState();
              return true;
            }
            if (cmd.type === 'record') {
              const mins = Math.max(0.5, Math.min(480, +cmd.minutes || 10));
              try {
                if (typeof deckStartRecord === 'function') {
                  deckStartRecord(slot);
                  setTimeout(() => { try { if (typeof deckRecStop === 'function') deckRecStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:840', e); } }, mins * 60000);
                  deck190Say('Recording slot ' + (slot + 1) + ' for ' + mins + ' min.');
                } else deck190Say('Recording is unavailable here.');
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:843', e); }
              return true;
            }
            if (cmd.type === 'stop-record') {
              try { if (typeof deckRecStop === 'function') deckRecStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:847', e); }
              return true;
            }
            if (cmd.type === 'chat-send') {
              (async () => {
                try {
                  const s = slots[slot];
                  const msg = String(cmd.message || '').slice(0, 450);
                  if (!s || !msg) { deck190Say('chat-send needs a loaded slot + message.'); return; }
                  const k = s.parsed && s.parsed.kind;
                  if (k === 'twitch' && s.parsed.channel && window.deck && window.deck.twitchSend) {
                    const r = await window.deck.twitchSend(s.parsed.channel, msg);
                    deck190Say(r && r.ok ? 'Message sent.' : ('Send failed: ' + ((r && r.error) || '')));
                  } else if (k === 'kick' && s.parsed.channel && window.deck && window.deck.kickSend) {
                    const r = await window.deck.kickSend(s.parsed.channel, msg);
                    deck190Say(r && r.ok ? 'Message sent.' : ('Send failed: ' + ((r && r.error) || '')));
                  } else if ((k === 'youtube' || k === 'youtube-channel') && s.parsed.id && window.deck && window.deck.youtubeSend) {
                    const r = await window.deck.youtubeSend(s.parsed.id, msg);
                    deck190Say(r && r.ok ? 'Message sent.' : ('Send failed: ' + ((r && r.error) || '')));
                  } else deck190Say('That slot has no writable chat.');
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:864', e); }
              })();
              return true;
            }
            if (cmd.type === 'state-push') { deck190PushState(); return true; }
            if (cmd.type === 'cli') {
              try {
                const cslot = (typeof cmd.slot === 'number') ? slot : (typeof activeSlot === 'number' ? activeSlot : 0);
                (cmd.queue || []).forEach((u) => { try { if (u && typeof deckQueueAddItem === 'function') deckQueueAddItem(u, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:872', e); } });
                try { if ((cmd.queue || []).length) { saveQueue(); renderQueue(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:873', e); }
                if (cmd.play) {
                  try { input.value = cmd.play; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:875', e); }
                  try { loadUrl(cmd.play, cslot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:876', e); }
                  try { setActiveSlot(cslot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:877', e); }
                }
                if (cmd.mute !== undefined) {
                  try {
                    const s = slots[cslot];
                    if (s && !!s.muted !== !!cmd.mute && typeof toggleMute === 'function') toggleMute(cslot);
                  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:883', e); }
                }
                if (cmd.pause) { try { if (typeof deckPlayActive === 'function') deckPlayActive('pause'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:885', e); } }
                if (cmd.recordMin) {
                  try {
                    if (typeof deckStartRecord === 'function') {
                      deckStartRecord(cslot);
                      setTimeout(() => { try { if (typeof deckRecStop === 'function') deckRecStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:890', e); } }, cmd.recordMin * 60000);
                    }
                  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:892', e); }
                }
                deck190PushState();
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:895', e); }
              return true;
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:899', e); }
        return __deck190Remote.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:903', e); }

  // ═════════ H. Unified disk manager (quotas + prune + auto-evict safe cats) ═════════
  const DECK190_AUTO_KEY = 'deck_store_auto_v1';
  function deck190DiskAuto() { return deck190ReadJSON(DECK190_AUTO_KEY, {}); }
  function deck190DiskOpen() {
    try {
      if (typeof msModal !== 'function') return false;
      const bd = msModal('deck190Disk', '<h2>Disk manager</h2>' +
        '<p class="hint">Sizes by folder. Caps flag growth; auto-evict only ever touches thumbnails, cache and old chat logs — recordings, downloads and offline files in Deck\'s profile are only deleted when you press Clean and confirm. Your custom save folder is shown for reference and is never cleaned here.</p>' +
        '<div class="ev-list" id="deck190DiskList"><div class="ms-empty">Measuring…</div></div>' +
        '<div class="actions"><button type="button" class="primary" id="deck190DiskX">Done</button></div>', 'ms-modal');
      bd.querySelector('#deck190DiskX').addEventListener('click', () => bd.remove());
      const box = bd.querySelector('#deck190DiskList');
      const caps = (() => { try { return JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {}; } catch (e) { return {}; } })();
      const auto = deck190DiskAuto();
      const fmt = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round((n || 0) / 1024) + ' KB';
      const names = { recordings: 'Recordings', downloads: 'Downloads', chatlogs: 'Chat logs', thumbs: 'Thumbs + cache', torrentThumbs: 'Torrent artwork', offline: 'Offline library', mediaDir: 'Save folder' };
      const SAFE_AUTO = { thumbs: 1, torrentThumbs: 1, chatlogs: 1 };
      (async () => {
        let cats = {};
        try {
          if (window.deck && window.deck.diskUsage) { const r = await window.deck.diskUsage(); if (r && r.ok && r.usage) cats = r.usage.cats || {}; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:926', e); }
        box.innerHTML = Object.keys(names).filter(k => k !== 'torrentThumbs' || Object.prototype.hasOwnProperty.call(cats, 'torrentThumbs')).map((k) => {
          const u = cats[k] || { bytes: 0, files: 0 };
          const cap = caps[k] || '';
          const over = cap && u.bytes > (+cap) * 1048576;
          const canAuto = !!SAFE_AUTO[k];
          const isAuto = !!(auto[k] && canAuto);
          return '<div class="tg-row' + (over ? ' store-over' : '') + '" data-k="' + k + '"><b>' + names[k] + '</b>' +
            '<em>' + fmt(u.bytes) + ' · ' + (u.files || 0) + ((u.files || 0) === 1 ? ' file' : ' files') + (over ? ' · over cap' : '') + '</em><span class="tg-sp"></span>' +
            '<input type="number" min="0" placeholder="Cap MB" data-cap="1" value="' + String(cap).replace(/"/g, '') + '" style="width:74px" title="Size cap in MB">' +
            (canAuto ? '<button type="button" data-auto="1" title="Delete oldest automatically past the cap">' + (isAuto ? 'Auto: on' : 'Auto: off') + '</button>' : '') +
            (k === 'mediaDir' ? '<span class="hint">Review files manually</span>' : k === 'offline'
              ? '<button type="button" data-manage="1" title="Open the offline library to review + delete">Manage…</button>'
              : '<button type="button" data-clean="1">Clean…</button>') + '</div>';
        }).join('');
        box.querySelectorAll('[data-cap]').forEach((inp) => {
          inp.addEventListener('change', () => {
            try {
              const k = inp.closest('[data-k]').dataset.k;
              let m = {};
              try { m = JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:946', e); }
              const v = parseInt(inp.value, 10);
              if (isFinite(v) && v > 0) m[k] = v; else delete m[k];
              localStorage.setItem('deck_store_caps_v1', JSON.stringify(m));
              deck190Say('Cap saved.');
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:951', e); }
          });
        });
        box.querySelectorAll('[data-auto]').forEach((b) => {
          b.addEventListener('click', () => {
            try {
              const k = b.closest('[data-k]').dataset.k;
              const m = deck190DiskAuto();
              if (m[k]) delete m[k]; else m[k] = { on: 1, at: Date.now() };
              deck190WriteJSON(DECK190_AUTO_KEY, m);
              b.textContent = m[k] ? 'Auto: on' : 'Auto: off';
              deck190Say(m[k] ? 'Auto-evict on for ' + k + ' (oldest first, past the cap).' : 'Auto-evict off for ' + k + '.');
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:963', e); }
          });
        });
        box.querySelectorAll('[data-manage]').forEach((b) => {
          b.addEventListener('click', () => {
            try { if (typeof lfOffOpen === 'function') { bd.remove(); lfOffOpen(); } else deck190Say('Open More ▸ Offline library to manage downloads.'); }
            catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:969', e); }
          });
        });
        box.querySelectorAll('[data-clean]').forEach((b) => {
          b.addEventListener('click', async () => {
            const k = b.closest('[data-k]').dataset.k;
            const go = async () => {
              try {
                b.disabled = true;
                deck190Say('Cleaning ' + k + '…');
                if (k === 'chatlogs' && window.deck && window.deck.chatLogPrune) {
                  await window.deck.chatLogPrune(30);
                  deck190Say('Chat logs older than 30 days cleared.');
                } else if (window.deck && window.deck.diskPrune) {
                  let m = {};
                  try { m = JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:984', e); }
                  const r = await window.deck.diskPrune({ cat: k, maxBytes: (m[k] || 0) * 1048576, confirmed: true });
                  deck190Say(r && r.ok ? ('Removed ' + (r.removed || 0) + ' file(s).') : ('Clean failed: ' + ((r && r.error) || '')));
                } else deck190Say('Cleaning needs the desktop bridge.');
                bd.remove();
              } catch (e) { deck190Say('Clean failed.'); }
            };
            if (k === 'recordings' || k === 'downloads' || k === 'mediaDir') {
              const c = msModal('deck190Confirm', '<h2>Delete oldest ' + k + ' files?</h2>' +
                '<p class="hint">Removes the oldest files first, down to the cap (or everything when no cap is set). This cannot be undone.</p>' +
                '<div class="actions"><button type="button" id="deck190No">Keep everything</button><button type="button" class="primary danger" id="deck190Yes">Delete oldest</button></div>', 'ms-modal');
              c.querySelector('#deck190No').addEventListener('click', () => c.remove());
              c.querySelector('#deck190Yes').addEventListener('click', async () => { c.remove(); await go(); });
            } else { go(); }
          });
        });
      })();
      return true;
    } catch (e) { return false; }
  }
  async function deck190DiskAutoTick() {
    try {
      const auto = deck190DiskAuto();
      const keys = Object.keys(auto).filter(k => auto[k] && (k === 'thumbs' || k === 'torrentThumbs' || k === 'chatlogs'));
      if (!keys.length) return;
      let caps = {};
      try { caps = JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1010', e); }
      for (const k of keys) {
        try {
          if (k === 'chatlogs') { if (window.deck && window.deck.chatLogPrune) await window.deck.chatLogPrune(30); }
          else if (window.deck && window.deck.diskPrune) {
            await window.deck.diskPrune({ cat: k, maxBytes: (caps[k] || 0) * 1048576, confirmed: true });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1017', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1019', e); }
  }
  setInterval(deck190DiskAutoTick, 3600000);
  setTimeout(deck190DiskAutoTick, 120000);

  // ═════════ I. Onboarding wizard (first run; extends empty-home) ═════════
  function deck190Onboarded() { try { return localStorage.getItem('deck_onboarded_v1') === '1'; } catch (e) { return true; } }
  function deck190FavCount() { try { return (typeof favorites !== 'undefined' && favorites ? favorites.length : 0); } catch (e) { return 0; } }
  function deck190Onboard(force) {
    try {
      if (typeof msModal !== 'function') return false;
      if (!force && deck190Onboarded()) return false;
      let step = 0;
      const bd = msModal('deck190Ob', '<h2>Welcome to Deck</h2><div id="deck190ObBody"></div>' +
        '<div class="actions"><button type="button" id="deck190ObSkip">Skip tour</button><button type="button" id="deck190ObBack">Back</button><button type="button" class="primary" id="deck190ObNext">Next</button></div>', 'ms-modal');
      const body = bd.querySelector('#deck190ObBody');
      const back = bd.querySelector('#deck190ObBack'), next = bd.querySelector('#deck190ObNext');
      const done = () => { try { localStorage.setItem('deck_onboarded_v1', '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1036', e); } bd.remove(); deck190Say('Tour done — Ctrl+K finds everything.'); };
      bd.querySelector('#deck190ObSkip').addEventListener('click', done);
      back.addEventListener('click', () => { step = Math.max(0, step - 1); paint(); });
      next.addEventListener('click', () => { if (step >= 2) done(); else { step++; paint(); } });
      function paint() {
        back.disabled = step === 0;
        next.textContent = step >= 2 ? 'Done' : 'Next';
        if (step === 0) {
          body.innerHTML = '<p class="hint"><b>1 of 3 — follow something.</b> Connect an account to import follows, or import a file (Takeout CSV, Twitch list, OPML, playlist).</p>' +
            '<div class="ev-list"><div class="tg-row"><b>Twitch / YouTube / Kick</b><span class="tg-sp"></span><button type="button" data-ob="tw">Connect…</button></div>' +
            '<div class="tg-row"><b>Import a file</b><span class="tg-sp"></span><button type="button" data-ob="file">Choose file…</button></div></div>';
          body.querySelector('[data-ob="tw"]').addEventListener('click', () => {
            try {
              const t = document.getElementById('btnTwitchConnect'), y = document.getElementById('btnYtConnect');
              deck190Say('Connect in Settings ▸ Accounts, then come back — this tour stays open.');
              try { if (typeof settingsBtn !== 'undefined' && settingsBtn) settingsBtn.click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1051', e); }
              setTimeout(() => { try { if (t) t.scrollIntoView({ block: 'center' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1052', e); } }, 400);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1053', e); }
          });
          body.querySelector('[data-ob="file"]').addEventListener('click', () => { try { if (typeof deck189ImportOpen === 'function') deck189ImportOpen(); else deck190Say('Import lives in Ctrl+K → Import subscriptions…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1055', e); } });
        } else if (step === 1) {
          body.innerHTML = '<p class="hint"><b>2 of 3 — star favorites.</b> Paste a channel link below and ★ it. Aim for 3 — live badges, toasts and Up Next all run off favorites.</p>' +
            '<div class="row"><input type="text" id="deck190ObUrl" placeholder="https://www.twitch.tv/… or youtube.com/@… " autocomplete="off" style="flex:1"><button type="button" class="pin-btn primary" id="deck190ObStar">★ Star</button></div>' +
            '<p class="hint" id="deck190ObCount"></p>';
          const count = () => {
            try { body.querySelector('#deck190ObCount').textContent = '★ ' + deck190FavCount() + ' favorite' + (deck190FavCount() === 1 ? '' : 's') + ' so far' + (deck190FavCount() >= 3 ? ' — nice.' : ' (aim for 3).'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1061', e); }
          };
          count();
          body.querySelector('#deck190ObStar').addEventListener('click', () => {
            try {
              const v = body.querySelector('#deck190ObUrl').value.trim();
              if (!v) return;
              const p = (typeof parseUrl === 'function') ? parseUrl(v) : null;
              if (!p) { deck190Say('Couldn\u2019t read that link.'); return; }
              if (typeof deckFindFavorite === 'function' && deckFindFavorite(v)) { deck190Say('Already a favorite.'); return; }
              if (typeof toggleFavorite === 'function') toggleFavorite({ url: v, label: p.label || v, kind: p.kind || '' });
              body.querySelector('#deck190ObUrl').value = '';
              count();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1074', e); }
          });
        } else {
          body.innerHTML = '<p class="hint"><b>3 of 3 — the 60-second tour.</b></p>' +
            '<div class="ev-list"><div class="tg-row"><b>Slots</b><em>Paste any link up top → Play. Drag edges for uneven splits, ⇄ swaps streams.</em></div>' +
            '<div class="tg-row"><b>Queue</b><em>Right-click anything → Add to Media queue. It autoplays when a video ends.</em></div>' +
            '<div class="tg-row"><b>Chat</b><em>Follows the focused slot. ⇶ sends one message everywhere (with review).</em></div></div>' +
            '<p class="hint">Everything lives in Ctrl+K. Home shelves in empty slots suggest what to play next.</p>';
        }
      }
      paint();
      return true;
    } catch (e) { return false; }
  }
  setTimeout(() => {
    try {
      if (deck190Onboarded()) return;
      if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) return;
      // Automated runs: the tour's backdrop would cover whatever the test clicks.
      try { if (window.deck && window.deck.qaRun && window.deck.qaRun()) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1093', e); }
      if (deck190FavCount() > 0) { try { localStorage.setItem('deck_onboarded_v1', '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1094', e); } return; }
      deck190Onboard(false);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1096', e); }
  }, 3500);

  // ═════════ J. Touch mode v2 (swipe queue, pinch zoom, small-window targets) ═════════
  function deck190TouchOn() {
    try { return document.documentElement.classList.contains('touch-mode'); } catch (e) { return false; }
  }
  // Swipe a queue row left to reveal Delete.
  try {
    const ql = document.getElementById('queueList');
    if (ql) {
      let sx = 0, row = null;
      ql.addEventListener('touchstart', (e) => {
        try {
          if (!deck190TouchOn() || !e.touches || e.touches.length !== 1) return;
          const r = e.target && e.target.closest ? e.target.closest('.queue-item') : null;
          row = r; sx = e.touches[0].clientX;
          ql.querySelectorAll('.queue-item.deck190-swipe').forEach((x) => { if (x !== r) x.classList.remove('deck190-swipe'); });
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1114', err); }
      }, { passive: true });
      ql.addEventListener('touchend', (e) => {
        try {
          if (!deck190TouchOn() || !row || !e.changedTouches || !e.changedTouches.length) return;
          const dx = e.changedTouches[0].clientX - sx;
          if (dx < -70) {
            row.classList.add('deck190-swipe');
            if (!row.querySelector('[data-tdel]')) {
              const b = document.createElement('button');
              b.type = 'button'; b.textContent = 'Delete'; b.setAttribute('data-tdel', '1');
              b.className = 'deck190-tdel';
              b.addEventListener('click', (ev) => {
                try { ev.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1127', err); }
                try {
                  const x = row.querySelector('button[title="Remove"]');
                  if (x) x.click();
                  row.classList.remove('deck190-swipe');
                } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1132', err); }
              });
              row.appendChild(b);
            }
          } else if (dx > 30) row.classList.remove('deck190-swipe');
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1137', err); }
        row = null;
      }, { passive: true });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1141', e); }
  // Pinch a slot to zoom (reuses the slot zoom state).
  try {
    const players = document.getElementById('players');
    if (players) {
      let d0 = 0, z0 = 1, si = -1;
      const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      players.addEventListener('touchstart', (e) => {
        try {
          if (!deck190TouchOn() || !e.touches || e.touches.length !== 2) return;
          const fr = e.target && e.target.closest ? e.target.closest('.screen-frame[data-slot]') : null;
          if (!fr) return;
          si = +fr.getAttribute('data-slot');
          d0 = dist(e.touches);
          try { const z = (typeof deckZoomState === 'function') ? deckZoomState(si) : null; z0 = (z && z.z) || 1; } catch (err) { z0 = 1; }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1156', err); }
      }, { passive: true });
      players.addEventListener('touchmove', (e) => {
        try {
          if (!deck190TouchOn() || !e.touches || e.touches.length !== 2 || si < 0 || !d0) return;
          const z = Math.max(1, Math.min(4, Math.round((z0 * dist(e.touches) / d0) * 20) / 20));
          try {
            if (typeof deckZoomState === 'function' && typeof deckApplyZoom === 'function') {
              const st = deckZoomState(si);
              if (st) { st.mode = 'custom'; st.z = z; if (z === 1) { st.x = 0; st.y = 0; } deckApplyZoom(si); }
            }
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1167', err); }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1168', err); }
      }, { passive: true });
      players.addEventListener('touchend', () => { d0 = 0; si = -1; }, { passive: true });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1172', e); }
  // Big hit targets in narrow windows.
  try {
    const mq = window.matchMedia('(max-width: 800px)');
    const applySmall = () => { try { document.body.classList.toggle('deck190-small', !!mq.matches); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1176', e); } };
    if (mq.addEventListener) mq.addEventListener('change', applySmall);
    applySmall();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1179', e); }
  /* Static styles live in 50-runtime-services.css. */

  // ═════════ Palette ═════════
  try {
    if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra) {
      deckPaletteExtra.push(
        { label: 'Thumbnail maker for the active slot…', run: () => deck190ThumbOpen(), icon: 'image', hay: 'thumbnail maker frame title overlay png share' },
        { label: 'Send to all chats…', run: () => deck190MultiSend(), icon: 'chat', hay: 'send all chats multiselect broadcast message' },
        { label: 'Detect stream on this website…', run: () => {
          try {
            const wv = document.querySelector('.website-browser webview');
            let url = ''; try { url = (wv && wv.getURL && wv.getURL()) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1191', e); }
            let i = -1; try { i = (typeof deckWebSlotOfEl === 'function' && wv) ? deckWebSlotOfEl(wv) : (typeof activeSlot === 'number' ? activeSlot : 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1192', e); }
            if (!url) { deck190Say('Open a website slot first.'); return; }
            deck190DetectStream(url, i);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1195', e); }
        }, icon: 'search', hay: 'detect stream website hls m3u8 native sniff' },
        { label: 'Play an Odysee / PeerTube / SOOP / Floatplane / Nebula link…', run: async () => {
          try {
            const u = (typeof askText === 'function') ? await askText('Play link', '', 'Odysee, PeerTube instance, SOOP station, Floatplane or Nebula page.') : '';
            if (!u || !String(u).trim()) return;
            const p = deck190Parse2(String(u).trim());
            if (!p) { deck190Say('Not one of those links — the address bar still takes anything.'); return; }
            try { input.value = String(u).trim(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1203', e); }
            try { loadUrl(String(u).trim(), activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1204', e); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1205', e); }
        }, icon: 'play', hay: 'odysee peertube soop afreeca floatplane nebula play' },
        { label: 'Disk manager: quotas + cleanup…', run: () => deck190DiskOpen(), icon: 'disk', hay: 'disk manager storage quota prune auto-evict recordings cache' },
        { label: 'Show onboarding tour…', run: () => deck190Onboard(true), icon: 'help', hay: 'onboarding tour welcome first run wizard favorites' },
        { label: 'Automation API status…', run: async () => {
          try {
            const r = (window.deck && window.deck.restInfo) ? await window.deck.restInfo() : null;
            deck190Say(r && r.ok ? ('Automation API ' + (r.port ? ('on 127.0.0.1:' + r.port) : 'off') + ' — Settings ▸ Integrations.') : 'Automation API info unavailable.');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1213', e); }
        }, icon: 'link', hay: 'automation api rest cli status node-red home assistant' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1217', e); }

  // ═════════ Test hooks ═════════
  try {
    window.__deck190 = Object.assign({}, window.__deck190, {
      parse2: (u) => deck190Parse2(u),
      spoilerMatch: (t, c, b) => deck190SpoilerMatch(t, c, b),
      spoilerCfg: () => deck190SpoilerCfg(),
      spoilerSet: (c) => deck190WriteJSON(DECK190_SP_KEY, c || { on: false, words: [], useBlocked: true }),
      sendable: () => deck190SendableSlots(),
      diskAuto: () => deck190DiskAuto(),
      diskOpen: () => deck190DiskOpen(),
      onboard: (f) => deck190Onboard(!!f),
      onboarded: () => deck190Onboarded(),
      webDetectBtn: () => {
        try {
          if (typeof deckWebsiteBuild !== 'function') return 'nobridge';
          const el = deckWebsiteBuild({ kind: 'website', page: 'about:blank', label: 'blank' });
          const has = !!(el && el.querySelector('[data-web-action="detect"]'));
          try { el.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1236', e); }
          return has;
        } catch (e) { return false; }
      },
      thumbPaint: (cv, img, t, s, p) => { deck190ThumbPaint(cv, img, t, s, p); return true; },
      paletteLabels: () => { try { return deckPaletteExtra.map(e => e.label); } catch (e) { return []; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('190-pack-new2:1243', e); }

  });
