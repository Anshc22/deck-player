const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-aishot-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const VID = 'jNQXAC9IVRw';
const CHAPS = [{ t: 0, title: 'Intro' }, { t: 5, title: 'Elephants' }, { t: 12, title: 'Outro' }];
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  await page.waitForSelector('#pinToggle', { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.evaluate(([vid, chaps]) => {
    try {
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.setItem('deck_ai_model', 'test-model');
      localStorage.setItem('deck_transcript_v1', JSON.stringify({ [vid]: { segments: [{ t: 0, d: 0, text: 'hello' }], lang: 'en', ts: Date.now() } }));
      localStorage.setItem('deck_ai_cache_v1', JSON.stringify({ ['aichap:test-model:' + vid]: { v: chaps, ts: Date.now() } }));
      localStorage.setItem('deck_ai_autochap', '1');
      window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + vid, 0);
    } catch (e) {}
  }, [VID, CHAPS]);
  await page.waitForTimeout(9000);
  // Force the AI-strip state for the shot: clear YT strip, run auto.
  await page.evaluate(() => { try { window.__deck25.aiStripClear(0); window.__deck25.autoChapRun(0); } catch (e) {} });
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
  console.log('STRIP', JSON.stringify(st));
  try {
    const fr = await page.$('.screen-frame[data-slot="0"]');
    await fr.screenshot({ path: path.join(PROJECT, 'test', 'output', 'aichap-02-aistrip.png') });
  } catch (e) { console.log('shot: ' + String(e).slice(0, 100)); }
  await app.close();
})();
