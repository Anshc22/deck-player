'use strict';
require('./lib/silent-electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'watch-history-details');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-wh-details-'));
  let app;
  let pageErrors = [];
  const checks = [];
  const assert = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, detail: detail || '' });
    console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  };
  try {
    const launched = await launch({ profile: userData });
    app = launched.app;
    const page = launched.page;
    pageErrors = launched.errors || [];
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => !!window.__deck25 && typeof window.__deck25.historyOpen === 'function', { timeout: 25000 });

    // Seed realistic navigated website pages (including legacy entries with missing/generic titles) + media entry
    await page.evaluate(() => {
      const now = Date.now();
      const pages = {
        'https://www.youtube.com/@LinusTechTips/videos': {
          url: 'https://www.youtube.com/@LinusTechTips/videos',
          title: 'Linus Tech Tips - YouTube',
          channel: 'Linus Tech Tips',
          first: now - 120000,
          last: now - 60000,
          visits: 2
        },
        'https://www.youtube.com/results?search_query=electron+browser+history': {
          url: 'https://www.youtube.com/results?search_query=electron+browser+history',
          title: 'https://www.youtube.com/results?search_query=electron+browser+history',
          first: now - 180000,
          last: now - 90000,
          visits: 1
        },
        'https://www.youtube.com/feed/subscriptions': {
          url: 'https://www.youtube.com/feed/subscriptions',
          title: 'YouTube',
          first: now - 240000,
          last: now - 100000,
          visits: 1
        },
        'https://www.twitch.tv/shroud/videos': {
          url: 'https://www.twitch.tv/shroud/videos',
          title: 'shroud - Videos - Twitch',
          first: now - 300000,
          last: now - 110000,
          visits: 1
        },
        'https://x.com/electronjs/status/189999999999': {
          url: 'https://x.com/electronjs/status/189999999999',
          title: '',
          first: now - 360000,
          last: now - 120000,
          visits: 1
        },
        'https://www.reddit.com/r/electronjs/comments/abc123/history_ui/': {
          url: 'https://www.reddit.com/r/electronjs/comments/abc123/history_ui/',
          title: 'History UI discussion : electronjs',
          first: now - 420000,
          last: now - 130000,
          visits: 1
        }
      };
      localStorage.setItem('deck_websites_v1', JSON.stringify({ pages, sites: {}, modes: {} }));
    });

    // Reload so websiteData loads cleanly from localStorage
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__deck25 && typeof window.__deck25.historyOpen === 'function', { timeout: 25000 });

    const verifyPass = async (label) => {
      await page.evaluate(() => window.__deck25.historyOpen({ q: '', plat: 'all', date: 'all' }));
      await page.waitForSelector('#histSearchModal.open .hs-row', { timeout: 10000 });
      const rows = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#histSearchModal .hs-row')).map(r => {
          const ic = r.querySelector('.hs-main .hs-url-ic');
          return {
            url: r.dataset.tipUrl || '',
            title: r.querySelector('.hs-main b')?.textContent?.trim() || '',
            chan: r.querySelector('.hs-main .hs-chan')?.textContent?.trim() || '',
            inlineUrlText: r.querySelector('.hs-main .hs-url')?.textContent?.trim() || '',
            hasUrlIcon: !!ic && !!ic.querySelector('svg'),
            iconTip: ic?.getAttribute('data-tip') || '',
            iconDisplayUrl: ic?.dataset?.displayUrl || '',
            tooltip: r.title || ''
          };
        });
      });
      assert(`${label}: rendered 6 history rows`, rows.length === 6, `got ${rows.length}`);
      assert(`${label}: no row shows generic 'video' title`, rows.every(r => r.title.toLowerCase() !== 'video' && r.title.length > 0), JSON.stringify(rows.map(r => r.title)));
      assert(`${label}: no inline raw URL text rendered in rows`, rows.every(r => !r.inlineUrlText), JSON.stringify(rows.map(r => r.inlineUrlText)));
      assert(`${label}: every row has compact link icon with full URL in hover tip`, rows.every(r => r.hasUrlIcon && r.iconTip.includes(r.url)), JSON.stringify(rows.map(r => ({ hasUrlIcon: r.hasUrlIcon, iconTip: r.iconTip }))));
      const ltt = rows.find(r => r.url.includes('@LinusTechTips'));
      assert(`${label}: YouTube channel page shows channel + icon hover path`, !!ltt && ltt.chan === 'Linus Tech Tips' && ltt.iconDisplayUrl === 'youtube.com/@LinusTechTips/videos', JSON.stringify(ltt));
      const searchRow = rows.find(r => r.url.includes('search_query='));
      assert(`${label}: YouTube search page shows synthesized title + Search section + icon hover path`, !!searchRow && /electron browser history/i.test(searchRow.title) && /Search:/i.test(searchRow.chan) && searchRow.iconDisplayUrl.includes('results?search_query='), JSON.stringify(searchRow));
      const subsRow = rows.find(r => r.url.includes('/feed/subscriptions'));
      assert(`${label}: YouTube subscriptions page shows Subscriptions + icon hover path`, !!subsRow && /Subscriptions/i.test(subsRow.title) && subsRow.chan === 'Subscriptions' && subsRow.iconDisplayUrl === 'youtube.com/feed/subscriptions', JSON.stringify(subsRow));
      const twRow = rows.find(r => r.url.includes('twitch.tv/shroud/videos'));
      assert(`${label}: Twitch videos page shows channel + icon hover path`, !!twRow && twRow.chan === 'shroud' && twRow.iconDisplayUrl === 'twitch.tv/shroud/videos', JSON.stringify(twRow));
      const xRow = rows.find(r => r.url.includes('x.com/electronjs'));
      assert(`${label}: X status page shows @handle + icon hover path`, !!xRow && xRow.chan === '@electronjs' && xRow.iconDisplayUrl.includes('x.com/electronjs/status/'), JSON.stringify(xRow));
      const rdRow = rows.find(r => r.url.includes('reddit.com/r/electronjs'));
      assert(`${label}: Reddit page shows r/subreddit + icon hover path`, !!rdRow && rdRow.chan === 'r/electronjs' && rdRow.iconDisplayUrl.includes('reddit.com/r/electronjs/'), JSON.stringify(rdRow));

      // Verify hovering the link icon displays the full URL in Deck's floating tooltip
      const firstIcon = page.locator('#histSearchModal .hs-row .hs-url-ic').first();
      await firstIcon.hover();
      await page.waitForTimeout(180);
      const hoverTip = await page.evaluate(() => {
        const el = document.getElementById('deckFloatTip');
        return { shown: !!el && el.classList.contains('show'), text: el?.textContent?.trim() || '' };
      });
      assert(`${label}: hovering link icon shows floating tooltip with full URL`, hoverTip.shown && hoverTip.text.includes('https://'), JSON.stringify(hoverTip));

      if (label === 'initial') {
        await page.screenshot({ path: path.join(OUT_DIR, '02-watch-history-url-hover.png') });
      }

      // Clicking link icon copies without loading/closing the modal
      await firstIcon.click();
      await page.waitForTimeout(120);
      const afterClick = await page.evaluate(() => ({
        modalOpen: !!document.getElementById('histSearchModal')?.classList.contains('open'),
        copied: !!document.querySelector('#histSearchModal .hs-row .hs-url-ic.copied')
      }));
      assert(`${label}: clicking link icon copies without closing history`, afterClick.modalOpen && afterClick.copied, JSON.stringify(afterClick));

      // Move mouse away to dismiss tooltip before clean screenshot
      await page.mouse.move(10, 10);
      await page.waitForTimeout(120);
      if (label === 'initial') {
        await page.screenshot({ path: path.join(OUT_DIR, '01-watch-history-url-icons.png') });
      }

      // Verify searching by URL path / channel still works
      await page.fill('#hsQ', 'LinusTechTips');
      await page.waitForTimeout(250);
      const filteredCount = await page.locator('#histSearchModal .hs-row').count();
      assert(`${label}: search by channel handle filters to 1 row`, filteredCount === 1, `got ${filteredCount}`);
      await page.fill('#hsQ', '');
      await page.waitForTimeout(250);
    };

    await verifyPass('initial');

    // Verify sibling surface: URL bar suggestions show compact link icons (no inline raw URL text) + hover tooltip
    await page.evaluate(() => {
      document.getElementById('histSearchModal')?.classList.remove('open');
      localStorage.setItem('deck_url_history', JSON.stringify([
        'https://www.youtube.com/@LinusTechTips/videos',
        'https://www.twitch.tv/shroud/videos'
      ]));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__deck25 && typeof window.__deck25.historyOpen === 'function', { timeout: 25000 });
    await page.locator('#urlInput').focus();
    await page.waitForSelector('#urlSuggest:not([hidden]) .us-row', { timeout: 10000 });
    const suggestState = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#urlSuggest .us-row')).map(r => ({
        urlText: r.querySelector('.us-url')?.textContent?.trim() || '',
        hasIcon: !!r.querySelector('.us-url-ic svg'),
        tip: r.querySelector('.us-url-ic')?.getAttribute('data-tip') || ''
      }));
    });
    assert('url-suggest: rows hide inline URL text and show hover link icon', suggestState.length >= 2 && suggestState.every(r => !r.urlText && r.hasIcon && r.tip.includes('https://')), JSON.stringify(suggestState));
    await page.locator('#urlSuggest .us-row .us-url-ic').first().hover();
    await page.waitForTimeout(180);
    const sugTip = await page.evaluate(() => {
      const el = document.getElementById('deckFloatTip');
      return { shown: !!el && el.classList.contains('show'), text: el?.textContent?.trim() || '' };
    });
    assert('url-suggest: hovering link icon shows full URL tooltip', sugTip.shown && sugTip.text.includes('https://'), JSON.stringify(sugTip));
    await page.screenshot({ path: path.join(OUT_DIR, '03-url-suggest-hover-icon.png') });
    await page.mouse.move(10, 10);

    // Hard reload & re-verify Watch History
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__deck25 && typeof window.__deck25.historyOpen === 'function', { timeout: 25000 });
    await verifyPass('after-reload');

    assert('zero page errors', pageErrors.length === 0, pageErrors.join('; '));
    const failed = checks.filter(c => !c.ok);
    console.log(`\nSUMMARY: ${checks.length - failed.length}/${checks.length} passed`);
    if (failed.length) process.exitCode = 1;
  } finally {
    if (app) await app.close().catch(() => {});
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch(err => { console.error(err); process.exit(1); });
