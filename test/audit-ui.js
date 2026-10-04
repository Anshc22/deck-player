// Deck UI audit: drives the real app and reports layout/legibility/target-size
// problems across window sizes and every major surface. Report-only: screenshots
// land in test/shots-audit and the console prints findings.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-audit');
const SHOTS = path.join(__dirname, 'output', 'shots-audit');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const issues = [];
const note = (kind, msg) => { issues.push({ kind, msg }); console.log(`  [${kind}] ${msg}`); };

// Runs inside the page. Returns a plain-object report.
function probeInPage() {
  const report = { size: { w: window.innerWidth, h: window.innerHeight }, clipped: [], offscreen: [], tiny: [], overlap: [], lowContrast: [] };
  const doc = document.documentElement;
  report.hOverflow = doc.scrollWidth - window.innerWidth;

  const label = (el) => {
    const id = el.id ? '#' + el.id : '';
    const cls = (el.className && typeof el.className === 'string') ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + id + cls;
  };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  document.querySelectorAll('body *').forEach(el => {
    if (!visible(el)) return;
    const cs = getComputedStyle(el);
    const ownText = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
    // text clipped with no ellipsis affordance
    if (ownText && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 &&
        (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && cs.textOverflow !== 'ellipsis') {
      report.clipped.push({ el: label(el), text: ownText.slice(0, 45), client: el.clientWidth, scroll: el.scrollWidth });
    }
    // placeholder that cannot fit
    if (el.tagName === 'INPUT' && el.placeholder) {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + cs.font;
      probe.textContent = el.placeholder;
      document.body.appendChild(probe);
      const need = probe.getBoundingClientRect().width;
      probe.remove();
      if (need > el.clientWidth - 8) report.clipped.push({ el: label(el), text: 'placeholder: ' + el.placeholder.slice(0, 40), client: el.clientWidth, scroll: Math.round(need) });
    }
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth + 2 || r.left < -2) {
      report.offscreen.push({ el: label(el), left: Math.round(r.left), right: Math.round(r.right) });
    }
    if ((el.tagName === 'BUTTON' || el.tagName === 'INPUT' && el.type !== 'range' || el.getAttribute('role') === 'button') && r.height > 0) {
      if (r.height < 20 || r.width < 16) report.tiny.push({ el: label(el), w: Math.round(r.width), h: Math.round(r.height) });
    }
  });

  // region overlap
  const regions = ['header', '#stage', '#chatPanel', '#mixerPanel', '#queuePanel', '#controls', 'footer', '#deckFooter'];
  const boxes = regions.map(s => {
    const el = document.querySelector(s);
    if (!el || !visible(el)) return null;
    const r = el.getBoundingClientRect();
    return { sel: s, el, x: r.left, y: r.top, w: r.width, h: r.height, bottom: r.bottom,
             floating: ['fixed', 'absolute', 'sticky'].includes(getComputedStyle(el).position) };
  }).filter(Boolean);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      // Parent/child containment is layout, not collision (chat/queue panels
      // live inside #stage). Floating layers (chat overlay mode, mixer popup)
      // are intentional overlays — skip them too.
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.floating || b.floating) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 8 && oy > 8) report.overlap.push({ a: a.sel, b: b.sel, ox: Math.round(ox), oy: Math.round(oy) });
    }
  }

  // text contrast (effective background) — approximate
  const lum = (c) => {
    const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const parse = (s) => {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(x => parseFloat(x));
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  };
  const effBg = (el) => {
    let node = el;
    while (node && node !== document.documentElement.parentNode) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0.5) return c.rgb;
      node = node.parentElement;
    }
    return [18, 21, 26];
  };
  document.querySelectorAll('body *').forEach(el => {
    if (!visible(el)) return;
    const ownText = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('').trim();
    if (!ownText || ownText.length < 2) return;
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    if (!fg || fg.a < 0.5) return;
    const bg = effBg(el);
    const l1 = lum(fg.rgb), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const bold = Number(cs.fontWeight) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    const min = large ? 3 : 4.5;
    if (ratio < min) report.lowContrast.push({ el: label(el), text: ownText.slice(0, 30), ratio: Number(ratio.toFixed(2)), need: min, size: Math.round(size) });
  });

  return report;
}
module.exports = { probeInPage };

// ---------- runner ----------
const SURFACES = [
  { name: 'settings', open: async (p) => p.click('#settingsBtn', { force: true }), close: async (p) => p.keyboard.press('Escape') },
  { name: 'more-menu', open: async (p) => p.click('#moreBtn', { force: true }), close: async (p) => p.keyboard.press('Escape') },
  { name: 'mixer', open: async (p) => p.click('#mixerToggle', { force: true }), close: async (p) => p.click('#mixerToggle', { force: true }) },
  { name: 'queue', open: async (p) => p.evaluate(() => { const b = document.getElementById('queueToggleBtn'); if (b) b.click(); }), close: async (p) => p.evaluate(() => { const b = document.getElementById('queueToggleBtn'); if (b) b.click(); }) },
  { name: 'library', open: async (p) => p.evaluate(() => { const b = document.getElementById('libToggle') || document.querySelector('.library-toggle'); if (b) b.click(); }), close: async (p) => p.evaluate(() => { const b = document.getElementById('libToggle'); if (b) b.click(); }) },
  { name: 'palette', open: async (p) => p.keyboard.press('Control+k'), close: async (p) => p.keyboard.press('Escape') }
];

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({
    executablePath: ELECTRON,
    args: ['--user-data-dir=' + PROFILE, '.'],
    cwd: PROJECT,
    timeout: 60000
  });
  const page = await app.firstWindow({ timeout: 60000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  const sizes = [
    { name: 'wide-1920', w: 1920, h: 1080 },
    { name: 'desktop-1440', w: 1440, h: 900 },
    { name: 'laptop-1100', w: 1100, h: 800 },
    { name: 'tablet-900', w: 900, h: 800 },
    { name: 'narrow-700', w: 700, h: 800 },
    { name: 'phone-480', w: 480, h: 860 }
  ];

  for (const s of sizes) {
    await page.setViewportSize({ width: s.w, height: s.h });
    await page.waitForTimeout(450);
    console.log(`\n### SIZE ${s.name} (${s.w}x${s.h})`);
    const r = await page.evaluate(probeInPage);
    if (r.hOverflow > 1) note('h-overflow', `${s.name}: page is ${r.hOverflow}px wider than the window`);
    const seen = new Set();
    r.clipped.forEach(c => {
      const k = c.el + c.text;
      if (seen.has(k)) return;
      seen.add(k);
      note('clipped', `${s.name}: ${c.el} text clipped (${c.client}px shown of ${c.scroll}px) "${c.text}"`);
    });
    r.offscreen.slice(0, 8).forEach(o => note('offscreen', `${s.name}: ${o.el} spans x=${o.left}..${o.right} (window ${s.w})`));
    r.tiny.slice(0, 8).forEach(t => note('tiny-target', `${s.name}: ${t.el} is ${t.w}x${t.h}px`));
    r.overlap.forEach(o => note('overlap', `${s.name}: ${o.a} overlaps ${o.b} by ${o.ox}x${o.oy}px`));
    r.lowContrast.slice(0, 10).forEach(c => note('contrast', `${s.name}: ${c.el} "${c.text}" ${c.ratio}:1 (needs ${c.need}, ${c.size}px)`));
    await page.screenshot({ path: path.join(SHOTS, 'size-' + s.name + '.png'), fullPage: true, timeout: 15000 }).catch(() => {});
  }

  // surfaces at desktop size
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  for (const s of SURFACES) {
    console.log(`\n### SURFACE ${s.name}`);
    try {
      await s.open(page);
      await page.waitForTimeout(600);
      const r = await page.evaluate(probeInPage);
      r.clipped.slice(0, 6).forEach(c => note('clipped', `${s.name}: ${c.el} "${c.text}" (${c.client}/${c.scroll})`));
      r.overlap.forEach(o => note('overlap', `${s.name}: ${o.a} overlaps ${o.b} by ${o.ox}x${o.oy}px`));
      r.offscreen.slice(0, 6).forEach(o => note('offscreen', `${s.name}: ${o.el} x=${o.left}..${o.right}`));
      r.lowContrast.slice(0, 8).forEach(c => note('contrast', `${s.name}: ${c.el} "${c.text}" ${c.ratio}:1 (needs ${c.need})`));
      await page.screenshot({ path: path.join(SHOTS, 'surface-' + s.name + '.png'), timeout: 15000 }).catch(() => {});
      await s.close(page);
      await page.waitForTimeout(300);
    } catch (e) {
      note('harness', `${s.name}: could not open (${String(e.message || e).split('\n')[0].slice(0, 90)})`);
    }
  }

  if (errors.length) errors.slice(0, 8).forEach(e => note('pageerror', e));

  const byKind = issues.reduce((a, i) => { a[i.kind] = (a[i.kind] || 0) + 1; return a; }, {});
  console.log('\n==== UI AUDIT SUMMARY ====');
  Object.entries(byKind).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${k}: ${n}`));
  console.log(`  total: ${issues.length}`);
  await app.close().catch(() => {});
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
