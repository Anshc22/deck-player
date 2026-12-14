'use strict';
// Temporary audit crawl (not a regression suite): captures screenshots and
// structural/a11y/layout signals across Deck's main surfaces.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/audit-2026-12-02');
const report = { at: new Date().toISOString(), checks: [], screens: [], console: [] };

// Runs inside the page.
function domAudit() {
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  };
  const nameOf = (el) => String(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
  const buttons = [...document.querySelectorAll('button')].filter(vis);
  const unlabeled = buttons.filter((b) => !nameOf(b)).map((b) => (b.id || b.className || b.outerHTML).slice(0, 90));
  const imgs = [...document.querySelectorAll('img')].filter(vis);
  const noAlt = imgs.filter((i) => !i.hasAttribute('alt')).map((i) => String(i.currentSrc || i.src).slice(0, 90));
  const inputs = [...document.querySelectorAll('input,select,textarea')].filter(vis);
  const noLabel = inputs.filter((i) => {
    if (i.getAttribute('aria-label') || i.getAttribute('aria-labelledby') || i.closest('label')) return false;
    if (i.id) {
      try { if (document.querySelector('label[for="' + CSS.escape(i.id) + '"]')) return false; } catch (_) {}
    }
    return true;
  }).map((i) => i.id || i.name || i.type);
  const ids = {};
  [...document.querySelectorAll('[id]')].forEach((el) => { ids[el.id] = (ids[el.id] || 0) + 1; });
  const dup = Object.entries(ids).filter(([, n]) => n > 1).map(([id, n]) => id + ' x' + n);
  const overflow = [...document.querySelectorAll('body *')].filter(vis).filter((el) => {
    const cs = getComputedStyle(el);
    return el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll' && cs.overflowX !== 'hidden';
  }).slice(0, 10).map((el) => (el.id || el.className || el.tagName).toString().slice(0, 70) + ':' + el.scrollWidth + '>' + el.clientWidth);
  const tiny = [...document.querySelectorAll('button, .set-nav-item, .palette-item')].filter(vis).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.height < 20;
  }).slice(0, 8).map((el) => (el.id || el.className || el.textContent.trim()).toString().slice(0, 50) + ':' + Math.round(el.getBoundingClientRect().height));
  return {
    buttons: buttons.length,
    unlabeled: unlabeled.slice(0, 10),
    noAlt: noAlt.slice(0, 10),
    noLabel: noLabel.slice(0, 10),
    dup: dup.slice(0, 10),
    overflow,
    tiny,
    bodyX: document.body.scrollWidth > document.body.clientWidth + 1
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: path.join(OUT, 'profile') });
  page.on('console', (m) => {
    if (m.type() === 'error') report.console.push(String(m.text()).slice(0, 300));
  });
  const shot = async (name) => {
    await page.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' });
    report.screens.push(name);
  };
  const check = async (name, fn) => {
    try {
      const value = await fn();
      report.checks.push({ name, ok: true, value });
      return value;
    } catch (e) {
      report.checks.push({ name, ok: false, error: String((e && e.message) || e).slice(0, 400) });
      return null;
    }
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
    const clicked = await page.evaluate(() => {
      const row = document.querySelector('#paletteList .palette-item');
      if (!row) return null;
      const text = row.textContent.trim();
      row.click();
      return text;
    });
    await page.waitForTimeout(700);
    return clicked;
  };
  const visibleModal = async () => page.evaluate(() => {
    const cands = [...document.querySelectorAll('.modal, .sub-modal, .modal-backdrop, #palette')]
      .filter((m) => m.getBoundingClientRect().width > 60 && getComputedStyle(m).display !== 'none');
    return cands.map((m) => ({
      id: m.id || '',
      cls: String(m.className).slice(0, 50),
      w: Math.round(m.getBoundingClientRect().width),
      h: Math.round(m.getBoundingClientRect().height),
      head: String(m.querySelector('h1,h2,h3')?.textContent || '').trim().slice(0, 60),
      x: m.scrollWidth > m.clientWidth + 2
    }));
  });

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(800);

    await check('boot splash removed', async () => {
      const gone = await page.evaluate(() => {
        const s = document.getElementById('deckBootSplash');
        return !s || s.classList.contains('out') || getComputedStyle(s).opacity === '0';
      });
      if (!gone) throw new Error('boot splash still visible');
      return gone;
    });

    await shot('01-main-1400');
    const mainAudit = await page.evaluate(domAudit);
    report.checks.push({ name: 'main a11y/dup/overflow', ok: true, value: mainAudit });
    await check('empty slots render hints', async () => {
      const txt = await page.evaluate(() => [...document.querySelectorAll('.screen-empty')].map((e) => e.innerText.trim()).filter(Boolean).length);
      if (!txt) throw new Error('no empty-slot hints');
      return txt;
    });

    // More menu
    await page.evaluate(() => document.getElementById('moreBtn').click());
    await page.waitForTimeout(250);
    await shot('02-more-menu');
    await check('more menu items and overflow', async () => {
      const info = await page.evaluate(() => {
        const m = document.getElementById('moreMenu');
        const vis = [...m.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0);
        return {
          count: vis.length,
          sections: [...m.querySelectorAll('.mm-sec,.more-sec,.mm-title')].map((s) => s.textContent.trim()).filter(Boolean).slice(0, 20),
          overflowX: m.scrollWidth > m.clientWidth + 2,
          scrollable: m.scrollHeight > m.clientHeight + 2,
          h: Math.round(m.getBoundingClientRect().height),
          sh: m.scrollHeight
        };
      });
      if (!info.count) throw new Error('no menu items');
      return info;
    });
    await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));

    // Command palette
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(300);
    await shot('03-command-palette');
    await check('palette opens and lists commands', async () => {
      const info = await page.evaluate(() => {
        const bd = document.getElementById('palette');
        return {
          open: !!bd && getComputedStyle(bd).display !== 'none',
          rows: document.querySelectorAll('#paletteList .palette-item').length,
          sections: [...document.querySelectorAll('#paletteList .pal-sec')].map((s) => s.textContent.trim()).slice(0, 12)
        };
      });
      if (!info.open || !info.rows) throw new Error(JSON.stringify(info));
      return info;
    });
    await page.evaluate(() => {
      const i = document.getElementById('paletteInput');
      i.value = 'memory';
      i.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(260);
    await check('palette search finds memory usage', async () => {
      const text = await page.evaluate(() => String(document.getElementById('paletteList')?.innerText || ''));
      if (!/memory/i.test(text)) throw new Error('no memory result: ' + text.slice(0, 120));
      return text.slice(0, 160);
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Settings: every section
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    await page.waitForTimeout(600);
    await shot('04-settings-general');
    await check('settings sections render with content', async () => {
      const nav = page.locator('#settingsModal .set-nav .set-nav-item');
      const n = await nav.count();
      const sections = [];
      for (let i = 0; i < n; i++) {
        const label = (await nav.nth(i).innerText()).trim().split('\n')[0];
        await nav.nth(i).click();
        await page.waitForTimeout(140);
        const info = await page.evaluate(() => {
          const sec = [...document.querySelectorAll('#settingsModal .settings-section')].find((s) => s.getBoundingClientRect().height > 0);
          if (!sec) return null;
          const controls = [...sec.querySelectorAll('input,select,button,textarea')].filter((c) => c.getBoundingClientRect().height > 0);
          return {
            title: String(sec.querySelector('h2,h3,.settings-head')?.innerText || '').trim().slice(0, 60),
            controls: controls.length,
            rows: sec.querySelectorAll('.row').length,
            overflowX: sec.scrollWidth > sec.clientWidth + 2,
            empty: controls.length === 0
          };
        });
        sections.push({ label, ...info });
        if (/general|playback|appearance|^ai|network|shortcut|update|about/i.test(label)) {
          await shot('05-settings-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30));
        }
      }
      return { count: n, sections };
    });
    await check('settings search empty state', async () => {
      await page.locator('#settingsSearch').fill('zzzz-no-such-setting');
      await page.waitForTimeout(300);
      const visible = await page.evaluate(() => {
        const no = document.getElementById('settingsNoMatch');
        return no ? no.getBoundingClientRect().height > 0 : false;
      });
      await page.locator('#settingsSearch').fill('');
      await page.waitForTimeout(200);
      if (!visible) throw new Error('no-match state not visible');
      return visible;
    });
    await check('settings modal overflow + a11y', async () => {
      const info = await page.evaluate(domAudit);
      const modal = await page.evaluate(() => {
        const m = document.querySelector('#settingsModal .modal');
        return m ? { sw: m.scrollWidth, cw: m.clientWidth, sh: m.scrollHeight, ch: m.clientHeight } : null;
      });
      return { info, modal };
    });

    // Theme inside the still-open settings modal
    await check('light theme applies with readable contrast', async () => {
      const applied = await page.evaluate(() => {
        const sel = document.getElementById('setTheme');
        if (!sel) return { error: 'no setTheme' };
        const opts = [...sel.options].map((o) => ({ v: o.value, t: o.textContent.trim() }));
        const light = opts.find((o) => /light|day/i.test(o.t)) || opts.find((o) => /day/i.test(o.v));
        if (!light) return { error: 'no light option', opts: opts.slice(0, 8) };
        sel.value = light.v;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return { picked: light };
      });
      await page.waitForTimeout(500);
      await page.locator('#settingsSave').click();
      await page.waitForTimeout(700);
      await shot('17-light-theme');
      const contrast = await page.evaluate(() => {
        const parse = (c) => {
          const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
          return m ? [+m[1], +m[2], +m[3]] : null;
        };
        const lum = (rgb) => {
          const a = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
          return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
        };
        const ratio = (fg, bg) => {
          const l1 = lum(fg), l2 = lum(bg);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const body = getComputedStyle(document.body);
        const bg = parse(body.backgroundColor) || [18, 21, 26];
        const text = parse(body.color) || [230, 230, 230];
        const hintEl = document.querySelector('.hint');
        const hint = hintEl ? parse(getComputedStyle(hintEl).color) : null;
        return { bg, text, ratio: +ratio(text, bg).toFixed(2), hint: hint ? +ratio(hint, bg).toFixed(2) : null, theme: document.documentElement.dataset.theme || '' };
      });
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        const sel = document.getElementById('setTheme');
        if (sel) { sel.value = 'default'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      await page.waitForTimeout(300);
      await page.locator('#settingsSave').click();
      await page.waitForTimeout(400);
      return { applied, contrast };
    });
    await page.waitForTimeout(200);

    // Each diagnostics surface via the palette (user path).
    const surfaces = [
      ['history-stats', 'Watch history and stats', '06-history-stats', '#fxModal'],
      ['memory-usage', 'Memory usage', '09-memory-usage', '#memModal'],
      ['resource-diagnostics', 'Resource diagnostics', '11-resource-diagnostics', '#fxModal'],
      ['network-health', 'Network health', '12-network-health', '#fxModal'],
      ['media-queue', 'Media queue', '14-media-queue', '#playQueuePanel'],
      ['ai-usage', 'AI usage', '08-ai-usage', '#fxModal']
    ];
    for (const [name, query, shotName, sel] of surfaces) {
      await check(name + ' opens with content', async () => {
        const clicked = await paletteOpen(query);
        if (!clicked) throw new Error('palette had no row for ' + query);
        await shot(shotName);
        const info = await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return { found: false };
          const r = el.getBoundingClientRect();
          return {
            found: true,
            w: Math.round(r.width),
            h: Math.round(r.height),
            overflowX: el.scrollWidth > el.clientWidth + 2,
            controls: el.querySelectorAll('input,select,button').length,
            text: String(el.innerText || '').replace(/\s+/g, ' ').slice(0, 120)
          };
        }, sel);
        const modals = await visibleModal();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        if (!info.found || info.w < 40) throw new Error(JSON.stringify({ clicked, info, modals }));
        return { clicked, info };
      });
    }

    // Memory pop-out secondary window
    await check('memory usage pop-out creates a window', async () => {
      await paletteOpen('Memory usage');
      await page.waitForTimeout(500);
      const before = app.windows().length;
      await page.evaluate(() => document.getElementById('memPop')?.click());
      await page.waitForTimeout(1500);
      const wins = app.windows();
      if (wins.length <= before) throw new Error('no new window: ' + before + ' -> ' + wins.length);
      const w = wins[wins.length - 1];
      await w.screenshot({ path: path.join(OUT, '10-memory-popout.png'), animations: 'disabled' });
      report.screens.push('10-memory-popout');
      const bodyText = await w.evaluate(() => String(document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160)).catch(() => '');
      await w.close();
      await page.keyboard.press('Escape');
      return { before, after: wins.length, bodyText };
    });

    // Media library
    await check('media library panel visible', async () => {
      await page.evaluate(() => document.getElementById('queueToggleBtn').click());
      await page.waitForTimeout(500);
      await shot('13-media-library');
      const info = await page.evaluate(() => {
        const p = document.getElementById('queuePanel');
        return { vis: !!p && p.getBoundingClientRect().width > 0, controls: p ? p.querySelectorAll('button,input').length : 0, text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 120) };
      });
      await page.evaluate(() => document.getElementById('queueToggleBtn').click());
      await page.waitForTimeout(200);
      if (!info.vis) throw new Error('library not visible');
      return info;
    });

    // Keyboard shortcuts + cheat sheet
    await check('shortcuts dialog renders', async () => {
      await page.keyboard.press('Control+/');
      await page.waitForTimeout(450);
      await shot('15-keyboard-shortcuts');
      const info = await page.evaluate(() => ({ open: !!document.querySelector('#settingsModal.open'), rows: document.querySelectorAll('#shortcutList > *').length, active: document.activeElement?.id || '' }));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      if (!info.open) throw new Error('shortcuts did not open');
      if (!info.rows) throw new Error('shortcut list empty');
      return info;
    });
    await check('cheat sheet renders', async () => {
      const clicked = await paletteOpen('Keyboard cheat sheet');
      await shot('16-cheat-sheet');
      const info = await page.evaluate(() => {
        const el = [...document.querySelectorAll('.modal,.modal-backdrop,[id*="cheat" i]')].find((m) => m.getBoundingClientRect().width > 0 && /shortcut|cheat/i.test(m.innerText || ''));
        return { found: !!el, text: String(el?.innerText || '').replace(/\s+/g, ' ').slice(0, 100) };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      if (!info.found) throw new Error(JSON.stringify({ clicked, info }));
      return { clicked, info };
    });

    // Narrow viewport + 150% text
    await check('narrow 520x640 + 1.5 font: no horizontal overflow', async () => {
      await page.setViewportSize({ width: 520, height: 640 });
      await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1.5'));
      await page.waitForTimeout(600);
      await shot('18-narrow-main');
      const main = await page.evaluate(() => ({ bodyX: document.body.scrollWidth > document.body.clientWidth + 1, sw: document.body.scrollWidth, cw: document.body.clientWidth }));
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(600);
      await shot('19-narrow-settings');
      const settings = await page.evaluate(() => {
        const m = document.querySelector('#settingsModal .modal');
        return { bodyX: document.body.scrollWidth > document.body.clientWidth + 1, modalX: m ? m.scrollWidth > m.clientWidth + 2 : null, picker: !!document.querySelector('.set-section-select'), nav: !!document.querySelector('#settingsModal .set-nav') };
      });
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1'));
      await page.setViewportSize({ width: 1400, height: 950 });
      await page.waitForTimeout(400);
      return { main, settings };
    });

    await page.waitForTimeout(300);
    const finalAudit = await page.evaluate(domAudit);
    report.checks.push({ name: 'final DOM audit', ok: true, value: finalAudit });
    report.pageErrors = errors;
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter((c) => !c.ok);
    console.log('CHECKS', report.checks.length, 'FAILED', failed.length, 'PAGEERRORS', errors.length, 'CONSOLE', report.console.length);
    failed.forEach((f) => console.log('FAIL', f.name, '=>', f.error));
    if (report.console.length) console.log('CONSOLE', JSON.stringify(report.console.slice(0, 8)));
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
