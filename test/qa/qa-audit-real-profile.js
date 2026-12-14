'use strict';
// Real-profile audit: launches the packaged Standard build against a snapshot of
// the user's own profile (copied), so the real layout, favorites, history,
// settings and resume state are exercised without writing to the live profile.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.resolve('test/output/real-profile-2026-12-02');
const PROFILE = path.join(OUT, 'profile');
const EXE = path.join(ROOT, 'dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe');
const report = { at: new Date().toISOString(), checks: [], screens: [], console: [], pageErrors: [] };

function domAudit() {
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  };
  const nameOf = (el) => String(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
  const buttons = [...document.querySelectorAll('button')].filter(vis);
  const inputs = [...document.querySelectorAll('input,select,textarea')].filter(vis);
  const ids = {};
  [...document.querySelectorAll('[id]')].forEach((el) => { ids[el.id] = (ids[el.id] || 0) + 1; });
  return {
    buttons: buttons.length,
    unlabeled: buttons.filter((b) => !nameOf(b)).map((b) => (b.id || b.className || b.outerHTML).slice(0, 80)).slice(0, 8),
    noAlt: [...document.querySelectorAll('img')].filter(vis).filter((i) => !i.hasAttribute('alt')).map((i) => String(i.currentSrc || i.src).slice(0, 80)).slice(0, 8),
    noLabel: inputs.filter((i) => {
      if (i.getAttribute('aria-label') || i.getAttribute('aria-labelledby') || i.closest('label')) return false;
      if (i.id) { try { if (document.querySelector('label[for="' + CSS.escape(i.id) + '"]')) return false; } catch (_) {} }
      return true;
    }).map((i) => i.id || i.name || i.type).slice(0, 8),
    dup: Object.entries(ids).filter(([, n]) => n > 1).map(([id, n]) => id + ' x' + n).slice(0, 8),
    overflow: [...document.querySelectorAll('body *')].filter(vis).filter((el) => {
      const cs = getComputedStyle(el);
      return el.scrollWidth > el.clientWidth + 2 && !['auto', 'scroll', 'hidden'].includes(cs.overflowX);
    }).slice(0, 8).map((el) => (el.id || el.className || el.tagName).toString().slice(0, 60) + ':' + el.scrollWidth + '>' + el.clientWidth),
    bodyX: document.body.scrollWidth > document.body.clientWidth + 1
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const app = await _electron.launch({
    executablePath: EXE,
    args: ['--user-data-dir=' + PROFILE],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_EDITION: 'standard' },
    timeout: 90000
  });
  const page = await app.firstWindow();
  const shot = async (name, target = page) => {
    await target.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }).catch(() => {});
    report.screens.push(name);
  };
  const check = async (name, fn) => {
    try { const value = await fn(); report.checks.push({ name, ok: true, value }); return value; }
    catch (e) { report.checks.push({ name, ok: false, error: String((e && e.message) || e).slice(0, 500) }); return null; }
  };
  const paletteOpen = async (query) => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(300);
    await page.evaluate((q) => {
      const i = document.getElementById('paletteInput');
      i.value = q;
      i.dispatchEvent(new Event('input', { bubbles: true }));
    }, query);
    await page.waitForTimeout(400);
    return page.evaluate(() => {
      const row = document.querySelector('#paletteList .palette-item');
      if (!row) return null;
      const t = row.textContent.trim();
      row.click();
      return t;
    });
  };
  const visibleModals = () => page.evaluate(() => [...document.querySelectorAll('.modal-backdrop, .modal')]
    .filter((m) => m.getBoundingClientRect().width > 60 && getComputedStyle(m).display !== 'none')
    .map((m) => {
      const r = m.getBoundingClientRect();
      return { id: m.id || '', cls: String(m.className).slice(0, 50), w: Math.round(r.width), h: Math.round(r.height), head: String(m.querySelector('h1,h2,h3')?.textContent || '').trim().slice(0, 40), overflowX: m.scrollWidth > m.clientWidth + 2 };
    }));

  page.on('console', (m) => { if (m.type() === 'error') report.console.push(String(m.text()).slice(0, 300)); });
  page.on('pageerror', (e) => report.pageErrors.push(String((e && e.message) || e).slice(0, 300)));
  app.on('window', (w) => {
    w.on('console', (m) => { if (m.type() === 'error') report.console.push('[win] ' + String(m.text()).slice(0, 300)); });
    w.on('pageerror', (e) => report.pageErrors.push('[win] ' + String((e && e.message) || e).slice(0, 300)));
  });

  try {
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.waitForTimeout(2500);

    await check('boot + real window geometry', async () => {
      const t0 = Date.now();
      for (let i = 0; i < 60; i++) {
        const gone = await page.evaluate(() => {
          const s = document.getElementById('deckBootSplash');
          return !s || s.classList.contains('out') || getComputedStyle(s).opacity === '0';
        }).catch(() => false);
        if (gone) break;
        await page.waitForTimeout(500);
      }
      return page.evaluate((ms) => {
        const html = getComputedStyle(document.documentElement);
        return {
          bootMs: ms,
          w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio,
          uiScale: html.getPropertyValue('--ui-scale').trim() || html.zoom || '',
          theme: document.documentElement.dataset.theme || document.body.dataset.theme || '',
          bodyBg: getComputedStyle(document.body).backgroundColor,
          title: document.title
        };
      }, Date.now() - t0);
    });
    await page.waitForTimeout(4000); // session restore + resume
    await shot('01-main-real');
    report.checks.push({ name: 'main DOM audit', ok: true, value: await page.evaluate(domAudit) });

    await check('session restore (real layout + resume)', async () => {
      return page.evaluate(() => {
        const frames = [...document.querySelectorAll('.screen-frame')];
        const vids = [...document.querySelectorAll('video')];
        const v = vids.find((x) => x.getBoundingClientRect().width > 40) || vids[0];
        return {
          frames: frames.length,
          visibleFrames: frames.filter((f) => f.getBoundingClientRect().width > 20).length,
          activeSlot: [...frames].findIndex((f) => f.classList.contains('active')),
          videos: vids.length,
          src: v ? String(v.currentSrc || v.src).slice(0, 120) : '',
          currentTime: v ? Math.round(v.currentTime) : null,
          duration: v && isFinite(v.duration) ? Math.round(v.duration) : null,
          paused: v ? v.paused : null,
          volume: v ? +v.volume.toFixed(2) : null,
          muted: v ? v.muted : null,
          layoutCount: window.__deck25?.layoutCount ?? null,
          slotLabels: frames.map((f) => String(f.querySelector('.slot-label')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40))
        };
      });
    });

    await check('library with real favorites', async () => {
      await page.evaluate(() => document.getElementById('queueToggleBtn').click());
      await page.waitForTimeout(1200);
      await shot('02-library-real');
      const info = await page.evaluate(() => {
        const p = document.getElementById('queuePanel');
        const rows = p ? [...p.querySelectorAll('.queue-item, .fav-card, .reel-card')] : [];
        return {
          vis: !!p && p.getBoundingClientRect().width > 0,
          rows: rows.length,
          thumbs: p ? p.querySelectorAll('img').length : 0,
          brokenThumbs: p ? [...p.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0).length : 0,
          text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 140)
        };
      });
      if (!info.vis) throw new Error('library not visible');
      return info;
    });

    await check('watch history with real rows', async () => {
      await paletteOpen('Watch history');
      await page.waitForTimeout(1200);
      await shot('03-watch-history-real');
      const info = await page.evaluate(() => {
        const m = document.querySelector('#histSearchModal');
        const rows = m ? [...m.querySelectorAll('.hs-row, .hist-row, .hs-item')] : [];
        return {
          vis: !!m && m.getBoundingClientRect().width > 0,
          rows: rows.length,
          first: rows[0] ? String(rows[0].innerText || '').replace(/\s+/g, ' ').slice(0, 140) : '',
          linkIcons: m ? m.querySelectorAll('.dk-url-ic').length : 0,
          text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 160)
        };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (!info.vis) throw new Error('watch history not visible');
      return info;
    });

    await check('history & stats with real data', async () => {
      await page.evaluate(() => document.getElementById('historyBtn').click());
      await page.waitForTimeout(1500);
      await shot('04-history-stats-real');
      const info = await page.evaluate(() => {
        const m = document.getElementById('fxModal');
        return {
          vis: !!m && m.getBoundingClientRect().width > 0,
          charts: m ? m.querySelectorAll('canvas,svg').length : 0,
          text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 220),
          overflowX: m ? m.scrollWidth > m.clientWidth + 2 : null
        };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (!info.vis) throw new Error('history modal not visible');
      return info;
    });

    await check('settings with real values (22 sections)', async () => {
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(900);
      await shot('05-settings-real');
      const nav = page.locator('#settingsModal .set-nav .set-nav-item');
      const n = await nav.count();
      const sections = [];
      for (let i = 0; i < n; i++) {
        const label = (await nav.nth(i).innerText()).trim().split('\n')[0];
        await nav.nth(i).click();
        await page.waitForTimeout(120);
        const info = await page.evaluate(() => {
          const sec = [...document.querySelectorAll('#settingsModal .settings-section')].find((s) => s.getBoundingClientRect().height > 0);
          if (!sec) return null;
          let rows = 0, ctl = 0;
          for (let s = sec.nextElementSibling; s && !s.classList.contains('settings-section'); s = s.nextElementSibling) { rows++; ctl += s.querySelectorAll('input,select,textarea,button').length; }
          return { title: sec.textContent.trim().slice(0, 30), rows, controls: ctl, overflowX: sec.parentElement ? sec.parentElement.scrollWidth > sec.parentElement.clientWidth + 2 : null };
        });
        sections.push({ label, ...info });
      }
      const values = await page.evaluate(() => ({
        uiScale: document.getElementById('setUiScale')?.value || null,
        speedYt: document.getElementById('setSpeedYoutube')?.value || null,
        dateFormat: document.getElementById('setDateFormat')?.value || null,
        theme: document.getElementById('setTheme')?.value || null,
        layout: document.getElementById('setLayout')?.value || null,
        max: document.getElementById('setMax')?.value || null
      }));
      await page.locator('#settingsCancel').click();
      await page.waitForTimeout(400);
      return { count: n, sections, values };
    });

    await check('AI usage with real entries', async () => {
      await paletteOpen('AI usage');
      await page.waitForTimeout(1200);
      await shot('06-ai-usage-real');
      const info = await page.evaluate(() => {
        const m = document.getElementById('fxModal');
        return {
          vis: !!m && m.getBoundingClientRect().width > 0,
          selects: m ? m.querySelectorAll('select').length : 0,
          rows: m ? m.querySelectorAll('tr, .aiu-row').length : 0,
          text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 180)
        };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (!info.vis) throw new Error('AI usage not visible');
      return info;
    });

    await check('memory usage with real process list', async () => {
      await paletteOpen('Memory usage');
      await page.waitForTimeout(1400);
      await shot('07-memory-real');
      const info = await page.evaluate(() => {
        const m = document.getElementById('memModal');
        return {
          vis: !!m && m.getBoundingClientRect().width > 0,
          rows: m ? m.querySelectorAll('.mem-row, tr').length : 0,
          text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
          overflowX: m ? m.scrollWidth > m.clientWidth + 2 : null
        };
      });
      if (!info.vis) throw new Error('memory panel not visible');
      return info;
    });

    await check('memory pop-out window', async () => {
      const before = app.windows().length;
      await page.evaluate(() => document.getElementById('memPop')?.click());
      await page.waitForTimeout(1800);
      const wins = app.windows();
      if (wins.length <= before) throw new Error('no pop-out');
      const w = wins[wins.length - 1];
      const info = await w.evaluate(() => ({ title: document.title, w: document.body.clientWidth, h: document.body.scrollHeight, bodyX: document.body.scrollWidth > document.body.clientWidth + 1, text: String(document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 100) }));
      await w.screenshot({ path: path.join(OUT, '08-memory-popout-real.png'), animations: 'disabled' }).catch(() => {});
      report.screens.push('08-memory-popout-real');
      await w.close();
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
      return info;
    });

    await check('resource activity + network health', async () => {
      await paletteOpen('Resource activity');
      await page.waitForTimeout(1000);
      await shot('09-resource-real');
      const res = await page.evaluate(() => {
        const m = document.getElementById('perfResources');
        return { vis: !!m && m.getBoundingClientRect().width > 0, rows: m ? m.querySelectorAll('.mem-row, tr').length : 0, text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 120) };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      await paletteOpen('Network health');
      await page.waitForTimeout(1500);
      await shot('10-network-real');
      const net = await page.evaluate(() => {
        const m = document.getElementById('netModal');
        return { vis: !!m && m.getBoundingClientRect().width > 0, canvases: m ? m.querySelectorAll('canvas,svg').length : 0, text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 140) };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      return { res, net };
    });

    await check('media queue + playlists', async () => {
      await page.evaluate(() => document.getElementById('playQueueOpenBtn').click());
      await page.waitForTimeout(800);
      await shot('11-media-queue-real');
      const q = await page.evaluate(() => {
        const p = document.getElementById('playQueuePanel');
        return { vis: !!p && p.getBoundingClientRect().width > 0, rows: p ? p.querySelectorAll('.pq-row').length : 0, text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 100) };
      });
      await page.evaluate(() => document.getElementById('playQueueClose')?.click());
      await page.waitForTimeout(300);
      await paletteOpen('Playlists');
      await page.waitForTimeout(1000);
      await shot('12-playlists-real');
      const pl = await page.evaluate(() => {
        const m = [...document.querySelectorAll('.modal-backdrop')].find((x) => x.getBoundingClientRect().width > 100 && /playlist/i.test(x.innerText || ''));
        return { vis: !!m, rows: m ? m.querySelectorAll('.pl-row, .playlist-row, tr').length : 0, text: String(m?.innerText || '').replace(/\s+/g, ' ').slice(0, 140) };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      return { q, pl };
    });

    await check('up next + transcript for the restored video', async () => {
      await paletteOpen('Up next');
      await page.waitForTimeout(1500);
      await shot('13-upnext-real');
      const up = await page.evaluate(() => {
        const p = document.getElementById('relatedPanel') || document.querySelector('.related-panel');
        return { vis: !!p && p.getBoundingClientRect().width > 0, rows: p ? p.querySelectorAll('.rel-item, .related-item, .queue-item').length : 0, text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 120) };
      });
      await paletteOpen('Transcript');
      await page.waitForTimeout(2500);
      await shot('14-transcript-real');
      const tr = await page.evaluate(() => {
        const p = document.querySelector('#transcriptPanel, .transcript-panel');
        return { vis: !!p && p.getBoundingClientRect().width > 0, rows: p ? p.querySelectorAll('.tr-row, .transcript-row, .tr-line').length : 0, text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 120) };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      return { up, tr };
    });

    await check('chat panel with real chat', async () => {
      await page.evaluate(() => {
        const b = document.getElementById('chatToggleBtn') || document.querySelector('[data-act="chat"]');
        if (b) b.click();
      });
      await page.waitForTimeout(2500);
      await shot('15-chat-real');
      const info = await page.evaluate(() => {
        const p = document.getElementById('chatPanel');
        const rows = p ? p.querySelectorAll('.chat-row, .chat-line, .msg').length : 0;
        return { vis: !!p && p.getBoundingClientRect().width > 0, rows, text: String(p?.innerText || '').replace(/\s+/g, ' ').slice(0, 160) };
      });
      return info;
    });

    await check('caption collision probe on the shipped build', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        if (!d || !d.captionCollisionMeasure) return { unavailable: true };
        const fr = document.querySelector('.screen-frame[data-slot="0"]') || document.querySelector('.screen-frame');
        if (!fr) return { noFrame: true };
        const strip = document.createElement('div');
        strip.className = 'deck-chapters';
        strip.style.cssText = 'height:38px;width:100%;display:block;';
        fr.appendChild(strip);
        d.captionCollisionSet(true);
        const on = d.captionCollisionMeasure(0);
        const attr = fr.getAttribute('data-caption-avoid');
        const px = fr.style.getPropertyValue('--caption-avoid-px');
        d.captionCollisionSet(false);
        strip.remove();
        return { clearance: on && on.clearancePx, attr, px, hasLiveCaptions: !!fr.querySelector('.deck-live-captions') };
      });
      return r;
    });

    await check('more menu (real 119-item panel)', async () => {
      await page.evaluate(() => document.getElementById('moreBtn').click());
      await page.waitForTimeout(500);
      await shot('16-more-menu-real');
      const info = await page.evaluate(() => {
        const m = document.getElementById('moreMenu');
        const b = document.getElementById('moreBtn');
        return {
          open: m.classList.contains('open'),
          focus: document.activeElement?.id || '',
          items: [...m.querySelectorAll('button')].filter((x) => x.getBoundingClientRect().height > 0).length,
          expanded: b.getAttribute('aria-expanded'),
          scrollable: m.scrollHeight > m.clientHeight + 2,
          overflowX: m.scrollWidth > m.clientWidth + 2
        };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      return info;
    });

    await check('narrow stress 520x640 + 150% (real profile)', async () => {
      await page.setViewportSize({ width: 520, height: 640 });
      await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1.5'));
      await page.waitForTimeout(900);
      await shot('17-narrow-real');
      const main = await page.evaluate(() => ({ bodyX: document.body.scrollWidth > document.body.clientWidth + 1, sw: document.body.scrollWidth, cw: document.body.clientWidth }));
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(700);
      await shot('18-narrow-settings-real');
      const settings = await page.evaluate(() => {
        const m = document.querySelector('#settingsModal .modal');
        return { bodyX: document.body.scrollWidth > document.body.clientWidth + 1, modalX: m ? m.scrollWidth > m.clientWidth + 2 : null };
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // header customize dialog (known issue)
      await page.evaluate(() => { if (window.__deck25?.hdrCustomize) window.__deck25.hdrCustomize(); else document.getElementById('hdrCustomizeBtn')?.click(); });
      await page.waitForTimeout(700);
      await shot('19-hdr-customize-narrow');
      const hdr = await page.evaluate(() => {
        const m = [...document.querySelectorAll('.modal')].filter((x) => x.getBoundingClientRect().width > 100).pop();
        return m ? { w: Math.round(m.getBoundingClientRect().width), sw: m.scrollWidth, cw: m.clientWidth, overflow: m.scrollWidth > m.clientWidth + 2 } : null;
      });
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1'));
      await page.setViewportSize({ width: 1706, height: 720 });
      await page.waitForTimeout(600);
      return { main, settings, hdr };
    });

    await check('theme switch on real profile (sand + back)', async () => {
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(600);
      const picked = await page.evaluate(() => {
        const sel = document.getElementById('setTheme');
        const before = sel.value;
        const opt = [...sel.options].find((o) => /sand|light|day/i.test(o.textContent));
        if (!opt) return { error: 'no light theme' };
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return { before, after: opt.value };
      });
      await page.waitForTimeout(600);
      await page.locator('#settingsSave').click();
      await page.waitForTimeout(800);
      await shot('20-theme-sand-real');
      const contrast = await page.evaluate(() => {
        const parse = (c) => { const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
        const lum = (rgb) => { const a = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
        const ratio = (f, b) => { const l1 = lum(f), l2 = lum(b); return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2); };
        const body = getComputedStyle(document.body);
        const bg = parse(body.backgroundColor) || [0, 0, 0];
        return { bg, text: +ratio(parse(body.color) || [230, 230, 230], bg).toFixed(2), theme: document.documentElement.dataset.theme || '' };
      });
      // restore obsidian
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        const sel = document.getElementById('setTheme');
        if (sel) { sel.value = 'obsidian'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      await page.waitForTimeout(300);
      await page.locator('#settingsSave').click();
      await page.waitForTimeout(500);
      return { picked, contrast };
    });

    await check('final DOM audit', async () => page.evaluate(domAudit));

    report.pageErrorsFinal = report.pageErrors.length;
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter((c) => !c.ok);
    console.log('CHECKS', report.checks.length, 'FAILED', failed.length, 'PAGEERRORS', report.pageErrors.length, 'CONSOLE', report.console.length);
    failed.forEach((f) => console.log('FAIL', f.name, '=>', f.error));
    if (report.pageErrors.length) console.log('PAGEERRORS', JSON.stringify(report.pageErrors.slice(0, 5)));
    if (report.console.length) console.log('CONSOLE', JSON.stringify(report.console.slice(0, 5)));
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
