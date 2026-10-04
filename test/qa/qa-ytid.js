// Checks: pasting a YouTube link plays that video id; owner-blocked embeds (onError 150)
// fall back to the YouTube watch page and actually play.
// Usage: node test/qa/qa-ytid.js   (DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ytid'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const IDS = process.argv.length > 2 ? process.argv.slice(2) : ['QZzdxnQe3Yw', '-YtT65MqBX8', 'bhKKR5He_Fo'];
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  for (const id of IDS) {
    const url = 'https://www.youtube.com/watch?v=' + id;
    await page.fill('#urlInput', url); await page.click('button.load');
    await page.waitForTimeout(9000);
    if (await page.$("#screen0 webview")) await page.waitForTimeout(15000);
    fs.mkdirSync(path.join(PROJECT, 'test', 'output'), { recursive: true });
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ytid-' + id + '.png') }).catch(() => {});
    const st = await page.evaluate(async () => {
      const f = document.querySelector('#screen0 iframe'), w = document.querySelector('#screen0 webview');
      let t = null;
      if (w) { try { t = await w.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); return v ? v.currentTime : null; })()'); } catch (e) {} }
      return { src: (f && f.src) || (w && w.src) || '', mode: w ? 'page' : (f ? 'embed' : 'none'), t, msg: document.getElementById('errorLine').textContent };
    });
    check('Plays ' + id + ' (' + st.mode + ')', st.src.includes(id) && (st.mode === 'embed' || st.t > 1), JSON.stringify(st));
  }
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
})().catch((e) => { console.error(e); process.exit(1); });
