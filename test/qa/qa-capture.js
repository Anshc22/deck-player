// Capture isolation check: a magenta box is placed OVER the player; the saved
// screenshot and recording must contain the video only (0% magenta).
// Usage: node test/qa/qa-capture.js   (DECK_EXE=… to test the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-capture'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(PROFILE, 'media'); fs.mkdirSync(MEDIA, { recursive: true });
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate((m) => window.deck.setSettings({ mediaSaveDir: m }), MEDIA);
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'); await page.click('button.load'); await page.waitForTimeout(8000);
  // Deck UI on top of the video: a magenta box + the More menu opened over the slot.
  await page.evaluate(() => {
    const r = document.getElementById('screen0').getBoundingClientRect();
    const d = document.createElement('div'); d.id = 'qaOverlay';
    d.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;background:#ff00ff;left:' + (r.left + r.width * 0.25) + 'px;top:' + (r.top + r.height * 0.25) + 'px;width:' + (r.width * 0.5) + 'px;height:' + (r.height * 0.5) + 'px';
    document.body.appendChild(d);
  });
  const magenta = (b64, mime) => page.evaluate(async ({ b64, mime }) => {
    const blob = await (await fetch('data:' + mime + ';base64,' + b64)).blob();
    const url = URL.createObjectURL(blob);
    let src;
    if (mime.startsWith('image')) { src = new Image(); src.src = url; await src.decode(); }
    else { src = document.createElement('video'); src.muted = true; src.src = url; await src.play().catch(() => {}); await new Promise(r => setTimeout(r, 1500)); src.pause(); }
    const w = src.naturalWidth || src.videoWidth, h = src.naturalHeight || src.videoHeight;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, w, h).data; let m = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200) m++;
    return { w, h, magentaPct: +(m / (w * h) * 100).toFixed(2) };
  }, { b64, mime });
  const newest = (ext) => fs.readdirSync(MEDIA).filter(f => f.endsWith(ext)).map(f => path.join(MEDIA, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const el = await page.evaluate(() => { const r = document.querySelector('#screen0 iframe').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height) + ' css px, dpr ' + devicePixelRatio; });
  console.log('player element', el);
  // Screenshot with the More menu open over the slot
  await page.evaluate(() => { document.getElementById('moreMenu').classList.add('open'); document.getElementById('screenshotBtn').click(); });
  await page.waitForFunction(() => /Screenshot saved|failed/i.test(document.getElementById('errorLine').textContent), null, { timeout: 20000 }).catch(() => {});
  console.log('screenshot msg:', await page.evaluate(() => document.getElementById('errorLine').textContent.slice(0, 90)));
  const png = newest('.png');
  console.log('screenshot', png ? JSON.stringify(await magenta(fs.readFileSync(png).toString('base64'), 'image/png')) : 'NONE');
  // 3s recording
  await page.evaluate(() => { document.getElementById('moreMenu').classList.remove('open'); document.getElementById('recordSlotBtn').click(); });
  await page.waitForTimeout(3500);
  await page.evaluate(() => document.getElementById('recordSlotBtn').click());
  await page.waitForFunction(() => /Recording saved|failed|error/i.test(document.getElementById('errorLine').textContent), null, { timeout: 30000 }).catch(() => {});
  console.log('record msg:', await page.evaluate(() => document.getElementById('errorLine').textContent.slice(0, 90)));
  const mp4 = newest('.mp4') || newest('.webm');
  console.log('recording', mp4 ? JSON.stringify(await magenta(fs.readFileSync(mp4).toString('base64'), mp4.endsWith('.mp4') ? 'video/mp4' : 'video/webm')) : 'NONE');
  await app.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
