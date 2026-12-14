'use strict';
// AI media context fields: video stats, live uptime/viewers, queue position,
// channel recent uploads/average views/subscriber movement, rewatch metadata.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-context-fields');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const url = 'https://www.youtube.com/watch?v=fields00001';
  const channelId = 'UCabcdefghijklmnopqrstuv';
  const now = Date.now();

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(({ url, channelId, now }) => {
      const id = 'fields00001';
      window.__deck25.qaVinfoSeed(url, {
        title: 'Context Fields', channel: 'Test Channel', channelId,
        channelDesc: 'A channel about testing.', thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg',
        likes: 1234, commentCount: 56, views: 78900, pubMs: now - 86400000, durSec: 600
      });
      window.__deck25.qaChanPrevSeed(url, {
        ok: true, platform: 'youtube', name: 'Test Channel', desc: 'A channel about testing.', subs: 1200,
        latest: [
          { title: 'Recent A', url: 'https://www.youtube.com/watch?v=a', ts: now - 86400000, views: 1000, dur: 600 },
          { title: 'Recent B', url: 'https://www.youtube.com/watch?v=b', ts: now - 2 * 86400000, views: 2000, dur: 700 },
          { title: 'Recent C', url: 'https://www.youtube.com/watch?v=c', ts: now - 3 * 86400000, views: 3000, dur: 800 }
        ]
      });
      const watch = { ['yt:' + id]: { first: now - 7 * 86400000, last: now - 3600000, max: 300, dur: 600, plays: 3, label: 'Context Fields' } };
      localStorage.setItem('deck_watched_v1', JSON.stringify(watch));
      localStorage.setItem('deck_ai_chan_trend_v1', JSON.stringify({ ['youtube:' + channelId]: { subs: 1000, at: now - 7 * 3600e3 } }));
      window.__deck25.liveStatusSet(url, 'on');
      window.__deck25.liveStartNote(url, now - 45 * 60000);
      window.__deck25.lvSet(url, 4321, 'Testing');
      window.__deck25.queuePush(url, 'Context Fields');
      window.__deck25.queueRender();
    }, { url, channelId, now });

    const ctx = await page.evaluate(({ url }) => window.__deck25.aiMediaContext({ url }), { url });

    await check('Video stats: views, likes, comments and publish date', async () => {
      assert.equal(ctx.views, 78900);
      assert.equal(ctx.likes, 1234);
      assert.equal(ctx.comments, 56);
      assert.equal(typeof ctx.publishedAt, 'number');
      assert.equal(ctx.durationSeconds, 600);
    });

    await check('Live uptime and current viewers', async () => {
      assert.equal(ctx.viewers, 4321);
      assert.equal(typeof ctx.liveStartedAt, 'number');
      assert.ok(ctx.liveUptimeMinutes >= 44 && ctx.liveUptimeMinutes <= 46, 'uptime ' + ctx.liveUptimeMinutes);
      assert.equal(ctx.live, true);
    });

    await check('Queue position, total and current flag', async () => {
      assert.equal(ctx.queuePosition, 1);
      assert.equal(ctx.queueTotal, 1);
      assert.equal(ctx.queueIsCurrent, true);
    });

    await check('Channel recent uploads and average views', async () => {
      assert.equal(ctx.channelRecent.length, 3);
      assert.equal(ctx.channelRecent[0].title, 'Recent A');
      assert.equal(ctx.channelRecent[0].views, 1000);
      assert.equal(ctx.channelAvgViews, 2000);
    });

    await check('Channel subscriber movement from the previous snapshot', async () => {
      assert.equal(ctx.channelFollowers, 1200);
      assert.equal(ctx.channelSubsDelta, 200);
      assert.equal(typeof ctx.channelSubsSince, 'number');
    });

    await check('Rewatch count and watch dates', async () => {
      assert.equal(ctx.watchSessions, 3);
      assert.equal(typeof ctx.firstWatchedAt, 'number');
      assert.equal(typeof ctx.lastWatchedAt, 'number');
      assert.equal(ctx.progressPercent, 50);
    });

    await check('No page errors', async () => {
      assert.deepEqual(errors, []);
    });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('AI context fields QA passed ' + checks.length + ' checks.');
  } finally {
    await app.close().catch(() => {});
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
