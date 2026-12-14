  // Up Next uses descriptions, topics, chapters and available transcripts.
  // Content similarity leads when evidence exists; provider relevance and
  // viewing affinity remain the fallback. Title words never determine relevance.
  // Diversity limits repeated channels and near-duplicate results.
  const UN_KEY = 'deck_upnext_learn_v1';
  const UN_ON_KEY = 'deck_upnext_smart';
  function unOn() { try { return localStorage.getItem(UN_ON_KEY) !== '0'; } catch (e) { return true; } }
  function unLoad() {
    try { const o = JSON.parse(localStorage.getItem(UN_KEY) || '{}') || {}; return { hide: o.hide || {}, chan: o.chan || {}, words: o.words || {}, picks: o.picks || 0 }; }
    catch (e) { return { hide: {}, chan: {}, words: {}, picks: 0 }; }
  }
  function unSave(o) {
    try {
      // Keep it small: newest 400 dismissals, strongest 600 words / 300 channels.
      const trim = (m, n, by) => { const k = Object.keys(m); if (k.length <= n) return m; k.sort((a, b) => by(m[b]) - by(m[a])); const r = {}; k.slice(0, n).forEach(x => { r[x] = m[x]; }); return r; };
      o.hide = trim(o.hide, 400, v => v);
      o.words = trim(o.words, 600, v => Math.abs(v.w || 0));
      o.chan = trim(o.chan, 300, v => Math.abs(v.w || 0));
      localStorage.setItem(UN_KEY, JSON.stringify(o));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:35', e); }
  }
  const UN_STOP = new Set(('the a an and or of to in on for with from by at as is are was be this that these those it its you your my our we i me he she they them ' +
    'official video videos full new live stream streams vod hd 4k 1080p 720p ep episode part vs feat ft x amp how what why when who best top most more ' +
    'de la el en le les des du un une et die der das und mit ein eine que por para con').split(' '));
  function unWords(t) {
    return String(t || '').toLowerCase().replace(/https?:\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ')
      .filter(w => w.length > 2 && !UN_STOP.has(w) && !/^\d+$/.test(w)).slice(0, 24);
  }
  const unDay = 86400000;
  function unDecay(ts, days) { return ts ? Math.exp(-Math.max(0, Date.now() - ts) / (days * unDay)) : 0.3; }
  function unChanOf(it) {
    const c = it && (it.channel || (it.sub && !/^(Same channel|YouTube|Kick VOD|Twitch|From your library|Upcoming)/.test(it.sub) ? String(it.sub).split(' · ')[0].replace(/^Channel you watch · /, '') : ''));
    if (c) return String(c).trim().toLowerCase();
    if (it && /^Same channel/.test(it.sub || '')) return '__same__';
    try { const ch = deckChannelOf(it.url); if (ch && (ch.name || ch.channel)) return String(ch.name || ch.channel).toLowerCase(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:50', e); }
    return '';
  }
  // What you watch, from Deck's own history: channel time and the words of
  // titles you finished (weighted by how much of them you watched).
  let unProfile = null, unProfileAt = 0;
  function unBuildProfile() {
    if (unProfile && Date.now() - unProfileAt < 20000) return unProfile;
    const words = {}, chans = {};
    try {
      const m = deckViewedChannels();
      Object.keys(m).forEach(k => { const e = m[k]; const n = String(e.name || e.id || '').toLowerCase(); if (!n) return; chans[n] = (chans[n] || 0) + (1 - Math.exp(-(e.secs || 0) / 1800)) * unDecay(e.last, 30); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:62', e); }
    try {
      const log = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}') || {};
      Object.keys(log).forEach(k => {
        const e = log[k];
        if (!e || !e.label) return;
        const frac = e.done ? 1 : (e.dur ? Math.min(1, (e.max || 0) / e.dur) : 0.3);
        const w = (frac >= 0.6 ? 1 : frac >= 0.25 ? 0.4 : -0.2) * unDecay(e.last, 45);
        [...window.DeckContentRelevance.vector(unContent({url:e.url||k})).keys()].forEach(t => { words[t] = (words[t] || 0) + w; });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:72', e); }
    const fb = unLoad();
    Object.keys(fb.words).forEach(t => { words[t] = (words[t] || 0) + (fb.words[t].w || 0) * unDecay(fb.words[t].ts, 60); });
    Object.keys(fb.chan).forEach(c => { chans[c] = (chans[c] || 0) + (fb.chan[c].w || 0) * unDecay(fb.chan[c].ts, 60); });
    const maxW = Math.max(1, ...Object.values(words).map(Math.abs));
    Object.keys(words).forEach(t => { words[t] /= maxW; });
    unProfile = { words, chans, hide: fb.hide };
    unProfileAt = Date.now();
    return unProfile;
  }
  function unLearn(it, w) {
    try {
      const o = unLoad();
      const c = unChanOf(it);
      const now = Date.now();
      if (c && c !== '__same__') { const e = o.chan[c] || { w: 0 }; e.w = Math.max(-3, Math.min(5, (e.w || 0) + w)); e.ts = now; o.chan[c] = e; }
      [...window.DeckContentRelevance.vector(unContent(it)).keys()].forEach(t => { const e = o.words[t] || { w: 0 }; e.w = Math.max(-3, Math.min(5, (e.w || 0) + w * 0.5)); e.ts = now; o.words[t] = e; });
      if (w > 0) o.picks = (o.picks || 0) + 1;
      unSave(o);
      unProfile = null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:92', e); }
  }
  function unHide(it) {
    const o = unLoad();
    o.hide[it.url] = Date.now();
    unSave(o);
    unLearn(it, -1);
  }
  function unContent(it){try{return typeof deckAiMediaContext==='function'?deckAiMediaContext(it,undefined,{contentOnly:true}):deckVinfoGet(it.url)||{};}catch(_){return it;}}
  function unRank(items) {
    const watchSnapshot = deckWatchSnapshot();
    const prof = unBuildProfile();
    const s = slots[deckRelFor >= 0 ? deckRelFor : activeSlot];
    const seed=unContent(s||{}),curWords = new Set(window.DeckContentRelevance.words([...window.DeckContentRelevance.vector(seed).keys()].join(' ')));
    let curChan = '';
    try { const ch = deckSlotChannel(deckRelFor >= 0 ? deckRelFor : activeSlot); curChan = ch && ch.name ? String(ch.name).toLowerCase() : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:106', e); }
    const cand = items.filter(it => it && it.url && !it.info && !prof.hide[it.url]);
    const info = items.filter(it => it && it.info);
    const n = cand.length;
    if (n < 3) return items.filter(it => !(it && it.url && prof.hide[it.url]));
    // The platform's own order, remembered the first time an item is seen
    // (re-renders must not feed Deck's order back in as "relevance").
    let seq = 0;
    cand.forEach(it => { if (typeof it._src === 'number') seq = Math.max(seq, it._src + 1); });
    cand.forEach(it => { if (typeof it._src !== 'number') it._src = seq++; });
    const srcN = Math.max(...cand.map(it => it._src)) + 1;
    const scored = cand.map((it) => {
      const idx = it._src;
      let ch = unChanOf(it);
      if (ch === '__same__') ch = curChan || '__same__';
      const content=unContent(it),ws = [...window.DeckContentRelevance.vector(content).keys()];
      const rank = 1 - idx / srcN;
      const aff = Math.max(-1, Math.min(1, (prof.chans[ch] || 0)));
      let topicCur = 0, topicMe = 0;
      ws.forEach(w => { if (curWords.has(w)) topicCur += 1; topicMe += prof.words[w] || 0; });
      const topic = Math.min(1, (curWords.size ? topicCur / Math.max(3, Math.min(curWords.size, 8)) : 0) * 0.6 + Math.max(-1, Math.min(1, topicMe / 3)) * 0.4);
      let fresh = 0.4;
      const ts = it.pubMs || (it.liveAt ? Date.parse(it.liveAt) : null);
      if (ts) fresh = Math.exp(-Math.max(0, Date.now() - ts) / (21 * unDay));
      else if (it.ago) { const m = /(\d+)\s*(minute|hour|day|week|month|year)/i.exec(it.ago); if (m) { const d = +m[1] * ({ minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 })[m[2].toLowerCase()]; fresh = Math.exp(-d / 21); } }
      const views = typeof it.views === 'number' ? it.views : (typeof it.views === 'string' ? parseFloat(String(it.views).replace(/[^\d.]/g, '')) * (/[kK]/.test(it.views) ? 1e3 : /[mM]/.test(it.views) ? 1e6 : 1) : 0);
      const pop = views > 0 ? Math.min(1, Math.log10(views + 1) / 7) : 0.2;
      let cont = 0;
      try { const w = deckWatchInfo(it.url, watchSnapshot); if (w && !w.done && w.pct >= 5 && w.pct <= 90) cont = 1; } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:134', e); }
      const result=window.DeckContentRelevance.score(seed,content,{rank,affinity:aff,freshness:fresh,popularity:pop,continueWatching:cont,ai:it._contentSeed===(s?.url||'')?it._contentScore:null}),score=result.score;
      let why = '';
      if (cont) why = 'Continue watching';
      else if (aff > 0.35 && ch && ch !== curChan) why = 'You watch ' + (it.channel || ch);
      else if (ch && ch === curChan) why = 'More from this channel';
      else if (topicMe > 0.6) why = 'Like videos you finish';
      else if (result.content>0.1||it._contentSeed===s?.url) why = 'Related content';
      let plat = '';
      try { const p = parseUrl(it.url); plat = p && p.kind ? String(p.kind).split('-')[0] : ''; } catch (_) {}
      return { it, ch, plat, ws: new Set(ws), score, rank, why };
    });
    // Diversity re-rank (MMR): repeated channels, repeated platforms, and
    // near-identical titles cost a little each time so platforms criss-cross.
    const out = [];
    const pool = scored.slice();
    const perChan = {};
    const perPlat = {};
    while (pool.length) {
      const explore = false; // Discovery still respects content; never force an unrelated title match.
      let best = -1, bestV = -Infinity;
      pool.forEach((x, k) => {
        let v;
        if (explore) v = x.rank - Math.max(0, x.score - 0.3 * x.rank) * 2;
        else {
          let sim = 0;
          out.slice(-6).forEach(y => { let o = 0; x.ws.forEach(w => { if (y.ws.has(w)) o++; }); sim = Math.max(sim, o / Math.max(1, Math.min(x.ws.size, y.ws.size))); });
          v = x.score - 0.07 * (perChan[x.ch] || 0) - 0.03 * (perPlat[x.plat] || 0) - 0.12 * sim;
        }
        if (v > bestV) { bestV = v; best = k; }
      });
      const x = pool.splice(best, 1)[0];
      if (explore && !x.why) x.why = 'Something different';
      perChan[x.ch] = (perChan[x.ch] || 0) + 1;
      if (x.plat) perPlat[x.plat] = (perPlat[x.plat] || 0) + 1;
      out.push(x);
    }
    out.forEach(x => { x.it._why = x.why; });
    return out.map(x => x.it).concat(info);
  }
  // Rank inside the render, after the watched / Shorts filter.
  try {
    const __renderRelatedUn = renderRelated;
    renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
      try {
        if (Array.isArray(deckRelItems)) {
          const pinned = deckRelItems.filter(it => it && it.channelLive);
          const rest = deckRelItems.filter(it => !(it && it.channelLive));
          deckRelItems = pinned.concat(unOn() && rest.length > 2 ? unRank(rest) : rest);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:181', e); }
      const out = __renderRelatedUn.apply(this, arguments);
      try { unDecorate(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:183', e); }
      return out;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:186', e); }
  // Rows: a reason line and a ✕ "Not interested"; ▶ / ＋ teach it.
  function unDecorate() {
    const list = document.getElementById('relatedList');
    if (!list || !Array.isArray(deckRelItems)) return;
    const byUrl = {};
    deckRelItems.forEach(it => { if (it && it.url) byUrl[it.url] = it; });
    list.querySelectorAll('.rel-item').forEach(row => {
      const it = byUrl[row.dataset.tipUrl];
      if (!it || row._un) return;
      row._un = true;
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'rel-nope'; x.textContent = '✕'; x.title = 'Not interested: hide this and show less like it';
      x.setAttribute('aria-label', 'Not interested in this suggestion');
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        unHide(it);
        deckRelItems = deckRelItems.filter(y => y !== it);
        renderRelated();
        try { pbFlash('Hidden — Up Next will show less like this.'); } catch (err) { errorLine.textContent = 'Hidden from Up Next.'; }
      });
      (row.querySelector('.rel-acts') || row).appendChild(x);
      const play = row.querySelector('.rel-play'), q = row.querySelector('.rel-queue');
      if (play) play.addEventListener('click', () => unLearn(it, 1));
      if (q) q.addEventListener('click', () => unLearn(it, 0.6));
    });
  }
  // Finishing a video teaches more than clicking it.
  try {
    const __doneUn = deckWatchMarkDone;
    deckWatchMarkDone = function(url, label) {
      const r = __doneUn.apply(this, arguments);
      try {
        let ch = '';
        for (let k = 0; k < MAX_SLOTS; k++) if (slots[k] && slots[k].url === url) { const c = deckSlotChannel(k); if (c && c.name) ch = c.name; }
        unLearn({ url, title: label || '', channel: ch }, 1.5);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:222', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:225', e); }
  // Settings ▸ Library & recommendations
  (function() {
    try {
      const anchor = document.getElementById('setHideWatched') || document.querySelector('#settingsModal .settings-section:nth-of-type(1)');
      const sec = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(x => /Library/.test(x.textContent));
      if (!sec || document.getElementById('unSmart')) return;
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<label for="unSmart">Smart Up Next: order suggestions by what you watch, finish and dismiss (learned on this PC only)</label><input type="checkbox" id="unSmart">';
      const row2 = document.createElement('div');
      row2.className = 'row';
      row2.innerHTML = '<span class="hint" id="unStats" style="margin:0;flex:1"></span><button type="button" class="pin-btn" id="unReset">Reset what Up Next learned</button>';
      sec.insertAdjacentElement('afterend', row);
      row.insertAdjacentElement('afterend', row2);
      void anchor;
      const cb = row.querySelector('input');
      const paint = () => {
        cb.checked = unOn();
        const o = unLoad();
        const st = document.getElementById('unStats');
        if (st) st.textContent = (o.picks || 0) + ' picks learned · ' + Object.keys(o.hide).length + ' hidden · ' + Object.keys(o.chan).length + ' channels weighed';
      };
      cb.addEventListener('change', () => { try { localStorage.setItem(UN_ON_KEY, cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:248', e); } try { deckRelatedRefreshSoon(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:248', e); } });
      row2.querySelector('button').addEventListener('click', () => { try { localStorage.removeItem(UN_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:249', e); } unProfile = null; paint(); errorLine.textContent = 'Up Next forgot what it learned.'; });
      paint();
      const sb = document.getElementById('settingsBtn');
      if (sb) sb.addEventListener('click', () => setTimeout(paint, 60));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:253', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      unRank: (items) => unRank(items).map(x => ({ url: x.url, why: x._why || '', info: x.info })),
      unLearn: (it, w) => unLearn(it, w),
      unHide: (it) => unHide(it),
      unState: () => unLoad()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('113-upnext-ranker:262', e); }
