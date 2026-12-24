'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/ux-fixes-2026-12-24');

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-ux-fixes-real-'));
  const cleanProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-ux-fixes-clean-'));
  copyRealProfile(profile);

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  const pageErrors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.setViewportSize({ width: 1600, height: 1000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(3500);
    await win.evaluate(() => { window.DeckStartup?.all?.(); });
    await win.waitForTimeout(800);

    // 1. Main Home + Header (#1, #2, #7, #15, #17, #18)
    const homeStats = await win.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('.dk-home-sec')).map(sec => {
        const list = Array.from(sec.querySelectorAll('.dk-home-card img'));
        return { eagerFirst6: list.slice(0, 6).filter(i => i.getAttribute('loading') === 'eager').length, total: list.length };
      });
      const upNextCards = Array.from(document.querySelectorAll('.dk-home-sec[data-home-sec="next"] .dk-home-card'));
      const dupUpNext = upNextCards.filter(c => {
        const em = c.querySelector('em.t')?.textContent?.trim().toLowerCase() || '';
        const facts = c.querySelector('.dk-home-facts')?.textContent?.trim().toLowerCase() || '';
        return em && facts && facts.includes(em);
      }).length;
      const hdrSeps = document.querySelectorAll('#pinnedBar > button.hdr-group-gap').length;
      const actLabels = Array.from(document.querySelectorAll('.dk-empty-acts button span')).map(s => ({
        text: s.textContent.trim(),
        visible: getComputedStyle(s).display !== 'none'
      }));
      const cleanSample = typeof window.deckParseLocalMedia === 'function'
        ? window.deckParseLocalMedia('The Killing 2011 Season 1 Complete 720p Bluray x264 [i_c]', 'file:///D:/TV/The.Killing.2011.S01E02.720p.BluRay.x264.mkv')
        : null;
      return { imgs, dupUpNext, hdrSeps, actLabels, cleanSample, singleEmpty: document.body.classList.contains('dk-single-empty') };
    });
    console.log('HOME_STATS:', JSON.stringify(homeStats));
    assert.equal(homeStats.dupUpNext, 0, '#2 Up Next must not duplicate channel name');
    assert.ok(homeStats.actLabels.length >= 5 && homeStats.actLabels.every(a => a.visible && a.text.length > 0), '#18 empty-slot quick action labels must be visible');
    assert.ok(homeStats.cleanSample && homeStats.cleanSample.show === 'The Killing' && homeStats.cleanSample.season === 1 && homeStats.cleanSample.episode === 2, '#17/#23 local TV filename parser must extract Show/S/E');

    // Trigger hover preview on a Home card and verify #1 clamp (never 980px tall!)
    const firstCard = win.locator('.dk-home-card').first();
    if (await firstCard.count()) {
      await firstCard.hover();
      await win.waitForTimeout(700);
      const tipBox = await win.evaluate(() => {
        const tip = document.getElementById('deckFloatTip');
        if (!tip || !tip.classList.contains('open')) return { open: false };
        const r = tip.getBoundingClientRect();
        const av = tip.querySelector('.mt-chan img');
        const avr = av ? av.getBoundingClientRect() : null;
        return { open: true, h: Math.round(r.height), w: Math.round(r.width), avH: avr ? Math.round(avr.height) : 0 };
      });
      console.log('HOVER_TIP:', JSON.stringify(tipBox));
      if (tipBox.open) {
        assert.ok(tipBox.h <= 480, '#1 hover preview card must stay clamped (<=480px), got ' + tipBox.h);
        assert.ok(tipBox.avH <= 32, '#1 channel avatar inside hover tip must stay <=32px, got ' + tipBox.avH);
      }
      await win.mouse.move(10, 10);
      await win.waitForTimeout(200);
    }
    await win.screenshot({ path: path.join(OUT, '01-main-home.png') });

    // 2. More Menu (#8)
    await win.click('#moreBtn');
    await win.waitForTimeout(400);
    const moreCheck = await win.evaluate(() => {
      const btnX = (id) => {
        const el = document.getElementById(id);
        if (!el || el.offsetParent === null) return null;
        return Math.round(el.getBoundingClientRect().left);
      };
      const secOf = (id) => document.getElementById(id)?.closest('.menu-section')?.querySelector('.menu-group-label')?.dataset?.secName || '';
      return {
        xFeedX: btnX('xFeedToggle'),
        chatAllX: btnX('chatAllToggle'),
        switchDispX: btnX('switchDisplayBtn'),
        theaterX: btnX('theaterBtn'),
        vodSec: secOf('vodBrowserBtn'),
        aiTrLabel: document.getElementById('aiMenuTranscript')?.textContent?.trim(),
        savedTrLabel: document.getElementById('localTranscriptsBtn')?.textContent?.trim(),
        hasTvLib: !!document.getElementById('tvLibraryBtn'),
        hasNowPlaying: !!document.getElementById('nowPlayingBtn')
      };
    });
    console.log('MORE_CHECK:', JSON.stringify(moreCheck));
    if (moreCheck.xFeedX != null && moreCheck.chatAllX != null) {
      assert.ok(Math.abs(moreCheck.xFeedX - moreCheck.chatAllX) <= 2, '#8 X Feed must align with sibling menu buttons');
    }
    if (moreCheck.switchDispX != null && moreCheck.theaterX != null) {
      assert.ok(Math.abs(moreCheck.switchDispX - moreCheck.theaterX) <= 2, '#8 Switch display must align with sibling menu buttons');
    }
    assert.equal(moreCheck.vodSec, 'Discover', '#8 VOD browser must live under Discover');
    assert.notEqual(moreCheck.aiTrLabel, moreCheck.savedTrLabel, '#8 Transcript buttons must have distinct labels');
    assert.equal(moreCheck.hasTvLib, true, '#23 TV & Local Library button present in More menu');
    assert.equal(moreCheck.hasNowPlaying, true, '#20 Now Playing bar button present in More menu');
    await win.screenshot({ path: path.join(OUT, '02-more-menu.png') });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);

    // 3. Bottom Library Drawer (#4, #14, #16) + Chat Empty State (#5)
    await win.evaluate(() => {
      const lib = document.getElementById('library');
      if (lib && lib.classList.contains('collapsed')) document.getElementById('libraryToggle')?.click();
      const st = document.getElementById('stage');
      if (st && st.classList.contains('chat-hidden')) document.getElementById('chatToggle')?.click();
      else if (document.getElementById('chatPanel')?.classList.contains('du-chat-empty')) {
        document.getElementById('chatToggle')?.click();
        document.getElementById('chatToggle')?.click();
      }
    });
    await win.waitForTimeout(500);
    const drawerChatCheck = await win.evaluate(() => {
      const cp = document.getElementById('chatPanel');
      const cr = cp ? cp.getBoundingClientRect() : null;
      const libTitle = document.querySelector('#library .lib-title')?.textContent?.trim();
      const chips = Array.from(document.querySelectorAll('#libQuickChips .lib-qchip')).map(b => b.textContent.trim());
      const placeholder = document.getElementById('librarySearch')?.placeholder || '';
      const emptyBtns = Array.from(document.querySelectorAll('#chatBody .chat-empty-btn')).map(b => b.textContent.trim());
      const hasDggIframe = !!document.querySelector('#chatBody iframe[data-dgg-embed="1"]');
      return {
        chatWidth: cr ? Math.round(cr.width) : 0,
        chatDuEmpty: cp ? cp.classList.contains('du-chat-empty') : true,
        emptyBtns,
        hasDggIframe,
        chatHtml: (document.getElementById('chatBody')?.innerHTML || '').slice(0, 160),
        libTitle,
        chips,
        placeholder
      };
    });
    console.log('DRAWER_CHAT:', JSON.stringify(drawerChatCheck));
    assert.ok(drawerChatCheck.chatWidth >= 220 && !drawerChatCheck.chatDuEmpty, '#5 Chat panel must open full width on click, not 36px slim rail');
    assert.ok(drawerChatCheck.emptyBtns.includes('Open DGG chat') || drawerChatCheck.hasDggIframe, '#5 Chat panel must show either live DGG chat or empty-state Open DGG chat button');
    assert.equal(drawerChatCheck.libTitle, 'SAVED & COLLECTIONS', '#16 Bottom drawer renamed to SAVED & COLLECTIONS');
    assert.deepEqual(drawerChatCheck.chips, ['Live', 'VOD', '>10m'], '#14 Quick-filter chips present');
    assert.ok(!drawerChatCheck.placeholder.includes('#music'), '#14 Cryptic #music syntax removed from placeholder');
    await win.screenshot({ path: path.join(OUT, '03-library-drawer-and-chat.png') });

    // 4. Settings Grouped Sidebar (#9) + Toast non-overlap (#6, #19)
    await win.evaluate(() => {
      // Turn off A-Z sort so we verify the grouped default sidebar
      if (typeof window.deckActionsSortAzSet === 'function') window.deckActionsSortAzSet(false);
      document.getElementById('settingsBtn')?.click();
    });
    await win.waitForTimeout(450);
    await win.evaluate(() => {
      window.__deck25?.toast?.('Test notification: verifying bottom-right placement clear of Settings sidebar.', 'info');
    });
    await win.waitForTimeout(450);
    const settingsCheck = await win.evaluate(() => {
      const groups = Array.from(document.querySelectorAll('#settingsModal .set-nav-group')).map(g => g.textContent.trim());
      const firstItem = document.querySelector('#settingsModal .set-nav-item')?.textContent?.trim();
      const recentLbl = document.getElementById('setxRecentBtn')?.textContent?.trim();
      const navRect = document.querySelector('#settingsModal .set-nav')?.getBoundingClientRect();
      const toastRect = document.querySelector('#deckToasts .deck-toast')?.getBoundingClientRect();
      return {
        groups,
        firstItem,
        recentLbl,
        toastLeft: toastRect ? Math.round(toastRect.left) : -1,
        toastRight: toastRect ? Math.round(toastRect.right) : -1,
        navRight: navRect ? Math.round(navRect.right) : -1,
        winW: window.innerWidth
      };
    });
    console.log('SETTINGS_CHECK:', JSON.stringify(settingsCheck));
    assert.equal(settingsCheck.groups[0], 'Core', '#9 Settings sidebar grouped starting with Core');
    assert.equal(settingsCheck.firstItem, 'General', '#9 General pinned at top of Settings sidebar');
    assert.match(settingsCheck.recentLbl || '', /^Changes/, '#9 Recent renamed to Changes');
    assert.ok(settingsCheck.toastLeft > settingsCheck.navRight, '#6 Toast must not overlap Settings sidebar');
    assert.ok(settingsCheck.toastRight <= settingsCheck.winW, '#6/#19 Toast must not clip past right viewport edge');
    await win.screenshot({ path: path.join(OUT, '04-settings-grouped.png') });

    // Click Backups & verify Import backup has visible text label
    await win.locator('#settingsModal .set-nav-item').filter({ hasText: /^Backups$/ }).click();
    await win.waitForTimeout(300);
    const backupCheck = await win.evaluate(() => {
      const imp = document.getElementById('backupImportBtn');
      return {
        impCompact: imp?.classList.contains('dk-compact-action') || false,
        impWidth: imp ? Math.round(imp.getBoundingClientRect().width) : 0,
        impText: imp?.textContent?.trim()
      };
    });
    console.log('BACKUP_CHECK:', JSON.stringify(backupCheck));
    assert.equal(backupCheck.impCompact, false, '#9 Import backup button must keep visible text label');
    assert.ok(backupCheck.impWidth >= 90, '#9 Import backup button must be wide enough for its text label');
    await win.screenshot({ path: path.join(OUT, '05-settings-backups.png') });
    await win.locator('#settingsCancel').click();
    await win.waitForTimeout(250);

    // 5. VOD Browser (#3)
    await win.evaluate(() => document.getElementById('vodBrowserBtn')?.click());
    await win.waitForTimeout(700);
    const vodCheck = await win.evaluate(() => {
      const vb = document.getElementById('vodBrowser');
      const r = vb.getBoundingClientRect();
      const chDet = vb.querySelector('.vb-channel-picker');
      const fDet = vb.querySelector('#deckVodFilters');
      const resetTxt = vb.querySelector('.vb-unified-reset')?.textContent?.trim();
      const dupBulk = !!vb.querySelector('.deck-bulk-bar[data-bulk-list="vod"]');
      // Check channel deduplication
      const picks = Array.from(vb.querySelectorAll('.vb-pick:not(.vb-pick-all)')).map(b => {
        const key = b.dataset.rangeKey || '';
        const plat = key.split(':')[0];
        const name = (b.querySelector('.vb-pick-name')?.textContent || '').replace(/^✓\s*/, '').trim().toLowerCase();
        return plat + ':' + name;
      });
      const dupPicks = picks.length - new Set(picks).size;
      return {
        left: Math.round(r.left),
        rightGap: Math.round(window.innerWidth - r.right),
        channelsOpen: !!chDet?.open,
        filtersOpen: !!fDet?.open,
        chSummary: chDet?.querySelector('summary')?.textContent?.trim(),
        fSummary: fDet?.querySelector('summary')?.textContent?.trim(),
        resetTxt,
        dupBulk,
        dupPicks,
        moreFocused: document.activeElement?.id === 'moreBtn'
      };
    });
    console.log('VOD_CHECK:', JSON.stringify(vodCheck));
    assert.equal(vodCheck.channelsOpen, false, '#3 Channels collapsed by default');
    assert.equal(vodCheck.filtersOpen, false, '#3 Filters collapsed by default');
    assert.equal(vodCheck.resetTxt, 'Reset', '#3 Reset button uses clear text instead of duplicate refresh icon');
    assert.equal(vodCheck.dupBulk, false, '#3 Duplicate Bulk select bar removed from VOD browser');
    assert.equal(vodCheck.dupPicks, 0, '#3 Zero duplicate same-platform channel pills');
    assert.equal(vodCheck.moreFocused, false, '#3 #moreBtn must not retain focus ring');
    assert.ok(Math.abs(vodCheck.left - vodCheck.rightGap) <= 40, '#3 VOD browser must open centered');
    await win.screenshot({ path: path.join(OUT, '06-vod-browser.png') });
    await win.evaluate(() => document.querySelector('#vodBrowser .vb-close')?.click());
    await win.waitForTimeout(250);

    // 6. History & Stats (#10)
    await win.evaluate(() => document.getElementById('historyBtn')?.click());
    await win.waitForTimeout(700);
    const histCheck = await win.evaluate(() => {
      const footClose = document.querySelector('#fxModal.history-stats-dialog > .modal > .actions');
      const footVisible = footClose ? getComputedStyle(footClose).display !== 'none' : false;
      const chanCard = Array.from(document.querySelectorAll('#fxModal .hs-metric')).find(m => m.querySelector('.hs-metric-label')?.textContent?.trim() === 'Channels');
      return {
        footVisible,
        chanSub: chanCard?.querySelector('small')?.textContent?.trim() || ''
      };
    });
    console.log('HIST_CHECK:', JSON.stringify(histCheck));
    assert.equal(histCheck.footVisible, false, '#10 Duplicate bottom-right close button must be hidden');
    await win.screenshot({ path: path.join(OUT, '07-history-stats.png') });
    await win.evaluate(() => {
      const x = document.querySelector('#fxModal .modal-x') || document.getElementById('fxModalClose');
      if (x) x.click();
      else document.getElementById('fxModal')?.classList.remove('open');
    });
    await win.waitForTimeout(250);

    // 7. Command Palette (#11) & Universal Search (#25)
    await win.evaluate(() => {
      // Seed a video marker & a cached transcript so #25 universal search proves all sources live
      const mk = JSON.parse(localStorage.getItem('deck_video_markers_v1') || '{}');
      mk['yt:dQw4w9WgXcQ'] = [{ id: 'qa-mk-1', t: 42, title: 'Iconic chorus drop quantumtest' }];
      localStorage.setItem('deck_video_markers_v1', JSON.stringify(mk));
      const tr = JSON.parse(localStorage.getItem('deck_transcript_v1') || '{}');
      tr['dQw4w9WgXcQ'] = { ts: Date.now(), label: 'Rick Astley Official Video', segments: [{ t: 88, d: 4, text: 'Never gonna give you up quantumtest lyric passage' }] };
      localStorage.setItem('deck_transcript_v1', JSON.stringify(tr));
    });
    await win.click('header h1');
    await win.waitForTimeout(100);
    await win.keyboard.press('Control+k');
    await win.waitForTimeout(450);
    const palEmptyCheck = await win.evaluate(() => {
      const pal = document.getElementById('palette');
      const firstLabels = Array.from(document.querySelectorAll('#paletteList .palette-item .pal-row-label')).slice(0, 5).map(el => el.textContent.trim());
      const allTabCount = document.querySelector('#palScopes [data-s="all"] em')?.textContent?.trim();
      const fxOpen = document.getElementById('fxModal')?.classList.contains('open');
      return { palOpen: pal?.classList.contains('open'), fxOpen, activeTag: document.activeElement?.tagName, firstLabels, allTabCount };
    });
    console.log('PAL_EMPTY:', JSON.stringify(palEmptyCheck));
    assert.ok(palEmptyCheck.firstLabels.length > 0 && !palEmptyCheck.firstLabels[0].startsWith('/'), '#11 Command Palette must not lead with /slash CLI commands');
    assert.ok(Number(palEmptyCheck.allTabCount) > 0, '#11 All tab must show result count');

    await win.fill('#paletteInput', 'quantumtest');
    await win.waitForTimeout(450);
    const palUniversal = await win.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#paletteList .palette-item')).map(r => ({
        label: r.querySelector('.pal-row-label')?.textContent?.trim() || '',
        sub: r.querySelector('.pal-row-sub')?.textContent?.trim() || ''
      }));
      return rows;
    });
    console.log('PAL_UNIVERSAL:', JSON.stringify(palUniversal));
    assert.ok(palUniversal.some(r => r.label.includes('Marker:') && r.label.includes('quantumtest')), '#25 Universal search must find saved Video Markers with timestamp');
    assert.ok(palUniversal.some(r => r.sub.includes('Transcript') && r.label.includes('quantumtest')), '#25 Universal search must find saved Transcripts with jump-to-timestamp');
    await win.screenshot({ path: path.join(OUT, '08-command-palette-universal.png') });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 8. TV & Local Series Library (#23)
    const tvSummary = await win.evaluate(() => {
      window.__deck25.tvLibraryOpen();
      const lib = window.__deck25.tvLibraryShows();
      return { shows: lib.shows.length, movies: lib.movies.length, total: lib.total, names: lib.shows.slice(0, 5).map(s => s.name) };
    });
    await win.waitForFunction(() => document.querySelectorAll('#tvLibraryModal .tv-card-poster img').length >= 5, null, { timeout: 10000 }).catch(() => {});
    await win.waitForTimeout(800); // allow poster images to finish decoding
    const tvPosters = await win.evaluate(() => ({
      posters: document.querySelectorAll('#tvLibraryModal .tv-card-poster img').length,
      loadedPosters: Array.from(document.querySelectorAll('#tvLibraryModal .tv-card-poster img')).filter(im => im.complete && im.naturalWidth > 0).length,
      closeBtns: document.querySelectorAll('#tvLibraryModal .modal-x').length
    }));
    console.log('TV_LIB:', JSON.stringify({ ...tvSummary, ...tvPosters }));
    assert.ok(tvSummary.total > 0, '#23 Real profile must populate TV & Local Library');
    assert.ok(tvPosters.posters >= 5, '#23 TVMaze posters must load for real TV series, got ' + tvPosters.posters);
    assert.equal(tvPosters.closeBtns, 1, '#23 TV Library modal must have exactly one close button');
    await win.screenshot({ path: path.join(OUT, '09-tv-local-library.png') });
    // Click the first show card to verify Season tabs + Episode list detail view
    await win.locator('#tvLibraryModal .tv-show-card').first().click();
    await win.waitForTimeout(600);
    const tvDetail = await win.evaluate(() => ({
      seasonTabs: Array.from(document.querySelectorAll('#tvLibraryModal .tv-season-tab')).map(b => b.textContent.trim()),
      episodeRows: document.querySelectorAll('#tvLibraryModal .tv-ep-row').length
    }));
    console.log('TV_DETAIL:', JSON.stringify(tvDetail));
    assert.ok(tvDetail.seasonTabs.length >= 1 && tvDetail.episodeRows >= 1, '#23 Show detail must display season tabs and episodes');
    await win.screenshot({ path: path.join(OUT, '09b-tv-show-detail.png') });
    await win.locator('#tvLibClose').click();
    await win.waitForTimeout(250);

    // 9. Persistent Now-Playing Mini-Bar over VOD Browser (#20)
    // Wait: slots is inside the renderer IIFE, so load a real URL or test via loadUrl / seeded file URL
    await win.evaluate(() => {
      document.getElementById('urlInput').value = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      document.getElementById('loadForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    });
    await win.waitForTimeout(1000);
    await win.evaluate(() => {
      document.getElementById('vodBrowserBtn')?.click();
      window.__deck25?.nowPlayingRefresh?.();
    });
    await win.waitForTimeout(500);
    const npBefore = await win.evaluate(() => window.__deck25?.nowPlayingBar?.());
    await win.click('#npSpeed');
    await win.waitForTimeout(150);
    const npSpeedAfter = await win.evaluate(() => document.getElementById('npSpeed')?.textContent?.trim());
    console.log('NOW_PLAYING:', JSON.stringify({ npBefore, npSpeedAfter }));
    assert.equal(npBefore.visible, true, '#20 Now Playing mini-bar must appear over VOD browser when a slot is loaded');
    assert.ok(npSpeedAfter && npSpeedAfter.endsWith('×'), '#20 Speed pill must show a valid playback speed');
    await win.screenshot({ path: path.join(OUT, '10-now-playing-bar-over-vod.png') });
    await win.evaluate(() => {
      document.querySelector('#vodBrowser .vb-close')?.click();
      document.getElementById('stopBtn')?.click();
    });
    await win.waitForTimeout(400);

    // 10. Four-slot empty layout (#13)
    await win.evaluate(() => {
      const btn = document.querySelector('#pinnedBar [data-pin-for="layoutToggle"]') || document.getElementById('layoutToggle');
      if (btn) btn.click();
    });
    await win.waitForTimeout(250);
    await win.evaluate(() => {
      const b4 = document.querySelector('#layoutMenu button[data-n="4"], .layout-popup button[data-n="4"]');
      if (b4) b4.click();
    });
    await win.waitForTimeout(1200);
    const fourCheck = await win.evaluate(() => ({
      layoutCount: Array.from(document.querySelectorAll('#players .screen-frame')).filter(el => el.style.display !== 'none').length,
      homeCount: document.querySelectorAll('.dk-home').length
    }));
    console.log('FOUR_SLOT:', JSON.stringify(fourCheck));
    assert.equal(fourCheck.layoutCount, 4, '#13 Layout must switch to 4 slots');
    assert.equal(fourCheck.homeCount, 0, '#13 Multi-slot empty layout must not squeeze Home feed into Slot 1');
    await win.screenshot({ path: path.join(OUT, '11-four-slot-empty.png'), animations: 'disabled' });

    assert.equal(pageErrors.length, 0, 'Real-profile pass must have 0 page errors: ' + pageErrors.join('; '));
  } finally {
    await app.close();
  }

  // 11. Clean first-run profile (#12)
  const cleanApp = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${cleanProfile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const cleanErrors = [];
  try {
    const win = await cleanApp.firstWindow();
    win.on('pageerror', e => cleanErrors.push(String(e)));
    await win.setViewportSize({ width: 1600, height: 1000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(3000);
    const cleanCheck = await win.evaluate(() => ({
      onboardBtns: Array.from(document.querySelectorAll('.dk-onboard [data-onboard-act]')).map(b => b.textContent.trim()),
      singleEmpty: document.body.classList.contains('dk-single-empty'),
      chatEmptyBtns: Array.from(document.querySelectorAll('#chatBody .chat-empty-btn')).map(b => b.textContent.trim())
    }));
    console.log('CLEAN_FIRST_RUN:', JSON.stringify(cleanCheck));
    assert.ok(cleanCheck.onboardBtns.length === 3, '#12 Clean first-run must show 3 quick-start onboarding buttons');
    assert.equal(cleanCheck.singleEmpty, true, '#12 Clean first-run must set body.dk-single-empty');
    assert.ok(cleanCheck.chatEmptyBtns.includes('Open DGG chat'), '#5 Clean empty chat must offer Open DGG chat button');
    await win.screenshot({ path: path.join(OUT, '12-clean-first-run.png') });
    assert.equal(cleanErrors.length, 0, 'Clean-profile pass must have 0 page errors: ' + cleanErrors.join('; '));
  } finally {
    await cleanApp.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(cleanProfile, { recursive: true, force: true }); } catch (_) {}
  }

  console.log('PASS: qa-ux-fixes-and-features-ui (all checks + 12 screenshots)');
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
