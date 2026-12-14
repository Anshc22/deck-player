  // ═══ Dynamic per-stream RAM budget governor ═══
  // Scales target RAM smoothly by active stream count (3 playing streams -> 1200 MB;
  // formula: 660 + 180 * N) and applies non-destructive trim tiers (preview decoder
  // release, Blink cache clear, preload pause, HLS buffer/background-cap tuning)
  // without ever pausing or closing an active stream or overriding manual quality.
  (function() {
    if ((typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) || (typeof DeckPanelRuntime !== 'undefined' && DeckPanelRuntime && typeof DeckPanelRuntime.owns === 'function' && !DeckPanelRuntime.owns('players'))) {
      return;
    }
    const BASE_MB = 660;
    const PER_STREAM_MB = 180; // 3 -> 1200, 4 -> 1380; 1 & 2 get extra headroom so single-stream playback never thrashes
    const STATE = {
      activeStreams: 0,
      budgetMB: BASE_MB,
      lastTotalMB: 0,
      pressure: 0, // 0=normal, 1=soft (>=92%), 2=hard (>=100%)
      lastCheckAt: 0,
      lastTrimAt: 0,
      trims: 0
    };

    function applyEffectiveCap(h) {
      if (!h) return;
      const caps = [];
      if (Number.isInteger(h._bgAutoCap) && h._bgAutoCap >= 0) caps.push(h._bgAutoCap);
      if (Number.isInteger(h._ramAutoCap) && h._ramAutoCap >= 0) caps.push(h._ramAutoCap);
      h.autoLevelCapping = caps.length ? Math.min(...caps) : -1;
    }
    window.deckApplyHlsAutoCap = applyEffectiveCap;

    function countActiveStreams() {
      let n = 0;
      try {
        if (Array.isArray(slots)) {
          const lim = (typeof layoutCount === 'number' && layoutCount > 0) ? Math.min(slots.length, layoutCount) : slots.length;
          for (let i = 0; i < lim; i++) {
            const s = slots[i];
            if (!s || !s.url || s.asleep) continue;
            n++;
          }
        }
      } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
      return n;
    }

    function budgetFor(n) {
      const count = Math.max(0, Math.floor(Number(n) || 0));
      if (count === 0) return BASE_MB;
      if (count === 1) return 1000;
      if (count === 2) return 1100;
      return BASE_MB + PER_STREAM_MB * count; // 3->1200, 4->1380, ...
    }

    function applyPressure(level, activeCount) {
      const prev = STATE.pressure;
      STATE.pressure = level;
      if (level <= 0) {
        // Restore background HLS autoLevelCapping when pressure clears.
        if (prev > 0 && Array.isArray(screens)) {
          screens.forEach((sc) => {
            try {
              const v = sc && (sc.querySelector('video.nv-main') || sc.querySelector('video'));
              const h = v && v._deckHls;
              if (h && h._ramBudgetCapped) {
                h._ramAutoCap = -1;
                h._ramBudgetCapped = false;
                applyEffectiveCap(h);
              }
            } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
          });
          try { if (typeof deckRetuneVodBuffers === 'function') deckRetuneVodBuffers(); } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
        }
        return;
      }

      const now = Date.now();
      const canClearCache = level >= 2 && (now - STATE.lastTrimAt >= 120000);
      if (canClearCache) STATE.lastTrimAt = now;
      STATE.trims++;

      // 1) Release any idle seek-preview video decoders immediately.
      try {
        document.querySelectorAll('video.nv-hidden-pv').forEach((pv) => {
          if (typeof pv._deckReleasePreview === 'function') pv._deckReleasePreview();
        });
      } catch (_e) { deckDebugCatch('285-ram-budget', _e); }

      // 2) Clear Blink decoded image/font/CSS caches only on hard pressure (throttled to 60 s).
      if (canClearCache) {
        try { if (window.deck && typeof window.deck.clearMemCache === 'function') window.deck.clearMemCache(); } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
      }

      // 3) Trim local-media base64 thumbnail cache under pressure.
      try {
        if (typeof LM !== 'undefined' && LM && LM.thumbs) {
          const cap = level >= 2 ? 25 : 50;
          const ks = Object.keys(LM.thumbs);
          if (ks.length > cap) {
            for (let i = 0; i < ks.length - cap; i++) delete LM.thumbs[ks[i]];
          }
        }
      } catch (_e) { deckDebugCatch('285-ram-budget', _e); }

      // 4) Tighten active HLS buffers safely (never below smooth playback minimums)
      //    and cap background auto-quality on hard pressure.
      if (Array.isArray(screens)) {
        const activeIdx = typeof activeSlot === 'number' ? activeSlot : 0;
        screens.forEach((sc, idx) => {
          try {
            const v = sc && (sc.querySelector('video.nv-main') || sc.querySelector('video'));
            const h = v && v._deckHls;
            if (!h || h._deckHover || !h.config) return;
            // If this slot is now the active slot, immediately restore full uncapped quality.
            if (idx === activeIdx && h._ramBudgetCapped) {
              h._ramAutoCap = -1;
              h._ramBudgetCapped = false;
              applyEffectiveCap(h);
            }
            // Never tighten HLS buffers on a slot that is actively buffering/filling.
            if (v.readyState < 3) return;
            if (level >= 2) {
              h.config.backBufferLength = 8;
              h.config.maxBufferLength = Math.min(h.config.maxBufferLength || 45, 25);
              h.config.maxMaxBufferLength = Math.min(h.config.maxMaxBufferLength || 90, 45);
              h.config.maxBufferSize = Math.min(h.config.maxBufferSize || 48e6, 24 * 1000 * 1000);
              // Cap non-active slots on auto quality to <=720p (or <=480p at 4+ slots);
              // never override a manual user quality lock (h.manualLevel >= 0).
              if (idx !== activeIdx && h.autoLevelEnabled && Array.isArray(h.levels) && h.levels.length > 1) {
                const maxH = activeCount >= 4 ? 480 : 720;
                let capIdx = -1;
                for (let li = 0; li < h.levels.length; li++) {
                  const lh = h.levels[li] && h.levels[li].height;
                  if (lh && lh <= maxH) capIdx = li;
                }
                if (capIdx >= 0 && h._ramAutoCap !== capIdx) {
                  h._ramAutoCap = capIdx;
                  h._ramBudgetCapped = true;
                  applyEffectiveCap(h);
                }
              }
            } else {
              // Soft pressure: trim back/forward buffers gently without risking re-buffering.
              h.config.backBufferLength = Math.min(h.config.backBufferLength || 30, activeCount >= 3 ? 15 : 25);
              h.config.maxBufferLength = Math.min(h.config.maxBufferLength || 90, activeCount >= 3 ? 35 : 60);
              h.config.maxBufferSize = Math.min(h.config.maxBufferSize || 64e6, (activeCount >= 3 ? 36 : 48) * 1000 * 1000);
            }
          } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
        });
      }
    }

    let inFlight = false;
    let hardStreak = 0;
    async function checkNow() {
      if (inFlight) return STATE;
      if (!window.deck || typeof window.deck.memSnapshot !== 'function') return STATE;
      inFlight = true;
      try {
        const active = countActiveStreams();
        const budget = budgetFor(active);
        STATE.activeStreams = active;
        STATE.budgetMB = budget;
        const snap = await window.deck.memSnapshot();
        if (!snap || snap.ok === false || !Number.isFinite(snap.total)) return STATE;
        const total = snap.total;
        STATE.lastTotalMB = Math.round(total * 10) / 10;
        STATE.lastCheckAt = Date.now();
        let nextLevel = 0;
        if (total >= budget) {
          hardStreak++;
          // Require 3 consecutive over-budget polls (~20 s sustained) before hard trim
          // so transient 1080p60 startup/seek spikes never thrash caches or HLS buffers.
          nextLevel = (hardStreak >= 3 || STATE.pressure === 2) ? 2 : 1;
        } else {
          hardStreak = 0;
          if (total >= budget * 0.92) nextLevel = 1;
          else if (STATE.pressure === 2 && total >= budget * 0.88) nextLevel = 1;
          else if (STATE.pressure === 1 && total >= budget * 0.85) nextLevel = 1;
        }
        applyPressure(nextLevel, active);
      } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
      finally { inFlight = false; }
      return STATE;
    }

    let slotChangeTimer = null;
    function scheduleSoon() {
      clearTimeout(slotChangeTimer);
      slotChangeTimer = setTimeout(() => { checkNow().catch(() => {}); }, 2000);
    }

    try {
      if (typeof deckHookAfter === 'function') {
        deckHookAfter('updateSlotChrome', '285-ram-budget-slots', () => {
          const n = countActiveStreams();
          if (n !== STATE.activeStreams) {
            STATE.activeStreams = n;
            STATE.budgetMB = budgetFor(n);
            scheduleSoon();
          }
        });
        deckHookAfter('setActiveSlot', '285-ram-budget-focus', () => {
          try {
            const sc = Array.isArray(screens) && screens[activeSlot];
            const v = sc && (sc.querySelector('video.nv-main') || sc.querySelector('video'));
            const h = v && v._deckHls;
            if (h && h._ramBudgetCapped) {
              h._ramAutoCap = -1;
              h._ramBudgetCapped = false;
              applyEffectiveCap(h);
            }
          } catch (_e) { deckDebugCatch('285-ram-budget', _e); }
        });
      }
    } catch (_e) { deckDebugCatch('285-ram-budget', _e); }

    // Poll every 8 s while streams are active, every 25 s while idle.
    let tickCount = 0;
    setInterval(() => {
      tickCount++;
      const active = countActiveStreams();
      if (active === 0 && tickCount % 3 !== 0) return;
      checkNow().catch(() => {});
    }, 8000);

    const api = {
      budgetFor,
      checkNow,
      shouldPausePreload: () => countActiveStreams() >= 3 || STATE.pressure >= 1,
      state: () => Object.assign({}, STATE)
    };
    window.DeckRamBudget = api;
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      ramBudgetState: () => api.state(),
      ramBudgetCheck: () => api.checkNow()
    });
  })();
