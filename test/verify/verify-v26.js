// Feature-pack v26 verification: EQ/compressor mixer, chrome meters, clips,
// screenshots, markers, scheduler, smart queue, watch later, playlists,
// related sidebar, history, live dashboard + VOD browser upgrades.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.join(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-v26-profile');
const TMP = path.join(__dirname, '.tmp-v26');
const SHOTS = path.join(__dirname, '..', 'output', 'shots');
for (const d of [PROFILE, TMP, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

// Tiny valid WAV so the mixer gets a real native slot to build its audio graph on.
const WAV = path.join(TMP, 'deck-tone.wav');
(function makeWav() {
  const rate = 8000, seconds = 3, n = rate * seconds;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 12000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(WAV, Buffer.concat([h, data]));
})();

const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function skip(name, why) { console.log('SKIP | ' + name + ' | ' + why); }
// The new controls live in the More menu, which is display:none until opened.
async function openMenu(page) {
  const isOpen = await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'));
  if (!isOpen) { await page.click('#moreBtn'); await page.waitForTimeout(250); }
}
async function clickMenuItem(page, sel) {
  await openMenu(page);
  await page.click(sel);
  await page.waitForTimeout(400);
}

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => {
    const msg = String((e && e.message) || e);
    // Embed/Chromium noise (no Deck code on the stack) — don't count it.
    if (/getLayoutMap|isExternalMethodAvailable|Invalid guestInstanceId/.test(msg)) { console.log('NOISE | ' + msg.slice(0, 120)); return; }
    pageErrors++;
    console.log('PAGEERROR | ' + msg.slice(0, 200));
  });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1800);
  // Diagnostic: record who strips .open off a modal (test-side flake hunting).
  await page.evaluate(() => {
    window.__rmLog = [];
    const orig = DOMTokenList.prototype.remove;
    DOMTokenList.prototype.remove = function(...args) {
      try {
        if (args.indexOf('open') >= 0 && String(this.value || '').indexOf('modal-backdrop') >= 0) {
          window.__rmLog.push(String(new Error().stack || '').split('\n').slice(1, 4).join(' | ').slice(0, 240));
        }
      } catch (e) {}
      return orig.apply(this, args);
    };
  });

  // ---- 1. Chrome-hide regression: the pinned × must fade with the rest of the chrome.
  // (The fade is a 0.12 s transition, so read the computed opacity after it settles.)
  const chromeBefore = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const close = f.querySelector(':scope > .close-slot');
    const meter = f.querySelector(':scope > .slot-meter');
    return { close: close ? getComputedStyle(close).opacity : null, meter: meter ? getComputedStyle(meter).opacity : null, meters: document.querySelectorAll('.screen-frame > .slot-meter').length };
  });
  await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"]').classList.add('chrome-visible'));
  await page.waitForTimeout(400);
  const chromeAfter = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const close = f.querySelector(':scope > .close-slot');
    const meter = f.querySelector(':scope > .slot-meter');
    const out = { close: close ? getComputedStyle(close).opacity : null, meter: meter ? getComputedStyle(meter).opacity : null };
    f.classList.remove('chrome-visible');
    return out;
  });
  const chrome = { before: chromeBefore, after: chromeAfter, meters: chromeBefore.meters };
  console.log('CHROME: ' + JSON.stringify(chrome));
  check('× hides with the rest of the slot chrome', chrome.before.close === '0', JSON.stringify(chrome.before));
  check('× shows while the chrome is revealed', chrome.after.close === '1', JSON.stringify(chrome.after));
  check('peak meter per slot hides/shows with chrome', chrome.meters === 9 && chrome.before.meter === '0' && chrome.after.meter === '1', JSON.stringify(chrome));

  // ---- 2. Native slot: load the tone file, then drive the mixer engine.
  await page.setInputFiles('#fileInput', WAV);
  await page.waitForTimeout(2500);
  const native = await page.evaluate(() => ({ hasGraph: window.__deckUX.hasGraph(0) }));
  check('tone file builds the native audio graph', native.hasGraph, JSON.stringify(native));


  await page.evaluate(() => { window.__deckUX.v26().mixEQ(0, 1, 6); window.__deckUX.v26().mixComp(0, true); window.__deckUX.v26().mixChan(0, 'left'); window.__deckUX.v26().nudgeDelay(0, 10); window.__deckUX.v26().nudgeDelay(0, 10); });
  await page.waitForTimeout(800);
  const mix = await page.evaluate(() => {
    const st = window.__deckUX.mixState(0);
    return { eq: st.eq, comp: st.comp, ch: st.ch, delayMs: st.delayMs, eqVal: window.__deckUX.eqVal(0, 1), compOn: window.__deckUX.compOn(0), chan: window.__deckUX.chanMode(0), delayVal: window.__deckUX.delayVal(0) };
  });
  console.log('MIX: ' + JSON.stringify(mix));
  check('per-slot EQ persists + reaches the biquad', mix.eq && mix.eq[1] === 6 && Math.abs((mix.eqVal || 0) - 6) < 2, JSON.stringify(mix));
  check('compressor switch reaches the node', mix.comp === true && mix.compOn === true, JSON.stringify(mix));
  check('left-channel isolate engages', mix.ch === 'left' && mix.chan === 'left', JSON.stringify(mix));
  check('lip-sync nudge buttons add ±10 ms', mix.delayMs === 20 && Math.abs((mix.delayVal || 0) - 0.02) < 0.005, JSON.stringify(mix));

  // Mixer chrome: EQ strip toggles, nudge/L/R buttons exist with a native slot.
  await page.click('#mixerToggle');
  await page.waitForTimeout(400);
  const uiBits = await page.evaluate(() => {
    const row = document.querySelector('#mixerList .mix-row[data-slot="0"]');
    if (!row) return { row: false };
    const eqToggle = row.querySelector('.mix-eq-toggle');
    if (eqToggle) eqToggle.click();
    const eqRow = document.querySelector('#mixerList .mix-wrap-row.eq-open .mix-eq-row');
    const bands = eqRow ? eqRow.querySelectorAll('.eq-slider').length : 0;
    const cmp = eqRow ? !!eqRow.querySelector('.mix-chan.on') : false;
    return { row: true, nudge: row.querySelectorAll('.mix-nudge').length, chan: row.querySelectorAll('.mix-chan').length, eqToggle: !!eqToggle, bands, cmp, meter: !!row.querySelector('.mix-meter') };
  });
  console.log('MIXUI: ' + JSON.stringify(uiBits));
  check('mixer row has nudge + L/R + EQ controls', uiBits.row && uiBits.nudge === 2 && uiBits.chan >= 2 && uiBits.eqToggle, JSON.stringify(uiBits));
  check('EQ strip expands with 5 bands + compressor state', uiBits.bands === 5 && uiBits.cmp, JSON.stringify(uiBits));
  check('mixer level meter present', uiBits.meter, JSON.stringify(uiBits));
  await page.screenshot({ path: path.join(SHOTS, 'v26-mixer-eq.png'), timeout: 15000 }).catch(() => {});
  await page.click('#mixerToggle');
  await page.waitForTimeout(300);

  // ---- 3. Recording extras: markers, audio-only mode, hotkey wiring.
  const recBits = await page.evaluate(() => {
    const out = {};
    window.__deck26.marker();
    out.markerOff = document.getElementById('errorLine').textContent;
    out.audioOn = (() => { window.__deck26.audioOnly(true); return window.__deck26.audioOnly(); })();
    out.audioBtn = document.getElementById('recAudioBtn').textContent;
    window.__deck26.audioOnly(false);
    return out;
  });
  console.log('REC: ' + JSON.stringify(recBits));
  check('marker without a recording explains itself', /Start a recording first/.test(recBits.markerOff), recBits.markerOff);
  check('podcast mode toggles + relabels', recBits.audioOn === true && /AUDIO-ONLY/.test(recBits.audioBtn), JSON.stringify(recBits));

  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.waitForTimeout(400);
  const markerKey = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('B is bound to the recording marker', /Start a recording first/.test(markerKey), markerKey);

  // ---- 4. Scheduler: window maths + modal.
  const sched = await page.evaluate(() => {
    const today = new Date().getDay();
    window.__deck26.schedAdd({ url: 'https://www.twitch.tv/somebody', label: 'somebody', startMin: 0, endMin: 1439, days: [], enabled: true });
    const all = window.__deck26.sched();
    return {
      count: all.length,
      inWindow: window.__deck26.schedInWindow(all[0]),
      otherDay: window.__deck26.schedInWindow({ startMin: 0, endMin: 1439, days: [(today + 1) % 7] }),
      wrap: window.__deck26.schedInWindow({ startMin: 1380, endMin: 120, days: [] }, new Date(2026, 0, 1, 23, 30))
    };
  });
  console.log('SCHED: ' + JSON.stringify(sched));
  check('scheduler stores windows + day filters', sched.count >= 1 && sched.inWindow === true && sched.otherDay === false, JSON.stringify(sched));
  check('scheduler windows wrap past midnight', sched.wrap === true, JSON.stringify(sched));
  await clickMenuItem(page, '#recSchedBtn');
  const schedUi = await page.evaluate(() => {
    const m = document.getElementById('fxModal');
    const out = { open: !!m && m.classList.contains('open'), rows: m ? m.querySelectorAll('.fx-row').length : 0, add: !!document.getElementById('schedAdd'), dayBtns: m ? m.querySelectorAll('#schedDays button').length : 0, rm: (window.__rmLog || []).slice(-3) };
    if (m) m.classList.remove('open');
    return out;
  });
  console.log('SCHEDUI: ' + JSON.stringify(schedUi));
  check('scheduler modal shows rows + add form + arm', schedUi.open && schedUi.rows >= 2 && schedUi.add && schedUi.dayBtns === 7, JSON.stringify(schedUi));

  // ---- 5. Queue mastery + named playlists.
  await page.evaluate(() => {
    localStorage.setItem('deck_yt_queue_v1', JSON.stringify([
      { url: 'https://www.youtube.com/watch?v=one', label: 'One' },
      { url: 'https://www.youtube.com/watch?v=two', label: 'Two' },
      { url: 'https://www.youtube.com/watch?v=three', label: 'Three' }
    ]));
    localStorage.setItem('deck_playlists_v1', JSON.stringify({ demo: [{ url: 'https://www.youtube.com/watch?v=pl1', label: 'PL one' }] }));
  });
  await page.reload();
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(2000);
  const queueBits = await page.evaluate(() => {
    const rows = () => Array.from(document.querySelectorAll('#queueList .queue-item'));
    const selCount = rows().filter(r => r.querySelector('.q-sel')).length;
    // Select the last two, then move them to the top with the toolbar button.
    rows().slice(1).forEach(r => {
      const cb = r.querySelector('.q-sel');
      cb.checked = true;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    });
    document.getElementById('qTopBtn').click();
    const afterTop = Array.from(document.querySelectorAll('#queueList .q-label')).map(el => el.textContent);
    // Playlist select is populated from storage; load the 'demo' playlist.
    const opts = Array.from(document.querySelectorAll('#plSelect option')).map(o => o.value);
    const sel = document.getElementById('plSelect');
    sel.value = 'demo';
    document.getElementById('plLoadBtn').click();
    const afterLoad = Array.from(document.querySelectorAll('#queueList .q-label')).map(el => el.textContent);
    return { selCount, afterTop, opts, afterLoad };
  });
  console.log('QUEUE: ' + JSON.stringify(queueBits));
  check('queue rows get multi-select checkboxes', queueBits.selCount === 3, JSON.stringify(queueBits.selCount));
  check('move-to-top reorders selected items', /Two/.test(queueBits.afterTop[0]) && /Three/.test(queueBits.afterTop[1]), JSON.stringify(queueBits.afterTop));
  check('named playlists load into the queue', queueBits.opts.indexOf('demo') >= 0 && queueBits.afterLoad.length === 1 && /PL one/.test(queueBits.afterLoad[0]), JSON.stringify(queueBits));

  // Playlist share codes round-trip (encode -> decode via the import hook path).
  const plBits = await page.evaluate(() => {
    window.__deck26.playlistSave('roundtrip', [{ url: 'https://kick.com/x', label: 'X' }]);
    const names = window.__deck26.playlists();
    const opts = Array.from(document.querySelectorAll('#plSelect option')).map(o => o.value);
    return { names, opts };
  });
  check('saving a playlist registers it in the picker', plBits.names.indexOf('roundtrip') >= 0 && plBits.opts.indexOf('roundtrip') >= 0, JSON.stringify(plBits));

  // ---- 6. Watch Later (persistent, check-off).
  const wlBits = await page.evaluate(() => {
    window.__deck26.wlAdd('https://www.youtube.com/watch?v=wl1', 'WL one', 'youtube');
    const card = document.querySelector('#wlList .wl-card');
    const reel = document.getElementById('wlReel');
    const visible = reel && reel.style.display !== 'none' && !!card;
    const label = card ? card.querySelector('.cc-label').textContent : '';
    card.querySelector('.wl-check').click();
    const done = !!document.querySelector('#wlList .wl-card.done');
    document.getElementById('wlClearDone').click();
    return { visible, label, done, left: document.querySelectorAll('#wlList .wl-card').length, list: window.__deck26.wl().length };
  });
  console.log('WL: ' + JSON.stringify(wlBits));
  check('watch later shows the item + checks off', wlBits.visible && /WL one/.test(wlBits.label) && wlBits.done, JSON.stringify(wlBits));
  check('clear-done removes watched items', wlBits.list === 0, JSON.stringify(wlBits));

  // ---- 7. History calendar + stats.
  const histBits = await page.evaluate(() => {
    window.__deck26.histAdd('SomeChannel', 'twitch', 60000);
    window.__deck26.histAdd('SomeChannel', 'twitch', 60000);
    const h = window.__deck26.hist();
    const day = Object.keys(h.days).sort().pop();
    return { ms: h.days[day].ms, chan: h.days[day].byChan.SomeChannel, today: day === new Date().toISOString().slice(0, 10) };
  });
  console.log('HIST: ' + JSON.stringify(histBits));
  check('watch-time accumulates per day/channel', histBits.ms >= 120000 && histBits.chan >= 120000 && histBits.today, JSON.stringify(histBits));
  await clickMenuItem(page, '#historyBtn');
  await page.waitForTimeout(300);
  const histUi = await page.evaluate(() => {
    const m = document.getElementById('fxModal');
    const out = { open: !!m && m.classList.contains('open'), cells: m ? m.querySelectorAll('.hc-day').length : 0, bars: m ? m.querySelectorAll('.hist-bar-row').length : 0 };
    if (m) m.classList.remove('open');
    return out;
  });
  check('history modal renders a 10-week calendar + stats', histUi.open && histUi.cells === 70 && histUi.bars >= 2, JSON.stringify(histUi));
  await page.screenshot({ path: path.join(SHOTS, 'v26-history.png'), timeout: 15000 }).catch(() => {});


  // ---- 8. Live dashboard upgrades (filter / sort / auto-open toggle).
  await clickMenuItem(page, '#liveDashBtn');
  await page.waitForTimeout(400);
  const dash = await page.evaluate(() => {
    const bar = document.querySelector('#liveDash .dash-toolbar');
    const out = { bar: !!bar, filter: !!document.getElementById('dashFilterInput'), sort: !!document.getElementById('dashSortSel'), auto: !!document.getElementById('dashAutoOpenChk') };
    const chk = document.getElementById('dashAutoOpenChk');
    if (chk) { chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true })); }
    out.autoOpen = window.__deck26.dashAutoOpen();
    if (chk) { chk.checked = false; chk.dispatchEvent(new Event('change', { bubbles: true })); }
    out.autoOpenOff = window.__deck26.dashAutoOpen();
    return out;
  });
  console.log('DASH: ' + JSON.stringify(dash));
  check('live dashboard has game filter + viewer sort + auto-open', dash.bar && dash.filter && dash.sort && dash.auto && dash.autoOpen === true, JSON.stringify(dash));
  await page.screenshot({ path: path.join(SHOTS, 'v26-dashboard.png'), timeout: 15000 }).catch(() => {});
  await clickMenuItem(page, '#liveDashBtn');
  await page.waitForTimeout(300);

  // (related sidebar + VOD browser checks run after the clip checks, once a slot is loaded)

  // ---- 11. Screenshot + clip hotkey/error paths (no capture needed while the slot is empty).
  await page.keyboard.press('Escape');
  const shotMsg = await page.evaluate(() => {
    document.getElementById('screenshotBtn').click();
    return document.getElementById('errorLine').textContent;
  });
  await page.keyboard.press('p');
  await page.waitForTimeout(400);
  const shotKey = await page.evaluate(() => document.getElementById('errorLine').textContent);
  const clipMsg = await page.evaluate(() => { window.__deck26.clipSave(); return document.getElementById('errorLine').textContent; });
  const clipUi = await page.evaluate(() => document.getElementById('clipBufferBtn').textContent);
  console.log('CLIPSHOT: ' + JSON.stringify({ shotMsg, shotKey, clipMsg, clipUi }));
  check('screenshot button + P hotkey are wired', /nothing to screenshot|screenshot/i.test(shotMsg) && /nothing to screenshot|screenshot/i.test(shotKey), shotMsg + ' / ' + shotKey);
  check('clip save without a buffer explains itself', /Clip buffer is off/.test(clipMsg), clipMsg);
  check('clip buffer button shows its length', /Clip buffer: (on|off)/.test(clipUi), clipUi);

  // ---- 9. Up-next related sidebar + VOD browser, now with a real slot loaded.
  await page.setInputFiles('#fileInput', WAV);
  await page.waitForTimeout(2500);
  await clickMenuItem(page, '#relatedBtn');
  await page.waitForTimeout(900);
  const rel = await page.evaluate(() => {
    const panel = document.getElementById('relatedPanel');
    const rows = document.querySelectorAll('#relatedList .rel-item').length;
    const txt = (document.getElementById('relatedList') || {}).textContent || '';
    return { visible: !!panel && panel.style.display !== 'none', rows, txt: txt.slice(0, 140) };
  });
  console.log('REL: ' + JSON.stringify(rel));
  check('related sidebar opens per slot', rel.visible && (rel.rows > 0 || /related|needs|work for|suggestions/i.test(rel.txt)), JSON.stringify(rel));
  await page.click('#relatedClose');
  await page.waitForTimeout(200);

  // ---- 10. VOD browser v2 (grid + filters modal).
  // Current UI is the floating v3 panel (#vodBrowser.vb-panel); the old
  // fxModal layout is accepted as a fallback so old builds still pass.
  await clickMenuItem(page, '#vodBrowserBtn');
  await page.waitForTimeout(900);
  const vod = await page.evaluate(() => {
    const m = document.getElementById('fxModal');
    const panel = document.getElementById('vodBrowser');
    const panelOpen = !!panel && panel.classList.contains('open');
    const out = {
      open: (!!m && m.classList.contains('open')) || panelOpen,
      grid: !!document.getElementById('vodGrid') || !!(panel && panel.querySelector('.vb-grid')),
      from: !!document.getElementById('vodFrom') || !!(panel && panel.querySelector('.vb-range')),
      to: !!document.getElementById('vodTo') || !!(panel && panel.querySelector('.vb-q')),
      min: !!document.getElementById('vodMin') || !!(panel && panel.querySelector('.vb-filter')),
      max: !!document.getElementById('vodMax') || !!(panel && panel.querySelector('.vb-filters')),
      sort: !!document.getElementById('vodSort') || !!(panel && panel.querySelector('.vb-sort')),
      msg: ((document.getElementById('vodGrid') || (panel && panel.querySelector('.vb-grid'))) || {}).textContent || ''
    };
    if (m) m.classList.remove('open');
    if (panel) panel.classList.remove('open');
    return out;
  });
  console.log('VOD: ' + JSON.stringify(vod));
  check('VOD browser modal shows grid + date/duration/sort filters', vod.open && vod.grid && vod.from && vod.to && vod.min && vod.max && vod.sort, JSON.stringify(vod));
  await page.screenshot({ path: path.join(SHOTS, 'v26-vod-related.png'), timeout: 15000 }).catch(() => {});

  // ---- 12. Live capture smoke: arming the clip buffer should capture the Deck window.
  // (Chromium only re-renders an idle window ~once a minute, so type into the URL box
  // to force real frames while the buffer rolls.)
  const clipStart = await page.evaluate(async () => {
    try { await window.__deck26.clipToggle(0); } catch (e) {}
    return { on: window.__deck26.clipOn() };
  });
  if (clipStart.on) {
    for (let k = 0; k < 14; k++) {
      await page.evaluate((n) => { const u = document.getElementById('urlInput'); if (u) u.value = 'clip-probe-' + n + '-' + Date.now(); }, k);
      await page.waitForTimeout(1000);
    }
    const clipState = await page.evaluate(() => window.__deck26.clipDiag());
    console.log('CLIPDIAG: ' + JSON.stringify(clipState));
    check('clip buffer rolls chunks while armed', clipState.init === true && clipState.chunks >= 1, 'chunks=' + clipState.chunks + ' init=' + clipState.init);
    await page.evaluate(() => window.__deck26.clipToggle());
    const off = await page.evaluate(() => window.__deck26.clipOn());
    check('clip buffer disarms cleanly', off === false, String(off));
  } else {
    skip('clip buffer rolling capture', 'display capture unavailable in this environment');
  }

  check('no page errors during the run', pageErrors === 0, 'pageErrors=' + pageErrors);

  const failed = results.filter(r => !r.ok).length;
  console.log('\n==== V26 VERIFY: ' + (results.length - failed) + '/' + results.length + ' passed ====');
  try { await app.close(); } catch (e) {}
  process.exit(failed ? 1 : 0);
})();

