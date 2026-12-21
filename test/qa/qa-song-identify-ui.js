'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/song-identify');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

function makeTempSongMp4(dir) {
  const mp4 = path.join(dir, 'sample-song.mp4');
  const url = execFileSync('yt-dlp', ['-f', 'bestaudio', '-g', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/)[0];
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x111827:s=320x180:r=5:d=18', '-ss', '25', '-t', '18', '-i', url, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-b:a', '128k', '-shortest', mp4], { stdio: 'ignore' });
  return mp4;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-songid-qa-'));
  copyRealProfile(profile);
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-songid-clip-'));
  const mp4 = makeTempSongMp4(clipDir);

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  try {
    // 1. Verify #songIdBtn exists in #moreMenu under Playback
    await win.locator('#moreBtn').click();
    await win.waitForTimeout(250);
    const menuCheck = await win.evaluate(() => {
      const btn = document.getElementById('songIdBtn');
      const sec = btn?.closest('.menu-section');
      const grp = sec?.querySelector('.menu-group-label')?.textContent?.trim() || '';
      return { exists: !!btn, text: btn?.textContent?.trim(), hasSvg: !!btn?.querySelector('svg'), group: grp };
    });
    console.log('MENU_CHECK:', JSON.stringify(menuCheck));
    assert.equal(menuCheck.exists, true, '#songIdBtn must exist in #moreMenu');
    assert.equal(menuCheck.hasSvg, true, '#songIdBtn must have an icon');
    assert.match(menuCheck.group, /Playback/i, '#songIdBtn must be under Playback');
    await win.screenshot({ path: path.join(OUT, '01-more-menu-action.png') });
    await win.locator('#moreBtn').click();

    // 2. Load real local audio+video clip into Slot 1 (native <video> with captureStream)
    const fileUrl = 'file:///' + mp4.replace(/\\/g, '/');
    await win.locator('#urlInput').fill(fileUrl);
    await win.locator('button.load').click();
    await win.waitForSelector('.screen-frame video', { state: 'attached', timeout: 15000 });
    await win.evaluate(() => {
      const v = document.querySelector('.screen-frame video');
      if (v) { v.playbackRate = 1; v.currentTime = 0; v.play().catch(() => {}); }
    });
    await win.waitForTimeout(800);

    // 3. Open Identify song from #moreMenu -> listens 7s -> matches live Shazam
    await win.locator('#moreBtn').click();
    await win.waitForTimeout(150);
    await win.locator('#songIdBtn').click();
    await win.waitForSelector('#songIdModal', { timeout: 5000 });
    await win.waitForSelector('#songIdModal .sid-card, #songIdModal .sid-msg', { timeout: 22000 });
    await win.waitForTimeout(400);
    const stageDbg = await win.evaluate(() => {
      const v = document.querySelector('.screen-frame video');
      return {
        stageHtml: document.querySelector('#songIdStage')?.textContent?.trim(),
        video: v ? { paused: v.paused, muted: v.muted, t: v.currentTime, rs: v.readyState, src: String(v.currentSrc || '').slice(0, 80) } : null
      };
    });
    console.log('STAGE_DBG:', JSON.stringify(stageDbg));

    const result = await win.evaluate(() => {
      const m = document.getElementById('songIdModal');
      return {
        slotOptions: [...m.querySelectorAll('#songIdSlotSelect option')].map(o => o.textContent.trim()),
        title: m.querySelector('.sid-title')?.textContent?.trim() || '',
        artist: m.querySelector('.sid-artist')?.textContent?.trim() || '',
        meta: m.querySelector('.sid-meta')?.textContent?.trim() || '',
        hasCover: !!m.querySelector('.sid-cover'),
        actions: [...m.querySelectorAll('#songIdActions button')].map(b => b.textContent.trim())
      };
    });
    console.log('SONG_ID_RESULT:', JSON.stringify(result));
    assert.ok(result.slotOptions.length >= 1, 'slot selector must list active slot');
    assert.match(result.title, /Never Gonna Give You Up/i, 'must match real song title');
    assert.match(result.artist, /Rick Astley/i, 'must match real artist');
    assert.equal(result.hasCover, true, 'must display album cover art');
    assert.ok(result.actions.includes('Copy'), 'must have Copy action');
    assert.ok(result.actions.includes('YouTube'), 'must have YouTube action');
    assert.ok(result.actions.includes('Spotify'), 'must have Spotify action');
    assert.ok(result.actions.includes('Shazam'), 'must have Shazam action');
    assert.equal(pageErrors.length, 0, 'expected 0 page errors, got: ' + pageErrors.join('; '));

    await win.screenshot({ path: path.join(OUT, '02-song-identified-modal.png') });
    console.log('PASS: qa-song-identify-ui');
  } finally {
    await app.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(clipDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
