'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/catalog-9');
const PROFILE = path.join(os.tmpdir(), 'deck-qa-catalog-9-' + Date.now());

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => {
    await fn();
    checks.push({ name, ok: true });
    console.log('PASS ' + name);
  };
  try {
    await page.setViewportSize({ width: 1400, height: 860 });
    await page.evaluate(() => { window.DeckStartup?.all?.(); });
    await page.waitForTimeout(500);

    // 1. #446 SponsorBlock/AI hybrid controls
    await check('#446 SponsorBlock/AI hybrid: confidence threshold, conflict policies, per-channel rules & preview modal', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        const comm = [{ a: 30, b: 60, cat: 'sponsor', uuid: 'c1' }];
        const ai = [
          { a: 35, b: 65, cat: 'sponsor', uuid: 'a1', confidence: 0.90, reason: 'Sponsor read' },
          { a: 120, b: 140, cat: 'intro', uuid: 'a2', confidence: 0.55, reason: 'Weak intro' },
          { a: 200, b: 220, cat: 'outro', uuid: 'a3', confidence: 0.85, reason: 'Outro' }
        ];
        const mComm = d.sbMergeSegments(comm, ai, { policy: 'community', minConf: 0.70 });
        const mAi = d.sbMergeSegments(comm, ai, { policy: 'ai', minConf: 0.70 });
        const mUnion = d.sbMergeSegments(comm, ai, { policy: 'union', minConf: 0.70 });
        const mManual = d.sbMergeSegments(comm, ai, { policy: 'manual', minConf: 0.70 });

        d.sbChannelRuleSet('yt:uc_test_channel', { mode: 'off', label: 'Test Creator' });
        const chRuleOff = d.sbRuleFor('sponsor', 'yt:uc_test_channel');
        d.sbChannelRuleSet('yt:uc_test_channel', null);

        d.sbSeedTest('dQw4w9WgXcQ', comm, ai);
        const modal = d.sbRulesOpen(0);
        const hasConf = !!modal.querySelector('#sbAiConfRange');
        const hasConflict = !!modal.querySelector('#sbConflictSel');
        const hasPreview = !!modal.querySelector('#sbPreviewList');
        modal.remove();

        return {
          commActive: mComm.active.length,
          commFirstSrc: mComm.active[0]?.source,
          aiFirstSrc: mAi.active[0]?.source,
          unionRange: [mUnion.active[0]?.a, mUnion.active[0]?.b],
          manualForce: mManual.active[0]?.forceRule,
          belowThresholdCount: mComm.preview.filter(x => x.status === 'below-threshold').length,
          chRuleOff, hasConf, hasConflict, hasPreview
        };
      });
      assert.equal(r.commActive, 2);
      assert.equal(r.commFirstSrc, 'community');
      assert.equal(r.aiFirstSrc, 'ai');
      assert.deepEqual(r.unionRange, [30, 65]);
      assert.equal(r.manualForce, 'manual');
      assert.equal(r.belowThresholdCount, 1);
      assert.equal(r.chRuleOff, 'off');
      assert.equal(r.hasConf, true);
      assert.equal(r.hasConflict, true);
      assert.equal(r.hasPreview, true);
    });

    // 2. #448 mpv output controls
    await check('#448 mpv output controls: HDR passthrough, exclusive audio, subtitle styling & screenshot UI', async () => {
      const r = await page.evaluate(() => {
        const bd = window.__deck25.nativeEngineOpen(0);
        const hdr = bd.querySelector('#mpvHdrMode');
        const excl = bd.querySelector('#mpvAudioExclusive');
        const scale = bd.querySelector('#mpvSubScale');
        const color = bd.querySelector('#mpvSubColor');
        const border = bd.querySelector('#mpvSubBorder');
        const pos = bd.querySelector('#mpvSubPos');
        const shotMode = bd.querySelector('#mpvScreenshotMode');
        const shotBtn = bd.querySelector('#mpvScreenshotBtn');
        hdr.value = 'on'; hdr.dispatchEvent(new Event('change'));
        excl.checked = true; excl.dispatchEvent(new Event('change'));
        scale.value = '1.3'; scale.dispatchEvent(new Event('change'));
        const st = window.__deck25.nativeEngineSubStyle();
        const persistedHdr = localStorage.getItem('deck_mpv_hdr');
        const persistedExcl = localStorage.getItem('deck_mpv_exclusive');
        bd.remove();
        return {
          hasAll: !!(hdr && excl && scale && color && border && pos && shotMode && shotBtn),
          persistedHdr, persistedExcl, scale: st.scale
        };
      });
      assert.equal(r.hasAll, true);
      assert.equal(r.persistedHdr, 'on');
      assert.equal(r.persistedExcl, '1');
      assert.equal(r.scale, 1.3);
    });

    // 3. #437 Bilibili and Niconico connectors
    await check('#437 Bilibili & Niconico connectors: URL parsing, capability matrix & search dialog', async () => {
      const r = await page.evaluate(async () => {
        const d = window.__deck25;
        const pBili = d.bnParse('https://www.bilibili.com/video/BV1xx411c7mD?p=2');
        const pBiliLive = d.bnParse('https://live.bilibili.com/21452505');
        const pNico = d.bnParse('https://www.nicovideo.jp/watch/sm9');
        const pNicoLive = d.bnParse('https://live.nicovideo.jp/watch/lv345678901');
        const capsBili = d.bnCapabilities('bilibili');
        const capsNico = d.bnCapabilities('niconico');
        d.bnSetSearchProvider(async (q) => ({
          ok: true, warnings: [],
          items: [
            { platform: 'bilibili', kind: 'bilibili', id: 'BV1xx411c7mD', url: 'https://www.bilibili.com/video/BV1xx411c7mD', title: 'Mock Bilibili: ' + q, author: 'UP', durSec: 210, views: 50000, comments: 420 },
            { platform: 'niconico', kind: 'niconico', id: 'sm9', url: 'https://www.nicovideo.jp/watch/sm9', title: 'Mock Niconico: ' + q, author: 'Nico', durSec: 320, views: 99000, comments: 1200 }
          ]
        }));
        const bd = d.bnConnectorOpen('music');
        await new Promise(res => setTimeout(res, 150));
        const rowCount = bd.querySelectorAll('.bn-row').length;
        const capCardCount = bd.querySelectorAll('.bn-cap-card').length;
        bd.remove();
        d.bnSetSearchProvider(null);
        return {
          pBiliKind: pBili?.kind, pBiliPage: pBili?.page,
          pBiliLiveKind: pBiliLive?.kind,
          pNicoKind: pNico?.kind, pNicoId: pNico?.id,
          pNicoLiveKind: pNicoLive?.kind,
          capsBiliLen: capsBili.length, capsNicoLen: capsNico.length,
          rowCount, capCardCount
        };
      });
      assert.equal(r.pBiliKind, 'bilibili');
      assert.equal(r.pBiliPage, 2);
      assert.equal(r.pBiliLiveKind, 'bilibili-live');
      assert.equal(r.pNicoKind, 'niconico');
      assert.equal(r.pNicoId, 'sm9');
      assert.equal(r.pNicoLiveKind, 'niconico-live');
      assert.ok(r.capsBiliLen >= 5);
      assert.ok(r.capsNicoLen >= 5);
      assert.equal(r.rowCount, 2);
      assert.equal(r.capCardCount, 4);
    });

    // 4. #440 Per-site ad and tracker blocking
    await check('#440 Per-site ad & tracker blocking: per-slot switch, allowlist, IPC blocking & breakage report', async () => {
      const r = await page.evaluate(async () => {
        const d = window.__deck25;
        await d.siteShieldSetSlot(0, true);
        d.siteShieldAllowRemove('testsite.example');
        const t1 = await d.siteShieldTestRequest({ slot: 0, url: 'https://securepubads.g.doubleclick.net/gampad/ads', pageUrl: 'https://testsite.example/page' });
        await d.siteShieldSetSlot(0, false);
        const t2 = await d.siteShieldTestRequest({ slot: 0, url: 'https://www.google-analytics.com/analytics.js', pageUrl: 'https://testsite.example/page' });
        await d.siteShieldSetSlot(0, true);
        const brk = await d.siteShieldReportBreakage({ slot: 0, url: 'https://testsite.example/page', symptom: 'media-blocked', note: 'Video spinner stuck', autoAllowlist: true });
        const t3 = await d.siteShieldTestRequest({ slot: 0, url: 'https://securepubads.g.doubleclick.net/gampad/ads', pageUrl: 'https://testsite.example/page' });
        const bd = await d.siteShieldOpen(0);
        const hasSlotChk = !!bd.querySelector('#shieldSlotChk');
        const hasAllowList = !!bd.querySelector('#shieldAllowList');
        const hasBreakList = !!bd.querySelector('#shieldBreakList');
        bd.remove();
        d.siteShieldAllowRemove('testsite.example');
        return {
          t1Blocked: t1?.result?.blocked,
          t2Blocked: t2?.result?.blocked,
          t2Reason: t2?.result?.reason,
          brkHost: brk?.host,
          t3Blocked: t3?.result?.blocked,
          t3Reason: t3?.result?.reason,
          hasSlotChk, hasAllowList, hasBreakList
        };
      });
      assert.equal(r.t1Blocked, true);
      assert.equal(r.t2Blocked, false);
      assert.equal(r.t2Reason, 'slot-disabled');
      assert.equal(r.brkHost, 'testsite.example');
      assert.equal(r.t3Blocked, false);
      assert.equal(r.t3Reason, 'allowlisted');
      assert.equal(r.hasSlotChk, true);
      assert.equal(r.hasAllowList, true);
      assert.equal(r.hasBreakList, true);
    });

    // 5. #350 Subtitle correction editor
    await check('#350 Subtitle correction editor: overlap validation, auto-fix & untouched original preservation', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        const sampleSrt = '1\n00:00:01,000 --> 00:00:05,000\nFirst line\n\n2\n00:00:04,000 --> 00:00:08,000\nOverlapping second line\n';
        const cues = d.subEdParseCues(sampleSrt);
        const valBefore = d.subEdValidate(cues);
        const fixed = d.subEdAutoFixOverlaps(cues);
        const valAfter = d.subEdValidate(fixed);
        const applied = d.subEdApplyToTrack(0, fixed, { url: 'file:///demo/ep1.mkv', trackKey: 'sub1', originalText: sampleSrt });
        const bd = d.subEditorOpen(0, { url: 'file:///demo/ep1.mkv', trackKey: 'sub1', text: sampleSrt });
        const tlBlocks = bd.querySelectorAll('.sub-ed-block').length;
        const rows = bd.querySelectorAll('.sub-ed-row').length;
        bd.remove();
        const stored = JSON.parse(localStorage.getItem('deck_sub_corrections_v1') || '{}');
        const entry = stored['file:///demo/ep1.mkv|sub1'];
        return {
          cuesLen: cues.length,
          beforeValid: valBefore.valid,
          beforeOverlap: valBefore.errors.some(e => e.type === 'overlap'),
          afterValid: valAfter.valid,
          appliedOk: applied.ok,
          originalPreserved: entry?.originalText === sampleSrt,
          tlBlocks, rows
        };
      });
      assert.equal(r.cuesLen, 2);
      assert.equal(r.beforeValid, false);
      assert.equal(r.beforeOverlap, true);
      assert.equal(r.afterValid, true);
      assert.equal(r.appliedOk, true);
      assert.equal(r.originalPreserved, true);
      assert.equal(r.tlBlocks, 2);
      assert.equal(r.rows, 2);
    });

    // 6. #354 Caption collision avoidance
    await check('#354 Caption collision avoidance: measures bottom obstacles & reserves space via CSS var', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        const fr = document.querySelector('.screen-frame[data-slot="0"]');
        const strip = document.createElement('div');
        strip.className = 'deck-chapters';
        strip.style.cssText = 'height:38px;width:100%;display:block;';
        fr.appendChild(strip);
        d.captionCollisionSet(true);
        const stOn = d.captionCollisionMeasure(0);
        const attrOn = fr.getAttribute('data-caption-avoid');
        const cssPx = fr.style.getPropertyValue('--caption-avoid-px');
        d.captionCollisionSet(false);
        const stOff = d.captionCollisionMeasure(0);
        const attrOff = fr.getAttribute('data-caption-avoid');
        d.captionCollisionSet(true);
        strip.remove();
        return { clearanceOn: stOn.clearancePx, linesOn: stOn.lines, attrOn, cssPx, clearanceOff: stOff.clearancePx, attrOff };
      });
      assert.ok(r.clearanceOn >= 38);
      assert.ok(r.linesOn >= 2);
      assert.equal(r.attrOn, 'active');
      assert.ok(parseInt(r.cssPx, 10) >= 38);
      assert.equal(r.clearanceOff, 0);
      assert.equal(r.attrOff, null);
    });

    // 7. #355 Descriptive sound captions
    await check('#355 Descriptive sound captions: detect non-speech events, edit label & open manager modal', async () => {
      const r = await page.evaluate(async () => {
        const d = window.__deck25;
        const url = 'file:///demo/comedy.mkv';
        d.soundCaptionSetDetector(async () => [
          { start: 10, end: 13, category: 'laughter', label: '[Laughter]', confidence: 0.92 },
          { start: 25, end: 28, category: 'alarm', label: '[Alarm / siren]', confidence: 0.88 }
        ]);
        const det = await d.soundCaptionDetect(0, { url });
        d.soundCaptionSetDetector(null);
        const first = det.events[0];
        const updated = d.soundCaptionUpdate(url, first.id, { label: '[Audience laughing loudly]' });
        const bd = d.soundCaptionsOpen(0);
        const hasCats = bd.querySelectorAll('#sndCapCats input[type="checkbox"]').length;
        bd.remove();
        return { added: det.added, total: det.events.length, editedLabel: updated?.label, editedFlag: updated?.edited, hasCats };
      });
      assert.equal(r.added, 2);
      assert.equal(r.total, 2);
      assert.equal(r.editedLabel, '[Audience laughing loudly]');
      assert.equal(r.editedFlag, true);
      assert.ok(r.hasCats >= 6);
    });

    // 8. #322 Play-until-deadline
    await check('#322 Play-until-deadline: calculates final fitting item & chapter and renders modal', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        const now = 1700000000000;
        const items = [
          { url: 'https://youtu.be/aaa11111111', duration: 600, position: 0, speed: 1, live: false },
          { url: 'https://youtu.be/bbb22222222', duration: 900, position: 0, speed: 1, live: false },
          { url: 'https://youtu.be/ccc33333333', duration: 600, position: 0, speed: 1, live: false }
        ];
        const chaptersByUrl = {
          'https://youtu.be/bbb22222222': [
            { t: 0, title: 'Intro' },
            { t: 300, title: 'Main Topic' },
            { t: 600, title: 'Deep Dive' }
          ]
        };
        // Budget = 1000s -> item 0 (600s) fits fully; item 1 has 400s budget -> chapter 0 (0-300s) fits, chapter 1 (300-600s) exceeds
        const plan = d.deadlinePlan(now, {
          items, startIndex: 0, chaptersByUrl,
          config: { enabled: true, deadlineAt: now + 1000 * 1000, clockText: '23:00', mode: 'chapter', stopAtBoundary: true }
        });
        const bd = d.deadlineOpen();
        const hasClock = !!bd.querySelector('#dlClockIn');
        const hasMode = !!bd.querySelector('#dlModeSel');
        bd.remove();
        return {
          lastFull: plan.lastFullItemIndex,
          boundaryIdx: plan.boundaryItemIndex,
          fitChapterTitle: plan.lastFittingChapter?.title,
          fitChapterEnd: plan.lastFittingChapter?.end,
          hasClock, hasMode
        };
      });
      assert.equal(r.lastFull, 0);
      assert.equal(r.boundaryIdx, 1);
      assert.equal(r.fitChapterTitle, 'Intro');
      assert.equal(r.fitChapterEnd, 300);
      assert.equal(r.hasClock, true);
      assert.equal(r.hasMode, true);
    });

    // 9. #320 Series and season metadata
    await check('#320 Series & season metadata: episode grouping, season progress, artwork & Next-Up', async () => {
      const r = await page.evaluate(() => {
        const d = window.__deck25;
        const eps = [
          { url: 'file:///shows/Nocturne.S01E01.mkv', label: 'Nocturne.S01E01.Pilot.mkv', duration: 2400 },
          { url: 'file:///shows/Nocturne.S01E02.mkv', label: 'Nocturne.S01E02.Echoes.mkv', duration: 2400 },
          { url: 'file:///shows/Nocturne.S02E01.mkv', label: 'Nocturne.S02E01.Return.mkv', duration: 2600 }
        ];
        d.seriesMarkWatched('file:///shows/Nocturne.S01E01.mkv', true);
        d.seriesSaveMeta('nocturne', { title: 'Nocturne', art: 'https://example.com/nocturne.jpg' });
        const scanned = d.seriesScan(eps);
        const ser = scanned.find(s => s.key === 'nocturne');
        const nextAfter1 = d.seriesNextUp('file:///shows/Nocturne.S01E01.mkv', eps);
        const bd = d.seriesOpen();
        const hasAutoNext = !!bd.querySelector('#seriesAutoNextChk');
        bd.remove();
        return {
          title: ser?.title,
          art: ser?.art,
          seasonCount: ser?.seasons?.length,
          s1Pct: ser?.seasons?.[0]?.pct,
          s1Watched: ser?.seasons?.[0]?.watchedEpisodes,
          s1Total: ser?.seasons?.[0]?.totalEpisodes,
          nextUpCode: ser?.nextUp?.code,
          nextAfter1Code: nextAfter1?.code,
          hasAutoNext
        };
      });
      assert.equal(r.title, 'Nocturne');
      assert.equal(r.art, 'https://example.com/nocturne.jpg');
      assert.equal(r.seasonCount, 2);
      assert.equal(r.s1Pct, 50);
      assert.equal(r.s1Watched, 1);
      assert.equal(r.s1Total, 2);
      assert.equal(r.nextUpCode, 'S01E02');
      assert.equal(r.nextAfter1Code, 'S01E02');
      assert.equal(r.hasAutoNext, true);
    });

    assert.deepEqual(errors, [], 'Zero renderer/page errors expected');
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2) + '\n');
    console.log('ALL ' + checks.length + ' CHECKS PASSED WITH 0 ERRORS');
  } catch (err) {
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: err.stack, checks, errors }, null, 2) + '\n');
    throw err;
  } finally {
    await app.evaluate(({ app: a }) => { a.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
