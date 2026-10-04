// Probe: seeded app, then evaluate PROBE (a JS expression body returning JSON-able data).
// Usage: PROBE="return ..." node test/qa/qa-sweep-probe.js   (SHOT=name.png for a screenshot)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-probe'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: +process.env.W || 1500, height: +process.env.H || 920 }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e.message).split('\n').slice(0, 2).join(' <- ')));
  await page.evaluate(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA'], ['https://www.twitch.tv/caedrel', 'Twitch · Caedrel']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Rick Astley - Never Gonna Give You Up'], ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo'], ['https://www.youtube.com/watch?v=9bZkp7q19f0', 'PSY - GANGNAM STYLE']].forEach(([u, l]) => { try { d.queueAdd(u, l); } catch (e) {} });
    try { d.wlAdd('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K'); } catch (e) {}
  });
  if (process.env.LOAD) { for (const [i, u] of process.env.LOAD.split(',').entries()) { await page.evaluate(([u, i]) => window.__deck25.qaLoad(u, i), [u, i]); await page.waitForTimeout(1200); } await page.waitForTimeout(8000); }
  if (process.env.PRE) { await page.evaluate(new Function(process.env.PRE)); await page.waitForTimeout(+process.env.WAIT || 1500); }
  const out = await page.evaluate(new Function(process.env.PROBE || 'return null'));
  console.log(JSON.stringify(out, null, 1));
  if (process.env.SHOT) await page.screenshot({ path: path.join(PROJECT, 'test/output/sweep', process.env.SHOT) });
  if (errs.length) console.log('ERRS', errs.slice(0, 5));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
