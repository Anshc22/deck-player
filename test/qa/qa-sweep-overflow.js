// Opens menus / panels at a small window size and reports clipped content:
// boxes whose content is cut off (overflow hidden, no scroll) and popups
// that run past the window edge.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-overflow'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
const SH = path.join(PROJECT, 'test/output/sweep/overflow'); fs.mkdirSync(SH, { recursive: true });
const W = +process.env.W || 1280, H = +process.env.H || 720;
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(2500);
  const ev = (f, a) => page.evaluate(f, a);
  await ev(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA'], ['https://www.twitch.tv/caedrel', 'Twitch · Caedrel']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    for (let k = 0; k < 12; k++) d.queueAdd('https://www.youtube.com/watch?v=dQw4w9WgX' + String.fromCharCode(65 + k) + 'Q', 'Queued video ' + k);
  });
  await ev(() => window.__deck25.qaLoad('https://www.youtube.com/watch?v=jfKfPfyJRdk', 0)); await page.waitForTimeout(6000);
  const SCAN = () => {
    const out = [];
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
    const desc = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 3).join('.') : '')) + (e.parentElement && !e.id ? ' < ' + (e.parentElement.id ? '#' + e.parentElement.id : (e.parentElement.className || e.parentElement.tagName).toString().split(' ')[0]) : '');
    document.querySelectorAll('body *').forEach((e) => {
      if (e.closest('iframe, webview, svg, video, .screen, #deckFloatTip')) return;
      if (!vis(e)) return;
      const cs = getComputedStyle(e);
      const oy = cs.overflowY;
      if ((oy === 'hidden' || oy === 'clip') && e.clientHeight > 50 && e.scrollHeight > e.clientHeight + 8 && !/ellipsis/.test(cs.textOverflow)) out.push('CLIPPED  ' + desc(e) + '  ' + e.clientHeight + '/' + e.scrollHeight);
      if ((cs.position === 'fixed' || cs.position === 'absolute') && e.offsetHeight > 60) {
        const r = e.getBoundingClientRect();
        if (r.bottom > innerHeight + 2 || r.top < -2 || r.right > innerWidth + 2 || r.left < -2) {
          if (oy === 'auto' || oy === 'scroll') return;
          out.push('OFFSCREEN ' + desc(e) + '  [' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ']');
        }
      }
    });
    return [...new Set(out)].slice(0, 25);
  };
  const step = async (name, open, close) => {
    try { await open(); } catch (e) { console.log('== ' + name + ': open failed ' + e.message.split('\n')[0]); return; }
    await page.waitForTimeout(900);
    const r = await ev(SCAN);
    console.log('== ' + name + (r.length ? '' : ': ok')); r.forEach(x => console.log('   ' + x));
    await page.screenshot({ path: path.join(SH, name + '.png') });
    try { if (close) await close(); else { await page.keyboard.press('Escape'); await page.mouse.click(5, 5); } } catch (e) {}
    await page.waitForTimeout(400);
  };
  await step('main', async () => {});
  await step('more-menu', () => ev(() => document.getElementById('moreToggle').click()));
  await step('slot-ctx', async () => { const r = await ev(() => { const f = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: f.left + 3, y: f.top + 40 }; }); await page.mouse.click(r.x, r.y, { button: 'right' }); });
  await step('slot-ctx-low', async () => { const r = await ev(() => { const f = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: f.left + 3, y: f.bottom - 6 }; }); await page.mouse.click(r.x, r.y, { button: 'right' }); });
  await step('slot-settings', () => ev(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .slot-settings-btn'); b && b.click(); }));
  await step('settings', () => ev(() => document.getElementById('settingsBtn').click()));
  await step('palette', async () => { await page.keyboard.press('Control+k'); await page.waitForTimeout(300); await page.keyboard.type('a'); });
  await step('mixer', () => ev(() => document.getElementById('mixerToggle').click()), () => ev(() => document.getElementById('mixerToggle').click()));
  await step('layout-menu', () => ev(() => document.getElementById('layoutToggle').click()));
  await step('fav-ctx', async () => { const b = await page.locator('#favChips .chip').first().boundingBox(); if (b) await page.mouse.click(b.x + 10, b.y + 8, { button: 'right' }); });
  await step('queue-ctx', async () => { const b = await page.locator('#queueList .queue-item').last().boundingBox(); if (b) await page.mouse.click(b.x + 30, b.y + 10, { button: 'right' }); });
  await step('queue-tools', () => ev(() => document.getElementById('queueToolsBtn').click()));
  await step('chat-filters', () => ev(() => { const b = [...document.querySelectorAll('button')].find(x => /Filters/.test(x.textContent) && x.offsetParent); b && b.click(); }));
  await step('live-dash', () => ev(() => { const b = document.getElementById('liveDashToggle') || [...document.querySelectorAll('button')].find(x => /Who is live/i.test(x.textContent) && x.offsetParent); b && b.click(); }));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
