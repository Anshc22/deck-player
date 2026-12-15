// Auto-mute ads inside the embedded players (Twitch and YouTube). A small
// watcher runs in each player frame: while the platform shows an ad, the
// player's <video> is muted; when the ad ends (after a short grace, so
// back-to-back ads don't blip), the previous mute state comes back. Nothing is
// skipped or blocked — only the sound.
//
// v2: per-platform sensitivity (off / normal / sensitive / aggressive — how
// many ways the watcher looks for an ad), an unmute delay, and a log of every
// ad it muted (start, length) that the renderer collects for the AD badge and
// the ad history.
let cfg = { enabled: true, twitch: 'normal', youtube: 'normal', unmuteDelay: 500, adVol: 100 };
const { installTwitchAvRecovery } = require('./twitch-av-recovery');

const WATCH_JS = (c) => `(() => {
  try {
    window.__deckAdCfg = ${JSON.stringify(c)};
    if (window.__deckAdWatch) return 'updated';
    window.__deckAdLog = [];
    const platform = /player\\.twitch\\.tv/.test(location.host) ? 'twitch' : 'youtube';
    const avRecovery = platform === 'twitch' ? (${installTwitchAvRecovery.toString()})() : null;
    const isVisible = (el) => {
      if (!el) return false;
      try {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      } catch (e) { return true; }
    };
    const has = (sels) => sels.some((s) => { try { return Array.from(document.querySelectorAll(s)).some(isVisible); } catch (e) { return false; } });
    const TW = {
      normal: ['[data-a-target="video-ad-label"]', '[data-a-target="video-ad-countdown"]', '[data-test-selector="ad-banner-default-text"]', '.video-ad-label'],
      sensitive: ['[data-a-target="ad-banner-default-text"]', '[data-test-selector="sad-overlay"]', '.player-ad-overlay', '[class*="ad-banner"]', '[data-a-target="player-ad-overlay"]'],
    };
    const YT = {
      normal: [],
      sensitive: ['.ytp-ad-player-overlay', '.ytp-ad-text', '.ytp-ad-preview-container', '.ytp-ad-skip-button-container', '.ytp-ad-message-container', '.ytp-ad-persistent-progress-bar-container'],
    };
    const twText = () => { try { const el = document.querySelector('.video-player, .video-player__container, body'); return /commercial break|ad \\d+ of \\d+|your video will (resume|continue)|ads? (will|are) (end|play)/i.test((el && el.textContent || '').slice(0, 3000)); } catch (e) { return false; } };
    const isAd = (level) => {
      if (level === 'off') return false;
      if (platform === 'twitch') {
        if (has(TW.normal)) return true;
        if (level === 'normal') return false;
        if (has(TW.sensitive)) return true;
        return level === 'aggressive' ? twText() : false;
      }
      const mp = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
      if (mp && (mp.classList.contains('ad-showing') || mp.classList.contains('ad-interrupting'))) return true;
      if (level === 'normal') return false;
      if (has(YT.sensitive)) return true;
      if (level === 'aggressive') {
        try { if (mp && mp.getAdState && mp.getAdState() > 0) return true; } catch (e) {}
        try { const ads = document.querySelector('.video-ads'); if (ads && ads.children.length > 0 && ads.offsetHeight > 0) return true; } catch (e) {}
      }
      return false;
    };
    let lastSeen = 0, cur = null;
    window.__deckAdWatch = setInterval(() => {
      try {
        const c = window.__deckAdCfg || {};
        const level = c.enabled === false ? 'off' : (c[platform] || 'normal');
        const now = Date.now();
        const raw = isAd(level);
        // Sync recovery also works with ad muting disabled. This observes
        // the ad boundary without changing which audio gets muted.
        if (avRecovery) avRecovery.setAd(level === 'off' ? isAd('normal') : raw);
        if (raw) lastSeen = now;
        // Grace: the sound stays off a moment after the ad, for ad pods.
        const ad = raw || (cur && now - lastSeen < (c.unmuteDelay || 0));
        document.querySelectorAll('video').forEach((v) => {
          if (ad) {
            if (v.dataset.deckAdMuted !== '1') {
              v.dataset.deckAdMuted = '1';
              // Do not bake Deck's own user/focus mute into deckAdWas: line 88 already
              // honors v.dataset.deckUserMuted separately when the ad ends.
              v.dataset.deckAdWas = (v.muted && v.dataset.deckUserMuted !== '1') ? '1' : '0';
            }
            if (!v.__deckAdVolGuard) {
              v.__deckAdVolGuard = true;
              v.addEventListener('volumechange', () => {
                try {
                  if (document.documentElement.dataset.deckAd !== '1' || v.dataset.deckAdMuted !== '1') return;
                  const cc = window.__deckAdCfg || {};
                  const lvl = cc.enabled === false ? 'off' : (cc[platform] || 'normal');
                  if (lvl === 'off') return;
                  const av2 = (cc.adVol == null ? 100 : +cc.adVol);
                  if (av2 >= 100 || v.dataset.deckUserMuted === '1' || v.dataset.deckAdWas === '1') {
                    if (!v.muted) v.muted = true;
                  } else {
                    const tv = Math.max(0, Math.min(100, av2)) / 100;
                    if (v.volume > tv + 0.01) v.volume = tv;
                  }
                } catch (_) {}
              });
            }
            // Ad volume instead of full mute (100 = mute, as before). Re-enforce on
            // every tick so Twitch/YouTube player volume calls or pod transitions can't unmute ads.
            var av = (c.adVol == null ? 100 : +c.adVol);
            if (av < 100 && !(v.dataset.deckUserMuted === '1') && (v.dataset.deckAdWas !== '1')) {
              if (v.dataset.deckAdVol !== '1') {
                v.dataset.deckAdVol = '1';
                try { v.dataset.deckAdVolWas = String(v.volume == null ? 1 : v.volume); } catch (e) {}
              }
              const targetVol = Math.max(0, Math.min(100, av)) / 100;
              try {
                if (v.muted) v.muted = false;
                if (Math.abs(v.volume - targetVol) > 0.01) v.volume = targetVol;
              } catch (e) { v.muted = true; }
            } else {
              if (!v.muted) v.muted = true;
            }
          } else if (v.dataset.deckAdMuted === '1') {
            v.dataset.deckAdMuted = '';
            if (v.dataset.deckAdVol === '1') {
              v.dataset.deckAdVol = '';
              try { const w = parseFloat(v.dataset.deckAdVolWas); if (isFinite(w)) v.volume = Math.max(0, Math.min(1, w)); } catch (e) {}
            }
            v.muted = (v.dataset.deckAdWas === '1') || (v.dataset.deckUserMuted === '1');
          }
        });
        if (ad && !cur) { cur = { s: now, platform, level, e: null }; window.__deckAdSince = now; }
        else if (!ad && cur) { cur.e = now; window.__deckAdLog.push(cur); if (window.__deckAdLog.length > 50) window.__deckAdLog.shift(); cur = null; window.__deckAdSince = 0; }
        // Seconds remaining, for the countdown badge. Twitch exposes its own
        // countdown element; YouTube the duration-remaining element. When the
        // platform shows nothing parseable this stays null (badge w/o timer).
        let left = null;
        if (ad) {
          try {
            const cand = [];
            const tc = document.querySelector('[data-a-target="video-ad-countdown"]');
            if (tc) cand.push(tc.textContent);
            const yd = document.querySelector('.ytp-ad-duration-remaining');
            if (yd) cand.push(yd.textContent);
            for (const tx of cand) {
              const m = String(tx || '').match(/(\\d+):(\\d{2})/);
              if (m) { left = (+m[1]) * 60 + (+m[2]); break; }
              const s2 = String(tx || '').match(/(\\d+)\\s*s/);
              if (s2) { left = +s2[1]; break; }
            }
          } catch (e) {}
        }
        window.__deckAdLeft = left;
        document.documentElement.dataset.deckAd = ad ? '1' : '';
      } catch (e) {}
    }, 250);
    if (!window.__deckMetaWatch) {
      window.__deckMeta = null;
      window.__deckMetaWatch = setInterval(() => {
        try {
          if (document.hidden) return;
          let drops = false, viewers = '';
          if (platform === 'twitch') {
            try {
              drops = !!document.querySelector('[data-a-target*="drops" i], [data-test-selector*="drops" i]') ||
                Array.from(document.querySelectorAll('button')).some((x) => ((x.textContent || '').trim().toLowerCase() === 'drops'));
            } catch (_) { drops = false; }
            try {
              const vc = document.querySelector('[data-a-target="animated-channel-viewers-count"]');
              viewers = vc ? String(vc.textContent || '').trim() : '';
            } catch (_) { viewers = ''; }
            if (!viewers) {
              try {
                const host = document.querySelector('.video-player__container') || document.body;
                const m = String(host.textContent || '').match(/([\d.,]+\s*[KMB]?)\s+watching/i);
                if (m) viewers = m[1].replace(/\s+/g, '');
              } catch (_) {}
            }
          } else {
            try {
              const m = String(document.body.textContent || '').match(/([\d,]+)\s+watching now/i);
              if (m) viewers = m[1];
            } catch (_) {}
            try {
              const errNodes = document.querySelectorAll('#movie_player .ytp-error, .ytp-error, .ytp-error-content-wrap, .ytp-error-content, #error-screen, yt-playability-error-supported-renderers');
              let errTxt = '';
              for (const errEl of errNodes) {
                const st = getComputedStyle(errEl);
                if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0 || !(errEl.offsetHeight > 0)) continue;
                const cand = String(errEl.innerText || errEl.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 200);
                if (/something went wrong|refresh or try again|an error occurred|playback id/i.test(cand) && !/video unavailable|private|removed|age/i.test(cand)) {
                  errTxt = cand;
                  break;
                }
              }
              if (errTxt) {
                const nowErr = Date.now();
                if (!window.__deckYtErrAt || nowErr - window.__deckYtErrAt > 12000) {
                  window.__deckYtErrAt = nowErr;
                  window.parent.postMessage(JSON.stringify({ event: 'deckYtDomError', text: errTxt }), '*');
                }
              }
            } catch (_) {}
          }
          window.__deckMeta = (drops || viewers) ? { drops: !!drops, viewers: String(viewers || '') } : null;
        } catch (_) {}
      }, 4000);
    }
    return 'installed';
  } catch (e) { return 'error'; }
})()`;

function isPlayerUrl(u) {
  return /^https:\/\/(player\.twitch\.tv\/|(www\.)?youtube(-nocookie)?\.com\/embed\/)/.test(String(u || ''));
}
function applyToFrame(frame) {
  try {
    if (!frame || !isPlayerUrl(frame.url)) return;
    frame.executeJavaScript(WATCH_JS(cfg)).catch(() => {});
    try { const k = embedKey(frame.url); if (k && userMute.get(k)) frame.executeJavaScript(USER_MUTE_JS(true)).catch(() => {}); } catch (_) {}
  } catch (_) {}
}
function applyEverywhere(webContents) {
  webContents.getAllWebContents().forEach((wc) => {
    try { (wc.mainFrame ? wc.mainFrame.framesInSubtree : []).forEach(applyToFrame); } catch (_) {}
  });
}
const LEVELS = ['off', 'normal', 'sensitive', 'aggressive'];
function setConfig(p) {
  if (typeof p === 'boolean' || p === undefined || p === null) { cfg.enabled = p !== false; return; }
  if (typeof p === 'object') {
    if (typeof p.enabled === 'boolean') cfg.enabled = p.enabled;
    ['twitch', 'youtube'].forEach((k) => { if (LEVELS.indexOf(p[k]) >= 0) cfg[k] = p[k]; });
    if (isFinite(+p.unmuteDelay)) cfg.unmuteDelay = Math.max(0, Math.min(8000, +p.unmuteDelay));
    if (isFinite(+p.adVol)) cfg.adVol = Math.max(0, Math.min(100, +p.adVol));
  }
}

// Mixer mute without reload: mute the player's <video> elements in-frame.
// The wanted state persists per embed, so late-loading videos and player
// navigations pick it up (enforced on frame load + a light sweeper).
const userMute = new Map();
function embedKey(u) {
  try {
    const x = String(u || '');
    let m = x.match(/[?&]channel=([^&#]+)/i);
    if (m && /player\.twitch\.tv/.test(x)) return 'tw:' + decodeURIComponent(m[1]).toLowerCase();
    m = x.match(/[?&]clip=([^&#]+)/i);
    if (m && /clips\.twitch\.tv/.test(x)) return 'twc:' + decodeURIComponent(m[1]).toLowerCase();
    m = x.match(/\/embed\/([A-Za-z0-9_-]{6,})/);
    if (m && /youtube(-nocookie)?\.com/.test(x)) return 'yt:' + m[1];
    m = x.match(/player\.kick\.com\/([^?&#/]+)/i);
    if (m) return 'kk:' + decodeURIComponent(m[1]).toLowerCase();
    m = x.match(/rumble\.com\/embed\/(?:v1\/)?([^?&#/]+)/i);
    if (m) return 'rmb:' + decodeURIComponent(m[1]).toLowerCase();
  } catch (_) {}
  return null;
}
function critKey(c) {
  try {
    const id = String(c.channel || c.clip || c.video || c.id || '').toLowerCase();
    if (c.kind === 'twitch' && id) return 'tw:' + id;
    if (c.kind === 'twitch-clip' && id) return 'twc:' + id;
    if ((c.kind === 'youtube' || c.kind === 'youtube-channel') && c.id) return 'yt:' + c.id;
    if (c.kind === 'kick' && id) return 'kk:' + id;
    if ((c.kind === 'rumble' || c.kind === 'rumble-channel') && id) return 'rmb:' + id;
  } catch (_) {}
  return null;
}
const USER_MUTE_JS = (m) => "(() => { try { let n = 0; const adOn = document.documentElement.dataset.deckAd === '1'; document.querySelectorAll('video').forEach((v) => { v.dataset.deckUserMuted = '" + (m ? '1' : '') + "'; " + (m ? 'v.muted = true;' : "if (v.dataset.deckAdMuted !== '1' && !adOn) v.muted = false;") + " n++; }); return n; } catch (e) { return -1; } })()";
function frameMatchesEmbed(f, crit) {
  try {
    const u = String((f && f.url) || '');
    if (!u) return false;
    if (crit.src && u === crit.src) return true;
    const k = embedKey(u);
    if (!k) return false;
    const ck = critKey(crit || {});
    if (ck && k === ck) return true;
    if (crit.kind === 'twitch-vod' && /player\.twitch\.tv/.test(u) && crit.video && u.indexOf('video=' + crit.video) >= 0) return true;
  } catch (_) {}
  return false;
}
async function applyUserMute(webContents, crit, want) {
  let frames = 0, videos = 0;
  const seen = new Set();
  for (const wc of webContents.getAllWebContents()) {
    let list = [];
    try { list = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
    for (const f of list) {
      try { if (!frameMatchesEmbed(f, crit)) continue; } catch (_) { continue; }
      const k = embedKey(f.url);
      if (k) seen.add(k);
      frames++;
      try { const n = await f.executeJavaScript(USER_MUTE_JS(want)); if (n > 0) videos += n; } catch (_) {}
    }
  }
  return { frames, videos, keys: Array.from(seen) };
}
function register(ipcMain, electron) {
  const { app, webContents, webFrameMain } = electron;
  ipcMain.handle('deck-ad-mute', (_e, on) => {
    setConfig(on);
    applyEverywhere(webContents);
    return { ok: true, enabled: cfg.enabled, config: Object.assign({}, cfg) };
  });
  // Mixer M / volume-0 on an embed: mute in-frame, never reload the stream.
  ipcMain.handle('deck-slot-mute', async (_e, p) => {
    try {
      const crit = ((p && p.embed) || {});
      const want = !!((p && p.muted));
      const r = await applyUserMute(webContents, crit, want);
      const keys = r.keys.slice();
      const ck = critKey(crit);
      if (ck && keys.indexOf(ck) < 0) keys.push(ck);
      keys.forEach((k) => {
        if (want) {
          userMute.set(k, true);
          if (userMute.size > 60) { try { userMute.delete(userMute.keys().next().value); } catch (_) {} }
        } else userMute.delete(k);
      });
      return { ok: true, frames: r.frames, videos: r.videos };
    } catch (err) { return { ok: false, error: String((err && err.message) || err).slice(0, 120) }; }
  });
  setInterval(() => {
    if (!userMute.size) return;
    try {
      for (const wc of webContents.getAllWebContents()) {
        let list = [];
        try { list = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
        list.forEach((fr) => {
          try {
            const k = embedKey(fr.url);
            if (k && userMute.get(k)) fr.executeJavaScript(USER_MUTE_JS(true)).catch(() => {});
          } catch (_) {}
        });
      }
    } catch (_) {}
  }, 2000);
  // Test / status: is an ad showing in any player frame right now?
  ipcMain.handle('deck-ad-status', async () => {
    const out = [];
    for (const wc of webContents.getAllWebContents()) {
      let frames = [];
      try { frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
      for (const f of frames) {
        if (!isPlayerUrl(f.url)) continue;
        try { out.push({ url: f.url.slice(0, 80), watch: await f.executeJavaScript('!!window.__deckAdWatch'), ad: await f.executeJavaScript("document.documentElement.dataset.deckAd === '1'") }); } catch (_) {}
      }
    }
    return { ok: true, enabled: cfg.enabled, config: Object.assign({}, cfg), frames: out };
  });
  // Renderer poll: which player frames are in an ad now, plus finished ads (drained).
  ipcMain.handle('deck-ad-poll', async () => {
    const frames = [];
    for (const wc of webContents.getAllWebContents()) {
      let list = [];
      try { list = wc.mainFrame ? wc.mainFrame.framesInSubtree : []; } catch (_) {}
      for (const f of list) {
        if (!isPlayerUrl(f.url)) continue;
        try {
          const r = await f.executeJavaScript("(() => { const l = window.__deckAdLog || []; window.__deckAdLog = []; const lx = (typeof window.__deckAdLeft === 'number' && window.__deckAdLeft >= 0) ? window.__deckAdLeft : null; return { ad: document.documentElement.dataset.deckAd === '1', since: window.__deckAdSince || 0, left: lx, log: l, watch: !!window.__deckAdWatch, meta: window.__deckMeta || null }; })()");
          frames.push({ url: f.url, ad: r.ad, since: r.since, left: r.left, log: r.log, watch: r.watch, meta: r.meta || null });
        } catch (_) {}
      }
    }
    return { ok: true, frames, now: Date.now() };
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.on('did-frame-finish-load', (_ev, _isMain, pid, rid) => {
      try { applyToFrame(webFrameMain.fromId(pid, rid)); } catch (_) {}
    });
  });
}

module.exports = { register };
