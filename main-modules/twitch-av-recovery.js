'use strict';
// Serialized into the Twitch player frame by player-ads. No outer bindings.
// Chromium's currentTime follows the audio clock; frame metadata supplies the
// displayed picture's timestamp. Check only briefly after an observed ad.
// See https://web.dev/articles/requestvideoframecallback-rvfc
function installTwitchAvRecovery() {
  if (window.__deckTwitchAvGuard) return window.__deckTwitchAvGuard;
  const st = { ad: false, until: 0, settle: 0, video: null, src: '', request: 0, generation: 0, last: 0, badAt: 0, badCount: 0, sign: 0, rate: 1, href: location.href };
  function resetBad() { st.badAt = 0; st.badCount = 0; st.sign = 0; }
  function stop() {
    st.generation++;
    try { if (st.request && st.video?.cancelVideoFrameCallback) st.video.cancelVideoFrameCallback(st.request); } catch (_) {}
    st.request = 0; st.video = null; st.src = ''; st.last = 0; resetBad();
  }
  function playable(v) {
    return v && v.isConnected && !document.hidden && !v.paused && !v.ended && !v.seeking && v.readyState >= 3 && v.videoWidth > 0;
  }
  function active(v, generation) {
    return generation === st.generation && !st.ad && performance.now() < st.until && location.href === st.href &&
      v === st.video && v === document.querySelector('video') && v.currentSrc === st.src && playable(v);
  }
  function nudge(v, offset) {
    const time = v.currentTime, target = time + 0.01;
    const contains = ranges => {
      for (let i = 0; i < ranges.length; i++) if (ranges.start(i) <= time && target < ranges.end(i) - 0.05) return true;
      return false;
    };
    // Re-seek inside already buffered/seekable media to flush both decoder
    // clocks. Never jump to the live edge or start a paused player.
    if (!contains(v.buffered) || !contains(v.seekable)) return false;
    st.until = 0;
    try {
      v.currentTime = target;
      window.__deckTwitchAvRecovery = { at: Date.now(), offset, action: 'buffered-seek' };
    } catch (_) { /* unsupported seeks leave playback as it was */ }
    stop(); return true;
  }
  function schedule(v) {
    if (st.request || !v.requestVideoFrameCallback) return;
    const generation = st.generation;
    st.request = v.requestVideoFrameCallback((_now, meta) => {
      if (generation !== st.generation) return;
      st.request = 0;
      if (!active(v, generation)) { stop(); return; }
      const now = performance.now();
      if (now >= st.settle && now - st.last >= 200) {
        st.last = now;
        const delta = now - meta.expectedDisplayTime;
        const offset = v.currentTime - meta.mediaTime - delta / 1000 * v.playbackRate;
        // Discard late compositor callbacks, startup transients and a
        // player's catch-up speed changes before assessing a persistent gap.
        if (!Number.isFinite(offset) || !Number.isFinite(delta) || Math.abs(delta) > 250 || v.playbackRate !== st.rate) {
          st.rate = v.playbackRate; st.settle = now + 1000; resetBad();
        } else if (Math.abs(offset) < 0.5) resetBad();
        else {
          const sign = Math.sign(offset);
          if (sign !== st.sign) { resetBad(); st.sign = sign; }
          if (!st.badCount) st.badAt = now;
          st.badCount++;
          if (st.badCount >= 5 && now - st.badAt >= 1500 && nudge(v, offset)) return;
        }
      }
      schedule(v);
    });
  }
  const api = { setAd(on) {
    const now = performance.now();
    if (location.href !== st.href) { stop(); st.href = location.href; st.until = 0; st.ad = !!on; return; }
    if (on) { if (!st.ad) stop(); st.ad = true; st.until = 0; return; }
    if (st.ad) { st.ad = false; st.until = now + 45000; st.settle = now + 1500; }
    if (!st.until || now >= st.until) { if (st.video) stop(); return; }
    const v = document.querySelector('video');
    if (!playable(v)) { if (st.video) stop(); return; }
    if (v !== st.video || v.currentSrc !== st.src) {
      stop(); st.video = v; st.src = v.currentSrc; st.rate = v.playbackRate;
      st.settle = Math.max(st.settle, now + 1000);
    }
    schedule(v);
  } };
  window.__deckTwitchAvGuard = api;
  return api;
}
module.exports = { installTwitchAvRecovery };
