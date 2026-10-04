  // === AI studio: chapters, glossary, sentiment, smart search, DJ, dub ===
  // Builds on aiComplete (90), transcripts (89) and the library pool (94).
  function aiTss(s) {
    const p = String(s || '').split(':').map(Number);
    if (p.some(x => !isFinite(x))) return null;
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  }
  function aiParseChapters(text) {
    const out = [];
    String(text || '').split('\n').forEach(l => {
      const m = l.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–:.]?\s*(.+)$/);
      if (!m) return;
      const t = aiTss(m[1]);
      const title = m[2].replace(/^[-–:.]\s*/, '').trim().slice(0, 80);
      if (t != null && title) out.push({ t, title });
    });
    out.sort((a, b) => a.t - b.t);
    return out.filter((c, j, a) => j === 0 || c.t > a[j - 1].t).slice(0, 60);
  }
  // Full-video sampling: the old head-only slice (first 15k chars) cut long
  // videos off early, so chapters stopped minutes in. Now head + tail are
  // always kept and the middle is sampled evenly across the whole duration,
  // every chunk stamped so boundaries land anywhere in the video.
  function aiTranscriptSample(segments, maxChars) {
    const lines = (segments || []).map(s => ({ t: (typeof s.t === 'number' && s.t >= 0) ? s.t : -1, text: String(s.text || '') })).filter(x => x.text);
    if (!lines.length) return { text: '', dur: 0 };
    const budget = maxChars || 15000;
    let dur = 0;
    lines.forEach(x => { if (x.t > dur) dur = x.t; });
    const full = lines.map(x => (x.t >= 0 ? fmtTime(x.t) + ' ' : '') + x.text).join('\n');
    if (full.length <= budget) return { text: full, dur };
    const headN = 2500, tailN = 2500;
    const head = full.slice(0, headN);
    const tail = full.slice(-tailN);
    // Middle: evenly spaced timestamped lines across the duration — scaled so
    // long videos get an anchor every ~5 min (a fixed 12 left the whole second
    // half of a 2h video unsampled and chapters stopped halfway).
    const stamped = lines.filter(x => x.t >= 0);
    const picks = [];
    const WANT = dur > 0 ? Math.max(12, Math.min(24, Math.ceil(dur / 300))) : 12;
    for (let k = 0; k < WANT; k++) {
      const t = dur > 0 ? (dur * (k + 0.5)) / WANT : -1;
      let best = null, bd = Infinity;
      stamped.forEach(x => { const d = Math.abs(x.t - t); if (d < bd) { bd = d; best = x; } });
      if (best && !picks.includes(best)) picks.push(best);
    }
    picks.sort((a, b) => a.t - b.t);
    const mid = picks.map(x => fmtTime(x.t) + ' ' + x.text.slice(0, 400)).join('\n');
    return { text: head + '\n[…]\n' + mid + '\n[…]\n' + tail, dur };
  }
  async function aiChaptersGen(vid) {
    const got = await (async () => {
      const r = await transcriptGet(vid);
      if (!r.ok) throw new Error(r.error === 'live' ? 'Livestreams have no transcript.' : 'No transcript — open Transcript and paste one first.');
      return r.segments;
    })();
    const ck = 'aichap2:' + aiModel() + ':' + vid;
    const hit = aiCacheGet(ck);
    if (hit) return hit.v;
    const sample = aiTranscriptSample(got, 15000);
    const durTxt = sample.dur > 0 ? fmtTime(sample.dur) : '';
    const out = await aiChat([
      { role: 'system', content: 'Split the video into 8-15 chapters spanning its ENTIRE duration' + (durTxt ? ' (0:00 to ' + durTxt + ')' : '') + '. Reply with lines only, each "MM:SS - short title". The first line must start at 00:00 and the last chapter must reach the end. Nothing else.' },
      { role: 'user', content: 'Transcript (timestamps cover the whole video):\n' + sample.text }
    ], 800);
    const list = aiParseChapters(out);
    if (!list.length) throw new Error('chapters came back unparseable — retry');
    aiCachePut(ck, list);
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_chapters_v1') || '{}') || {};
      m[vid] = { list, ts: Date.now(), v: 2 };
      const ks = Object.keys(m);
      if (ks.length > 30) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 30).forEach(k => delete m[k]); }
      localStorage.setItem('deck_ai_chapters_v1', JSON.stringify(m));
    } catch (e) {}
    return list;
  }
  async function aiChapters(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      errorLine.textContent = 'AI chapters: reading transcript…';
      const list = await aiChaptersGen(t.vid);
      errorLine.textContent = '';
      // Onto the video's chapter strip — same UI as YouTube chapters, no
      // separate window. YouTube chapters always win when present.
      try {
        const r = (typeof deckAiChapterStrip === 'function') ? deckAiChapterStrip(t.i, list) : false;
        if (r === 'exists') { errorLine.textContent = 'YouTube chapters are already on this video — kept those.'; return true; }
        if (r === 'painted') {
          errorLine.textContent = 'AI chapters on the video.';
          setTimeout(() => { try { if (errorLine.textContent === 'AI chapters on the video.') errorLine.textContent = ''; } catch (e) {} }, 4000);
          return true;
        }
      } catch (e) {}
      errorLine.textContent = 'AI chapters ready (' + list.length + ') but the slot has no chapter strip.';
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('AI chapters failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  // Auto-chapters: one quiet attempt per video when the setting is on, the
  // model is configured, and the slot has no strip at all. Failures stay
  // silent — manual AI chapters still reports errors.
  const aiAutoChapBusy = {};
  async function aiAutoChaptersMaybe(i, vid) {
    try {
      if (typeof aiAutoChap !== 'function' || !aiAutoChap()) return;
      if (typeof aiKey !== 'function' || !aiKey()) return;
      if (typeof aiModelConfigured !== 'function' || !aiModelConfigured()) return;
      if (!vid || aiAutoChapBusy[vid]) return;
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr || fr.querySelector('.deck-chapters')) return;
      let cached = null;
      try {
        const m = JSON.parse(localStorage.getItem('deck_ai_chapters_v1') || '{}') || {};
        if (m[vid] && m[vid].v === 2 && m[vid].list && m[vid].list.length) cached = m[vid].list;
      } catch (e) {}
      aiAutoChapBusy[vid] = true;
      try {
        const list = cached || await aiChaptersGen(vid);
        if (!list || !list.length) return;
        if (!slots[i] || !slots[i].parsed || slots[i].parsed.id !== vid) return;
        if (typeof deckAiChapterStrip === 'function') deckAiChapterStrip(i, list);
      } catch (e) {}
      finally { try { delete aiAutoChapBusy[vid]; } catch (e) {} }
    } catch (e) {}
  }
  async function aiChapterList(vid, i) {
    try {
      if (window.deck && window.deck.ytVideoDetails) {
        const d = await window.deck.ytVideoDetails(vid);
        if (d && d.ok && d.chapters && d.chapters.length) return d.chapters.map(c => ({ t: c.t || 0, title: c.title || '' }));
      }
    } catch (e) {}
    return aiChaptersGen(vid);
  }
  async function aiGlossary(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      errorLine.textContent = 'AI glossary: reading transcript…';
      const txt = await aiTranscriptText(t.vid, 12000);
      const ck = 'gloss:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (items) => {
        const bd = msModal('aiModal', '<h2>Glossary · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
          (items.length ? '<div class="ev-list">' + items.map(g =>
            '<div class="nch-row" style="display:block;"><b>' + escHtml(g.term || '') + '</b><div class="lp-m">' + escHtml(g.def || '') + '</div></div>'
          ).join('') + '</div>' : '<div class="ms-empty">No jargon found.</div>') +
          '<div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Extract jargon a newcomer would not know. Reply as JSON array only: [{"term":"...","def":"one line"}]. Max 12.' },
        { role: 'user', content: txt }
      ], 800);
      const items = JSON.parse(String(out).replace(/```json|```/g, '').trim());
      if (!Array.isArray(items)) throw new Error('glossary came back unparseable — retry');
      aiCachePut(ck, items);
      errorLine.textContent = '';
      show(items);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Glossary failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  async function aiChapterSentiment(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      if (!window.deck || !window.deck.ytComments) { errorLine.textContent = 'Comment reading needs the app bridge.'; return false; }
      errorLine.textContent = 'AI chapter mood: reading chapters + comments…';
      const chapters = await aiChapterList(t.vid, t.i);
      const seen = [], comments = [];
      try {
        const r = await window.deck.ytComments({ videoId: t.vid, sort: 'top' });
        (r && r.comments || []).forEach(c => {
          if (comments.length >= 50 || !c || !c.text || seen.indexOf(c.id) >= 0) return;
          seen.push(c.id);
          comments.push({ t: null, user: c.author || '?', text: String(c.text).slice(0, 200), likes: c.likes || 0 });
        });
      } catch (e) {}
      // Timestamp mentions (1:23) pin a comment to its chapter.
      const timed = [];
      comments.forEach(c => {
        const m = String(c.text).match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
        if (!m) return;
        const sec = aiTss(m[1]);
        if (sec == null) return;
        let ci = 0;
        chapters.forEach((ch, j) => { if (sec >= ch.t) ci = j; });
        timed.push({ ci, c });
      });
      const pack = chapters.slice(0, 12).map((ch, j) => {
        const at = timed.filter(x => x.ci === j).sort((a, b) => b.c.likes - a.c.likes).slice(0, 3);
        return { t: fmtTime(ch.t), title: ch.title, comments: at.map(x => x.c.user + ' [' + x.c.likes + ']: ' + x.c.text) };
      });
      const ck = 'chmood:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (rows, cached) => {
        const bd = msModal('aiModal', '<h2>Chapter mood · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
          '<p class="hint">Vibe per chapter' + (timed.length ? ', backed by timestamped comments' : ' (no timestamped comments found — vibe from content)') + '. ' + (cached ? '(cached)' : '') + '</p>' +
          '<div class="ev-list">' + rows.map((r, j) =>
            '<div class="nch-row" data-j="' + j + '" style="display:block;"><b>' + escHtml(fmtTime(chapters[j] ? chapters[j].t : 0) + ' · ' + (r.title || '')) + '</b>' +
            '<div class="lp-m">' + escHtml(r.vibe || '') + '</div>' +
            (r.quotes || []).slice(0, 3).map(q => '<div style="font-size:12px;color:var(--text-dim)">“' + escHtml(q) + '”</div>').join('') +
            '<button type="button" data-a="seek">Jump here</button></div>'
          ).join('') + '</div><div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd._rows = rows;
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a="seek"]');
          if (!b) return;
          const j = +b.closest('.nch-row').dataset.j;
          try { deckSeekSlot(t.i, chapters[j] ? chapters[j].t : 0); } catch (err) {}
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'For each chapter reply JSON array only: [{"title":"...","vibe":"one line: loved/meh/divisive + why","quotes":[]}]. Keep vibe under 20 words.' },
        { role: 'user', content: JSON.stringify(pack).slice(0, 9000) }
      ], 900);
      let rows = null;
      try { rows = JSON.parse(String(out).replace(/```json|```/g, '').trim()); } catch (e) { rows = null; }
      if (!Array.isArray(rows)) throw new Error('mood came back unparseable — retry');
      // Re-attach the real timestamped comments (LLM must not invent quotes).
      rows.forEach((r, j) => {
        const at = timed.filter(x => x.ci === j).sort((a, b) => b.c.likes - a.c.likes).slice(0, 3);
        r.quotes = at.map(x => x.c.user + ': ' + x.c.text);
        if (r.title == null) r.title = (chapters[j] || {}).title || '';
      });
      aiCachePut(ck, rows);
      errorLine.textContent = '';
      show(rows, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Chapter mood failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  function aiLibCandidates(q, cap) {
    try {
      const pool = (typeof libPool === 'function') ? libPool() : [];
      const toks = String(q || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
      let cands = pool.filter(r => !r.watched && /^(youtube|twitch-vod|kick-vod)$/.test((function() {
        try { return (parseUrl(r.url) || {}).kind || ''; } catch (e) { return ''; }
      })()));
      if (toks.length && cands.length > (cap || 40)) {
        const scored = cands.map(r => {
          const hay = (r.label + ' ' + r.channel).toLowerCase();
          return { r, s: toks.filter(t => hay.indexOf(t) >= 0).length };
        }).filter(x => x.s > 0);
        if (scored.length) cands = scored.sort((a, b) => b.s - a.s).slice(0, cap || 40).map(x => x.r);
        else cands = cands.slice(0, cap || 40);
      }
      return cands.slice(0, cap || 40);
    } catch (e) { return []; }
  }
  async function aiSmartSearch(q) {
    try {
      if (!aiKey()) return aiNeedKey(); // before asking: don't make people type a query that can't run
      if (q == null) q = await askText('Describe what you want to watch', '', 'e.g. "rainy 20-min essays" — AI ranks your library.');
      if (q == null || !String(q).trim()) return false;
      const cands = aiLibCandidates(q, 40);
      if (!cands.length) { errorLine.textContent = 'Nothing unwatched to rank.'; return false; }
      errorLine.textContent = 'AI search: ranking ' + cands.length + ' videos…';
      const ck = 'search:' + aiModel() + ':' + String(q).slice(0, 60) + ':' + cands.length;
      const hit = aiCacheGet(ck);
      const show = (order, cached) => {
        const bd = msModal('aiModal', '<h2>“' + escHtml(String(q).slice(0, 50)) + '”</h2>' +
          '<p class="hint">AI-ranked from your library. ' + (cached ? '(cached)' : '') + '</p>' +
          '<div class="ev-list">' + order.slice(0, 15).map((x, j) => {
            const r = cands[x.i];
            if (!r) return '';
            return '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="play">Play</button><button type="button" data-a="queue">Queue</button></div>';
          }).join('') + '</div><div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd._order = order;
        bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
          const x = order[+el.closest('.nch-row').dataset.j];
          const r = x && cands[x.i];
          el.textContent = r ? ('#' + (+el.closest('.nch-row').dataset.j + 1) + ' ' + r.label.slice(0, 55) + ' — ' + (x.why || '')) : '';
        });
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const x = bd._order[+b.closest('.nch-row').dataset.j];
          const r = x && cands[x.i];
          if (!r) return;
          if (b.dataset.a === 'play') { try { input.value = r.url; loadUrl(r.url, activeSlot); } catch (err) {} return; }
          try { deckQueueReport([deckQueueAddItem(r.url, r.label)], ''); } catch (err) {}
        });
      };
      try { window.__aiLastSearch = { q: String(q), cands: cands.map(r => ({ url: r.url, label: r.label, channel: r.channel, dur: r.dur })) }; } catch (e) {}
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Rank videos for the request. Reply JSON array only: [{"i":index,"why":"under 10 words"}]. Best first, max 15.' },
        { role: 'user', content: 'Request: ' + q + '\nVideos:\n' + cands.map((r, j) => j + ': ' + r.label.slice(0, 80) + ' (' + (r.channel || '?') + (r.dur ? ', ' + fmtTime(r.dur) : '') + ')').join('\n').slice(0, 6000) }
      ], 600);
      let order = null;
      try { order = JSON.parse(String(out).replace(/```json|```/g, '').trim()); } catch (e) { order = null; }
      if (!Array.isArray(order) || !order.length) throw new Error('ranking came back unparseable — retry');
      order = order.filter(x => x && cands[x.i]).slice(0, 15);
      try { window.__aiLastSearch = { q: String(q), cands: cands.map(r => ({ url: r.url, label: r.label, channel: r.channel, dur: r.dur })) }; } catch (e) {}
      aiCachePut(ck, order);
      errorLine.textContent = '';
      show(order, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Smart search failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  async function aiDJ(mood) {
    try {
      if (mood == null) mood = await askText('Queue mood', 'late-night lofi', 'AI builds a queue from your library to match it.');
      if (mood == null || !String(mood).trim()) return false;
      if (!aiKey()) return aiNeedKey();
      const cands = aiLibCandidates(mood, 50);
      if (cands.length < 2) { errorLine.textContent = 'Need at least 2 unwatched videos to DJ.'; return false; }
      errorLine.textContent = 'AI DJ: picking tracks for "' + mood.slice(0, 30) + '"…';
      const out = await aiChat([
        { role: 'system', content: 'Pick and order up to 10 video indexes for the mood. Reply JSON array of indexes only, e.g. [3,0,7].' },
        { role: 'user', content: 'Mood: ' + mood + '\nVideos:\n' + cands.map((r, j) => j + ': ' + r.label.slice(0, 70) + ' (' + (r.channel || '?') + (r.dur ? ', ' + fmtTime(r.dur) : '') + ')').join('\n').slice(0, 6000) }
      ], 300);
      let picks = null;
      try { picks = JSON.parse(String(out).replace(/```json|```/g, '').trim()); } catch (e) { picks = null; }
      if (!Array.isArray(picks)) throw new Error('DJ came back unparseable — retry');
      const res = [];
      picks.slice(0, 10).forEach(j => {
        const r = cands[j];
        if (!r) return;
        try { res.push(deckQueueAddItem(r.url, r.label)); } catch (e) { res.push('bad'); }
      });
      try { deckQueueReport(res, ''); } catch (e) {}
      return res.some(x => x === 'added');
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('DJ failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  async function aiDubStop() {
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    errorLine.textContent = 'Dub preview stopped.';
    return true;
  }
  async function aiDub(i, lang) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      if (!window.speechSynthesis) { errorLine.textContent = 'No speech engine in this shell.'; return false; }
      if (lang == null) lang = await askText('Dub preview language', 'Spanish');
      if (lang == null || !String(lang).trim()) return false;
      errorLine.textContent = 'AI dub: translating…';
      let pos = 0;
      try { pos = (typeof tNotePos === 'function') ? tNotePos(t.i) : 0; } catch (e) {}
      const r = await transcriptGet(t.vid);
      if (!r.ok) throw new Error('No transcript — open Transcript and paste one first.');
      const at = r.segments.filter(s => s.t >= 0 && s.t >= pos).slice(0, 6);
      const src = (at.length ? at : r.segments.slice(0, 6)).map(s => s.text).join(' ').slice(0, 600);
      if (!src.trim()) throw new Error('Transcript is empty here.');
      const ck = 'dub:' + aiModel() + ':' + lang + ':' + t.vid + ':' + Math.floor(pos);
      const hit = aiCacheGet(ck);
      const speak = (text) => {
        try {
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          u.rate = 1;
          try {
            const vs = speechSynthesis.getVoices();
            const want = vs.find(v => (v.lang || '').toLowerCase().indexOf(String(lang).slice(0, 2).toLowerCase()) === 0);
            if (want) u.voice = want;
          } catch (e) {}
          speechSynthesis.speak(u);
          errorLine.textContent = 'Dub preview (' + lang + ') — palette “Dub: stop” to silence.';
        } catch (e) { errorLine.textContent = 'Speech failed.'; }
      };
      if (hit) { errorLine.textContent = ''; speak(hit.v); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Translate into ' + lang + '. Reply with ONLY the translation, no quotes.' },
        { role: 'user', content: src }
      ], 400);
      aiCachePut(ck, out);
      errorLine.textContent = '';
      speak(out);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Dub failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
      return false;
    }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'AI chapters for the active video…', run: () => aiChapters(activeSlot), hay: 'ai chapters sections split' },
        { label: 'AI glossary for the active video…', run: () => aiGlossary(activeSlot), hay: 'ai glossary jargon terms explain' },
        { label: 'AI chapter mood (backed by comments)…', run: () => aiChapterSentiment(activeSlot), hay: 'ai sentiment chapter mood comments vibe' },
        { label: 'AI smart search your library…', run: () => aiSmartSearch(), hay: 'ai smart search natural language find' },
        { label: 'AI DJ: queue a mood…', run: () => aiDJ(), hay: 'ai dj mood queue music mix' },
        { label: 'AI dub preview (translated voiceover)…', run: () => aiDub(activeSlot), hay: 'ai dub translate voiceover preview language' },
        { label: 'Dub: stop', run: () => aiDubStop(), hay: 'dub stop silence speech' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiParseChapters: (t) => aiParseChapters(t),
      aiChapters: (i) => aiChapters(typeof i === 'number' ? i : activeSlot),
      aiStripState: (i) => {
        try {
          const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
          const st = fr && fr.querySelector('.deck-chapters');
          if (!st) return { none: true };
          return { n: st.querySelectorAll('button[data-t]').length, ai: st.querySelectorAll('button[data-ai]').length, vid: st.dataset.vid || null };
        } catch (e) { return { err: 1 }; }
      },
      aiStripClear: (i) => { try { const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]'); if (fr) fr.querySelectorAll('.deck-chapters').forEach(el => el.remove()); return true; } catch (e) { return false; } },
      autoChapRun: (i) => { try { const s = slots[i]; const vid = s && s.parsed && s.parsed.id; return aiAutoChaptersMaybe(i, vid); } catch (e) { return false; } },
      aiGlossary: (i) => aiGlossary(typeof i === 'number' ? i : activeSlot),
      aiChapterSentiment: (i) => aiChapterSentiment(typeof i === 'number' ? i : activeSlot),
      aiSmartSearch: (q) => aiSmartSearch(q),
      aiDJ: (m) => aiDJ(m),
      aiDub: (i, l) => aiDub(typeof i === 'number' ? i : activeSlot, l),
      aiDubStop: () => aiDubStop(),
      aiTss: (s) => aiTss(s),
      aiSampleTest: (segs, max) => { try { return aiTranscriptSample(segs, max || 15000); } catch (e) { return { err: 1 }; } },
    });
  } catch (e) {}
