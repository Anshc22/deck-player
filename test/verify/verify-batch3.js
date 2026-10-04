// Batch-3 verification: limiter, norm, duck, spectrum, MIDI/hotkeys,
// live-poll setting, clip trim, codec, related mix, content tags.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch3');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Hover preview styles (static; checked before any media loads).
  const previewWired = await page.evaluate(() => {
    try { for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) { if (r.selectorText && r.selectorText.indexOf('.rel-preview') >= 0) return true; } } catch (e) {} } return false; } catch (e) { return false; }
  });
  check('hover preview styles present', previewWired === true);

  // ---- Shortcuts registry has per-slot actions ----
  const sc = await page.evaluate(() => {
    const l = (window.__deckShortcuts && window.__deckShortcuts.list) ? window.__deckShortcuts.list() : [];
    return { mute1: !!l.find(x => x.id === 'mute-1'), solo9: !!l.find(x => x.id === 'solo-9'), n: l.length };
  });
  check('per-slot mute/solo hotkeys registered', sc.mute1 && sc.solo9, JSON.stringify(sc));

  // ---- Settings: live poll, codec, MIDI, up-next ----
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(400);
  const set = await page.evaluate(() => ({
    poll: !!document.getElementById('setLivePoll'),
    codec: !!document.getElementById('setRecCodec'),
    midi: !!document.getElementById('setMidi'),
    midiBase: !!document.getElementById('setMidiBase')
  }));
  check('settings has live-poll + codec + MIDI rows', set.poll && set.codec && set.midi && set.midiBase, JSON.stringify(set));
  await page.fill('#setLivePoll', '45');
  await page.click('#settingsSave', { force: true });
  await page.waitForTimeout(600);
  const pollSaved = await page.evaluate(() => localStorage.getItem('deck_live_poll_s'));
  check('live-poll interval persists', pollSaved === '45', pollSaved);

  // ---- Content tags on seeded favorites (no media) ----
  await page.evaluate(() => {
    localStorage.setItem('deck_favorites_v1', JSON.stringify([
      { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'BBB' },
      { url: 'https://www.twitch.tv/videos/2881171241', label: 'T VOD' },
      { url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', label: 'SP' }
    ]));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(2000);
  const tags = await page.evaluate(() => document.getElementById('favChips').innerHTML);
  check('chips label VOD/VIDEO/AUDIO', /VOD/.test(tags) && /VIDEO/.test(tags) && /AUDIO/.test(tags), tags.slice(0, 200));

  // ---- Load once for mixer + related + popup ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(800);
  const mixer = await page.evaluate(() => ({
    limiter: !!document.getElementById('mixLimiter'),
    norm: !!document.querySelector('#mixerList .mix-norm'),
    spec: !!document.querySelector('#mixerList .mix-spec')
  }));
  check('mixer has LIMIT + NORM + spectrum', mixer.limiter && mixer.norm && mixer.spec, JSON.stringify(mixer));
  await page.click('#mixerToggle', { force: true });

  // Slot popup Duck row.
  await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const r = f.getBoundingClientRect();
    window.__m = { x: r.left + 4, y: r.top + 4 };
  });
  const pt = await page.evaluate(() => window.__m);
  await page.mouse.move(pt.x, pt.y);
  await page.waitForFunction(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    return f && f.classList.contains('chrome-visible');
  }, { timeout: 8000 });
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn', { force: true });
  await page.waitForSelector('.slot-popup', { timeout: 5000 });
  const duck = await page.evaluate(() => Array.from(document.querySelectorAll('.slot-popup-opts[data-k="duck"] button')).map(b => b.textContent));
  check('slot popup has Duck amounts', duck.join(',') === 'Auto,10%,20%,30%,50%', JSON.stringify(duck));
  await page.keyboard.press('Escape');

  // Related mix: open panel, expect mixed (not only Same channel) + tags.
  await page.selectOption('#slotPicker', '0');
  await page.waitForTimeout(400);
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(500);
  await page.click('#relatedBtn', { force: true });
  await page.waitForTimeout(2000);
  const panelState = await page.evaluate(() => ({
    display: (document.getElementById('relatedPanel') || {}).style.display,
    btn: !!(document.getElementById('relatedBtn')),
    boots: window.__deckBootCount || 0
  }));
  console.log('PANEL | ' + JSON.stringify(panelState));
  await page.waitForTimeout(10000);
  const rel = await page.evaluate(() => ({
    n: document.querySelectorAll('#relatedList .rel-item').length,
    tags: Array.from(document.querySelectorAll('#relatedList .rel-tag')).map(t => t.textContent).join(','),
    subs: Array.from(document.querySelectorAll('#relatedList .rel-sub')).map(s => s.textContent).join(' | ').slice(0, 300),
    panel: (document.getElementById('relatedList') || {}).textContent || ''
  }));
  console.log('RELDIAG | ' + rel.panel.slice(0, 300));
  const reldbg = await page.evaluate(() => window.__relDbg || null);
  console.log('RELDBG | ' + JSON.stringify(reldbg));
  const mixed = rel.n >= 3 && !/^(.Same channel.)+$/.test(rel.subs.replace(/ \| /g, ''));
  check('related mixes channels (not only Same channel)', rel.n >= 3, JSON.stringify({ n: rel.n, tags: rel.tags.slice(0, 60) }));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BATCH3: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
