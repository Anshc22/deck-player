'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/sub-delay-slot-popup');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set([
    'playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache',
    'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
    'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups',
    'deck-sync-state.json', 'deck-lan-peer.json'
  ]);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-subdelay-'));
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-subdelay-media-'));
  copyRealProfile(profile);

  // Use a real local video if present in Downloads/playable, else a tiny valid MP4 + real .srt sidecar
  const realMedia = [
    process.env.DECK_TV_FIXTURE,
    path.join(process.env.APPDATA || '', 'Deck', 'playable', '350f5c72e3467e16645c.mkv')
  ].find(p => p && fs.existsSync(p));
  const vidPath = path.join(mediaDir, 'Bosch.S03E02.1080p.mp4');
  const srtPath = path.join(mediaDir, 'Bosch.S03E02.1080p.srt');
  if (realMedia) {
    fs.copyFileSync(realMedia, vidPath);
  } else {
    // Minimal ftyp+moov stub so native video element mounts with local file path
    fs.writeFileSync(vidPath, Buffer.from('000000186674797069736f6d0000020069736f6d69736f326d703431', 'hex'));
  }
  fs.writeFileSync(srtPath, '1\n00:00:02,000 --> 00:00:05,000\nFirst subtitle cue line.\n\n2\n00:00:06,000 --> 00:00:10,000\nSecond subtitle cue line.\n', 'utf8');

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  const pageErrors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.setViewportSize({ width: 1500, height: 950 });
    await win.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await win.evaluate(() => window.DeckStartup?.all?.());
    await win.waitForTimeout(800);

    // Load local video with sidecar .srt into Slot 1
    const fileUrl = 'file:///' + vidPath.replace(/\\/g, '/');
    await win.evaluate((u) => { window.__deck25.loadUrlSlot(u, 0); }, fileUrl);
    await win.waitForSelector('.screen-frame[data-slot="0"] video.nv-main', { timeout: 15000 });
    await win.waitForTimeout(800);

    // Attach sidecar SRT explicitly if auto-attach hasn't finished yet, and verify cues exist
    await win.evaluate(async (sp) => {
      const v = document.querySelector('.screen-frame[data-slot="0"] video.nv-main');
      if (v) v.pause();
      if (v && (!v.textTracks || !v.textTracks.length || !v.textTracks[0].cues?.length)) {
        const t = document.createElement('track');
        t.kind = 'subtitles';
        t.label = 'English (SRT)';
        t.srclang = 'en';
        const vtt = 'WEBVTT\n\n00:00:02.000 --> 00:00:05.000\nFirst subtitle cue line.\n\n00:00:06.000 --> 00:00:10.000\nSecond subtitle cue line.\n';
        t.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
        t.default = true;
        v.appendChild(t);
        if (t.track) t.track.mode = 'showing';
      }
    }, srtPath);
    await win.waitForTimeout(350);

    // 1. Open Subtitles modal -> verify visible Subtitle delay row + buttons + live cue shift
    await win.evaluate(() => window.__deck25.subOpen());
    await win.waitForSelector('#subModal', { timeout: 5000 });
    await win.waitForTimeout(250);

    const subInitial = await win.evaluate(() => {
      const row = document.getElementById('subDelayRow');
      const appearance = document.getElementById('deckSubtitleAppearance');
      const dv = document.getElementById('subDelayV');
      const val = (dv && ('value' in dv ? dv.value : dv.textContent) || '').trim();
      const keys = document.getElementById('subDelayKeys')?.textContent?.trim();
      const resetDisabled = !!document.getElementById('subDelayReset')?.disabled;
      const inCollapsed = !!(row && appearance && appearance.contains(row));
      const visible = !!(row && row.getBoundingClientRect().height > 20);
      return { visible, inCollapsed, val, keys, resetDisabled };
    });
    console.log('SUB_DELAY_INITIAL:', JSON.stringify(subInitial));
    assert.equal(subInitial.visible, true, '#subDelayRow must be immediately visible in Subtitles modal');
    assert.equal(subInitial.inCollapsed, false, '#subDelayRow must NOT be buried inside Subtitle appearance');
    assert.equal(subInitial.val, '0.0 s');
    assert.equal(subInitial.resetDisabled, true, 'Reset button disabled at 0.0 s');
    assert.match(subInitial.keys, /G.*H.*Shift\+G/i, 'Shortcut hint must display G / H / Shift+G');

    // Click +0.5s then -0.1s -> +0.4 s
    await win.locator('#subDelayRow button[data-sd="0.5"]').click();
    await win.locator('#subDelayRow button[data-sd="-0.1"]').click();
    await win.waitForTimeout(150);
    const subAfterClicks = await win.evaluate(() => {
      const v = document.querySelector('.screen-frame[data-slot="0"] video.nv-main');
      const cueStart = v?.textTracks?.[0]?.cues?.[0]?.startTime;
      const dv = document.getElementById('subDelayV');
      return {
        val: (dv && ('value' in dv ? dv.value : dv.textContent) || '').trim(),
        resetDisabled: !!document.getElementById('subDelayReset')?.disabled,
        cueStart: cueStart != null ? Number(cueStart.toFixed(2)) : null
      };
    });
    console.log('SUB_DELAY_AFTER_CLICKS:', JSON.stringify(subAfterClicks));
    assert.equal(subAfterClicks.val, '+0.4 s');
    assert.equal(subAfterClicks.resetDisabled, false);
    if (subAfterClicks.cueStart != null) assert.equal(subAfterClicks.cueStart, 2.4, 'First cue must shift from 2.0s to 2.4s');

    // Type custom delay in seconds (2.35) + Enter
    await win.locator('#subDelayV').fill('2.35');
    await win.locator('#subDelayV').press('Enter');
    await win.waitForTimeout(120);
    assert.equal(await win.locator('#subDelayV').inputValue(), '+2.35 s');
    await win.screenshot({ path: path.join(OUT, '01-subtitles-delay-row.png') });

    // Type custom delay in milliseconds (-350ms) + Enter
    await win.locator('#subDelayV').fill('-350ms');
    await win.locator('#subDelayV').press('Enter');
    await win.waitForTimeout(120);
    assert.equal(await win.locator('#subDelayV').inputValue(), '-0.35 s');

    // Click Reset -> 0.0 s
    await win.locator('#subDelayReset').click();
    await win.waitForTimeout(100);
    assert.equal(await win.locator('#subDelayV').inputValue(), '0.0 s');
    await win.locator('#subClose').click();
    await win.waitForTimeout(200);

    // 2. Test keyboard shortcuts directly on local player: H (+0.05s), H (+0.10s), G (+0.05s), Shift+G (reset 0s)
    await win.locator('.screen-frame[data-slot="0"]').click({ position: { x: 120, y: 120 } });
    await win.waitForTimeout(150);
    await win.keyboard.press('h');
    await win.keyboard.press('h');
    await win.waitForTimeout(150);
    const afterH = await win.evaluate(() => window.__deck25.plInfo(0)?.delay);
    assert.equal(afterH, 0.1, 'Pressing H twice must shift delay to +0.10s, got: ' + afterH);

    await win.keyboard.press('g');
    await win.waitForTimeout(150);
    const afterG = await win.evaluate(() => window.__deck25.plInfo(0)?.delay);
    assert.equal(afterG, 0.05, 'Pressing G once must shift delay back to +0.05s, got: ' + afterG);

    await win.keyboard.press('Shift+G');
    await win.waitForTimeout(150);
    const afterResetKey = await win.evaluate(() => window.__deck25.plInfo(0)?.delay);
    assert.equal(afterResetKey, 0, 'Pressing Shift+G must reset subtitle delay to 0s, got: ' + afterResetKey);
    console.log('SUB_DELAY_SHORTCUTS_OK:', { afterH, afterG, afterResetKey });

    // 3. Verify all 3 subtitle delay shortcuts appear in Settings ▸ Keyboard shortcuts
    await win.keyboard.press('Control+/');
    await win.waitForSelector('#settingsModal.open', { timeout: 5000 });
    await win.waitForTimeout(250);
    const scRows = await win.evaluate(() =>
      ['local-sub-delay-down', 'local-sub-delay-up', 'local-sub-delay-reset'].map(id => {
        const r = document.querySelector('.shortcut-row[data-id="' + id + '"]');
        return r ? { id, keys: r.querySelector('.sc-keys')?.textContent?.trim() } : null;
      })
    );
    console.log('SUB_DELAY_SETTINGS_SC:', JSON.stringify(scRows));
    assert.equal(scRows.every(Boolean), true, 'All 3 subtitle delay shortcuts must be listed in Settings');
    await win.locator('#settingsCancel').click();
    await win.waitForTimeout(200);

    // 4. Open Slot Settings popup -> verify ZERO loose rows hanging below collapsed MORE accordion!
    await win.evaluate(() => window.__deck25.slotPopup(0));
    await win.waitForSelector('.slot-popup .sps-toggle', { timeout: 5000 });
    await win.waitForTimeout(250);

    const slotCollapsed = await win.evaluate(() => {
      const pop = document.querySelector('.slot-popup:not(.layout-popup):not(.pic-popup)');
      const kids = Array.from(pop.children);
      const moreIdx = kids.findIndex(el => el.matches('.sps-toggle[data-sec="other"]'));
      const visibleAfterMore = kids.slice(moreIdx + 1).filter(el => !el.classList.contains('sps-folded') && getComputedStyle(el).display !== 'none').map(el => el.className + ':' + el.textContent.trim().slice(0, 40));
      const dupAudioSelects = pop.querySelectorAll('select#slotAudioOut, select.slot-audio-sink-select').length;
      const sections = kids.filter(el => el.classList.contains('sps-toggle')).map(el => ({ key: el.dataset.sec, title: el.textContent.trim(), open: el.getAttribute('aria-expanded') }));
      return { moreIdx, visibleAfterMore, dupAudioSelects, sections };
    });
    console.log('SLOT_POPUP_DEFAULT:', JSON.stringify(slotCollapsed));
    assert.equal(slotCollapsed.visibleAfterMore.length, 0, 'Zero loose rows may appear below collapsed MORE accordion: ' + JSON.stringify(slotCollapsed.visibleAfterMore));
    assert.equal(slotCollapsed.dupAudioSelects, 1, 'Must have only 1 Audio out dropdown (no duplicate at bottom)');
    await win.screenshot({ path: path.join(OUT, '02-slot-popup-clean-bottom.png') });

    // Expand AUDIO -> verify Audio tools + single Audio out live cleanly inside AUDIO
    await win.locator('.slot-popup .sps-toggle[data-sec="audio"]').click();
    await win.waitForTimeout(180);
    const audioSec = await win.evaluate(() => {
      const pop = document.querySelector('.slot-popup:not(.layout-popup):not(.pic-popup)');
      const visibleRows = Array.from(pop.querySelectorAll(':scope > .slot-popup-row:not(.sps-folded)')).map(r => r.textContent.trim().replace(/\s+/g, ' ').slice(0, 60));
      return { hasAudioTools: !!pop.querySelector('.at-open:not(.sps-folded)'), visibleRows };
    });
    console.log('SLOT_POPUP_AUDIO:', JSON.stringify(audioSec));
    assert.ok(audioSec.visibleRows.some(t => /Audio tools/i.test(t)), 'Audio tools must live inside AUDIO section');
    assert.ok(audioSec.visibleRows.some(t => /Audio out/i.test(t)), 'Audio out must live inside AUDIO section');
    await win.screenshot({ path: path.join(OUT, '03-slot-popup-audio-section.png') });

    // Expand MORE -> verify Diagnostics (Capabilities? / Reconnect?) + Engine (Native playback engine…) live cleanly inside MORE
    await win.locator('.slot-popup .sps-toggle[data-sec="other"]').click();
    await win.waitForTimeout(180);
    const moreSec = await win.evaluate(() => {
      const pop = document.querySelector('.slot-popup:not(.layout-popup):not(.pic-popup)');
      const visibleRows = Array.from(pop.querySelectorAll(':scope > .slot-popup-row:not(.sps-folded)')).map(r => r.textContent.trim().replace(/\s+/g, ' ').slice(0, 60));
      return { visibleRows };
    });
    console.log('SLOT_POPUP_MORE:', JSON.stringify(moreSec));
    assert.ok(moreSec.visibleRows.some(t => /Diagnostics.*Capabilities\?.*Reconnect\?/i.test(t)), 'Capabilities? & Reconnect? must live inside MORE section');
    assert.ok(moreSec.visibleRows.some(t => /Engine.*Native playback engine/i.test(t)), 'Native playback engine… must live inside MORE section');
    await win.screenshot({ path: path.join(OUT, '04-slot-popup-more-section.png') });

    assert.equal(pageErrors.length, 0, 'Expected 0 pageErrors, got: ' + JSON.stringify(pageErrors));
    console.log('SUB_DELAY_AND_SLOT_POPUP_ALL_PASS');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(mediaDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
