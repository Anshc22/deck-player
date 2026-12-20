'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/icon-uniqueness');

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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-icon-uniq-'));
  copyRealProfile(profile);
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

  // Open settings briefly so nav items populate, then close
  await win.evaluate(() => { const b = document.getElementById('settingsBtn'); if (b) b.click(); });
  await win.waitForTimeout(350);
  await win.evaluate(() => { const c = document.getElementById('settingsClose') || document.querySelector('#settingsModal .close, #settingsModal button[data-close]'); if (c) c.click(); else document.getElementById('settingsModal')?.classList.remove('open'); });
  await win.waitForTimeout(200);

  // Open More menu for screenshot
  await win.click('#moreBtn');
  await win.waitForTimeout(350);
  await win.screenshot({ path: path.join(OUT, '01-header-and-more-menu.png') });

  const report = await win.evaluate(() => {
    const svgSig = (el) => {
      const svg = el.querySelector(':scope > svg.dk-ic, :scope > svg.action-ic, :scope > svg');
      if (!svg) return null;
      const p = svg.querySelector('path');
      return p ? (p.getAttribute('d') || '') : svg.innerHTML;
    };
    const scan = (sel, opts = {}) => {
      const byPath = new Map();
      const seenLabels = new Set();
      let total = 0;
      document.querySelectorAll(sel).forEach((el) => {
        if (opts.visibleOnly && el.offsetParent === null) return;
        if (opts.excludeMore && el.closest('#moreMenu')) return;
        const d = svgSig(el);
        if (!d) return;
        const label = (el.textContent || el.title || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
        if (opts.dedupeSameAction && seenLabels.has(label.toLowerCase())) return;
        if (opts.dedupeSameAction) seenLabels.add(label.toLowerCase());
        total++;
        if (!byPath.has(d)) byPath.set(d, []);
        byPath.get(d).push({ id: el.id || el.dataset?.pinFor || '', label: label.slice(0, 50) });
      });
      const dups = [...byPath.entries()].filter(([, v]) => v.length > 1).map(([d, items]) => ({ count: items.length, d: d.slice(0, 35), items }));
      return { total, unique: byPath.size, dups };
    };

    return {
      registrySize: Object.keys(window.DeckActionIcons?.paths || {}).length,
      headerVisible: scan('header button, .header-actions button, #deckTitlebar button', { visibleOnly: true, excludeMore: true }),
      moreGroups: scan('#moreMenu .menu-group-label'),
      moreItems: scan('#moreMenu button[id]:not([id^="mpm-"])', { dedupeSameAction: true }),
      settingsNav: scan('#settingsModal .set-nav .set-nav-item'),
      urlBar: scan('#loadForm button', { visibleOnly: true }),
      libHead: scan('#queuePanel .q-head button', { visibleOnly: true })
    };
  });

  console.log('ICON_UNIQUENESS:', JSON.stringify({
    registrySize: report.registrySize,
    headerVisible: { total: report.headerVisible.total, unique: report.headerVisible.unique, dupCount: report.headerVisible.dups.length },
    moreGroups: { total: report.moreGroups.total, unique: report.moreGroups.unique, dupCount: report.moreGroups.dups.length },
    moreItems: { total: report.moreItems.total, unique: report.moreItems.unique, dupCount: report.moreItems.dups.length },
    settingsNav: { total: report.settingsNav.total, unique: report.settingsNav.unique, dupCount: report.settingsNav.dups.length },
    urlBar: { total: report.urlBar.total, unique: report.urlBar.unique, dupCount: report.urlBar.dups.length },
    libHead: { total: report.libHead.total, unique: report.libHead.unique, dupCount: report.libHead.dups.length }
  }));
  if (report.headerVisible.dups.length) console.log('HDR_DUPS:', JSON.stringify(report.headerVisible.dups));
  if (report.moreGroups.dups.length) console.log('GRP_DUPS:', JSON.stringify(report.moreGroups.dups));
  if (report.moreItems.dups.length) console.log('MORE_DUPS:', JSON.stringify(report.moreItems.dups));
  if (report.settingsNav.dups.length) console.log('SET_DUPS:', JSON.stringify(report.settingsNav.dups));
  if (report.urlBar.dups.length) console.log('URL_DUPS:', JSON.stringify(report.urlBar.dups));
  if (report.libHead.dups.length) console.log('LIB_DUPS:', JSON.stringify(report.libHead.dups));

  assert.equal(report.headerVisible.dups.length, 0, 'header visible buttons must have 0 duplicate icons');
  assert.equal(report.moreGroups.dups.length, 0, 'More menu group headers must have 0 duplicate icons');
  assert.equal(report.moreItems.dups.length, 0, 'More menu distinct actions must have 0 duplicate icons');
  assert.equal(report.settingsNav.dups.length, 0, 'Settings sidebar must have 0 duplicate icons');
  assert.equal(report.urlBar.dups.length, 0, 'URL bar must have 0 duplicate icons');
  assert.equal(report.libHead.dups.length, 0, 'Library header must have 0 duplicate icons');
  assert.equal(pageErrors.length, 0, 'pageErrors: ' + pageErrors.join('; '));
  console.log('ICON_UNIQUENESS_QA: PASS');

  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });