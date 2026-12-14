  // ═══ Auto-highlights from chat spikes ═══
  // Chat spikes (live message rate, or VOD replay density via
  // deckSpikeBuckets) mark hype moments. With highlights ON and the clip
  // buffer armed on that slot, the moment is clipped automatically (cooldown
  // per slot) and listed with seek/reveal. Pure detector (tested) + store.
  const HLG = { buckets: {}, cool: {} };
  const hlGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const hlPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:8', e); } };
  const hlOn = () => hlGet('deck_highlights', '0') === '1';
  const HL_KEY = 'deck_highlights_v1';
  function hlList() { try { return JSON.parse(hlGet(HL_KEY, '[]')) || []; } catch (e) { return []; } }
  function hlSave(l) { try { localStorage.setItem(HL_KEY, JSON.stringify(l.slice(-120))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:12', e); } }
  // Pure spike test (tested): counts per bucket → spike indexes.
  // A bucket spikes at >= max(8, 3x median of the previous up-to-10).
  function hlSpikes(counts) {
    const out = [];
    for (let i = 0; i < counts.length; i++) {
      const prev = counts.slice(Math.max(0, i - 10), i).filter(n => n > 0);
      if (!prev.length) continue;
      const sorted = prev.slice().sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      if (counts[i] >= Math.max(8, med * 3)) out.push(i);
    }
    return out;
  }
  function hlSlotPos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.currentTime)) return v.currentTime;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:30', e); }
    try { const s = slots[i]; if (s && typeof s.ytTime === 'number' && isFinite(s.ytTime)) return s.ytTime; } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:31', e); }
    return null;
  }
  // Live message rate per slot: 10s buckets over the last 10 min.
  function hlNoteLive(i) {
    try {
      const now = Date.now();
      const b = HLG.buckets[i] || (HLG.buckets[i] = new Array(60).fill(0));
      b[Math.floor(now / 10000) % 60]++;
      HLG.stamp = HLG.stamp || {};
      HLG.stamp[i] = now;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:42', e); }
  }
  try {
    const __lcPushHl = deckLcPush;
    deckLcPush = function(i, st, m) {
      const r = __lcPushHl.apply(this, arguments);
      try { if (m && m.id != null) hlNoteLive(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:48', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:51', e); }
  function hlLiveCounts(i) {
    // Reconstruct counts oldest→newest from the ring (unknown slots → zeros).
    const b = HLG.buckets[i];
    if (!b) return new Array(60).fill(0);
    const cur = Math.floor(Date.now() / 10000) % 60;
    const out = [];
    for (let k = 59; k >= 0; k--) out.push(b[(cur - k + 60 * 2) % 60]);
    return out;
  }
  function hlAdd(entry) {
    const l = hlList();
    l.push(Object.assign({ ts: Date.now() }, entry));
    hlSave(l);
    return l.length;
  }
  async function hlFire(i, at, sample) {
    const s = slots[i];
    if (!s) return false;
    if (Date.now() - (HLG.cool[i] || 0) < 3 * 60 * 1000) return false;
    HLG.cool[i] = Date.now();
    const pos = (typeof at === 'number' && isFinite(at)) ? at : hlSlotPos(i);
    let file = null;
    try {
      if (typeof deckClip !== 'undefined' && deckClip.on && deckClip.slot === i && typeof deckClipSave === 'function') {
        errorLine.textContent = 'Highlight: chat spike — saving the moment…';
        await deckClipSave();
        file = null;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:80', e); }
    hlAdd({ slot: i + 1, url: s.url, label: String(s.label || '').slice(0, 80), pos: pos != null ? Math.round(pos) : null, sample: String(sample || '').slice(0, 120), file });
    errorLine.textContent = 'Highlight saved (chat spike, slot ' + (i + 1) + ')' + (file ? ': ' + file : ' — see Highlights…') + '.';
    try { if (typeof deckNotify === 'function') deckNotify({ title: 'Highlight: ' + String(s.label || '').slice(0, 50), body: String(sample || '').slice(0, 120), url: null, slot: i, channelUrl: s.url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:83', e); }
    return true;
  }
  // Watcher: live rate spikes + VOD replay spikes (checked every 15s).
  setInterval(() => {
    try {
      if (!hlOn()) return;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url || s.private) continue;
        const kind = s.parsed && s.parsed.kind;
        const live = kind === 'twitch' || kind === 'kick' || kind === 'youtube-channel' || liveStatus[s.url] === 'on';
        if (live) {
          const counts = hlLiveCounts(i);
          const sp = hlSpikes(counts);
          if (sp.length) {
            const last = sp[sp.length - 1];
            if (last >= 57) hlFire(i, hlSlotPos(i), 'live chat spike ×' + counts[last]);
          }
        } else if (typeof deckSpikeBuckets === 'function' && typeof vodChatState !== 'undefined' && vodChatState[i] && vodChatState[i].msgs && vodChatState[i].msgs.length > 20) {
          const bk = deckSpikeBuckets(i, 60, null);
          const counts = bk.map(b => b.n);
          const sp = hlSpikes(counts);
          const pos = hlSlotPos(i);
          const hit = sp.map(k => bk[k]).filter(b => pos != null && Math.abs(b.t - pos) < 90).pop();
          if (hit && !s._hlDone) { s._hlDone = true; hlFire(i, hit.t, hit.sample); }
          if (!hit && s._hlDone && pos != null) { const still = sp.some(k => Math.abs(bk[k].t - pos) < 90); if (!still) s._hlDone = false; }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:112', e); }
  }, 15000);
  function hlHiOpen() {
    const rows = hlList().slice().reverse();
    const bd = msModal('hlHiModal', '<h2>Highlights</h2><p class="hint">Chat-spike moments, clipped automatically while Highlights is on (needs the clip buffer armed on that slot for a file).</p><div class="ev-list" id="hlHiList"></div><div class="actions"><button type="button" class="danger" id="hlHiClear">Forget all</button><button type="button" id="hlHiClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#hlHiList').innerHTML = rows.length ? rows.map((r, j) => '<div class="lp-series-row" data-j="' + j + '"><span class="lp-m"></span><span class="lp-s"></span></div>').join('') : '<div class="ms-empty">No highlights yet.</div>';
    bd.querySelectorAll('.lp-series-row').forEach((row, j) => {
      const r = rows[j];
      let hlName = (r.label || r.url || '').slice(0, 70);
      try { if (typeof deckFriendlyLabel === 'function') hlName = deckFriendlyLabel(r.url, hlName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:121', e); }
      row.querySelector('.lp-m').textContent = hlName + (r.sample ? ' — ' + r.sample.slice(0, 60) : '');
      row.querySelector('.lp-s').textContent = (r.pos != null ? fmtTime(r.pos) + ' · ' : '') + deckDateTime(new Date(r.ts));
    });
    bd.querySelector('#hlHiList')._rows = rows;
    bd.querySelector('#hlHiList').addEventListener('click', (e) => {
      const row = e.target.closest('.lp-series-row');
      if (!row) return;
      const r = bd.querySelector('#hlHiList')._rows[+row.dataset.j];
      if (!r) return;
      bd.remove();
      if (r.file && window.deck && window.deck.revealRecording) { try { window.deck.revealRecording(r.file); } catch (err) { if (typeof deckWarn === 'function') deckWarn('67-highlights:132', err); } return; }
      if (r.url) {
        loadUrl(r.url, activeSlot);
        if (r.pos != null) setTimeout(() => { try { for (let k = 0; k < MAX_SLOTS; k++) if (slots[k] && slots[k].url === r.url) { deckSeekSlot(k, r.pos); break; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('67-highlights:135', err); } }, 2600);
      }
    });
    const hlClr = bd.querySelector('#hlHiClear');
    if (!rows.length) { hlClr.disabled = true; hlClr.title = 'No highlights to forget'; }
    hlClr.addEventListener('click', () => { deckConfirm('Forget all highlights?', 'The list of saved chat-spike moments is cleared. Clip files already saved stay on disk.', 'Forget all').then((ok) => { if (!ok) return; hlSave([]); bd.remove(); }); });
    bd.querySelector('#hlHiClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#hlHiBtn')) {
        [['hlHiBtn', 'Highlights: auto-saved chat spikes…', () => hlHiOpen()]].forEach(([id, t, fn]) => {
          const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b);
        });
      }
      [
        { label: 'Highlights: auto-saved chat spikes…', run: () => hlHiOpen(), hay: 'highlight clip spike hype moment' },
        { label: 'Auto-highlights: on / off (needs clip buffer armed)', run: () => { hlPut('deck_highlights', hlOn() ? '0' : '1'); errorLine.textContent = 'Auto-highlights ' + (hlOn() ? 'on — arm the clip buffer on a slot.' : 'off.'); }, hay: 'highlight auto clip spike' }
      ].forEach(x => deckPaletteExtra.push(x));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:156', e); }
  })();
  function hlSyncSettings() {
    try { const cb = document.getElementById('setHighlights'); if (cb) cb.checked = hlOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:159', e); }
  }
  function hlSaveSettings() {
    try { const cb = document.getElementById('setHighlights'); if (cb) hlPut('deck_highlights', cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:162', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(hlSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, hlSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:169', e); }
  try {
    Object.assign(window.__deck25, {
      hlSpikes: (c) => hlSpikes(c),
      hlOn: (v) => { if (v !== undefined) hlPut('deck_highlights', v ? '1' : '0'); return hlOn(); },
      hlAdd: (e) => hlAdd(e), hlList: () => hlList(), hlClear: () => hlSave([]),
      hlFire: (i, at, s) => hlFire(i, at, s),
      hlHiOpen: () => { hlHiOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('67-highlights:178', e); }
