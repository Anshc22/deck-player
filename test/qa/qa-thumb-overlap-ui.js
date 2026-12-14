'use strict';
// Universal watched toggle must never sit on top of a thumbnail's own
// corner control (add "+", close "x", selection tick) on any surface.
// Silent Electron only; the cards are exact markup copies of the real ones.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/thumb-overlap');
const PROFILE = path.join(OUT, 'profile');
const thumb = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#1f3b2d"/><text x="26" y="148" font-family="sans-serif" font-size="42" fill="#e8f5e9">IPO RANKING</text></svg>');
const thumbB64 = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#1f3b2d"/><text x="26" y="148" font-family="sans-serif" font-size="42" fill="#e8f5e9">IPO RANKING</text></svg>').toString('base64');
const URL_ = 'https://www.youtube.com/watch?v=lR931Iz8Z6U';
const card = (key, cls, urlAttr, body) =>
  '<div class="' + cls + '" data-qa-card="' + key + '" ' + urlAttr + '="' + URL_ + '" draggable="true" style="width:240px;flex:0 0 240px">' + body + '</div>';
const cards = {
  'vb-card': card('vb-card', 'vod-card vb-card', 'data-tip-url',
    '<div class="vb-thumb"><img src="' + thumb + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block">' +
    '<span class="vb-dur">10:59</span><span class="vb-new">NEW</span></div>' +
    '<div class="vod-meta"><div class="vod-title">IPO Ranking - Monomark Engineering VS Encube Ethical</div><div class="vod-sub">86.9K views · 2d ago</div></div>' +
    '<button type="button" class="vb-add" data-qa-add="vb-card" style="opacity:1" title="Add to Media library">＋</button>'),
  'vb-live-card': card('vb-live-card', 'vb-live-card', 'data-url',
    '<div class="vb-live-thumb"><img src="' + thumb + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block">' +
    '<button type="button" class="vb-add" data-qa-add="vb-live-card" style="opacity:1" title="Add to Media library">＋</button></div>' +
    '<div class="vb-live-state"><span class="vb-live-tag">● LIVE · 1.2K watching</span></div>' +
    '<div class="vb-live-meta"><b>IPO Ranking</b><em>Finance</em></div>'),
  'continue-card': card('continue-card', 'continue-card', 'data-url',
    '<img class="cc-thumb" src="' + thumb + '" alt="" style="width:100%;height:auto;display:block">' +
    '<button type="button" class="cc-x" data-qa-add="continue-card" style="opacity:1" title="Remove">×</button>' +
    '<span class="cc-label">IPO Ranking</span>'),
  'cat-card': card('cat-card', 'cat-card on', 'data-url',
    '<img class="cat-th" src="' + thumb + '" alt="" style="width:100%;height:auto;display:block">' +
    '<i class="cat-ck" data-qa-add="cat-card" aria-hidden="true">✓</i>' +
    '<b class="cat-name">IPO Ranking</b>')
};
(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const failures = [], checks = [];
  const check = async (name, run) => {
    try { await run(); checks.push(name); console.log('PASS ' + name); }
    catch (e) { failures.push({ name, error: e.stack }); console.log('FAIL ' + name + ': ' + e.message); }
  };
  try {
    await page.setViewportSize({ width: 1100, height: 720 });
    await page.evaluate((html) => {
      document.querySelector('.deck')?.style.setProperty('visibility', 'hidden', 'important');
      const box = document.createElement('div');
      box.id = 'qaThumbSurfaces';
      box.style.cssText = 'position:fixed;left:24px;top:64px;z-index:2147483001;display:flex;flex-wrap:wrap;gap:18px;padding:16px;background:#101318;border:1px solid #333;border-radius:10px';
      box.innerHTML = Object.values(html).join('');
      document.body.appendChild(box);
    }, cards);
    await page.waitForFunction(() => document.querySelectorAll('#qaThumbSurfaces .vb-thumb img, #qaThumbSurfaces .vb-live-thumb img, #qaThumbSurfaces .cc-thumb, #qaThumbSurfaces .cat-th').length === 4);
    for (const key of Object.keys(cards)) {
      await check(key + ': watched toggle sits beside the card control', async () => {
        await page.evaluate((k) => {
          const card = document.querySelector('[data-qa-card="' + k + '"]');
          const img = card.querySelector('img');
          window.__deck25.thumbWatch.showForEl(img);
        }, key);
        await page.waitForFunction(() => document.getElementById('deckThumbWatchBtn')?.classList.contains('show'));
        const m = await page.evaluate((k) => {
          const card = document.querySelector('[data-qa-card="' + k + '"]');
          const t = document.getElementById('deckThumbWatchBtn');
          const add = card.querySelector('[data-qa-add]');
          const tr = t.getBoundingClientRect(), ar = add.getBoundingClientRect();
          const overlap = !(tr.right <= ar.left || tr.left >= ar.right || tr.bottom <= ar.top || tr.top >= ar.bottom);
          const hit = document.elementFromPoint(ar.left + ar.width / 2, ar.top + ar.height / 2);
          const img = card.querySelector('img');
          const ir = img.getBoundingClientRect();
          const inside = tr.left >= ir.left - 1 && tr.right <= ir.right + 1 && tr.top >= ir.top - 1 && tr.bottom <= ir.bottom + 1;
          return { overlap, hitAdd: add === hit || add.contains(hit), inside, toggle: [tr.left, tr.top, tr.width, tr.height], add: [ar.left, ar.top, ar.width, ar.height] };
        }, key);
        assert.equal(m.overlap, false, key + ': toggle overlaps the corner control ' + JSON.stringify(m));
        assert.equal(m.hitAdd, true, key + ': the corner control is not clickable at its centre ' + JSON.stringify(m));
        assert.equal(m.inside, true, key + ': toggle left its thumbnail ' + JSON.stringify(m));
        await page.screenshot({ path: path.join(OUT, key + '.png') });
      });
      await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
      await page.waitForTimeout(180);
    }
    // ——— Real surface: the VOD browser's own generated card markup ———
    await check('real VOD browser card: toggle clears the ＋ button', async () => {
      const yt = require('../fixtures/youtube-playlists/videos.json').items[0];
      await page.evaluate(() => localStorage.setItem('deck_favorites_v1', JSON.stringify([
        { url: 'https://www.youtube.com/@A24', label: 'A24', kind: 'youtube-channel' }
      ])));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
      await page.setViewportSize({ width: 1400, height: 950 });
      await page.evaluate(() => { window.DeckStartup.all(); document.getElementById('vodBrowserBtn').click(); });
      await page.waitForSelector('#vodBrowser.open');
      await page.evaluate((item) => {
        window.__deck25.vbDeckSet({
          platform: 'all', channel: 'favorites', tab: 'all', range: 'all', sort: 'date', q: '',
          onlyNew: false, favOnly: false, durFilter: 'all', viewsMin: 0, hideWatched: false,
          items: [item], done: true, loading: false, err: '', page: 0, gen: 900000778
        });
        window.__deck25.vbFilterRefresh();
      }, { ...yt, thumb, plat: 'youtube', chId: '@A24', chName: 'A24' });
      await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length === 1, null, { timeout: 20000 });
      await page.locator('#vodBrowser .vb-card .vb-thumb').first().hover();
      await page.waitForFunction(() => document.getElementById('deckThumbWatchBtn')?.classList.contains('show'));
      const m = await page.evaluate(() => {
        const c = document.querySelector('#vodBrowser .vb-card');
        const t = document.getElementById('deckThumbWatchBtn');
        const add = c.querySelector('.vb-add');
        const tr = t.getBoundingClientRect(), ar = add.getBoundingClientRect();
        const overlap = !(tr.right <= ar.left || tr.left >= ar.right || tr.bottom <= ar.top || tr.top >= ar.bottom);
        const hit = document.elementFromPoint(ar.left + ar.width / 2, ar.top + ar.height / 2);
        const vr = c.querySelector('.vb-thumb').getBoundingClientRect();
        const inside = tr.left >= vr.left - 1 && tr.right <= vr.right + 1 && tr.top >= vr.top - 1 && tr.bottom <= vr.bottom + 1;
        const controls = [...c.querySelectorAll('button, a[href], input[type="checkbox"], [role="button"]')].map(el => {
          const b = el.getBoundingClientRect();
          return { cls: el.className || el.tagName, box: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] };
        });
        return { overlap, hitAdd: add === hit || add.contains(hit), inside, toggle: [tr.left, tr.top], add: [ar.left, ar.top, ar.width, ar.height], thumb: [vr.width, vr.height], controls };
      });
      assert.equal(m.overlap, false, 'real VOD card: toggle overlaps the ＋ button ' + JSON.stringify(m));
      assert.equal(m.hitAdd, true, 'real VOD card: ＋ is not clickable at its centre ' + JSON.stringify(m));
      assert.equal(m.inside, true, 'real VOD card: toggle left the thumbnail ' + JSON.stringify(m));
      await page.screenshot({ path: path.join(OUT, 'real-vod-browser.png') });
    });

    // ——— Media library row (#queueList .queue-item) ———
    await check('Media library row shows the toggle clear of its controls', async () => {
      await page.evaluate(() => document.querySelector('#vodBrowser .vb-close')?.click());
      await page.waitForFunction(() => !document.querySelector('#vodBrowser')?.classList.contains('open'));
      await page.evaluate(({ u, th }) => {
        window.__deck25.qaVinfoSeed(u, { title: 'QA Library Row', channel: 'A24', durSec: 213, thumb: th });
        window.__deck25.queueAdd(u, 'QA Library Row');
        window.__deck25.queueRender();
        if (document.body.classList.contains('queue-hidden')) document.getElementById('queueToggleBtn').click();
      }, { u: URL_, th: thumbB64 });
      await page.waitForSelector('#queueList .queue-item .q-thumb', { timeout: 20000 });
      await page.waitForTimeout(250);
      await page.locator('#queueList .queue-item .q-thumb').first().hover();
      await page.waitForFunction(() => document.getElementById('deckThumbWatchBtn')?.classList.contains('show'), null, { timeout: 5000 });
      // The row can repaint under a stationary cursor (metadata paint,
      // windowed list) and its own actions only accept clicks while the row is
      // :hover. Re-assert the hover, then wait until the toggle has tracked the
      // thumbnail for two frames before measuring.
      await page.waitForTimeout(120);
      // A floating preview can sit over the cursor, which drops the row's
      // :hover state and makes its actions pointer-events:none. Focus keeps
      // the same :focus-within interactive state without moving the pointer.
      await page.evaluate(() => document.querySelector('#queueList .queue-item')?.focus({ preventScroll: true }));
      await page.waitForFunction(() => new Promise((resolve) => {
        let last = '', stable = 0;
        const tick = () => {
          const t = document.getElementById('deckThumbWatchBtn');
          const th = document.querySelector('#queueList .queue-item .q-thumb');
          if (!t || !th || !t.classList.contains('show')) return resolve(false);
          const tr = t.getBoundingClientRect(), ir = th.getBoundingClientRect();
          const inside = tr.left >= ir.left - 1 && tr.right <= ir.right + 1 && tr.top >= ir.top - 1 && tr.bottom <= ir.bottom + 1;
          const key = [tr.left, tr.top, tr.width, tr.height, ir.left, ir.top, ir.width, ir.height].map(Math.round).join(',');
          stable = inside && key === last ? stable + 1 : 0;
          last = key;
          if (stable >= 2) return resolve(true);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }), null, { timeout: 2000 });
      try {
      const m = await page.evaluate(() => {
        const row = document.querySelector('#queueList .queue-item');
        const t = document.getElementById('deckThumbWatchBtn');
        const th = row.querySelector('.q-thumb');
        const tr = t.getBoundingClientRect(), ir = th.getBoundingClientRect();
        const inside = tr.left >= ir.left - 1 && tr.right <= ir.right + 1 && tr.top >= ir.top - 1 && tr.bottom <= ir.bottom + 1;
        const hitIn = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        const ctrls = [...row.querySelectorAll('button, a[href], input[type="checkbox"], [role="button"]')].filter(el => hitIn(el.getBoundingClientRect(), ir));
        const overlap = ctrls.some(el => hitIn(tr, el.getBoundingClientRect()));
        const rm = [...row.querySelectorAll('button')].find(b => /remove/i.test(b.title));
        const rb = rm && rm.getBoundingClientRect();
        const hit = rb ? document.elementFromPoint(rb.left + rb.width / 2, rb.top + rb.height / 2) : null;
        return { inside, overlap, rmClickable: !!rm && (hit === rm || rm.contains(hit)), hitTag: hit ? (hit.id || hit.className || hit.tagName) : null, toggle: [Math.round(tr.left), Math.round(tr.top)], thumb: [Math.round(ir.left), Math.round(ir.top), Math.round(ir.width), Math.round(ir.height)], controlsNearThumb: ctrls.length };
      });
      assert.equal(m.overlap, false, 'library row: toggle overlaps a row control ' + JSON.stringify(m));
      assert.equal(m.inside, true, 'library row: toggle left the thumbnail ' + JSON.stringify(m));
      assert.equal(m.rmClickable, true, 'library row: remove button is not clickable ' + JSON.stringify(m));
      await page.screenshot({ path: path.join(OUT, 'library-row.png') });
      } finally {
      await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
      await page.waitForTimeout(180);
      }
    });

    // ——— Media queue popup row (#playQueueModal .pq-row) ———
    await check('Media queue row shows the toggle clear of its controls', async () => {
      await page.evaluate((u) => {
        window.DeckPlayQueue.add(u, 'QA Media Queue Row', { silent: true });
        window.DeckPlayQueue.open();
        window.DeckPlayQueue.setCollapsed(false);
      }, URL_);
      await page.waitForSelector('#playQueueModal.open .pq-row .pq-thumb', { timeout: 20000 });
      await page.waitForTimeout(200);
      await page.locator('#playQueueModal .pq-row .pq-thumb').first().hover({ position: { x: 8, y: 12 } });
      await page.waitForFunction(() => document.getElementById('deckThumbWatchBtn')?.classList.contains('show'), null, { timeout: 5000 });
      const m = await page.evaluate(() => {
        const row = document.querySelector('#playQueueModal .pq-row');
        const t = document.getElementById('deckThumbWatchBtn');
        const th = row.querySelector('.pq-thumb');
        const tr = t.getBoundingClientRect(), ir = th.getBoundingClientRect();
        const inside = tr.left >= ir.left - 1 && tr.right <= ir.right + 1 && tr.top >= ir.top - 1 && tr.bottom <= ir.bottom + 1;
        const hitIn = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        // The whole row body is one play <button>, so the thumbnail's own
        // ancestor is expected under the toggle; only sibling controls count.
        const ctrls = [...row.querySelectorAll('button, a[href], input[type="checkbox"], [role="button"]')].filter(el => !el.contains(th) && hitIn(el.getBoundingClientRect(), ir));
        const overlap = ctrls.some(el => hitIn(tr, el.getBoundingClientRect()));
        const rm = [...row.querySelectorAll('button')].find(b => /remove from media queue/i.test(b.title));
        const rb = rm && rm.getBoundingClientRect();
        const hit = rb ? document.elementFromPoint(rb.left + rb.width / 2, rb.top + rb.height / 2) : null;
        return { inside, overlap, rmClickable: !!rm && (hit === rm || rm.contains(hit)), toggle: [Math.round(tr.left), Math.round(tr.top)], thumb: [Math.round(ir.left), Math.round(ir.top), Math.round(ir.width), Math.round(ir.height)], controlsNearThumb: ctrls.length };
      });
      assert.equal(m.overlap, false, 'media queue row: toggle overlaps a row control ' + JSON.stringify(m));
      assert.equal(m.inside, true, 'media queue row: toggle left the thumbnail ' + JSON.stringify(m));
      assert.equal(m.rmClickable, true, 'media queue row: remove button is not clickable ' + JSON.stringify(m));
      await page.screenshot({ path: path.join(OUT, 'media-queue-row.png') });
    });
    assert.deepEqual(errors, [], 'renderer errors: ' + errors.join('\n'));
    console.log('checks:', checks.length, 'failures:', failures.length, 'out:', OUT);
  } finally {
    await app.close();
  }
  if (failures.length) { for (const f of failures) console.error(f.name + '\n' + f.error); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
