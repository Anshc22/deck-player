// qa-ad-probe: ad-now badges, queue single-row, watched-bar title.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-adprobe'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  const D = (fn, arg) => page.evaluate(fn, arg);

  // 1. hooks + bridge
  ok('hooks', await D(() => ['adSweep', 'adEmbed', 'adProbeRun', 'adLiveUrls', 'adState', 'adPaint', 'adSlotTick'].every(k => typeof (window.__deck25 || {})[k] === 'function')));
  ok('bridge', await D(() => typeof window.deck.adProbe === 'function'));
  ok('bridge-rejects-kick', await D(async () => { const r = await window.deck.adProbe({ url: 'https://kick.com/xqc' }); return r && r.ok === false && /unsupported/.test(r.error); }));

  // 2. embed URL builder
  ok('embed-twitch', await D(() => { const r = window.__deck25.adEmbed('https://www.twitch.tv/xqc'); return r.embed && r.embed.includes('player.twitch.tv/?channel=xqc') && r.embed.includes('muted=true'); }));
  ok('embed-youtube', await D(() => { const r = window.__deck25.adEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); return r.embed && r.embed.includes('/embed/dQw4w9WgXcQ') && r.embed.includes('mute=1'); }));
  ok('embed-kick-skipped', await D(() => { const r = window.__deck25.adEmbed('https://kick.com/xqc'); return !r.embed && /twitch/.test(r.skip); }));
  ok('embed-ytchannel-unknown', await D(() => { const r = window.__deck25.adEmbed('https://www.youtube.com/@LinusTechTips'); return !r.embed && /unknown/.test(r.skip); }));

  // 3. cache round-trip: seed fresh state, probe run returns cached without hitting main
  ok('cache-hit', await D(() => new Promise(res => {
    try {
      const now = Date.now();
      localStorage.setItem('deck_adstate_v1', JSON.stringify({ 'https://www.twitch.tv/xqc': { ad: 1, ts: now } }));
      const got = window.__deck25.adProbeRun('https://www.twitch.tv/xqc', (isAd, cached) => res(isAd === true && cached === true));
      if (!got) res(false);
      setTimeout(() => res('timeout'), 3000);
    } catch (e) { res('err:' + e.message); }
  }), '', ));
  ok('cache-ttl', await D(() => {
    localStorage.setItem('deck_adstate_v1', JSON.stringify({ 'https://www.twitch.tv/xqc': { ad: 1, ts: Date.now() - 4 * 60000 } }));
    return window.__deck25.adState('https://www.twitch.tv/xqc') === null;
  }));

  // 4. badge paints on a live chip with fresh AD state
  ok('badge-paint', await D(() => {
    try {
      const fav = document.getElementById('favChips');
      const chip = document.createElement('span');
      chip.className = 'chip'; chip.dataset.url = 'https://www.twitch.tv/xqc'; chip.textContent = 'xqc';
      fav.appendChild(chip);
      liveStatus['https://www.twitch.tv/xqc'] = 'on';
      localStorage.setItem('deck_adstate_v1', JSON.stringify({ 'https://www.twitch.tv/xqc': { ad: 1, ts: Date.now() } }));
      window.__deck25.adPaint();
      const b = chip.querySelector(':scope > .ad-badge');
      const good = b && b.textContent === 'AD' && getComputedStyle(b).display !== 'none';
      chip.remove(); delete liveStatus['https://www.twitch.tv/xqc'];
      return good;
    } catch (e) { return 'err:' + e.message; }
  }));
  ok('badge-hidden-when-clean', await D(() => {
    try {
      const fav = document.getElementById('favChips');
      const chip = document.createElement('span');
      chip.className = 'chip'; chip.dataset.url = 'https://www.twitch.tv/xqc'; chip.textContent = 'xqc';
      fav.appendChild(chip);
      liveStatus['https://www.twitch.tv/xqc'] = 'on';
      localStorage.setItem('deck_adstate_v1', JSON.stringify({ 'https://www.twitch.tv/xqc': { ad: 0, ts: Date.now() } }));
      window.__deck25.adPaint();
      const b = chip.querySelector(':scope > .ad-badge');
      const good = !b || getComputedStyle(b).display === 'none';
      chip.remove(); delete liveStatus['https://www.twitch.tv/xqc'];
      return good;
    } catch (e) { return 'err:' + e.message; }
  }));

  // 5. sweep with nothing live resolves gracefully
  ok('sweep-empty', await D(async () => {
    localStorage.removeItem('deck_adstate_v1');
    const r = await window.__deck25.adSweep();
    return r === true && /fresh|no live|unsupported/i.test(document.getElementById('errorLine').textContent);
  }));

  // 6. palette entry
  ok('palette-entry', await D(() => { try { return window.__deck25.paletteLabels().some(l => /live channels for ads/i.test(l)); } catch (e) { return false; } }));

  // 7. queue rows stay single-line with a watched badge
  ok('queue-single-row', await D(() => {
    try {
      const wrap = document.createElement('div');
      wrap.innerHTML = '<div class="queue-item"><span class="q-num">1</span><span class="q-label">A very long title that would love to wrap onto a third row if the layout lets it</span><button>x</button><span class="watched-badge">✓ 30% · 2h ago</span></div>';
      document.body.appendChild(wrap);
      const row = wrap.firstChild;
      const cs = getComputedStyle(row);
      const lh = parseFloat(getComputedStyle(row.querySelector('.q-label')).lineHeight) || 16;
      const good = cs.flexWrap === 'nowrap' && row.scrollHeight <= lh * 2 + 24;
      wrap.remove();
      return good;
    } catch (e) { return 'err:' + e.message; }
  }));

  // 8. watched-bar explains itself (the red bar = resume position)
  ok('watchedbar-title', await D(() => {
    try {
      const now = Date.now();
      localStorage.setItem('deck_resume_v1', JSON.stringify({ 'yt:dQw4w9WgXcQ': { max: 60, dur: 200, first: now - 86400000, last: now } }));
      const html = deckWatchedBar('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      localStorage.removeItem('deck_resume_v1');
      return /class="watched-bar"/.test(html) && /title="Watched 30%/.test(html);
    } catch (e) { return 'err:' + e.message; }
  }));

  // 9. slot bridge: a slot in an ad lights the chip with zero probing
  ok('slot-bridge-on', await D(() => {
    try {
      window.__deck25.__qaAdActive = window.__deck25.adActive;
      window.__deck25.adActive = () => ({ 0: Date.now() });
      window.__qaSlot0 = slots[0];
      slots[0] = { url: 'https://www.twitch.tv/xqc' };
      const fav = document.getElementById('favChips');
      const chip = document.createElement('span');
      chip.className = 'chip'; chip.dataset.url = 'https://www.twitch.tv/xqc'; chip.textContent = 'xqc';
      chip.id = 'qaAdChip'; fav.appendChild(chip);
      liveStatus['https://www.twitch.tv/xqc'] = 'on';
      localStorage.removeItem('deck_adstate_v1');
      window.__deck25.adSlotTick();
      const b = chip.querySelector(':scope > .ad-badge');
      return b && b.textContent === 'AD' && getComputedStyle(b).display !== 'none';
    } catch (e) { return 'err:' + e.message; }
  }));
  ok('slot-bridge-off', await D(() => {
    try {
      window.__deck25.adActive = () => ({});
      window.__deck25.adSlotTick();
      const chip = document.getElementById('qaAdChip');
      const b = chip && chip.querySelector(':scope > .ad-badge');
      const cacheClean = window.__deck25.adState('https://www.twitch.tv/xqc') === null ||
        window.__deck25.adState('https://www.twitch.tv/xqc').ad === 0;
      const good = (!b || getComputedStyle(b).display === 'none') && cacheClean;
      chip.remove(); delete liveStatus['https://www.twitch.tv/xqc'];
      slots[0] = window.__qaSlot0; window.__deck25.adActive = window.__deck25.__qaAdActive;
      localStorage.removeItem('deck_adstate_v1');
      return good;
    } catch (e) { return 'err:' + e.message; }
  }));

  console.log(`\n albeit: ${pass} passed, ${fail} failed`);
  await app.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
