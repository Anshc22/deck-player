  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("ai-research-tools",run,["airecap"]);else run();})(function(){
  // === AI insight: verdicts, quotes, stance, claims, papers, tags, triage ===
  // Builds on aiComplete (90), transcripts (89), library pool (94).
  function aiJ(text) {
    const o = JSON.parse(String(text || '').replace(/```json|```/g, '').trim());
    if (o == null || o === false) throw new Error('unparseable');
    return o;
  }
  function aiModal(title, hint, bodyHtml) {
    const bd = msModal('aiModal', '<h2>' + escHtml(title).slice(0, 70) + '</h2>' +
      (hint ? '<p class="hint">' + escHtml(hint).slice(0, 200) + '</p>' : '') +
      '<div class="ev-list">' + bodyHtml + '</div>' +
      '<div class="actions"><button type="button" class="primary" data-x="close">Done</button></div>', 'ms-modal');
    bd.addEventListener('click', (e) => { if (e.target.closest('[data-x="close"]')) { try { bd.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:13', err); } } });
    return bd;
  }
  function aiFail(e) {
    const m = String((e && e.message) || e);
    if (m === 'no-key') { errorLine.textContent = 'AI needs a key first.'; try { aiOpenSettings(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:18', _); } return true; }
    errorLine.textContent = 'AI failed: ' + m.slice(0, 140);
    return false;
  }
  async function aiNeedTranscript(vid) {
    const r = await transcriptGet(vid);
    if (!r.ok) throw new Error(r.error === 'live' ? 'Livestreams have no transcript.' : 'No transcript — open Transcript and paste one first.');
    return r.segments.map(s => (s.t >= 0 ? fmtTime(s.t) + ' ' : '') + s.text).join('\n').slice(0, 14000);
  }
  function aiCopy(text, what) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
      else if (typeof deckCopyUrl === 'function') deckCopyUrl(text);
      errorLine.textContent = (what || 'Copied') + '.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:32', e); }
  }
  function aiOpenExt(url) {
    try {
      if (/^https?:\/\//i.test(url) && window.deck && window.deck.openExternal) { window.deck.openExternal(url); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:37', e); }
    errorLine.textContent = 'Cannot open links here.';
    return false;
  }
  // 1) TL;DR verdict
  async function aiTldr(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI verdict: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'tldr:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (o, cached) => {
        const bd = aiModal('Worth it? · ' + t.label.slice(0, 40),
          (cached ? '(cached) ' : '') + 'One-line verdict from the transcript.',
          '<div class="nch-row" style="display:block;"><div class="lp-m" style="font-size:calc(14px * var(--font-scale, 1));">' + escHtml(o.verdict || '') + '</div>' +
          '<div>' + (o.worth ? '✓ worth your time' : '✗ skippable') + (o.payoff ? ' · payoff <button type="button" data-a="pay">' + escHtml(o.payoff) + '</button>' : '') + '</div></div>');
        bd._o = o;
        bd.addEventListener('click', (e) => {
          if (!e.target.closest('[data-a="pay"]') || !o.payoffSec) return;
          try { deckSeekSlot(t.i, o.payoffSec); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:59', err); }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Judge the video from its transcript. Reply JSON only: {"verdict":"one line, max 140 chars","worth":true/false,"payoff":"MM:SS of the single best moment or null"}.' },
        { role: 'user', content: 'Title: ' + t.label + '\n' + txt }
      ], 300, { images: aiArtForVideo(t.vid) });
      const o = aiJ(out);
      const m = String(o.payoff || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      o.payoffSec = m ? (m[3] ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2])) : null;
      aiCachePut(ck, o);
      errorLine.textContent = '';
      show(o, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 2) Key quotes
  async function aiQuotes(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI quotes: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'quotes:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (items, cached) => {
        const bd = aiModal('Quotable · ' + t.label.slice(0, 40), (cached ? '(cached) ' : '') + 'Copy text, or copy a moment link.',
          items.slice(0, 8).map((q, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m">“' + escHtml(q.text || '') + '”</div>' +
            '<div style="font-size:calc(12px * var(--font-scale, 1));color:var(--text-dim)">' + (q.t >= 0 ? escHtml(fmtTime(q.t)) + ' ' : '') +
            '<button type="button" data-a="copy">Copy</button> ' + (q.t >= 0 ? '<button type="button" data-a="link">Moment link</button>' : '') + '</div></div>'
          ).join(''));
        bd._items = items;
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const q = bd._items[+b.closest('.nch-row').dataset.j];
          if (!q) return;
          if (b.dataset.a === 'copy') aiCopy('"' + q.text + '"' + (q.t >= 0 ? ' (' + t.label + ' @ ' + fmtTime(q.t) + ')' : ''), 'Quote copied');
          else {
            try {
              const u = 'https://www.youtube.com/watch?v=' + t.vid + '&t=' + Math.max(0, Math.floor(q.t)) + 's';
              aiCopy(u, 'Moment link copied');
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:104', err); }
          }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Pick the 5 most quotable lines. Reply JSON array only: [{"t":seconds or null,"text":"exact words"}].' },
        { role: 'user', content: txt }
      ], 600, { images: aiArtForVideo(t.vid) });
      const items = aiJ(out);
      if (!Array.isArray(items) || !items.length) throw new Error('quotes came back unparseable — retry');
      aiCachePut(ck, items);
      errorLine.textContent = '';
      show(items, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 3) Clickbait verdict
  async function aiClickbait(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI clickbait check: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'bait:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (o, cached) => {
        const pct = Math.max(0, Math.min(100, +o.score || 0));
        const bd = aiModal('Clickbait check · ' + t.label.slice(0, 40), (cached ? '(cached) ' : '') + 'Does it deliver the title?',
          '<div class="nch-row" style="display:block;"><div style="background:var(--bg-inset);border-radius:4px;height:10px;"><div style="width:' + pct + '%;height:10px;border-radius:4px;background:var(--focus);"></div></div>' +
          '<div class="lp-m">' + pct + '/100 — ' + escHtml(o.note || '') + '</div>' +
          (o.payoff ? '<div>Payoff <button type="button" data-a="pay">' + escHtml(o.payoff) + '</button></div>' : '<div>Never really delivers it.</div>') + '</div>');
        bd.addEventListener('click', (e) => {
          if (!e.target.closest('[data-a="pay"]')) return;
          const m = String(o.payoff || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
          if (!m) return;
          const sec = m[3] ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
          try { deckSeekSlot(t.i, sec); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:142', err); }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Score title-vs-content 0-100 (100 = fully delivers). Reply JSON only: {"score":N,"payoff":"MM:SS of delivery or null","note":"under 15 words"}.' },
        { role: 'user', content: 'Title: ' + t.label + '\n' + txt }
      ], 300, { images: aiArtForVideo(t.vid) });
      const o = aiJ(out);
      aiCachePut(ck, o);
      errorLine.textContent = '';
      show(o, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 4) Stance meter
  async function aiStance(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI stance: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'stance:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (o, cached) => {
        aiModal('Stance · ' + t.label.slice(0, 40), (cached ? '(cached) ' : '') + 'Which side, how hard, any sponsor slant.',
          '<div class="nch-row" style="display:block;"><div class="lp-m"><b>' + escHtml(o.side || 'unclear') + '</b> · one-sided ' + escHtml(String(o.scale != null ? o.scale : '?')) + '/10</div>' +
          '<div>' + escHtml(o.note || '') + '</div>' + (o.slant ? '<div style="font-size:calc(12px * var(--font-scale, 1));color:var(--text-dim)">Sponsor slant: ' + escHtml(o.slant) + '</div>' : '') + '</div>');
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'For reviews/debates: which side, 1-10 one-sidedness, any sponsor slant with timestamp. Reply JSON only: {"side":"...","scale":N,"slant":"... or null","note":"under 20 words"}.' },
        { role: 'user', content: 'Title: ' + t.label + '\n' + txt }
      ], 400, { images: aiArtForVideo(t.vid) });
      const o = aiJ(out);
      aiCachePut(ck, o);
      errorLine.textContent = '';
      show(o, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 5) Fact-check assist (claims + search links, no verdicts)
  async function aiFactcheck(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI fact-check: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'facts:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (items, cached) => {
        const bd = aiModal('Checkable claims · ' + t.label.slice(0, 40), (cached ? '(cached) ' : '') + 'We list claims + search links. You judge.',
          (items.length ? items.slice(0, 12).map((c, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m">' + escHtml(c.claim || '') + '</div>' +
            '<button type="button" data-a="search">Search this claim</button></div>'
          ).join('') : '<div class="ms-empty">No checkable claims found.</div>'));
        bd._items = items;
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a="search"]');
          if (!b) return;
          const c = bd._items[+b.closest('.nch-row').dataset.j];
          if (c) aiOpenExt('https://www.google.com/search?q=' + encodeURIComponent(c.claim || c.query || ''));
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'List only checkable factual claims (no opinions, no verdicts). Reply JSON array only: [{"claim":"..."}]. Max 12.' },
        { role: 'user', content: txt }
      ], 700, { images: aiArtForVideo(t.vid) });
      const items = aiJ(out);
      if (!Array.isArray(items)) throw new Error('claims came back unparseable — retry');
      aiCachePut(ck, items);
      errorLine.textContent = '';
      show(items, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 6) Paper linker (deterministic DOI/arXiv first, AI for informal mentions)
  function aiPaperRefs(text, desc) {
    const out = [], seen = new Set();
    const push = (kind, id, label) => {
      const k = kind + ':' + id;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ kind, id, label: label || id });
    };
    String(text || '').replace(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g, (m) => { push('doi', m.replace(/[).,;]+$/, ''), m.replace(/[).,;]+$/, '')); return ''; });
    String(text || '').replace(/arXiv:\s*(\d{4}\.\d{4,5})(v\d+)?/gi, (m, id) => { push('arxiv', id, 'arXiv:' + id); return ''; });
    String(desc || '').replace(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g, (m) => { push('doi', m.replace(/[).,;]+$/, ''), m.replace(/[).,;]+$/, '')); return ''; });
    return out;
  }
  function aiPaperUrl(p) {
    if (p.kind === 'doi') return 'https://doi.org/' + p.id;
    if (p.kind === 'arxiv') return 'https://arxiv.org/abs/' + p.id;
    return 'https://scholar.google.com/scholar?q=' + encodeURIComponent(p.label || p.id);
  }
  async function aiPaper(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI papers: reading…';
      const txt = await aiNeedTranscript(t.vid);
      let desc = '';
      try {
        if (window.deck && window.deck.ytVideoDetails) {
          const d = await window.deck.ytVideoDetails(t.vid.replace(/^yt:/, ''));
          desc = (d && (d.desc || d.description)) || '';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:253', e); }
      const direct = aiPaperRefs(txt, desc);
      const ck = 'paper:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (items, cached) => {
        const bd = aiModal('Papers · ' + t.label.slice(0, 40), (cached ? '(cached) ' : '') + 'DOIs/arXiv found directly; informal mentions via AI.',
          (items.length ? items.map((p, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m">' + escHtml(p.label || p.id) + ' <span style="color:var(--text-dim)">[' + escHtml(p.kind) + (p.viaAI ? ', via AI' : '') + ']</span></div>' +
            '<button type="button" data-a="open">Open</button> <button type="button" data-a="copy">Copy link</button></div>'
          ).join('') : '<div class="ms-empty">No papers detected.</div>'));
        bd._items = items;
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const p = bd._items[+b.closest('.nch-row').dataset.j];
          if (!p) return;
          const u = aiPaperUrl(p);
          if (b.dataset.a === 'open') aiOpenExt(u);
          else aiCopy(u, 'Paper link copied');
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      let informal = [];
      try {
        const out = await aiChat([
          { role: 'system', content: 'Find informally mentioned studies ("the 2021 Stanford sleep study"). Reply JSON array only: [{"label":"...","detail":"authors/year/journal if stated"}]. Max 8. Empty array if none.' },
          { role: 'user', content: txt.slice(0, 10000) }
        ], 500, { images: aiArtForVideo(t.vid) });
        const arr = aiJ(out);
        if (Array.isArray(arr)) informal = arr.map(x => ({ kind: 'mention', id: x.label || '', label: (x.label || '') + (x.detail ? ' — ' + x.detail : ''), viaAI: true }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:283', e); }
      const items = direct.concat(informal).slice(0, 12);
      aiCachePut(ck, items);
      errorLine.textContent = '';
      show(items, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 7) AI auto-tagger (batch accept into favorite tags + notes)
  async function aiAutotag(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      errorLine.textContent = 'AI tags: reading…';
      const txt = await aiNeedTranscript(t.vid);
      const ck = 'autotag:' + aiModel() + ':' + t.vid;
      let tags = (aiCacheGet(ck) || {}).v || null;
      if (!tags) {
        const out = await aiChat([
          { role: 'system', content: 'Suggest 4-8 short lowercase topic tags (single words or two-word, no #). Reply JSON array of strings only.' },
          { role: 'user', content: 'Title: ' + t.label + '\n' + txt.slice(0, 8000) }
        ], 200, { images: aiArtForVideo(t.vid) });
        tags = aiJ(out).filter(x => typeof x === 'string').map(x => x.toLowerCase().replace(/[^a-z0-9 _-]/g, '').trim()).filter(Boolean).slice(0, 8);
        if (!tags.length) throw new Error('no tags came back — retry');
        aiCachePut(ck, tags);
      }
      errorLine.textContent = '';
      const bd = aiModal('Tags for ' + t.label.slice(0, 40), 'Tick to apply. Tags land on the favorite (if saved) and always in the note text.',
        tags.map((g, j) => '<div class="nch-row" data-j="' + j + '"><label style="display:flex;gap:8px;align-items:center;"><input type="checkbox" checked data-t="1"> <span class="lp-m">#' + escHtml(g) + '</span></label></div>').join('') +
        '<div class="actions" style="margin-top:8px"><button type="button" class="primary" data-a="apply">Apply ticked</button></div>');
      bd.addEventListener('click', (e) => {
        if (!e.target.closest('[data-a="apply"]')) return;
        const picked = [];
        bd.querySelectorAll('.nch-row').forEach(row => {
          if (row.querySelector('[data-t]').checked) picked.push(tags[+row.dataset.j]);
        });
        if (!picked.length) { errorLine.textContent = 'Nothing ticked.'; return; }
        const s = slots[t.i];
        const url = (s && s.url) || ('https://www.youtube.com/watch?v=' + t.vid);
        try {
          const f = (favorites || []).find(x => x && x.url === url);
          if (f) {
            const cur = Array.isArray(f.tags) ? f.tags.map(String) : [];
            picked.forEach(tag => { if (cur.indexOf(tag) < 0) cur.push(tag); });
            f.tags = cur;
            try { saveFavorites(); renderFavorites(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:329', err); }
          }
          if (typeof getNote === 'function' && typeof setNote === 'function') {
            const note = String(getNote(url) || '');
            const add = picked.filter(tag => new RegExp('#' + tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9_-])', 'i').test(note) === false).map(tag => '#' + tag).join(' ');
            if (add) setNote(url, (note + ' ' + add).trim());
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:336', e); }
        errorLine.textContent = 'Applied #' + picked.join(' #') + '.';
        try { bd.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:338', err); }
      });
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 8) Playlist namer/describer
  const PLMETA_KEY = 'deck_playlist_meta_v1';
  function plMetaAll() { try { return JSON.parse(localStorage.getItem(PLMETA_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function aiUntitledPls() {
    try {
      return Object.keys(deckPlaylists || {}).filter(n => /^(playlist|new playlist|mix|queue)/i.test(n) && (deckPlaylists[n] || []).length);
    } catch (e) { return []; }
  }
  async function aiPlaylistMeta(name) {
    try {
      if (!aiKey()) { aiNeedKey(); return false; }
      const names = Object.keys(deckPlaylists || {});
      if (!names.length) { errorLine.textContent = 'No playlists yet.'; return false; }
      if (!name) {
        const auto = aiUntitledPls();
        if (auto.length === 1) name = auto[0];
        else if (auto.length > 1) {
          name = await askText('Playlist to name (' + auto.length + ' untitled)', auto[0], auto.join(' / '));
          if (name == null) return false;
          if (!deckPlaylists[name]) { errorLine.textContent = 'No playlist called that.'; return false; }
        } else {
          name = await askText('Playlist to name', names[0], names.join(' / '));
          if (name == null || !deckPlaylists[name]) return false;
        }
      }
      const items = (deckPlaylists[name] || []).slice(0, 25);
      errorLine.textContent = 'AI naming "' + name.slice(0, 30) + '"…';
      const ck = 'plmeta:' + aiModel() + ':' + name;
      const hit = aiCacheGet(ck);
      const show = (o, cached) => {
        const bd = aiModal('Name "' + name.slice(0, 40) + '"', (cached ? '(cached) ' : '') + 'Preview, then apply.',
          '<div class="nch-row" style="display:block;"><div class="lp-m" style="font-size:calc(14px * var(--font-scale, 1));"><b>' + escHtml(o.title || '') + '</b></div>' +
          '<div>' + escHtml(o.desc || '') + '</div></div>' +
          '<div class="actions" style="margin-top:8px"><button type="button" class="primary" data-a="apply">Apply title + save description</button></div>');
        bd.addEventListener('click', (e) => {
          if (!e.target.closest('[data-a="apply"]')) return;
          try {
            const list = deckPlaylists[name] || [];
            const nt = String(o.title || '').slice(0, 60).trim();
            if (nt && nt !== name && !deckPlaylists[nt]) {
              deckPlaylists[nt] = list;
              delete deckPlaylists[name];
              name = nt;
            }
            const m = plMetaAll();
            m[name] = { desc: String(o.desc || '').slice(0, 300), ts: Date.now() };
            try { localStorage.setItem(PLMETA_KEY, JSON.stringify(m)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:389', err); }
            try { deckPlChanged(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:390', err); }
            errorLine.textContent = 'Playlist renamed + description saved.';
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:392', err); }
          try { bd.remove(); } catch (err2) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:393', err2); }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Name the playlist and describe it in one line. Reply JSON only: {"title":"under 50 chars","desc":"under 140 chars"}.' },
        { role: 'user', content: items.map(x => (x.label || x.url)).join('\n').slice(0, 3000) }
      ], 250);
      const o = aiJ(out);
      aiCachePut(ck, o);
      errorLine.textContent = '';
      show(o, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  try {
    const __plRenderWinDesc = deckPlRenderWin;
    deckPlRenderWin = function() {
      const r = __plRenderWinDesc.apply(this, arguments);
      try {
        const name = deckPlWin.name;
        const m = plMetaAll()[name];
        if (name && m && m.desc && !document.getElementById('plDescLine')) {
          const h = document.querySelector('#fxModal.pl-modal h2, #fxModal h2');
          if (h) {
            const d = document.createElement('p');
            d.id = 'plDescLine';
            d.className = 'hint';
            d.textContent = m.desc;
            h.after(d);
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:425', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:428', e); }
  // 9) Resurrection triage briefs
  async function aiResTriage() {
    try {
      if (!aiKey()) { aiNeedKey(); return false; }
      const g = (typeof resRows === 'function') ? resRows() : { stale: [], finished: [] };
      const items = (g.stale || []).concat(g.finished || []).slice(0, 8);
      if (!items.length) { errorLine.textContent = 'Nothing stale to triage.'; return false; }
      errorLine.textContent = 'AI triage: briefing ' + items.length + ' favorites…';
      const ctx = items.map(it => {
        const r = it.r || {};
        return { url: r.url, label: r.label || r.url, channel: r.channel || '', tags: (r.tags || []).join(','), why: it.why || '' };
      });
      const ck = 'triage:' + aiModel() + ':' + ctx.map(x => x.url).join('|').slice(0, 200);
      const hit = aiCacheGet(ck);
      const show = (briefs, cached) => {
        const bd = aiModal('Keep or cut? ' + (cached ? '(cached)' : ''), 'One paragraph each. Remove prunes (Undo lives in Resurrection review).',
          briefs.map((b, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m"><b>' + escHtml((ctx[j] && ctx[j].label || '').slice(0, 50)) + '</b> — ' + escHtml(b.brief || '') + '</div>' +
            '<div><button type="button" data-a="play">Play</button> <button type="button" data-a="rm">Remove</button></div></div>'
          ).join(''));
        bd._urls = ctx.map(x => x.url);
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const u = bd._urls[+b.closest('.nch-row').dataset.j];
          if (!u) return;
          if (b.dataset.a === 'play') { try { input.value = u; loadUrl(u, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:455', err); } return; }
          try {
            const r = (typeof resPrune === 'function') ? resPrune([u]) : { n: 0 };
            errorLine.textContent = r.n ? 'Pruned.' : 'Not pruned.';
            b.closest('.nch-row').remove();
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:460', err); }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'For each saved video write a keep-or-cut brief: what it is, why they may have saved it, verdict. Reply JSON array only: [{"brief":"under 40 words"}] in order.' },
        { role: 'user', content: JSON.stringify(ctx.map(c => ({ label: c.label, channel: c.channel, tags: c.tags, note: c.why }))).slice(0, 5000) }
      ], 700, { images: typeof deckAiArtList === 'function' ? deckAiArtList(items, 4) : [] });
      const briefs = aiJ(out);
      if (!Array.isArray(briefs)) throw new Error('triage came back unparseable — retry');
      aiCachePut(ck, briefs);
      errorLine.textContent = '';
      show(briefs, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 10) Finish-or-drop verdicts for half-watched videos
  async function aiFinishDrop() {
    try {
      if (!aiKey()) { aiNeedKey(); return false; }
      let inprog = [];
      try {
        const m = loadResumeMap() || {};
        inprog = Object.keys(m).map(url => ({ url, r: m[url] }))
          .filter(x => x.r && x.r.t > 60 && !(x.r.dur && x.r.t >= x.r.dur - 8))
          .sort((a, b) => (b.r.ts || 0) - (a.r.ts || 0)).slice(0, 8);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:486', e); }
      if (!inprog.length) { errorLine.textContent = 'Nothing half-watched.'; return false; }
      errorLine.textContent = 'AI verdicts: reading transcripts…';
      const jobs = [];
      for (const x of inprog) {
        let vid = null;
        try { const p = parseUrl(x.url); if (p && p.kind === 'youtube' && p.id) vid = p.id; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:492', e); }
        if (!vid) continue;
        try {
          const r = await transcriptGet(vid);
          if (!r.ok) continue;
          jobs.push({ x, text: r.segments.map(s => (s.t >= 0 ? fmtTime(s.t) + ' ' : '') + s.text).join('\n').slice(0, 9000) });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:498', e); }
      }
      if (!jobs.length) { errorLine.textContent = 'No transcripts for the half-watched videos (paste one via Transcript).'; return false; }
      const ck = 'findrop:' + aiModel() + ':' + jobs.map(j => j.x.url).join('|').slice(0, 200);
      const hit = aiCacheGet(ck);
      const show = (rows, cached) => {
        const bd = aiModal('Finish or drop? ' + (cached ? '(cached)' : ''), 'Payoff position + verdict per video.',
          rows.map((v, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m"><b>' + escHtml((function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(jobs[j].x.url, jobs[j].x.r.label || jobs[j].x.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:506', e); } return (jobs[j].x.r.label || jobs[j].x.url).slice(0, 50); })()) + '</b> — ' +
            (v.keep ? 'FINISH' : 'DROP') + ': ' + escHtml(v.why || '') + '</div><div>' +
            (v.payoff != null ? '<button type="button" data-a="pay">Jump to payoff</button> ' : '') +
            '<button type="button" data-a="drop">Drop (mark finished)</button></div></div>'
          ).join(''));
        bd._jobs = jobs;
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const jb = bd._jobs[+b.closest('.nch-row').dataset.j];
          const v = rows[+b.closest('.nch-row').dataset.j];
          if (!jb) return;
          if (b.dataset.a === 'pay' && v && v.payoff != null) {
            try { input.value = jb.x.url; loadUrl(jb.x.url, activeSlot); setTimeout(() => { try { deckSeekSlot(activeSlot, v.payoff); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:519', err); } }, 2500); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:519', err); }
            return;
          }
          try { deckWatchMarkDone(jb.x.url, jb.x.r.label); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:522', err); }
          try { if (typeof clearResume === 'function') clearResume(jb.x.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:523', err); }
          errorLine.textContent = 'Dropped (marked finished).';
          b.closest('.nch-row').remove();
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'For each video: where is the payoff (seconds) and does the rest earn it? Reply JSON array only, in order: [{"payoff":seconds or null,"keep":true/false,"why":"under 20 words"}].' },
        { role: 'user', content: JSON.stringify(jobs.map(j => ({ at: Math.round(j.x.r.t), of: j.x.r.dur || '?', text: j.text.slice(0, 2500) }))).slice(0, 12000) }
      ], 700, { images: typeof deckAiArtList === 'function' ? deckAiArtList(jobs.map(j => j.x), 4) : [] });
      const rows = aiJ(out);
      if (!Array.isArray(rows)) throw new Error('verdicts came back unparseable — retry');
      aiCachePut(ck, rows);
      errorLine.textContent = '';
      show(rows, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 11) Meaning duplicates (transcript similarity, not titles)
  async function aiMeaningDupes() {
    try {
      if (!aiKey()) { aiNeedKey(); return false; }
      const cands = (favorites || []).filter(f => {
        try { return ((parseUrl(f.url) || {}).kind === 'youtube'); } catch (e) { return false; }
      }).slice(0, 10);
      if (cands.length < 2) { errorLine.textContent = 'Need at least 2 favorited videos to compare.'; return false; }
      errorLine.textContent = 'AI duplicates: reading transcripts…';
      const docs = [];
      for (const f of cands) {
        let vid = null;
        try { vid = (parseUrl(f.url) || {}).id; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:553', e); }
        if (!vid) continue;
        try {
          const r = await transcriptGet(vid);
          if (!r.ok) continue;
          docs.push({ url: f.url, label: f.label || f.url, head: r.segments.slice(0, 40).map(s => s.text).join(' ').slice(0, 1500) });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:559', e); }
      }
      if (docs.length < 2) { errorLine.textContent = 'Too few transcripts (open Transcript on videos to add them).'; return false; }
      const ck = 'dupes:' + aiModel() + ':' + docs.map(d => d.url).join('|').slice(0, 200);
      const hit = aiCacheGet(ck);
      const show = (groups, cached) => {
        const bd = aiModal('Same content, different titles ' + (cached ? '(cached)' : ''), 'Transcript-matched groups. Keep one, prune the rest.',
          (groups.length ? groups.map((g, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><div class="lp-m">' +
            g.map(u => { const d = docs.find(x => x.url === u); return escHtml(((d && d.label) || u).slice(0, 50)); }).join('  ≈  ') +
            '</div><div><button type="button" data-a="keep1">Keep first, prune rest</button></div></div>'
          ).join('') : '<div class="ms-empty">No meaning-duplicates found.</div>'));
        bd._groups = groups;
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a="keep1"]');
          if (!b) return;
          const g = bd._groups[+b.closest('.nch-row').dataset.j] || [];
          try {
            const r = (typeof resPrune === 'function') ? resPrune(g.slice(1)) : { n: 0 };
            errorLine.textContent = r.n ? ('Pruned ' + r.n + '.') : 'Nothing pruned.';
            b.closest('.nch-row').remove();
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:580', err); }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Group videos covering the SAME content (reuploads, same story). Reply JSON array of URL arrays only, e.g. [["u1","u2"]]. Empty array if none.' },
        { role: 'user', content: JSON.stringify(docs.map((d, j) => ({ url: d.url, label: d.label, text: d.head }))).slice(0, 12000) }
      ], 500, { images: typeof deckAiArtList === 'function' ? deckAiArtList(docs, 4) : [] });
      const groups = aiJ(out).filter(g => Array.isArray(g) && g.length > 1);
      aiCachePut(ck, groups);
      errorLine.textContent = '';
      show(groups, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 12) Smart-search follow-ups ("more like #2 but shorter")
  async function aiSearchFollow(followup) {
    try {
      const ctx = window.__aiLastSearch;
      if (!ctx || !ctx.cands || !ctx.cands.length) { errorLine.textContent = 'Run an AI smart search first.'; return false; }
      if (followup == null) followup = await askText('Refine ("more like #2 but shorter")', '');
      if (followup == null || !String(followup).trim()) return false;
      if (!aiKey()) { aiNeedKey(); return false; }
      let pool = ctx.cands.slice();
      const f = String(followup);
      const ref = f.match(/#(\d+)/);
      let anchor = null;
      if (ref) {
        const n = +ref[1];
        if (ctx.order && ctx.order[n - 1] != null) anchor = ctx.cands[ctx.order[n - 1].i] || ctx.cands[n - 1] || null;
        else anchor = ctx.cands[n - 1] || null;
      }
      const low = f.toLowerCase();
      if (/shorter|short\b/.test(low)) pool = pool.slice().sort((a, b) => (a.dur || 1e9) - (b.dur || 1e9));
      if (/longer|long\b/.test(low)) pool = pool.slice().sort((a, b) => (b.dur || 0) - (a.dur || 0));
      if (/newer|fresh|recent|latest/.test(low)) pool = pool.slice(0, Math.max(10, Math.floor(pool.length / 2)));
      if (/same channel|same creator/.test(low) && anchor) pool = pool.filter(r => (r.channel || '') === (anchor.channel || '')).concat(pool.filter(r => (r.channel || '') !== (anchor.channel || '')));
      pool = pool.slice(0, 25);
      errorLine.textContent = 'AI follow-up: re-ranking…';
      const out = await aiChat([
        { role: 'system', content: 'Re-rank for the follow-up given the original request and results. Reply JSON array only: [{"i":index into CANDIDATES,"why":"under 10 words"}]. Max 15.' },
        { role: 'user', content: 'Original: ' + ctx.q + '\nFollow-up: ' + f + (anchor ? '\nReference item: ' + anchor.label : '') + '\nCANDIDATES:\n' + pool.map((r, j) => j + ': ' + r.label.slice(0, 70) + ' (' + (r.channel || '?') + (r.dur ? ', ' + fmtTime(r.dur) : '') + ')').join('\n').slice(0, 5000) }
      ], 500);
      let order = aiJ(out);
      if (!Array.isArray(order)) throw new Error('re-rank came back unparseable — retry');
      order = order.filter(x => x && pool[x.i]).slice(0, 15);
      try { window.__aiLastSearch = { q: ctx.q + ' → ' + f, cands: pool }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:626', e); }
      errorLine.textContent = '';
      const bd = aiModal('Refined: ' + f.slice(0, 45), 'Based on "' + String(ctx.q).slice(0, 40) + '".',
        order.map((x, j) => {
          const r = pool[x.i];
          return '<div class="nch-row" data-j="' + j + '"><span class="lp-m">#' + (j + 1) + ' ' + escHtml(r.label.slice(0, 55)) + ' — ' + escHtml(x.why || '') + '</span><span class="tg-sp"></span><button type="button" data-a="play">Play</button><button type="button" data-a="queue">Queue</button></div>';
        }).join(''));
      bd._order = order; bd._pool = pool;
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const x = bd._order[+b.closest('.nch-row').dataset.j];
        const r = x && bd._pool[x.i];
        if (!r) return;
        if (b.dataset.a === 'play') { try { input.value = r.url; loadUrl(r.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:640', err); } return; }
        e.stopPropagation();
        if (typeof deckAddMenuOpen === 'function') { deckAddMenuOpen(b, r.url, r.label); return; }
        try { deckQueueReport([deckQueueAddItem(r.url, r.label)], ''); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:641', err); }
      });
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  // 13) Rank explanations v2 (generated "why this" lines)
  async function aiRankWhy() {
    try {
      if (!aiKey()) { aiNeedKey(); return false; }
      const list = (typeof rankList === 'function') ? rankList().slice(0, 10) : [];
      if (!list.length) { errorLine.textContent = 'Ranker is empty.'; return false; }
      let taste = '';
      try {
        const m = (typeof deckViewedChannels === 'function') ? deckViewedChannels() : {};
        const top = Object.keys(m).map(k => m[k]).sort((a, b) => (b.secs || 0) - (a.secs || 0)).slice(0, 5);
        taste = top.map(e => (e.name || e.id) + ' (' + Math.round((e.secs || 0) / 60) + 'm)').join(', ');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:657', e); }
      const ck = 'rankwhy:' + aiModel() + ':' + list.map(x => x.r.url).join('|').slice(0, 200);
      const hit = aiCacheGet(ck);
      const show = (whys, cached) => {
        const bd = aiModal('Why these? ' + (cached ? '(cached)' : ''), 'Generated reasons for your top 10.',
          whys.map((w, j) => {
            const x = list[j];
            if (!x) return '';
            return '<div class="nch-row" data-j="' + j + '"><span class="lp-m">#' + (j + 1) + ' ' + escHtml(x.r.label.slice(0, 50)) + ' — ' + escHtml(w) + '</span><span class="tg-sp"></span><button type="button" data-a="play">Play</button></div>';
          }).join(''));
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a="play"]');
          if (!b) return;
          const x = list[+b.closest('.nch-row').dataset.j];
          if (x) { try { input.value = x.r.url; loadUrl(x.r.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:671', err); } }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      errorLine.textContent = 'AI reasons: writing…';
      const out = await aiChat([
        { role: 'system', content: 'For each video write one "why this for this viewer" line, under 16 words, using their taste. Reply JSON array of strings only, in order.' },
        { role: 'user', content: 'Taste: ' + taste + '\nVideos:\n' + list.map((x, j) => j + ': ' + x.r.label.slice(0, 70) + ' (' + ((x.r.channel) || '?') + ') heuristic: ' + (x.why || []).join(',')).join('\n').slice(0, 5000) }
      ], 500);
      const whys = aiJ(out);
      if (!Array.isArray(whys)) throw new Error('reasons came back unparseable — retry');
      aiCachePut(ck, whys);
      errorLine.textContent = '';
      show(whys, false);
      return true;
    } catch (e) { aiFail(e); return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'AI verdict: worth it?…', run: () => aiTldr(activeSlot), hay: 'ai verdict worth tldr summary payoff' },
        { label: 'AI quotable lines…', run: () => aiQuotes(activeSlot), hay: 'ai quotes quotable copy moment' },
        { label: 'AI clickbait check…', run: () => aiClickbait(activeSlot), hay: 'ai clickbait title delivers score' },
        { label: 'AI stance meter…', run: () => aiStance(activeSlot), hay: 'ai stance bias side sponsor' },
        { label: 'AI checkable claims…', run: () => aiFactcheck(activeSlot), hay: 'ai fact check claims verify search' },
        { label: 'AI papers cited…', run: () => aiPaper(activeSlot), hay: 'ai paper study doi arxiv research' },
        { label: 'AI suggest tags…', run: () => aiAutotag(activeSlot), hay: 'ai tags auto suggest topics' },
        { label: 'AI name a playlist…', run: () => aiPlaylistMeta(), hay: 'ai playlist name title describe' },
        { label: 'AI keep-or-cut triage…', run: () => aiResTriage(), hay: 'ai triage keep cut stale prune brief' },
        { label: 'AI finish-or-drop…', run: () => aiFinishDrop(), hay: 'ai finish drop payoff half watched' },
        { label: 'AI meaning duplicates…', run: () => aiMeaningDupes(), hay: 'ai duplicates same content reupload' },
        { label: 'AI refine last search…', run: () => aiSearchFollow(), hay: 'ai refine followup more like shorter' },
        { label: 'AI why-these reasons…', run: () => aiRankWhy(), hay: 'ai rank reasons why explain' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:705', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiTldr: (i) => aiTldr(typeof i === 'number' ? i : activeSlot),
      aiQuotes: (i) => aiQuotes(typeof i === 'number' ? i : activeSlot),
      aiClickbait: (i) => aiClickbait(typeof i === 'number' ? i : activeSlot),
      aiStance: (i) => aiStance(typeof i === 'number' ? i : activeSlot),
      aiFactcheck: (i) => aiFactcheck(typeof i === 'number' ? i : activeSlot),
      aiPaper: (i) => aiPaper(typeof i === 'number' ? i : activeSlot),
      aiAutotag: (i) => aiAutotag(typeof i === 'number' ? i : activeSlot),
      aiPlaylistMeta: (n) => aiPlaylistMeta(n),
      aiResTriage: () => aiResTriage(),
      aiFinishDrop: () => aiFinishDrop(),
      aiMeaningDupes: () => aiMeaningDupes(),
      aiSearchFollow: (f) => aiSearchFollow(f),
      aiRankWhy: () => aiRankWhy(),
      aiPaperRefs: (t, d) => aiPaperRefs(t, d),
      aiPaperUrl: (p) => { try { return aiPaperUrl(p); } catch (e) { return ''; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-ai-insight:725', e); }

  });
