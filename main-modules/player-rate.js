// Playback speed inside embedded players that have no speed API: the Twitch
// VOD player (player.twitch.tv) and the YouTube page player (videos that
// refuse to embed play as youtube.com/watch in a webview). Finds the frame
// whose address contains the given video id and sets / reads its <video>.
// YouTube keeps its rate across seek/source lifecycles; other players hold it
// briefly during startup, then let the viewer change it in their own menu.
function framesMatching(webContents, match) {
  const out = [];
  const seen = new Set();
  webContents.getAllWebContents().forEach((wc) => {
    let frames = [];
    try { frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
    frames.forEach((f) => { try {
      if (!f.url || f.url.indexOf(match) < 0) return;
      // A webview's frame can also occur in its host's subtree.
      const key = Number.isFinite(f.processId) && Number.isFinite(f.routingId) ? f.processId + ':' + f.routingId : f;
      if (!seen.has(key)) { seen.add(key); out.push(f); }
    } catch (_) {} });
  });
  return out;
}

function register(ipcMain, electron) {
  const { installYoutubeRate } = require('./youtube-rate');
  const { inspect } = require('../renderer/shared/live-speed');
  const { webContents } = electron;
  function targets(match, p) {
    let frames;
    if (Number.isInteger(p.webContentsId)) {
      try { frames = (webContents.fromId(p.webContentsId)?.mainFrame?.framesInSubtree || []).filter(f => f.url.includes(match)); } catch (_) { return []; }
    } else frames = framesMatching(webContents, match);
    if (p.frameName) {
      const byName = frames.filter(f => { try { return f.name === p.frameName; } catch (_) { return false; } });
      if (byName.length) return byName;
    }
    return frames;
  }
  ipcMain.handle('deck-live-speed', async (_e, p = {}) => {
    const match = String(p.match || '');
    if (!p.live || match.length < 6) return { ok: false };
    for (const frame of targets(match, p)) {
      try {
        if (!/^https:\/\/(?:player\.(?:twitch\.tv|kick\.com)|(?:[\w-]+\.)?youtube(?:-nocookie)?\.com)\//i.test(frame.url)) continue;
        const result = await frame.executeJavaScript('(' + function(inspect, wantedRate, isImplicit) {
          const video = document.querySelector('#movie_player video') || document.querySelector('video');
          const player = document.getElementById('movie_player');
          if (!video || document.documentElement?.dataset.deckAd === '1' || player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')) return { ok: false };
          const isYt = /^https:\/\/(?:[\w-]+\.)?youtube(?:-nocookie)?\.com\//i.test(location.href);
          let data;
          try { data = player?.getVideoData?.(); } catch (_) {}
          const liveBadge = isYt ? player?.querySelector('.ytp-live-badge') : null;
          const badgeVisible = !!(liveBadge && liveBadge.offsetParent !== null);
          const isLive = isYt ? (data?.isLive === true || data?.isLivePlayback === true || badgeVisible) : true;
          if (!isLive) return { ok: true, normalized: false, isLive: false };
          if (!video.__deckLiveSeekWired) {
            video.__deckLiveSeekWired = true;
            const markSeek = () => { window.__deckLiveSeekAt = Date.now(); window.__deckLiveLowBufHits = 0; };
            video.addEventListener('seeking', markSeek);
            video.addEventListener('seeked', markSeek);
          }
          const nowTs = Date.now();
          const curCt = Number(video.currentTime);
          if (Number.isFinite(curCt) && Number.isFinite(window.__deckLivePrevCt) && Math.abs(curCt - window.__deckLivePrevCt) > 4) {
            window.__deckLiveSeekAt = nowTs;
            window.__deckLiveLowBufHits = 0;
          }
          if (Number.isFinite(curCt)) window.__deckLivePrevCt = curCt;
          const checkEdge = (probeRate, fromGuard) => {
            const probe = { currentTime: video.currentTime, playbackRate: probeRate, paused: video.paused, ended: video.ended, seeking: video.seeking, seekable: video.seekable };
            const bySeek = inspect(probe, true);
            if (bySeek) return bySeek;
            if (isYt && !video.paused && !video.ended && !video.seeking && probeRate > 1.01) {
              try {
                const pDur = typeof player?.getDuration === 'function' ? Number(player.getDuration()) : NaN;
                const pCur = typeof player?.getCurrentTime === 'function' ? Number(player.getCurrentTime()) : NaN;
                if (Number.isFinite(pDur) && Number.isFinite(pCur) && pDur > 0 && pCur >= 0) {
                  const pGap = Math.max(0, pDur - pCur);
                  const margin = Math.min(8, Math.max(4, 2 + (probeRate - 1) * 2));
                  if (pGap <= margin) return { gap: pGap, margin, via: 'playerDuration' };
                }
              } catch (_) {}
              const b = player?.querySelector('.ytp-live-badge');
              const bVis = !!(b && b.offsetParent !== null);
              if (bVis && (b.disabled || b.hasAttribute('disabled'))) {
                return { gap: 0, margin: 0, via: 'badge' };
              }
              // When YouTube's live badge is visible and enabled, the viewer is
              // explicitly behind live in DVR — never let bufferEdge reset speed.
              // Also skip bufferEdge inside synchronous seek/ratechange guards or
              // during the 6 s post-seek MSE buffer-refill window.
              const lastSeek = Math.max(window.__deckLiveSeekAt || 0, window.__deckYoutubeRate?.lastSeekAt || 0);
              const seekGrace = (Date.now() - lastSeek) < 6000;
              if (fromGuard || bVis || seekGrace || video.readyState < 2) {
                window.__deckLiveLowBufHits = 0;
                return null;
              }
              // On 24/7 YouTube livestreams without a live badge, both getDuration()
              // and seekable.end can sit ~1 hr ahead even at the real live edge.
              // Normalize to 1x after 2 consecutive ticks of sustained low buffer.
              try {
                const ct = video.currentTime;
                let bufAhead = 0;
                const br = video.buffered;
                for (let j = 0; br && j < br.length; j++) {
                  if (br.start(j) <= ct + 0.5 && br.end(j) >= ct) {
                    bufAhead = Math.max(bufAhead, br.end(j) - ct);
                  }
                }
                if (ct > 3) {
                  if (bufAhead <= 2.5) {
                    window.__deckLiveLowBufHits = (window.__deckLiveLowBufHits || 0) + 1;
                    if (window.__deckLiveLowBufHits >= 2) {
                      window.__deckLiveLowBufHits = 0;
                      return { gap: bufAhead, margin: 2.5, via: 'bufferEdge' };
                    }
                  } else {
                    window.__deckLiveLowBufHits = 0;
                  }
                }
              } catch (_) {}
            }
            return null;
          };
          // Prevent delayed speed commands from restoring a fast rate at live.
          // Bind the guard to this document/video, not another source later.
          const url = location.href, id = data?.video_id;
          window.__deckLiveRateGuard = rate => {
            let current;
            try { current = player?.getVideoData?.(); } catch (_) {}
            if (location.href !== url || (id && current?.video_id !== id) || current?.isLive === false || document.querySelector('video') !== video || document.documentElement?.dataset.deckAd === '1' || player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')) return rate;
            return checkEdge(rate, true) ? 1 : rate;
          };
          const rate = video.playbackRate === 1 && wantedRate > 1 ? wantedRate : video.playbackRate;
          // Live streams that inherited YouTube's VOD default speed before
          // isLive was discovered must immediately return to 1x instead of
          // draining the live buffer into repeated stalls.
          const implicitReset = isYt && isImplicit && (video.playbackRate > 1.01 || wantedRate > 1.01);
          const edge = implicitReset ? { gap: 0, via: 'liveDefault' } : checkEdge(rate);
          if (!edge) return { ok: true, normalized: false, isLive: true };
          const state = window.__deckYoutubeRate;
          if (state) {
            state.rate = 1; state.intentUntil = 0;
            delete state.choiceId; delete state.userRate; delete state.userRateAt;
            state.apply(true);
          }
          clearInterval(window.__deckRateHold);
          if (typeof window.__deckEmbedRate === 'number') window.__deckEmbedRate = 1;
          video.defaultPlaybackRate = 1; video.playbackRate = 1;
          try { player?.setPlaybackRate?.(1); } catch (_) {}
          return { ok: true, normalized: true, isLive: true, implicit: implicitReset, gap: edge.gap, via: edge.via };
        }.toString() + ')(' + inspect.toString() + ',' + (Number(p.rate) || 1) + ',' + Boolean(p.implicit) + ')');
        if (result?.ok) return result;
      } catch (_) {}
    }
    return { ok: false };
  });
  // { match: 'video=v123' | 'watch?v=ID', rate }
  ipcMain.handle('deck-frame-rate', async (_e, p) => {
    p = p || {};
    const rate = Math.max(0.0625, Math.min(4, +p.rate || 1));
    const match = String(p.match || '');
    if (match.length < 6) return { ok: false, error: 'bad match' };
    const js = `(() => {
      let r = ${Math.max(0.25, rate)};
      try { if (window.__deckLiveRateGuard) r = window.__deckLiveRateGuard(r); } catch (_) {}
      window.__deckEmbedRate = r;
      const applyTo = (v) => {
        const want = Number.isFinite(window.__deckEmbedRate) ? window.__deckEmbedRate : r;
        try { v.defaultPlaybackRate = want; } catch (_) {}
        if (Math.abs(v.playbackRate - want) > 0.001) {
          v.__deckRateApplying = true;
          try { v.playbackRate = want; } finally { v.__deckRateApplying = false; }
        }
        if (!v.__deckEmbedRateBound) {
          v.__deckEmbedRateBound = true;
          const keep = () => {
            if (v.__deckRateApplying) return;
            let wantNow = Number.isFinite(window.__deckEmbedRate) ? window.__deckEmbedRate : 1;
            try { if (window.__deckLiveRateGuard) wantNow = window.__deckLiveRateGuard(wantNow); } catch (_) {}
            window.__deckEmbedRate = wantNow;
            try { v.defaultPlaybackRate = wantNow; } catch (_) {}
            if (Math.abs(v.playbackRate - wantNow) > 0.001) {
              v.__deckRateApplying = true;
              try { v.playbackRate = wantNow; } finally { v.__deckRateApplying = false; }
            }
          };
          v.addEventListener('seeking', () => { v.__deckLastSeekAt = Date.now(); });
          v.addEventListener('seeked', () => { v.__deckLastSeekAt = Date.now(); keep(); });
          v.addEventListener('loadedmetadata', keep);
          v.addEventListener('canplay', keep);
          v.addEventListener('playing', keep);
        }
      };
      const apply = () => { let n = 0; document.querySelectorAll('video').forEach(v => { applyTo(v); n++; }); return n; };
      clearInterval(window.__deckRateHold);
      const until = Date.now() + 5000;
      window.__deckRateHold = setInterval(() => { apply(); if (Date.now() > until) clearInterval(window.__deckRateHold); }, 500);
      return apply();
    })()`;
    let n = 0;
    for (const f of await targets(match, p)) { try {
      const youtube = /^https:\/\/([\w-]+\.)?youtube(?:-nocookie)?\.com\//i.test(f.url);
      const script = youtube ? '(' + installYoutubeRate.toString() + ')(' + rate + ')' : js;
      n += (await f.executeJavaScript(script)) || 0;
    } catch (_) {} }
    return { ok: n > 0, videos: n };
  });
  ipcMain.handle('deck-frame-rate-get', async (_e, p) => {
    p = p || {};
    const match = String((p && p.match) || '');
    if (match.length < 6) return { ok: false };
    for (const f of await targets(match, p)) {
      try {
        const r = await f.executeJavaScript("(() => { const v = document.querySelector('video'), s = window.__deckYoutubeRate; return v ? { rate: v.playbackRate, transient: !!(v.seeking || v.readyState < 3 || s?.recovering), controlled: !!s, userRate: s?.userRate, userRateAt: s?.userRateAt, choiceId: s?.choiceId } : null; })()");
        if (r && typeof r.rate === 'number') return { ok: true, ...r };
      } catch (_) {}
    }
    return { ok: false };
  });
  // Twitch refuses to autoplay an embed smaller than 400×300 (or created
  // while hidden), so streams in a 2×2 grid sat paused at 0:00. Starting it
  // with the player's own play button works at any size. Only a player that
  // has never started is touched, so a stream the viewer paused stays paused.
  // { match: 'channel=name' | 'video=123' }
  ipcMain.handle('deck-twitch-start', async (_e, p) => {
    const match = String((p && p.match) || '');
    if (match.length < 7) return { ok: false, error: 'bad match' };
    const js = `(() => {
      const v = document.querySelector('video');
      if (!v) return 'no-video';
      if (!v.paused && !v.ended && (v.readyState >= 2 || v.currentTime > 0.5)) return 'playing';
      const b = document.querySelector('[data-a-target="player-play-pause-button"]');
      if (b) {
        const st = String(b.getAttribute('data-a-player-state') || '').toLowerCase();
        const lbl = String(b.getAttribute('aria-label') || '').toLowerCase();
        if (st === 'playing' || (lbl && /pause/.test(lbl) && !/play/.test(lbl))) return 'loading';
        b.click();
      } else {
        const r = v.play(); if (r && r.catch) r.catch(() => {});
      }
      return 'started';
    })()`;
    const results = [];
    for (const f of framesMatching(webContents, 'player.twitch.tv')) {
      try {
        const q = new URL(f.url).searchParams;
        const want = match.split('=');
        if ((q.get(want[0]) || '').toLowerCase() !== String(want[1] || '').toLowerCase()) continue;
        results.push(await f.executeJavaScript(js));
      } catch (_) {}
    }
    return { ok: results.includes('playing'), started: results.includes('started'), results };
  });
}

module.exports = { register };
