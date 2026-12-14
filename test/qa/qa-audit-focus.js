'use strict';
// Focused audit pass: locate specific a11y/overflow signals and verify the
// remaining diagnostic surfaces with the right selectors.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/audit-2026-12-02/focus');
const report = { checks: [], console: [] };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: path.join(OUT, 'profile') });
  page.on('console', (m) => { if (m.type() === 'error') report.console.push(String(m.text()).slice(0, 300)); });
  const check = async (name, fn) => {
    try { const value = await fn(); report.checks.push({ name, ok: true, value }); return value; }
    catch (e) { report.checks.push({ name, ok: false, error: String((e && e.message) || e).slice(0, 500) }); return null; }
  };
  const paletteOpen = async (query) => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(260);
    await page.evaluate((q) => {
      const i = document.getElementById('paletteInput');
      i.value = q;
      i.dispatchEvent(new Event('input', { bubbles: true }));
    }, query);
    await page.waitForTimeout(320);
    return page.evaluate(() => {
      const row = document.querySelector('#paletteList .palette-item');
      if (!row) return null;
      const t = row.textContent.trim();
      row.click();
      return t;
    });
  };
  const visibleModals = async () => page.evaluate(() => [...document.querySelectorAll('.modal-backdrop, .modal')]
    .filter((m) => m.getBoundingClientRect().width > 60 && getComputedStyle(m).display !== 'none')
    .map((m) => {
      const r = m.getBoundingClientRect();
      return {
        id: m.id || '', cls: String(m.className).slice(0, 60),
        w: Math.round(r.width), h: Math.round(r.height),
        head: String(m.querySelector('h1,h2,h3')?.textContent || '').trim().slice(0, 50),
        overflowX: m.scrollWidth > m.clientWidth + 2,
        rows: m.querySelectorAll('.row, .pq-row, tr').length
      };
    }));

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(800);

    await check('#favTagFilter markup and label', async () => {
      const info = await page.evaluate(() => {
        const el = document.getElementById('favTagFilter');
        if (!el) return { found: false };
        const lab = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
        return {
          found: true,
          tag: el.tagName,
          aria: el.getAttribute('aria-label'),
          title: el.getAttribute('title'),
          labelledBy: el.getAttribute('aria-labelledby'),
          hasLabel: !!lab,
          closestLabel: !!el.closest('label'),
          w: Math.round(el.getBoundingClientRect().width),
          visible: el.getBoundingClientRect().height > 0,
          options: el.options ? el.options.length : 0,
          outer: el.outerHTML.slice(0, 200)
        };
      });
      return info;
    });

    await check('.deck-controls-body overflow location', async () => {
      const info = await page.evaluate(() => {
        const bad = [...document.querySelectorAll('.deck-controls-body')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && el.scrollWidth > el.clientWidth + 2;
        });
        return bad.slice(0, 4).map((el) => {
          const r = el.getBoundingClientRect();
          const chain = [];
          let p = el;
          for (let i = 0; i < 5 && p; i++, p = p.parentElement) {
            chain.push((p.id || p.className || p.tagName).toString().slice(0, 45));
          }
          const wide = [...el.children].filter((c) => c.getBoundingClientRect().width > el.clientWidth + 2)
            .map((c) => (c.id || c.className || c.tagName).toString().slice(0, 40) + ':' + Math.round(c.getBoundingClientRect().width));
          return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, chain, wide, sw: el.scrollWidth, cw: el.clientWidth, hidden: getComputedStyle(el).visibility === 'hidden' };
        });
      });
      if (info.length) {
        await page.screenshot({ path: path.join(OUT, 'controls-body-overflow.png'), clip: { x: Math.max(0, info[0].rect.x - 40), y: Math.max(0, info[0].rect.y - 40), width: Math.min(600, 1400 - Math.max(0, info[0].rect.x - 40)), height: Math.min(300, 950 - Math.max(0, info[0].rect.y - 40)) } }).catch(() => {});
      }
      return info;
    });

    // Settings nav clipping + per-section content via sibling walk
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    await page.waitForTimeout(700);
    await check('settings nav reachability', async () => {
      const info = await page.evaluate(() => {
        const nav = document.querySelector('#settingsModal .set-nav');
        if (!nav) return { found: false };
        const items = [...nav.querySelectorAll('.set-nav-item')];
        const last = items[items.length - 1];
        const foot = document.querySelector('#settingsModal .modal > .actions, #settingsModal .settings-actions, #settingsModal footer');
        const nr = nav.getBoundingClientRect();
        const lr = last ? last.getBoundingClientRect() : null;
        const fr = foot ? foot.getBoundingClientRect() : null;
        const cs = getComputedStyle(nav);
        return {
          found: true,
          items: items.length,
          navScrollable: nav.scrollHeight > nav.clientHeight + 2,
          overflowY: cs.overflowY,
          nav: { top: Math.round(nr.top), bottom: Math.round(nr.bottom), h: Math.round(nr.height) },
          last: lr ? { text: last.textContent.trim().slice(0, 30), top: Math.round(lr.top), bottom: Math.round(lr.bottom) } : null,
          footerTop: fr ? Math.round(fr.top) : null,
          lastFullyVisible: lr && nr ? lr.bottom <= nr.bottom + 1 && lr.top >= nr.top - 1 : null,
          lastHiddenBehindFooter: lr && fr ? lr.bottom > fr.top + 1 : null
        };
      });
      await page.screenshot({ path: path.join(OUT, 'settings-nav.png'), animations: 'disabled' });
      return info;
    });
    await check('settings sections have rows', async () => {
      return page.evaluate(() => {
        const heads = [...document.querySelectorAll('#settingsModal .settings-section')];
        return heads.map((h) => {
          let n = 0, ctl = 0;
          for (let s = h.nextElementSibling; s && !s.classList.contains('settings-section'); s = s.nextElementSibling) {
            n++;
            ctl += s.querySelectorAll('input,select,textarea,button').length;
          }
          return { label: h.textContent.trim().slice(0, 26), siblings: n, controls: ctl };
        });
      });
    });
    await check('settings dark theme hint contrast', async () => {
      const info = await page.evaluate(() => {
        const parse = (c) => { const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
        const lum = (rgb) => { const a = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
        const ratio = (f, b) => { const l1 = lum(f), l2 = lum(b); return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2); };
        const modal = document.querySelector('#settingsModal .modal');
        const bg = parse(getComputedStyle(modal).backgroundColor) || parse(getComputedStyle(document.body).backgroundColor);
        const pick = (sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const fg = parse(cs.color); return fg ? { sel, ratio: ratio(fg, bg), fs: cs.fontSize, color: cs.color } : null; };
        return {
          bg,
          label: pick('#settingsModal .row label'),
          hint: pick('#settingsModal .set-hint'),
          sub: pick('#settingsModal .set-sub'),
          section: pick('#settingsModal .settings-section'),
          nav: pick('#settingsModal .set-nav-item'),
          disabled: (() => { const el = document.querySelector('#settingsModal .row input:disabled'); if (!el) return null; const cs = getComputedStyle(el.closest('.row') || el); return { opacity: cs.opacity, color: cs.color }; })()
        };
      });
      return info;
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // History & stats via the header button
    await check('history & stats via #historyBtn', async () => {
      const exists = await page.evaluate(() => !!document.getElementById('historyBtn'));
      if (!exists) {
        const clicked = await paletteOpen('History & stats');
        const modals = await visibleModals();
        await page.keyboard.press('Escape');
        return { viaPalette: clicked, modals };
      }
      await page.evaluate(() => document.getElementById('historyBtn').click());
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, 'history-stats.png'), animations: 'disabled' });
      const modals = await visibleModals();
      const detail = await page.evaluate(() => {
        const m = [...document.querySelectorAll('.modal-backdrop')].find((x) => x.getBoundingClientRect().width > 100 && /history|stat/i.test(x.innerText || ''));
        return m ? { id: m.id, text: String(m.innerText || '').replace(/\s+/g, ' ').slice(0, 200), canvases: m.querySelectorAll('canvas,svg').length, tabs: [...m.querySelectorAll('[role="tab"],.hs-tab,.tab')].map((t) => t.textContent.trim()).slice(0, 10) } : null;
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      return { modals, detail };
    });

    // Remaining diagnostic panels: verify any visible modal and its inner box
    const panels = [
      ['resource-activity', 'Resource activity', 'resource-activity'],
      ['network-health', 'Network health', 'network-health'],
      ['media-queue', 'Media queue', 'media-queue'],
      ['watch-history', 'Watch history', 'watch-history'],
      ['playlists', 'Playlists', 'playlists'],
      ['up-next', 'Up next', 'up-next'],
      ['vod-browser', 'VOD browser', 'vod-browser'],
      ['transcript', 'Transcript', 'transcript']
    ];
    for (const [name, query, shotName] of panels) {
      await check(name + ' opens', async () => {
        const clicked = await paletteOpen(query);
        await page.waitForTimeout(600);
        const modals = await visibleModals();
        const inner = await page.evaluate(() => {
          const m = [...document.querySelectorAll('.modal')].filter((x) => x.getBoundingClientRect().width > 200 && getComputedStyle(x).display !== 'none').pop();
          if (!m) return null;
          const r = m.getBoundingClientRect();
          return {
            head: String(m.querySelector('h1,h2,h3')?.textContent || '').trim().slice(0, 40),
            w: Math.round(r.width), h: Math.round(r.height),
            overflowX: m.scrollWidth > m.clientWidth + 2,
            overflowY: m.scrollHeight > m.clientHeight + 2,
            controls: m.querySelectorAll('input,select,button').length,
            text: String(m.innerText || '').replace(/\s+/g, ' ').slice(0, 90)
          };
        });
        await page.screenshot({ path: path.join(OUT, shotName + '.png'), animations: 'disabled' });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        if (!clicked || !modals.length) throw new Error(JSON.stringify({ clicked, modals }));
        return { clicked, modals, inner };
      });
    }

    // Tooltip + focus ring smoke: tab through main chrome
    await check('keyboard focus reaches header controls', async () => {
      await page.evaluate(() => document.body.focus());
      const seen = [];
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        seen.push(await page.evaluate(() => {
          const a = document.activeElement;
          if (!a) return '';
          const cs = getComputedStyle(a);
          return (a.id || a.className || a.tagName).toString().slice(0, 40) + '|' + cs.outlineStyle + '|' + cs.outlineWidth;
        }));
      }
      return seen;
    });

    report.pageErrors = errors;
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter((c) => !c.ok);
    console.log('CHECKS', report.checks.length, 'FAILED', failed.length, 'PAGEERRORS', errors.length, 'CONSOLE', report.console.length);
    failed.forEach((f) => console.log('FAIL', f.name, '=>', f.error));
    if (report.console.length) console.log('CONSOLE', JSON.stringify(report.console.slice(0, 6)));
  } catch (e) {
    report.fatal = String((e && e.stack) || e);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    await page.screenshot({ path: path.join(OUT, 'fatal.png') }).catch(() => {});
    console.error(e);
    process.exitCode = 1;
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
  }
})();
