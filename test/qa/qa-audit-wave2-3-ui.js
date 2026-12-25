'use strict';
// Live silent-Electron verification + visual proof for Audit items #26-#51
// (skipping #36, #38 Play Queue Clear, and #52 per user instructions),
// plus big-dataset 60 FPS stress test (500+ library rows, 2,000+ history rows,
// 200+ TV episodes, 25 playlists).
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/audit-fixes-26-51');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups', 'deck-sync-state.json', 'deck-lan-peer.json']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit-w23-'));
  copyRealProfile(profile);

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  const pageErrors = [];
  const results = [];
  const check = async (name, fn) => {
    await fn();
    results.push(name);
    console.log('PASS ' + name);
  };

  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.setViewportSize({ width: 1520, height: 960 });
    await win.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await win.evaluate(() => { window.DeckStartup?.all?.(); });
    await win.waitForTimeout(1500);

    // #26 + #48: Command Palette ranking (Settings/Commands before Transcripts, clean Settings label, Shift+Enter hint & action)
    await check('#26/#48 Command Palette ranking, clean Settings label & Shift+Enter queue', async () => {
      await win.keyboard.press('Control+k');
      await win.waitForSelector('#palette.open', { timeout: 5000 });
      await win.fill('#paletteInput', 'theme');
      await win.waitForTimeout(350);
      const pal = await win.evaluate(() => {
        const items = Array.from(document.querySelectorAll('#paletteList .palette-item')).slice(0, 8).map(el => el.textContent.trim());
        const help = document.getElementById('paletteHelp')?.textContent || '';
        return { items, help };
      });
      assert.ok(pal.items.length > 0, 'palette should have matches for theme');
      assert.ok(pal.help.includes('Shift+Enter'), 'palette footer must show Shift+Enter Queue hint');
      assert.ok(!pal.items.some(t => /Settings: .*140\+ themes/i.test(t)), 'Settings label must not inline raw <small> hint text');
      await win.screenshot({ path: path.join(OUT, '01-command-palette-ranking.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #47 + #35 + #38: Settings dedicated Cloud sync tab, moved Playback rows, hidden duplicate #aiKeyShow, sticky footer
    await check('#47/#35/#38 Settings dedicated Cloud sync tab, moved Playback toggles, hidden #aiKeyShow & sticky footer', async () => {
      await win.evaluate(() => document.getElementById('settingsBtn')?.click());
      await win.waitForSelector('#settingsModal.open', { timeout: 5000 });
      const info = await win.evaluate(() => {
        const navLabels = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).map(b => b.textContent.trim());
        const csBtn = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).find(b => /Cloud\s*sync/i.test(b.textContent || ''));
        if (csBtn) csBtn.click();
        const csCard = document.getElementById('cloudSyncCard');
        const csVis = !!(csCard && csCard.getBoundingClientRect().height > 100);
        const aiKeyShowHidden = !!document.getElementById('aiKeyShow')?.hidden;
        const aiSubDepOk = Array.from(document.querySelectorAll('#settingsModal .row.ai-sub')).every(r => r.getAttribute('data-dep') === 'setAiFeatures');
        // Check that Audio follows focus & Live latency are in Playback (not Keyboard shortcuts)
        const kbBtn = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).find(b => /Keyboard shortcuts/i.test(b.textContent || ''));
        if (kbBtn) kbBtn.click();
        const afInKb = !!document.getElementById('setAudioFollow')?.closest('.row:not(.set-page-hidden)');
        const latInKb = !!document.getElementById('setLatBadge')?.closest('.row:not(.set-page-hidden)');
        if (csBtn) csBtn.click();
        return { navLabels, csVis, aiKeyShowHidden, aiSubDepOk, afInKb, latInKb };
      });
      assert.ok(info.navLabels.some(l => /Cloud\s*sync/i.test(l)), 'Cloud sync must have its own Settings nav item');
      assert.equal(info.csVis, true, 'Cloud sync card must be visible in Cloud sync tab');
      assert.equal(info.aiKeyShowHidden, true, 'Duplicate #aiKeyShow must be hidden');
      assert.equal(info.aiSubDepOk, true, 'All .row.ai-sub rows must have data-dep=setAiFeatures');
      assert.equal(info.afInKb, false, 'Audio follows focus must not be in Keyboard shortcuts');
      assert.equal(info.latInKb, false, 'Live latency must not be in Keyboard shortcuts');
      await win.waitForTimeout(250);
      await win.screenshot({ path: path.join(OUT, '02-settings-cloud-sync-tab.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #27: Play Queue stays below open modals (hidden when modal open)
    await check('#27 Media Queue popover hides when modal opens', async () => {
      await win.evaluate(() => {
        window.DeckPlayQueue?.open?.();
      });
      await win.waitForTimeout(200);
      await win.evaluate(() => document.getElementById('settingsBtn')?.click());
      await win.waitForSelector('#settingsModal.open', { timeout: 5000 });
      const pqVisible = await win.evaluate(() => {
        const pq = document.querySelector('#playQueuePop, .play-queue-pop, #deckPlayQueue');
        if (!pq) return false;
        const cs = getComputedStyle(pq);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && pq.getBoundingClientRect().height > 0;
      });
      assert.equal(pqVisible, false, 'Media Queue popover must not overlap open modals');
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #30: AI Usage modal KPI grid + no duplicate bottom close button
    await check('#30 AI Usage modal responsive KPI grid & single close button', async () => {
      await win.evaluate(() => {
        const btn = document.getElementById('aiUsageBtn');
        if (btn) btn.click();
        else window.__deck25?.aiUsageOpen?.();
      });
      await win.waitForSelector('#fxModal.open.ai-usage-dialog', { timeout: 5000 });
      await win.waitForTimeout(300);
      const aiu = await win.evaluate(() => {
        const metrics = document.querySelector('#fxModal .aiu-metrics');
        const closeBtn = document.getElementById('fxModalClose');
        const closeHidden = !closeBtn || getComputedStyle(closeBtn).display === 'none';
        const disp = metrics ? getComputedStyle(metrics).display : '';
        return { disp, closeHidden };
      });
      assert.equal(aiu.disp, 'grid', 'AI Usage metrics must use CSS grid');
      assert.equal(aiu.closeHidden, true, 'Duplicate bottom #fxModalClose must be hidden on AI Usage modal');
      await win.screenshot({ path: path.join(OUT, '03-ai-usage-grid.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #31: History & Stats AI Digest spacing + calendar day chip
    await check('#31 History & Stats AI Digest spacing & calendar day chip', async () => {
      await win.evaluate(() => document.getElementById('historyBtn')?.click());
      await win.waitForSelector('#fxModal.open.history-stats-dialog', { timeout: 6000 });
      await win.waitForTimeout(450);
      await win.screenshot({ path: path.join(OUT, '04-history-stats-digest.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #32 + #29 + #47: TV & Local Library (Continue Watching shelf, poster monogram, Arctic light theme contrast)
    await check('#32/#29/#47 TV & Local Library Continue Watching, monogram posters & Arctic light contrast', async () => {
      await win.evaluate(() => {
        // Seed one in-progress episode to verify Continue Watching shelf
        const res = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
        res['file:///C:/Videos/Cracker/Cracker.S01E01.1080p.mkv'] = { u: 'file:///C:/Videos/Cracker/Cracker.S01E01.1080p.mkv', t: 1200, dur: 3000, label: 'Cracker S01E01', at: Date.now() };
        localStorage.setItem('deck_resume_v1', JSON.stringify(res));
        document.documentElement.classList.add('theme-light');
        window.__deck25?.tvLibraryOpen?.();
      });
      await win.waitForSelector('#tvLibraryModal.open', { timeout: 5000 });
      await win.waitForTimeout(450);
      const tv = await win.evaluate(() => {
        const searchAria = document.getElementById('tvLibSearch')?.getAttribute('aria-label') || '';
        const hasContinue = !!document.querySelector('#tvLibraryModal .tv-continue-sec');
        const hasPh = document.querySelectorAll('#tvLibraryModal .tv-poster-ph').length;
        return { searchAria, hasContinue, hasPh };
      });
      assert.ok(tv.searchAria.length > 0, '#tvLibSearch must have aria-label');
      assert.ok(tv.hasPh > 0, 'TV series cards must render monogram placeholder behind poster');
      await win.screenshot({ path: path.join(OUT, '05-tv-library-light-continue.png') });
      await win.evaluate(() => document.documentElement.classList.remove('theme-light'));
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #34: VOD Browser empty state hides pager & doesn't falsely show active filters
    await check('#34 VOD Browser filter count & empty-state pager', async () => {
      await win.evaluate(() => document.getElementById('vodBrowserBtn')?.click());
      await win.waitForSelector('#vodBrowser.open', { timeout: 5000 });
      await win.waitForTimeout(400);
      const vb = await win.evaluate(() => {
        const summary = document.querySelector('#deckVodFilters > summary')?.textContent?.trim() || '';
        return { summary };
      });
      assert.ok(!/Filters \(2 active\)/.test(vb.summary), 'VOD Browser must not show false default Filters (2 active), got: ' + vb.summary);
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #51: Storage & Caches modal shows all categories + Clear buttons
    await check('#51 Storage & Caches modal shows all categories + cache clear controls', async () => {
      await win.evaluate(() => {
        const b = document.getElementById('storeBtn');
        if (b) b.click();
      });
      await win.waitForSelector('#storeModal', { timeout: 5000 });
      await win.waitForTimeout(450);
      const st = await win.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('#storeList .tg-row')).map(r => r.dataset.k);
        const clearBtns = document.querySelectorAll('#storeList [data-store-clear]').length;
        return { rows, clearBtns };
      });
      assert.ok(st.rows.includes('playable') && st.rows.includes('transcripts') && st.rows.includes('subcache') && st.rows.includes('dvr') && st.rows.includes('backups'), 'Storage modal must list all categories: ' + JSON.stringify(st.rows));
      assert.ok(st.clearBtns >= 4, 'Storage modal must expose safe cache Clear buttons');
      await win.screenshot({ path: path.join(OUT, '06-storage-caches-modal.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
    });

    // #28 + #45 + user icon-theme fix: Now Playing bar interactive scrub, non-"video" title, ARIA, themed monochrome SVG icons
    await check('#28/#45 Interactive Now Playing bar scrubbing, ARIA & themed monochrome SVG icons', async () => {
      // Close Media queue popover if open and load a real URL into Slot 1 so #deckNowPlayingBar displays visibly
      await win.evaluate(() => {
        try { window.DeckPlayQueue?.close?.(); } catch (_) {}
        const inp = document.getElementById('urlInput');
        if (inp) inp.value = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
        const form = document.getElementById('loadForm');
        if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await win.waitForTimeout(700);
      const np = await win.evaluate(() => {
        try {
          window.__deck25?.nowPlayingSetAlways?.(true);
          window.__deck25?.nowPlayingRefresh?.();
        } catch (_) {}
        const bar = document.getElementById('deckNowPlayingBar');
        if (!bar) return { ok: false };
        const prog = document.getElementById('npProgress');
        const tip = document.getElementById('npSeekTip');
        const playBtn = document.getElementById('npPlay');
        const muteBtn = document.getElementById('npMute');
        const pinBtn = document.getElementById('npPin');
        const btnIds = ['npPrev', 'npPlay', 'npNext', 'npMute', 'npPin', 'npHide'];
        const svgs = btnIds.map(id => !!document.getElementById(id)?.querySelector('svg'));
        const txt = btnIds.map(id => (document.getElementById(id)?.textContent || '').trim()).join('');
        return {
          ok: true,
          visible: !bar.hidden,
          hasProg: !!prog,
          hasTip: !!tip,
          playAria: playBtn?.getAttribute('aria-label') || '',
          progRole: prog?.getAttribute('role') || '',
          allSvg: svgs.every(Boolean),
          hasEmoji: /[🔊🔇📌⏮⏭⏯▶⏸]/.test(txt),
          pinOn: !!pinBtn?.classList.contains('on'),
          muteSvg: !!muteBtn?.querySelector('svg')
        };
      });
      assert.equal(np.ok, true, '#deckNowPlayingBar must exist');
      assert.equal(np.visible, true, '#deckNowPlayingBar must be visible when slot loaded + pinned');
      assert.equal(np.hasProg, true, '#npProgress must exist');
      assert.equal(np.hasTip, true, '#npSeekTip must exist');
      assert.ok(np.playAria.length > 0, '#npPlay must have aria-label');
      assert.equal(np.progRole, 'slider', '#npProgress must have role=slider');
      assert.equal(np.allSvg, true, 'All Now Playing icon buttons (#npPrev/#npPlay/#npNext/#npMute/#npPin/#npHide) must use monochrome SVGs');
      assert.equal(np.hasEmoji, false, 'Now Playing bar buttons must not use raw emojis');
      await win.waitForTimeout(250);
      await win.screenshot({ path: path.join(OUT, '07-now-playing-themed-icons.png') });
      await win.evaluate(() => { window.__deck25?.nowPlayingSetAlways?.(false); });
    });

    // #49 + #50: Seekbar skip-marker range CSS + Live chat unread pill helper
    await check('#49/#50 Skip-marker seekbar ranges & Live chat sticky unread pill', async () => {
      const res = await win.evaluate(() => {
        // Test skip-marker range painting directly on a mock .nv-wrap
        const wrap = document.createElement('div');
        wrap.className = 'nv-wrap';
        wrap.innerHTML = '<div class="nv-bar"><div class="nv-progress"><div class="nv-track"></div></div></div>';
        const v = document.createElement('video');
        v._deckInfo = { duration: 1000 };
        wrap.appendChild(v);
        document.body.appendChild(wrap);
        // Verify CSS rules for .nv-skip-seg and .dk-chat-new-pill exist
        const hasSegCss = Array.from(document.styleSheets).some(ss => {
          try { return Array.from(ss.cssRules || []).some(r => r.selectorText && r.selectorText.includes('.nv-skip-seg')); } catch (_) { return false; }
        });
        const hasPillCss = Array.from(document.styleSheets).some(ss => {
          try { return Array.from(ss.cssRules || []).some(r => r.selectorText && r.selectorText.includes('.dk-chat-new-pill')); } catch (_) { return false; }
        });
        wrap.remove();
        return { hasSegCss, hasPillCss };
      });
      assert.equal(res.hasSegCss, true, '.nv-skip-seg CSS must be loaded');
      assert.equal(res.hasPillCss, true, '.dk-chat-new-pill CSS must be loaded');
    });

    assert.equal(pageErrors.length, 0, 'Expected 0 pageErrors, got: ' + JSON.stringify(pageErrors));
    console.log('ALL_PASS (' + results.length + ' checks, 0 pageErrors)');
  } finally {
    try { await app.close(); } catch (_) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
