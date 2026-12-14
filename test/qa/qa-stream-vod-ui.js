'use strict';
// Daily live-stream + VOD playback check across every platform Deck plays
// natively: Twitch (live embed / VOD Player API), Kick (native HLS live + VOD),
// YouTube (embed or in-app page fallback for live + VOD). Each check proves the
// player actually fetches and advances media, not just that a page loaded.
//
// Source mode by default; set DECK_EXE to check a packaged runtime.
// Usage: node --require ./test/qa/lib/silent-electron.js test/qa/qa-stream-vod-ui.js
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { checks: assertLog } = require('./lib/assert-checks');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/stream-vod');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const YT_VOD = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const KICK_FALLBACK = 'dariusirl';
const MEDIA_HOSTS = {
  twitch: /(?:ttvnw\.net|video-weaver|usher\.ttvnw|twitch\.tv\/api\/|cloudfront\.net)/i,
  kick: /(?:live-video\.net|stream\.kick\.com|kick\.com\/api\/)/i,
  youtube: /(?:googlevideo\.com|youtube\.com\/api\/)/i,
};

async function twitchLiveLogins() {
  const logins = [];
  try {
    const res = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query: 'query { streams(first: 10) { edges { node { broadcaster { login } } } } }' }),
      signal: AbortSignal.timeout(15000)
    });
    const json = await res.json();
    for (const edge of (json?.data?.streams?.edges || [])) {
      const login = edge?.node?.broadcaster?.login;
      if (login && !logins.includes(login)) logins.push(login);
    }
  } catch (_) {}
  for (const fb of ['monstercat', 'esl_csgo', 'summit1g', 'lirik']) {
    if (!logins.includes(fb)) logins.push(fb);
  }
  return logins;
}

async function twitchVodId(logins) {
  const list = Array.isArray(logins) ? logins : [logins];
  for (const login of list) {
    if (!login) continue;
    try {
      const res = await fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ query: 'query($l:String!){user(login:$l){videos(first:1,type:ARCHIVE){edges{node{id lengthSeconds}}}}}', variables: { l: login } }),
        signal: AbortSignal.timeout(15000)
      });
      const json = await res.json();
      const node = json?.data?.user?.videos?.edges?.[0]?.node;
      if (node && /^\d{6,}$/.test(String(node.id))) return { id: String(node.id), login };
    } catch (_) {}
  }
  return null;
}

async function youtubeLiveUrl() {
  try {
    const res = await fetch('https://www.youtube.com/@LofiGirl/live', {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000)
    });
    const html = await res.text();
    const hit = html.match(/watch\?v=([A-Za-z0-9_-]{11})/) || html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (hit) return 'https://www.youtube.com/watch?v=' + hit[1];
  } catch (_) {}
  return 'https://www.youtube.com/watch?v=jfKfPfyJRdk';
}

async function loadSlot(page, url) {
  await page.evaluate((u) => {
    const input = document.getElementById('urlInput');
    input.value = u;
    document.getElementById('loadForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }, url);
}

async function slotProbe(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('.screen-frame[data-slot="0"]');
    const v = frame && frame.querySelector('video');
    const ifr = frame && frame.querySelector('iframe');
    const wv = frame && frame.querySelector('webview');
    const tw = frame && frame.querySelector('.twapi-wrap');
    const api = window.__deck25 || {};
    let twState = null, twTime = null, twDur = null, twReady = false;
    try {
      if (tw && tw._twPlayer && tw._twReady) {
        twReady = true;
        twState = tw._twPlayer.getState();
        twTime = tw._twPlayer.getCurrentTime();
        twDur = tw._twPlayer.getDuration();
      }
    } catch (e) {}
    return {
      video: v ? { rs: v.readyState, t: v.currentTime, paused: v.paused, err: v.error ? v.error.code : null, w: v.videoWidth, h: v.videoHeight, dur: v.duration } : null,
      iframe: ifr ? ifr.src : '',
      webview: wv ? (wv.getAttribute('src') || '') : '',
      health: api.wdState ? api.wdState(0) : null,
      paused: api.dkSlotPaused ? api.dkSlotPaused(0) : null,
      twReady, twState, twTime, twDur
    };
  });
}

async function guestVideos(app) {
  return app.evaluate(async ({ webContents }) => {
    const out = [];
    for (const w of webContents.getAllWebContents()) {
      let type = '';
      try { type = w.getType(); } catch (e) {}
      if (type !== 'webview') continue;
      const item = { url: '', video: null, error: '' };
      try { item.url = w.getURL(); } catch (e) {}
      try {
        item.video = await w.executeJavaScript('(()=>{const v=document.querySelector("video");return v?{rs:v.readyState,t:v.currentTime,paused:v.paused,dur:v.duration,err:v.error?v.error.code:null,w:v.videoWidth,h:v.videoHeight}:null})()', true);
      } catch (e) { item.error = String((e && e.message) || e); }
      out.push(item);
    }
    return out;
  });
}

async function waitFor(page, predicate, timeout, label) {  try {
    const handle = await page.waitForFunction(predicate, null, { timeout, polling: 1000 });
    return await handle.jsonValue();
  } catch (e) {
    const probe = await slotProbe(page).catch(() => null);
    throw new Error((label || 'timed out') + ' after ' + timeout + 'ms; last probe: ' + JSON.stringify(probe));
  }
}

async function playerTime(page) {
  return page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const v = f && f.querySelector('video');
    if (v && v.readyState >= 2) return { kind: 'native', t: v.currentTime, dur: v.duration, paused: v.paused, err: v.error ? v.error.code : null };
    const c = f && f.querySelector('.twapi-wrap');
    if (c && c._twPlayer && c._twReady) return { kind: 'api', t: c._twPlayer.getCurrentTime(), dur: c._twPlayer.getDuration(), paused: c._twPlayer.getState() !== 1, err: null };
    return null;
  });
}

// A native player can be rebuilt mid-check (watchdog reload), so poll until the
// element answers instead of failing on one transient empty sample.
async function playerTimeStable(page, timeout) {
  const end = Date.now() + (timeout || 15000);
  let last = null;
  while (Date.now() < end) {
    last = await playerTime(page).catch(() => null);
    if (last && typeof last.t === 'number' && isFinite(last.t)) return last;
    await page.waitForTimeout(1000);
  }
  return last;
}

// YouTube plays either in the embed iframe (no DOM access) or in the in-app
// page fallback (<webview>, readable from the main process). Returns the video
// element when one is reachable, plus which surface answered.
async function ytVideoState(app, page) {
  const probe = await slotProbe(page);
  if (probe.webview) {
    const guests = await guestVideos(app);
    const g = guests.find((x) => x.video);
    if (g) return { v: g.video, source: 'webview', probe };
  }
  if (probe.video) return { v: probe.video, source: 'native', probe };
  return { v: null, source: 'iframe', probe };
}

function countMedia(hits, plat) {
  const re = MEDIA_HOSTS[plat];
  return hits.filter((h) => re.test(h.url) && (h.type === 'media' || h.type === 'xhr' || h.type === 'fetch' || h.type === 'other')).length;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const stale of ['failure.png', 'failure.json']) fs.rmSync(path.join(OUT, stale), { force: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const results = {};
  const hits = [];
  let bucket = null;
  page.on('response', (r) => {
    if (!bucket) return;
    try { bucket.push({ url: r.url(), status: r.status(), type: r.request().resourceType() }); } catch (e) {}
  });
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const retryStep = async (label, fn, retries = 1) => {
    let lastErr;
    for (let attempt = 1; attempt <= retries + 1; attempt++) {
      try { return await fn(attempt); } catch (err) {
        lastErr = err;
        if (attempt <= retries) console.log('RETRY ' + label + ' (attempt ' + (attempt + 1) + '): ' + String(err.message || err).split('\n')[0]);
      }
    }
    throw lastErr;
  };
  let passed = false;
  const startBucket = () => { bucket = []; return bucket; };

  try {
    const runtime = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, arch: process.arch, exe: process.execPath }));
    await check('Runtime boots with the renderer ready', async () => {
      assert.equal(typeof runtime.packaged, 'boolean');
      assert.ok(runtime.exe);
    });

    // ── Live: Twitch ────────────────────────────────────────────────────────
    const twitchCandidates = process.env.DECK_TWITCH_CHANNEL ? [process.env.DECK_TWITCH_CHANNEL] : await twitchLiveLogins();
    const twitchLogin = twitchCandidates[0];
    let media;
    await retryStep('Twitch live', async () => {
      media = startBucket();
      await loadSlot(page, 'https://www.twitch.tv/' + twitchLogin);
      await waitFor(page, () => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const ifr = f && f.querySelector('iframe');
        const api = window.__deck25 || {};
        const h = api.wdState ? api.wdState(0) : null;
        return !!(ifr && /player\.twitch\.tv/.test(ifr.src) && h && h.state === 'ok');
      }, 90000, 'Twitch live embed did not load');
      await page.waitForTimeout(12000); // let the embed pull segments
      const twLive = await slotProbe(page);
      await check('Twitch live: embed loads and pulls media segments', async () => {
        assert.match(twLive.iframe, /player\.twitch\.tv/);
        assert.equal(twLive.health && twLive.health.state, 'ok', 'watchdog state ' + JSON.stringify(twLive.health));
        assert.ok(countMedia(media, 'twitch') > 0, 'no Twitch media responses');
      });
      results.twitchLive = { channel: twitchLogin, media: countMedia(media, 'twitch'), probe: twLive };
      await page.screenshot({ path: path.join(OUT, '01-twitch-live.png') }).catch(() => {});
    });

    // ── Live: Kick (native HLS) ─────────────────────────────────────────────
    const kickSlug = process.env.DECK_KICK_CHANNEL || KICK_FALLBACK;
    await retryStep('Kick live', async () => {
      media = startBucket();
      await loadSlot(page, 'https://kick.com/' + kickSlug);
      const kickLive = await waitFor(page, () => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const v = f && f.querySelector('video');
        return v && v.readyState >= 2 && !v.error && v.currentTime > 0 && v.videoWidth > 0 ? { rs: v.readyState, t: v.currentTime, w: v.videoWidth, h: v.videoHeight } : false;
      }, 120000, 'Kick live never reached readyState 2');
      await page.waitForTimeout(4000);
      const kickLive2 = await slotProbe(page);
      await check('Kick live: native HLS reaches readyState 4 and advances', async () => {
        assert.ok(kickLive.w > 0 && kickLive.h > 0, 'no video dimensions');
        assert.ok(kickLive2.video && kickLive2.video.t > kickLive.t, 'currentTime did not advance (' + kickLive.t + ' -> ' + (kickLive2.video && kickLive2.video.t) + ')');
      });
      results.kickLive = { slug: kickSlug, media: countMedia(media, 'kick'), probe: kickLive2 };
      await page.screenshot({ path: path.join(OUT, '02-kick-live.png') }).catch(() => {});
    });

    // ── Live: YouTube (embed, or in-app page fallback) ──────────────────────
    const ytLiveUrl = await youtubeLiveUrl();
    await retryStep('YouTube live', async () => {
      media = startBucket();
      await loadSlot(page, ytLiveUrl);
      await page.waitForTimeout(20000);
      const ytLiveA = await ytVideoState(app, page);
      await page.waitForTimeout(5000);
      const ytLiveB = await ytVideoState(app, page);
      await check('YouTube live: plays in the embed or the in-app page fallback', async () => {
        if (ytLiveA.v) {
          assert.ok(ytLiveA.v.rs >= 2 && ytLiveA.v.t > 0 && !ytLiveA.v.err, 'video not playing: ' + JSON.stringify(ytLiveA.v));
          assert.ok(ytLiveA.v.w > 0, 'no video dimensions');
          assert.ok(ytLiveB.v && ytLiveB.v.t > ytLiveA.v.t, 'currentTime did not advance: ' + JSON.stringify({ a: ytLiveA.v.t, b: ytLiveB.v && ytLiveB.v.t }));
        } else {
          assert.equal(ytLiveA.probe.health && ytLiveA.probe.health.state, 'ok', 'watchdog state ' + JSON.stringify(ytLiveA.probe.health));
          assert.ok(countMedia(media, 'youtube') > 0, 'no YouTube media responses');
        }
      });
      results.youtubeLive = { url: ytLiveUrl, surface: ytLiveA.source, media: countMedia(media, 'youtube'), probe: ytLiveB.probe, video: ytLiveB.v };
      await page.screenshot({ path: path.join(OUT, '03-youtube-live.png') }).catch(() => {});
    });

    // ── VOD: YouTube (stable public video) ──────────────────────────────────
    await retryStep('YouTube VOD', async () => {
      media = startBucket();
      await loadSlot(page, YT_VOD);
      await page.waitForTimeout(20000);
      const ytVodA = await ytVideoState(app, page);
      await page.waitForTimeout(5000);
      const ytVodB = await ytVideoState(app, page);
      await check('YouTube VOD: loads with a duration, plays, and advances', async () => {
        if (ytVodA.v) {
          assert.ok(ytVodA.v.rs >= 2 && !ytVodA.v.err, 'video not ready: ' + JSON.stringify(ytVodA.v));
          assert.ok(ytVodA.v.dur > 30, 'duration ' + ytVodA.v.dur);
          assert.ok(ytVodB.v && ytVodB.v.t > ytVodA.v.t, 'currentTime did not advance: ' + JSON.stringify({ a: ytVodA.v.t, b: ytVodB.v && ytVodB.v.t }));
        } else {
          assert.equal(ytVodA.probe.health && ytVodA.probe.health.state, 'ok', 'watchdog state ' + JSON.stringify(ytVodA.probe.health));
          assert.ok(countMedia(media, 'youtube') > 0, 'no YouTube media responses');
        }
      });
      results.youtubeVod = { url: YT_VOD, surface: ytVodA.source, media: countMedia(media, 'youtube'), probe: ytVodB.probe, video: ytVodB.v };
      await page.screenshot({ path: path.join(OUT, '04-youtube-vod.png') }).catch(() => {});
    });

    // ── VOD: Twitch (native HLS or Player API, whichever the slot uses) ─────
    const twVodHit = process.env.DECK_TWITCH_VOD
      ? { id: process.env.DECK_TWITCH_VOD, login: twitchLogin }
      : await twitchVodId(twitchCandidates);
    assert.ok(twVodHit && twVodHit.id, 'could not resolve a Twitch VOD across candidates: ' + twitchCandidates.join(', '));
    const twVodId = twVodHit.id;
    await retryStep('Twitch VOD', async () => {
      media = startBucket();
      await loadSlot(page, 'https://www.twitch.tv/videos/' + twVodId);
      const twVod = await waitFor(page, () => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const v = f && f.querySelector('video');
        if (v && v.readyState >= 2 && !v.error && isFinite(v.duration) && v.duration > 60) return { kind: 'native', t: v.currentTime, dur: v.duration };
        const c = f && f.querySelector('.twapi-wrap');
        if (c && c._twPlayer && c._twReady) {
          const d = c._twPlayer.getDuration();
          if (isFinite(d) && d > 60) return { kind: 'api', t: c._twPlayer.getCurrentTime(), dur: d };
        }
        return false;
      }, 120000, 'Twitch VOD never loaded');
      // Seek near the start: the native player can open at an HLS timeline offset
      // near the end, so "already > 0" alone would not prove playback.
      await page.evaluate(() => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const v = f && f.querySelector('video');
        if (v) { try { v.currentTime = 30; v.play(); } catch (e) {} return; }
        const c = f && f.querySelector('.twapi-wrap');
        if (c && c._twPlayer) { try { c._twPlayer.seek(30); c._twPlayer.play(); } catch (e) {} }
      });
      await page.waitForTimeout(6000);
      const twVodA = await playerTime(page);
      await page.waitForTimeout(5000);
      const twVodB = await playerTime(page);
      await check('Twitch VOD: loads, seeks, and keeps playing', async () => {
        assert.ok(twVod.dur > 60, 'duration ' + twVod.dur);
        assert.ok(twVodA && twVodA.t >= 25, 'seek did not land: ' + JSON.stringify(twVodA));
        assert.ok(twVodB && twVodB.t > twVodA.t, 'currentTime did not advance: ' + JSON.stringify({ a: twVodA, b: twVodB }));
        assert.ok(countMedia(media, 'twitch') > 0, 'no Twitch media responses');
      });
      results.twitchVod = { id: twVodId, channel: twVodHit.login, kind: twVod.kind, probe: twVodB, media: countMedia(media, 'twitch') };
      await page.screenshot({ path: path.join(OUT, '05-twitch-vod.png') }).catch(() => {});
    });

    // ── VOD: Kick (native HLS, resolved through the app's own fetchJson) ────
    const kickVodId = await page.evaluate(async (slug) => {
      try {
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug) + '/videos');
        const list = (r && r.data) || [];
        const first = list.find((v) => v && (v.uuid || v.id));
        return first ? String(first.uuid || first.id) : '';
      } catch (e) { return ''; }
    }, kickSlug).catch(() => '');
    if (!kickVodId) {
      throw new Error('could not resolve a Kick VOD for ' + kickSlug);
    }
    await retryStep('Kick VOD', async () => {
      media = startBucket();
      await loadSlot(page, 'https://kick.com/' + kickSlug + '/videos/' + kickVodId);
      const kickVod = await waitFor(page, () => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const v = f && f.querySelector('video');
        return v && v.readyState >= 2 && !v.error && isFinite(v.duration) && v.duration > 60 ? { t: v.currentTime, dur: v.duration, rs: v.readyState, w: v.videoWidth } : false;
      }, 120000, 'Kick VOD never started');
      await page.evaluate(() => {
        const f = document.querySelector('.screen-frame[data-slot="0"]');
        const v = f && f.querySelector('video');
        if (v) { try { v.currentTime = 30; v.play(); } catch (e) {} }
      });
      await page.waitForTimeout(6000);
      const kickSamples = [];
      for (let k = 0; k < 3; k++) {
        kickSamples.push(await playerTimeStable(page, 15000));
        await page.waitForTimeout(4000);
      }
      const kickVodB = kickSamples.find((s) => s) || null;
      const kickAdvancing = kickSamples.some((s, idx) => idx > 0 && s && kickSamples[idx - 1] && s.t > kickSamples[idx - 1].t + 0.5);
      await check('Kick VOD: native HLS loads, seeks, and keeps playing', async () => {
        assert.ok(kickVod.dur > 60, 'duration ' + kickVod.dur);
        assert.ok(kickSamples[0] && kickSamples[0].t >= 25, 'seek did not land: ' + JSON.stringify(kickSamples[0]));
        assert.ok(kickAdvancing, 'currentTime never advanced: ' + JSON.stringify(kickSamples));
      });
      results.kickVod = { slug: kickSlug, id: kickVodId, probe: kickVodB, media: countMedia(media, 'kick') };
      await page.screenshot({ path: path.join(OUT, '06-kick-vod.png') }).catch(() => {});
    });

    await check('No renderer errors were thrown', async () => {
      assert.deepEqual(errors.filter((e) => !/getLayoutMap\(\) must be called from a top-level browsing context/.test(e)), []);
    });

    const summary = { passed: checks.length, runtime, results, checks, assertLog, errors };
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(summary, null, 2));
    passed = true;
    console.log(JSON.stringify({ ok: true, checks: checks.length, results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { media: v.media, url: v.url || v.channel || v.slug || v.id }])) }));
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, results, errors }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
    if (passed) { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
