// Playback speed inside embedded players that have no speed API: the Twitch
// VOD player (player.twitch.tv) and the YouTube page player (videos that
// refuse to embed play as youtube.com/watch in a webview). Finds the frame
// whose address contains the given video id and sets / reads its <video>.
// Setting also holds the rate for a few seconds (players reset it while they
// start up), then lets the viewer change it in the player's own menu.
function framesMatching(webContents, match) {
  const out = [];
  webContents.getAllWebContents().forEach((wc) => {
    let frames = [];
    try { frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
    frames.forEach((f) => { try { if (f.url && f.url.indexOf(match) >= 0) out.push(f); } catch (_) {} });
  });
  return out;
}

function register(ipcMain, electron) {
  const { webContents } = electron;
  // { match: 'video=v123' | 'watch?v=ID', rate }
  ipcMain.handle('deck-frame-rate', async (_e, p) => {
    p = p || {};
    const rate = Math.max(0.25, Math.min(4, +p.rate || 1));
    const match = String(p.match || '');
    if (match.length < 6) return { ok: false, error: 'bad match' };
    const js = `(() => {
      const r = ${rate};
      const apply = () => { let n = 0; document.querySelectorAll('video').forEach(v => { if (Math.abs(v.playbackRate - r) > 0.001) v.playbackRate = r; n++; }); return n; };
      clearInterval(window.__deckRateHold);
      const until = Date.now() + 5000;
      window.__deckRateHold = setInterval(() => { apply(); if (Date.now() > until) clearInterval(window.__deckRateHold); }, 500);
      return apply();
    })()`;
    let n = 0;
    for (const f of framesMatching(webContents, match)) { try { n += (await f.executeJavaScript(js)) || 0; } catch (_) {} }
    return { ok: n > 0, videos: n };
  });
  ipcMain.handle('deck-frame-rate-get', async (_e, p) => {
    const match = String((p && p.match) || '');
    if (match.length < 6) return { ok: false };
    for (const f of framesMatching(webContents, match)) {
      try {
        const r = await f.executeJavaScript("(() => { const v = document.querySelector('video'); return v ? v.playbackRate : null; })()");
        if (typeof r === 'number') return { ok: true, rate: r };
      } catch (_) {}
    }
    return { ok: false };
  });
}

module.exports = { register };
