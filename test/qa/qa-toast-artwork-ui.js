'use strict';
// Queue-removal toasts carry artwork: the channel portrait with its platform
// badge (the app-wide dk-avp combo) and the video's own thumbnail. Runs against
// the source app, silently, with a throwaway profile.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/toast-artwork');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const VID = 'toastart001';
const url = 'https://www.youtube.com/watch?v=' + VID;
const TITLE = 'Mount & Blade II: Bannerlord | The Old Realms | The Grand Campaign';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const toast = page.locator('#deckToasts .deck-toast.has-act').last();
  const clearToasts = () => page.evaluate(() => {
    document.querySelectorAll('#deckToasts .deck-toast').forEach(el => el.remove());
    const box = document.getElementById('deckToasts');
    if (box) box.classList.remove('art');
  });

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => {
      localStorage.removeItem('deck_yt_queue_v1');
      localStorage.removeItem('deck_vinfo_v1');
      localStorage.removeItem('deck_avatar_map_v1');
    });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('Removing a queued video shows its thumbnail, channel portrait and platform badge', async () => {
      await page.evaluate(({ url, title, PX }) => {
        window.__deck25.qaVinfoSeed(url, { title, channel: 'Old Realms Archive', durSec: 3420, thumb: PX });
        window.__deck25.avatarCacheSet(url, PX);
        window.__deck25.queuePush(url, title);
        window.__deck25.queueRender();
        window.__deck25.queueToggle(url, title);
      }, { url, title: TITLE, PX });
      await toast.waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(250);
      const shape = await toast.evaluate(el => {
        const thumb = el.querySelector(':scope > img.toast-thumb');
        const combo = el.querySelector('.toast-id.dk-avp');
        const av = combo && combo.querySelector('img.toast-av');
        const badge = combo && combo.querySelector('svg.dk-plat-badge');
        const order = Array.from(el.children).map(n => n.tagName.toLowerCase() + (n.className ? '.' + String(n.className).split(' ')[0] : ''));
        return {
          text: (el.querySelector('.toast-tx') || {}).textContent || '',
          thumbSrc: thumb ? thumb.getAttribute('src') : '',
          thumbLoaded: !!thumb && thumb.complete && thumb.naturalWidth > 0,
          thumbBox: thumb ? { w: Math.round(thumb.getBoundingClientRect().width), h: Math.round(thumb.getBoundingClientRect().height) } : null,
          combo: !!combo,
          avatarSrc: av ? av.getAttribute('src') : '',
          avatarLoaded: !!av && av.complete && av.naturalWidth > 0,
          badge: !!badge,
          badgePlat: badge ? badge.getAttribute('class') : '',
          soloMarks: el.querySelectorAll('.toast-plat').length,
          order,
          hasAct: !!el.querySelector('.toast-act')
        };
      });
      assert.match(shape.text, /^Removed “Mount & Blade II/);
      assert.match(shape.text, /from the Media queue\.$/);
      assert.equal(shape.thumbSrc, PX);
      assert.equal(shape.thumbLoaded, true);
      assert.deepEqual(shape.thumbBox, { w: 64, h: 36 });
      assert.equal(shape.combo, true);
      assert.equal(shape.avatarSrc, PX);
      assert.equal(shape.avatarLoaded, true);
      assert.equal(shape.badge, true);
      assert.match(shape.badgePlat, /dk-plat-youtube/);
      assert.equal(shape.soloMarks, 0, 'the badged portrait is the toast\'s only platform mark');
      assert.deepEqual(shape.order, ['img.toast-thumb', 'span.toast-id', 'span.toast-tx', 'button.toast-act', 'button.toast-x']);
      assert.equal(shape.hasAct, true);
      const stack = await page.evaluate(() => {
        const box = document.getElementById('deckToasts');
        return { art: box.classList.contains('art'), maxWidth: Math.round(box.getBoundingClientRect().width), cap: getComputedStyle(box).maxWidth };
      });
      assert.equal(stack.art, true);
      assert.ok(stack.maxWidth > 360, 'an artwork toast widens the stack: ' + JSON.stringify(stack));
      await toast.screenshot({ path: path.join(OUT, 'queue-removal-artwork.png'), animations: 'disabled' });
    });

    await check('Undo restores the item and the stack returns to text width', async () => {
      await toast.locator('.toast-act').click();
      await page.waitForFunction(u => {
        try { return (JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}').items || []).some(q => q.url === u); } catch (_) { return false; }
      }, url);
      await page.waitForTimeout(450);
      const stack = await page.evaluate(() => {
        const box = document.getElementById('deckToasts');
        return { art: box.classList.contains('art'), cap: getComputedStyle(box).maxWidth };
      });
      assert.equal(stack.art, false);
      assert.equal(stack.cap, '360px');
    });

    await check('A plain status toast stays text-only', async () => {
      await clearToasts();
      await page.evaluate(() => window.__deck25.toast('Queue item restored.', 'info'));
      const plain = page.locator('#deckToasts .deck-toast').last();
      await plain.waitFor({ state: 'visible', timeout: 5000 });
      const shape = await plain.evaluate(el => ({
        thumb: el.querySelectorAll('.toast-thumb').length,
        combo: el.querySelectorAll('.toast-id').length,
        order: Array.from(el.children).map(n => n.tagName.toLowerCase())
      }));
      assert.deepEqual(shape, { thumb: 0, combo: 0, order: ['span', 'button'] });
      assert.equal(await page.evaluate(() => document.getElementById('deckToasts').classList.contains('art')), false);
    });

    await check('Media identity keeps channel portraits out of the thumbnail slot', async () => {
      await page.evaluate(() => {
        window.__deck25.qaVinfoSeed('https://www.youtube.com/@oldrealms', { title: 'Old Realms Archive', thumb: 'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg' });
      });
      const ids = await page.evaluate(() => ({
        channel: window.__deck25.toastMediaIdentity('https://www.youtube.com/@oldrealms', null),
        videoNoThumb: window.__deck25.toastMediaIdentity('https://www.youtube.com/watch?v=novidthumb1', null)
      }));
      assert.equal(ids.channel.thumb, '', 'a channel notice never repeats its portrait as artwork');
      assert.equal(ids.channel.platform, 'youtube');
      assert.equal(ids.videoNoThumb.thumb, 'https://i.ytimg.com/vi/novidthumb1/mqdefault.jpg');
      assert.equal(ids.videoNoThumb.platform, 'youtube');
    });

    await check('A removal with no cached thumbnail still renders and never leaves a broken image', async () => {
      await clearToasts();
      await page.evaluate(() => {
        const u = 'https://www.youtube.com/watch?v=noartwork01';
        window.__deck25.queuePush(u, 'No artwork on file');
        window.__deck25.queueRender();
        window.__deck25.queueToggle(u, 'No artwork on file');
      });
      const broken = page.locator('#deckToasts .deck-toast.has-act').last();
      await broken.waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(1500);
      const shape = await broken.evaluate(el => ({
        combo: !!el.querySelector('.toast-id.dk-avp'),
        thumbs: el.querySelectorAll('img.toast-thumb').length,
        broken: Array.from(el.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).length,
        text: (el.querySelector('.toast-tx') || {}).textContent || ''
      }));
      assert.match(shape.text, /No artwork on file/);
      assert.equal(shape.combo, true);
      assert.equal(shape.broken, 0, 'an unloadable still frame is removed, never left broken');
      assert.ok(shape.thumbs <= 1);
    });

    await check('No page errors', async () => { assert.deepEqual(errors, []); });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('Toast artwork QA passed ' + checks.length + ' checks.');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
  }
})().catch(error => { console.error(error); process.exit(1); });
