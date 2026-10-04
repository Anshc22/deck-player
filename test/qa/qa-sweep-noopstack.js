// Records stacks of no-op DOM writes (same value re-assigned) for SECS seconds.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-noop'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 920 }); await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Rick Astley'], ['https://www.twitch.tv/caedrel', 'Caedrel'], ['https://kick.com/xqc', 'xqc']].forEach(([u, l]) => { try { d.queueAdd(u, l); } catch (e) {} });
  });
  if (process.env.LOAD) { for (const [i, u] of process.env.LOAD.split(',').entries()) { await page.evaluate(([u, i]) => window.__deck25.qaLoad(u, i), [u, i]); await page.waitForTimeout(1200); } }
  if (process.env.PRE) await page.evaluate(new Function(process.env.PRE));
  await page.waitForTimeout(10000);
  await page.evaluate((t) => { window.__TRACE = t; }, process.env.TRACE || '');
  await page.evaluate(() => {
    const R = window.__ns = {};
    const rec = (what) => { const st = new Error().stack.split('\n').slice(3, +(window.__DEPTH||6)).map(l => l.trim().replace(/\(?file:.*index\.html:/, '@').replace(/\)$/, '')).join(' < '); const k = what + '  ' + st; R[k] = (R[k] || 0) + 1; };
    const wrap = (proto, prop, same) => { const d = Object.getOwnPropertyDescriptor(proto, prop); Object.defineProperty(proto, prop, { configurable: true, get: d.get, set(v) { try { if (same(this, d.get.call(this), v)) rec(prop); } catch (e) {} return d.set.call(this, v); } }); };
    wrap(HTMLElement.prototype, 'title', (el, o, v) => o === String(v));
    wrap(Node.prototype, 'textContent', (el, o, v) => el.nodeType === 1 && o === String(v));
    wrap(Element.prototype, 'innerHTML', (el, o, v) => o === String(v) && o !== '');
    wrap(Element.prototype, 'className', (el, o, v) => o === String(v));
    const sa = Element.prototype.setAttribute; Element.prototype.setAttribute = function(k, v) { try { if (this.getAttribute(k) === String(v)) rec('setAttribute ' + k); } catch (e) {} return sa.call(this, k, v); };
    const T = window.__TRACE || '';
    if (T) {
      const hit = (el) => { try { return el && el.nodeType === 1 && (el.matches(T) || el.closest(T)); } catch (e) { return false; } };
      const di = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      Object.defineProperty(Element.prototype, 'innerHTML', { configurable: true, get: di.get, set(v) { if (hit(this)) rec('TRACE innerHTML ' + (this.id || this.className)); return di.set.call(this, v); } });
      ['appendChild', 'replaceChildren', 'insertBefore', 'append'].forEach((fn) => { const o = Element.prototype[fn] || Node.prototype[fn]; const host = Element.prototype[fn] ? Element.prototype : Node.prototype; host[fn] = function() { if (hit(this)) rec('TRACE ' + fn + ' ' + (this.id || this.className)); return o.apply(this, arguments); }; });
    }
  });
  await page.waitForTimeout((+process.env.SECS || 30) * 1000);
  const out = await page.evaluate(() => Object.entries(window.__ns).sort((a, b) => b[1] - a[1]).slice(0, 50));
  for (const [k, n] of out) console.log(String(n).padStart(5), k);
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
