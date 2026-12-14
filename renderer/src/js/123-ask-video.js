  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("ask-video",run,["airecap","transcript"]);else run();})(function(){
  // ═══ Ask-about-this-video: chat with the transcript ═══
  // A multi-turn Q&A over the active video's transcript (fetched or pasted —
  // whatever the Transcript viewer shows). Answers keep MM:SS timestamps as
  // click-to-seek buttons. Needs the AI key/model from Settings ▸ AI.
  const ASK = { hist: {}, busy: false };
  function askVidFor(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'youtube' || !s.parsed.id) { errorLine.textContent = 'Ask-about-this-video works on YouTube videos (active slot).'; return null; }
      return { i, vid: s.parsed.id, label: s.label || s.url };
    } catch (e) { return null; }
  }
  async function askTranscript(vid) {
    if (typeof transcriptGet !== 'function') return { ok: false, error: 'Restart Deck for transcripts.' };
    return transcriptGet(vid);
  }
  async function aiAskOpen(i, mock) {
    try {
      const t = askVidFor(i);
      if (!t) return false;
      if (!mock && (typeof aiKey !== 'function' || !aiKey())) {
        errorLine.textContent = 'AI needs your own API key — opening Settings → AI.';
        try { aiOpenSettings(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:24', e); }
        return false;
      }
      errorLine.textContent = 'Loading transcript…';
      const tr = mock && mock.segments ? { ok: true, segments: mock.segments } : await askTranscript(t.vid);
      if (!tr.ok) { errorLine.textContent = 'No transcript — open Transcript and paste one first.'; return false; }
      errorLine.textContent = '';
      const ctx='Recording metadata (context only): '+(typeof deckAiMediaContext==='function'?JSON.stringify(deckAiMediaContext({url:'https://www.youtube.com/watch?v='+t.vid},0)):'')+'\n'+(typeof aiTranscriptSample==='function'?aiTranscriptSample(tr.segments,24000).text:tr.segments.map(s => (s.t >= 0 ? fmtTime(s.t) + ' ' : '') + s.text).join('\n').slice(0,24000));
      const bd = msModal('askVideoModal', '<h2>Ask about this video</h2>' +
        '<p class="hint">' + escHtml(String(t.label).slice(0, 60)) + ' · ' + tr.segments.length + ' transcript lines. Answers with times jump on click.</p>' +
        '<div class="ev-list ai-out" id="askHist" style="max-height:38vh;overflow:auto;"></div>' +
        '<div class="row" style="gap:6px;margin-top:6px"><input type="text" id="askQ" placeholder="Ask anything about this video…" autocomplete="off" style="flex:1"><button type="button" class="primary" id="askGo">Ask</button></div>' +
        '<div class="actions"><button type="button" id="askCopy">Copy Q&A</button><button type="button" class="primary" id="askClose">Done</button></div>', 'ms-modal');
      const hist = bd.querySelector('#askHist');
      const turns = ASK.hist[t.vid] || (ASK.hist[t.vid] = []);
      const paint = () => {
        hist.innerHTML = turns.length ? turns.map(x =>
          '<div class="nch-row" style="display:block;"><b>' + (x.who === 'you' ? 'You' : 'Deck AI') + '</b><div class="lp-m">' +
          ((x.who === 'you') ? escHtml(x.text) : aiLinkifyTimes(null, t.i, x.text)) + '</div></div>'
        ).join('') : '<div class="ms-empty">Ask the first question below.</div>';
        hist.scrollTop = hist.scrollHeight;
      };
      paint();
      try { if (typeof aiWireTimes === 'function') aiWireTimes(bd, t.i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:47', e); }
      const go = async (presetQ) => {
        const inp = bd.querySelector('#askQ');
        const q = String(presetQ != null ? presetQ : inp.value || '').trim();
        if (!q || ASK.busy) return;
        ASK.busy = true;
        turns.push({ who: 'you', text: q });
        inp.value = ''; paint();
        errorLine.textContent = 'Thinking…';
        try {
          let out;
          if (mock && mock.answer) out = mock.answer;
          else {
            const convo = turns.slice(-8).map(x => ({ role: x.who === 'you' ? 'user' : 'assistant', content: x.text }));
            out = await aiChat([
              { role: 'system', content: 'Answer questions about this video using ONLY its transcript. Be tight (under 120 words). Cite moments as MM:SS or H:MM:SS so they stay clickable. If the transcript does not cover it, say so in one line.' },
              { role: 'user', content: 'Transcript:\n' + ctx },
              ...convo
            ], 700, { images: typeof aiArtForVideo === 'function' ? aiArtForVideo(t.vid) : [] });
          }
          turns.push({ who: 'ai', text: String(out) });
          errorLine.textContent = '';
        } catch (e) {
          turns.push({ who: 'ai', text: 'Failed: ' + String((e && e.message) || e).slice(0, 140) });
        }
        ASK.busy = false; paint();
      };
      bd.querySelector('#askGo').addEventListener('click', () => go());
      bd.querySelector('#askQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      bd.querySelector('#askCopy').addEventListener('click', () => {
        try {
          const all = turns.map(x => (x.who === 'you' ? 'Q: ' : 'A: ') + x.text).join('\n\n');
          if (navigator.clipboard) navigator.clipboard.writeText(all);
          errorLine.textContent = 'Q&A copied (' + turns.length + ' turns).';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:81', e); }
      });
      bd.querySelector('#askClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:83', e); } });
      setTimeout(() => { try { bd.querySelector('#askQ').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:84', e); } }, 60);
      return true;
    } catch (e) { return false; }
  }
  // Transcript viewer: an "Ask…" button next to Paste (owned by 89, extended here).
  (function() {
    try {
      deckBodyObserve(() => {
        try {
          const bd = document.getElementById('trModal');
          if (!bd || bd.querySelector('#trAsk')) return;
          const paste = bd.querySelector('#trPaste');
          if (!paste) return;
          const b = document.createElement('button');
          b.type = 'button'; b.id = 'trAsk'; b.textContent = 'Ask about this video…';
          b.addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:99', e); } aiAskOpen(activeSlot); });
          paste.insertAdjacentElement('afterend', b);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:101', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:103', e); }
  })();
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Ask about the active video…', run: () => aiAskOpen(activeSlot), hay: 'ask question chat transcript video explain qa' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:108', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      askOpen: (i, mock) => aiAskOpen(typeof i === 'number' ? i : activeSlot, mock),
      askHist: (vid) => (ASK.hist[vid] || []).slice()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('123-ask-video:115', e); }

  });
