'use strict';

// Runs inside the YouTube embed/watch frame. Keep the player's own rate and
// the media default in step, and preserve them across seeks/source changes.
// Only interaction with YouTube's speed controls changes the chosen rate;
// an unsolicited media ratechange is a player reset, even when readyState
// still says playing (the buffering/seek notification can arrive later).
function installYoutubeRate(rate) {
  try { if (window.__deckLiveRateGuard) rate = window.__deckLiveRateGuard(rate); } catch (_) {}
  let st = window.__deckYoutubeRate;
  if (st) { if (st.rate !== rate) st.intentUntil = 0; st.rate = rate; st.apply(true); return st.video ? 1 : 0; }
  st = window.__deckYoutubeRate = { rate, video: null, recovering: true, applying: false, listeners: [], intentUntil: 0, choiceSeq: 0 };
  const speedNumber = text => {
    const value = String(text || '').trim().replace(',', '.').replace(/\s*[x\u00d7]$/, '');
    return /^(?:0\.\d+|[1-4](?:\.\d+)?)$/.test(value) && +value > 0 && +value <= 4 ? +value : null;
  };
  const intent = event => {
    if (!event.isTrusted) return;
    if (event.type === 'pointerdown' && event.button > 0) return;
    // Shadow DOM retargets event.target to the host; the real control is the
    // first entry in the composed path.
    const target = event.composedPath?.()[0] || event.target;
    const activate = event.type === 'pointerdown' || event.type === 'click' || event.type === 'keydown' && ['Enter', ' ', 'Spacebar'].includes(event.key);
    let wanted = null, speedControl = false;
    if (event.type === 'keydown' && !target?.closest?.('input,textarea,[contenteditable="true"]')) {
      const direction = event.key === '>' ? 1 : event.key === '<' ? -1 : 0;
      if (direction) { speedControl = true; wanted = Math.max(.25, Math.min(2, Math.round((st.rate + direction * .25) * 4) / 4)); }
    }
    const item = target?.closest?.('.ytp-menuitem,[role="menuitemradio"]');
    const label = el => el.querySelector?.('.ytp-menuitem-label')?.textContent || el.textContent;
    if (item && activate) {
      const options = [...(item.parentElement?.querySelectorAll('.ytp-menuitem,[role="menuitemradio"]') || [])];
      if (options.filter(el => speedNumber(label(el)) != null).length >= 2) {
        speedControl = true; wanted = speedNumber(label(item)) || 1; // Localized "Normal".
      }
    }
    // The 2025 player opens a bottom sheet with preset chips, +/- steps and a
    // slider under variable-speed-controller-view-model.
    const sheet = target?.closest?.('variable-speed-controller-view-model,[class*="VariableSpeedController"],[class*="speedmaster"],[class*="playback-speed"]');
    const preset = target?.closest?.('ytw-variable-speed-controller-speed-button-view-model,[class*="SpeedButtonViewModel"]') || target?.closest?.('[class*="speedmaster"] button,[class*="playback-speed"] button');
    if (preset && activate) {
      const value = speedNumber(preset.querySelector?.('button')?.textContent || preset.getAttribute('data-value') || preset.textContent);
      if (value != null) { speedControl = true; wanted = value; }
    }
    if (sheet && activate && target?.closest?.('[aria-label*="playback speed" i]')) {
      // Step buttons: the exact new rate is only known from the ratechange.
      speedControl = true;
    }
    const sliderEl = target?.closest?.('input[type="range"],[role="slider"]');
    const slider = sliderEl && (sheet || /speed|playback rate/i.test(sliderEl.getAttribute('aria-label') || '')) ? sliderEl : null;
    if (event.type === 'pointerup' || event.type === 'pointercancel') { st.speedSlider = null; return; }
    const sliderKey = event.type === 'keydown' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key);
    if (slider && (['pointerdown', 'input', 'change'].includes(event.type) || sliderKey) || event.type === 'pointermove' && event.buttons && st.speedSlider) {
      if (event.type === 'pointerdown') st.speedSlider = slider;
      speedControl = true;
      // Keyboard/pointer capture runs before a custom slider updates its
      // value. The trusted input/change event can supply the exact rate.
      wanted = ['input', 'change'].includes(event.type) ? speedNumber(slider?.value || slider?.getAttribute?.('aria-valuenow')) : null;
    }
    if (!speedControl) return;
    st.intentRate = wanted;
    st.intentUntil = wanted === st.rate ? 0 : Date.now() + 1500;
  };
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'keydown', 'input', 'change']) document.addEventListener(name, intent, true);
  st.apply = (playerToo) => {
    if (st.applying) return;
    try { if (window.__deckLiveRateGuard) st.rate = window.__deckLiveRateGuard(st.rate); } catch (_) {}
    st.applying = true;
    try {
      if (playerToo) {
        try { document.getElementById('movie_player')?.setPlaybackRate?.(st.rate); } catch (_) {}
      }
      const v = st.video;
      if (v) {
        v.defaultPlaybackRate = st.rate;
        if (Math.abs(v.playbackRate - st.rate) > 0.001) v.playbackRate = st.rate;
      }
    } finally { st.applying = false; }
  };
  const bind = () => {
    const v = document.querySelector('#movie_player video') || document.querySelector('video');
    if (v === st.video) return;
    for (const [name, fn] of st.listeners) st.video?.removeEventListener(name, fn);
    st.listeners = []; st.video = v; st.recovering = true;
    if (!v) return;
    const on = (name, fn) => { v.addEventListener(name, fn); st.listeners.push([name, fn]); };
    const begin = () => { st.recovering = true; st.lastSeekAt = Date.now(); st.apply(false); };
    const settled = () => { if (st.recovering) st.lastSeekAt = Date.now(); st.apply(true); st.recovering = false; };
    for (const name of ['seeking', 'emptied', 'loadstart']) on(name, begin);
    for (const name of ['seeked', 'loadedmetadata', 'canplay', 'playing']) on(name, settled);
    on('ratechange', () => {
      if (st.applying || Math.abs(v.playbackRate - st.rate) < 0.001) return;
      if (Date.now() <= st.intentUntil && (st.intentRate == null || Math.abs(v.playbackRate - st.intentRate) < .001) && Number.isFinite(v.playbackRate) && v.playbackRate > 0 && v.playbackRate <= 4) {
        st.intentUntil = 0;
        st.rate = v.playbackRate;
        st.userRate = st.rate; st.userRateAt = Date.now();
        st.choiceId = st.userRateAt + ':' + (++st.choiceSeq);
        st.apply(true);
        // The host must remember a native menu choice even if an older
        // startup/recovery command is still in flight.
        if (window.parent !== window) window.parent?.postMessage(JSON.stringify({ event: 'deckPlaybackRateChange', info: { playbackRate: st.rate, choiceId: st.choiceId } }), '*');
        return;
      }
      st.apply(true);
    });
    st.apply(true);
    st.recovering = v.seeking || v.readyState < 3;
  };
  bind();
  // Replacements need a new set of listeners; unchanged videos need no writes.
  st.timer = setInterval(bind, 1000);
  return st.video ? 1 : 0;
}

module.exports = { installYoutubeRate };
