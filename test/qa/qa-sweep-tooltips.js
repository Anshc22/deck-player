// Lists visible controls with no tooltip (title / aria-label / data-tip) —
// icon-only and truncated ones first — across the main views and panels.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-tips'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1400, height: 900 }); await page.waitForTimeout(2500);
  const ev = (f, a) => page.evaluate(f, a);
  await ev(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    for (let k = 0; k < 3; k++) d.queueAdd('https://www.youtube.com/watch?v=dQw4w9WgX' + String.fromCharCode(65 + k) + 'Q', 'Queued video ' + k);
    try { d.wlAdd('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Big Buck Bunny'); } catch (e) {}
  });
  await ev(() => window.__deck25.qaLoad('https://www.youtube.com/watch?v=jfKfPfyJRdk', 0)); await page.waitForTimeout(7000);
  const SCAN = (where) => {
    const out = [];
    const sel = 'button, a[href], [role="button"], select, input[type="checkbox"], input[type="range"], input[type="text"], input[type="search"], input:not([type]), .chip, summary';
    document.querySelectorAll(sel).forEach((e) => {
      if (e.closest('iframe, webview, #deckFloatTip, .deck-toast, .palette-list')) return;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
      const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < 0.1) return;
      const has = (x) => x && (x.getAttribute('title') || x.getAttribute('aria-label') || x.getAttribute('data-tip') || x.getAttribute('data-orig-title') || x.getAttribute('data-fulltitle') || x.getAttribute('data-tip-url'));
      if (has(e) || (e.closest('label') && has(e.closest('label')))) return;
      if ((e.tagName === 'INPUT' && (e.placeholder || (e.labels && e.labels[0] && e.labels[0].textContent.trim())))) return;
      const txt = (e.innerText || e.value || '').replace(/\s+/g, ' ').trim();
      const iconOnly = !txt || txt.length <= 2;
      const trunc = e.scrollWidth > e.clientWidth + 1;
      const id = e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 2).join('.');
      const par = e.parentElement ? (e.parentElement.id ? '#' + e.parentElement.id : '.' + [...e.parentElement.classList].slice(0, 1).join('')) : '';
      out.push((iconOnly ? 'ICON ' : trunc ? 'TRUNC' : 'text ') + ' ' + where + ' | ' + id + ' < ' + par + ' | "' + txt.slice(0, 40) + '"');
    });
    return out;
  };
  const all = new Set();
  const step = async (name, open) => { try { if (open) await open(); await page.waitForTimeout(800); (await ev(SCAN, name)).forEach(x => all.add(x)); } catch (e) { console.log('step ' + name + ' failed'); } try { await page.keyboard.press('Escape'); await page.mouse.click(3, 3); } catch (e) {} await page.waitForTimeout(300); };
  await step('main');
  await step('slot-hover', async () => { const b = await ev(() => { const r = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 20 }; }); await page.mouse.move(b.x, b.y); });
  await step('more', () => ev(() => document.getElementById('moreBtn').click()));
  await step('slot-popup', () => ev(() => document.querySelector('.screen-frame[data-slot="0"] .slot-settings-btn').click()));
  await step('mixer', () => ev(() => document.getElementById('mixerToggle').click()));
  await ev(() => document.getElementById('mixerToggle').click());
  await step('settings', () => ev(() => document.getElementById('settingsBtn').click()));
  await step('layout', () => ev(() => document.getElementById('layoutToggle').click()));
  await step('queue-tools', () => ev(() => document.getElementById('queueToolsBtn').click()));
  await step('library-scrolled', () => ev(() => { const l = document.querySelector('.library'); if (l) l.scrollIntoView(); }));
  const arr = [...all].sort();
  console.log(arr.filter(x => !x.startsWith('text')).join('\n'));
  console.log('--- text-labelled controls without tooltip: ' + arr.filter(x => x.startsWith('text')).length);
  if (process.env.ALL) console.log(arr.filter(x => x.startsWith('text')).join('\n'));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
