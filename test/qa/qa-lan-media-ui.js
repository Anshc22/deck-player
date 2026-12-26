'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { createLanMedia } = require('../../main-modules/lan-media');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/lan-media-ui');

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-ui-prof-'));
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-ui-peer-'));
  const transfersDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-ui-dl-'));
  copyRealProfile(profile);

  // Point copied profile's lanTransferDir to our temp folder so we never write to the user's real Videos folder,
  // and disable auto-sync on the temp copy so QA fixtures never push to the user's real Supabase cloud vault.
  const settingsPath = path.join(profile, 'deck-settings.json');
  try {
    const s = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {};
    s.lanTransferDir = transfersDir;
    delete s.deviceDisplayName;
    fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2));
  } catch (_) {}
  const syncStatePath = path.join(profile, 'deck-sync-state.json');
  try {
    if (fs.existsSync(syncStatePath)) {
      const st = JSON.parse(fs.readFileSync(syncStatePath, 'utf8'));
      st.enabled = false;
      fs.writeFileSync(syncStatePath, JSON.stringify(st, null, 2));
    }
  } catch (_) {}

  // Create a live in-process remote LAN peer ("ANSH-3050-LAPTOP") serving 2 real episode files + sidecar .srt
  const remoteMediaDir = path.join(remoteRoot, 'media');
  const remoteUserData = path.join(remoteRoot, 'ud');
  fs.mkdirSync(remoteMediaDir, { recursive: true });
  fs.mkdirSync(remoteUserData, { recursive: true });

  const ep1Bytes = crypto.randomBytes(128 * 1024);
  const ep1Sha = crypto.createHash('sha256').update(ep1Bytes).digest('hex');
  const ep1Path = path.join(remoteMediaDir, 'LanDemoShow.S01E01.Pilot.1080p.mp4');
  const ep1SubPath = path.join(remoteMediaDir, 'LanDemoShow.S01E01.Pilot.1080p.srt');
  const ep2Path = path.join(remoteMediaDir, 'LanDemoShow.S01E02.SecondStep.1080p.mp4');
  const ep2SubPath = path.join(remoteMediaDir, 'LanDemoShow.S01E02.SecondStep.1080p.srt');
  fs.writeFileSync(ep1Path, ep1Bytes);
  fs.writeFileSync(ep1SubPath, '1\n00:00:00,500 --> 00:00:03,000\nEpisode 1 Subtitle\n', 'utf8');
  const ff = spawnSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'smptebars=duration=2:size=320x180:rate=15',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ep2Path
  ], { stdio: 'ignore', timeout: 10000 });
  const hasRealEp2Video = ff.status === 0 && fs.existsSync(ep2Path) && fs.statSync(ep2Path).size > 2048;
  if (!hasRealEp2Video) fs.writeFileSync(ep2Path, crypto.randomBytes(64 * 1024));
  fs.writeFileSync(ep2SubPath, '1\n00:00:00,500 --> 00:00:03,000\nEpisode 2 Stream Subtitle\n', 'utf8');

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  let remotePeer = null;
  const pageErrors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.setViewportSize({ width: 1600, height: 1000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(3000);

    // Read the copied profile's real Cloud Sync status from lanSelfInfo
    const selfInfo = await win.evaluate(() => window.deck.lanSelfInfo());
    console.log('SELF_INFO:', JSON.stringify({
      deviceName: selfInfo.deviceName,
      accountSignedIn: selfInfo.accountSignedIn,
      hasEmail: !!selfInfo.accountEmail,
      hasAccountTag: !!selfInfo.accountTag
    }));

    // Read the real synced userId from the copied profile's deck-sync-state.json so the remote peer
    // authenticates with the exact same Cloud Sync account!
    let syncUserId = '';
    try {
      const st = JSON.parse(fs.readFileSync(path.join(profile, 'deck-sync-state.json'), 'utf8'));
      syncUserId = String(st.userId || '');
    } catch (_) {}

    remotePeer = createLanMedia({
      userDataDir: remoteUserData,
      deviceName: 'ANSH-3050-LAPTOP',
      disableUdp: true,
      requireSyncAccount: !!(selfInfo.accountSignedIn && syncUserId),
      getSyncAccount: () => ({ signedIn: true, userId: syncUserId, email: selfInfo.accountEmail || '' })
    });
    const remoteInfo = await remotePeer.start();
    const ep1RemoteUrl = 'file:///Z:/LaptopDrive/LanDemoShow/LanDemoShow.S01E01.Pilot.1080p.mp4';
    const ep2RemoteUrl = 'file:///Z:/LaptopDrive/LanDemoShow/LanDemoShow.S01E02.SecondStep.1080p.mp4';
    remotePeer.registerCatalog([
      { path: ep1Path, url: ep1RemoteUrl, title: 'LanDemoShow · S01E01 · Pilot', show: 'LanDemoShow', season: 1, episode: 1, epTag: 'S01E01', quality: '1080P' },
      { path: ep2Path, url: ep2RemoteUrl, title: 'LanDemoShow · S01E02 · SecondStep', show: 'LanDemoShow', season: 1, episode: 2, epTag: 'S01E02', quality: '1080P' }
    ]);

    // 1. Verify More menu: NO new LAN actions added + pin alignment beside checkmark is flush right
    await win.locator('#moreBtn').click();
    await win.waitForTimeout(350);
    const moreCheck = await win.evaluate(() => {
      const menu = document.getElementById('moreMenu');
      const btns = Array.from(menu ? menu.querySelectorAll('button') : []);
      const lanBtns = btns.filter(b => /\b(lan|transfer|stream from|peer server)\b/i.test(b.textContent || ''));
      const pressedWithPin = btns.filter(b => b.getAttribute('aria-pressed') === 'true' && b.querySelector('.menu-pin')).map(b => {
        const br = b.getBoundingClientRect();
        const pr = b.querySelector('.menu-pin').getBoundingClientRect();
        return { id: b.id, label: b.textContent.trim().slice(0, 40), pinDistFromRight: Math.round(br.right - pr.right) };
      });
      return { totalBtns: btns.length, lanBtnCount: lanBtns.length, pressedWithPin };
    });
    console.log('MORE_CHECK:', JSON.stringify(moreCheck));
    assert.equal(moreCheck.lanBtnCount, 0, 'Must NOT add separate LAN actions to More menu');
    for (const p of moreCheck.pressedWithPin) {
      assert.ok(p.pinDistFromRight <= 44, `Pin icon on ${p.id} must stay right-aligned beside checkmark, got ${p.pinDistFromRight}px`);
    }
    await win.screenshot({ path: path.join(OUT, '01-more-menu-pin-aligned.png') });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);

    // 2. Seed remote peers (1 live same-hostname "Ansh" peer + 1 offline removable peer) + remote episodes
    await win.evaluate(({ remoteInfo, ep1RemoteUrl, ep2RemoteUrl }) => {
      const peers = {};
      peers[remoteInfo.peerId] = {
        peerId: remoteInfo.peerId,
        deviceName: 'ANSH-3050-LAPTOP',
        ips: ['127.0.0.1'],
        port: remoteInfo.port,
        token: remoteInfo.token,
        accountTag: remoteInfo.accountTag || '',
        fileCount: 2,
        updatedAt: Date.now()
      };
      peers['offline-removable-001'] = {
        peerId: 'offline-removable-001',
        deviceName: 'OLD-DESKTOP',
        ips: ['192.0.2.55'],
        port: 54321,
        token: 'abcdef0011223344556677889900aabb',
        accountTag: remoteInfo.accountTag || '',
        fileCount: 5,
        updatedAt: Date.now()
      };
      localStorage.setItem('deck_lan_peers_v1', JSON.stringify(peers));

      const res = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
      res[ep1RemoteUrl] = { u: ep1RemoteUrl, label: 'LanDemoShow.S01E01.Pilot.1080p.mp4', t: 180, dur: 2400, at: Date.now() };
      res[ep2RemoteUrl] = { u: ep2RemoteUrl, label: 'LanDemoShow.S01E02.SecondStep.1080p.mp4', t: 0, dur: 2400, at: Date.now() - 1000 };
      localStorage.setItem('deck_resume_v1', JSON.stringify(res));

      const dm = JSON.parse(localStorage.getItem('deck_local_device_map_v1') || '{}');
      dm[ep1RemoteUrl.toLowerCase()] = { devices: ['ANSH-3050-LAPTOP'], lastDevice: 'ANSH-3050-LAPTOP', lastPlayedAt: Date.now(), lastSeenByDevice: { 'ANSH-3050-LAPTOP': Date.now() } };
      dm[ep2RemoteUrl.toLowerCase()] = { devices: ['ANSH-3050-LAPTOP'], lastDevice: 'ANSH-3050-LAPTOP', lastPlayedAt: Date.now(), lastSeenByDevice: { 'ANSH-3050-LAPTOP': Date.now() } };
      localStorage.setItem('deck_local_device_map_v1', JSON.stringify(dm));
    }, { remoteInfo, ep1RemoteUrl, ep2RemoteUrl });

    // 3. Open TV & Local Library and verify Cloud Sync auth + peer discovery
    await win.evaluate(() => { window.__deck25.tvLibraryOpen(); });
    if (selfInfo.accountSignedIn) {
      await win.waitForFunction(() => {
        const online = document.querySelector('#tvLanBar .tv-peer-pill.online');
        return !!online && /ANSH-3050-LAPTOP/.test(online.textContent || '');
      }, null, { timeout: 12000 });
      await win.waitForTimeout(300);

      // Verify single deduplicated peer pill + Cloud Sync account badge + remove offline peer + inline rename!
      const gridBeforeRename = await win.evaluate(() => ({
        peers: Array.from(document.querySelectorAll('#tvLanBar .tv-peer-pill')).map(el => ({ cls: el.className, text: el.textContent.trim() })),
        demoBadge: Array.from(document.querySelectorAll('#tvLibraryModal .tv-show-card')).find(c => /LanDemoShow/i.test(c.textContent || ''))?.querySelector('.tv-card-dev')?.textContent?.trim() || ''
      }));
      console.log('LAN_GRID_SIGNED_IN:', JSON.stringify(gridBeforeRename));
      assert.equal(gridBeforeRename.peers.filter(p => p.text.includes('ANSH-3050-LAPTOP')).length, 1, 'Peer pills must be deduplicated');
      assert.ok(gridBeforeRename.peers.some(p => p.cls.includes('acct')), 'Cloud Sync verified account chip must show');
      assert.ok(gridBeforeRename.peers.some(p => p.cls.includes('offline') && p.text.includes('OLD-DESKTOP')), 'Offline peer pill must appear before removal');

      // Remove offline peer via × button -> verifies clean removal + tombstone
      await win.locator('#tvLanBar [data-remove-peer="offline-removable-001"]').click();
      await win.waitForTimeout(250);
      const afterRemove = await win.evaluate(() => ({
        hasOldDesktop: !!document.querySelector('#tvLanBar [data-remove-peer="offline-removable-001"]'),
        tombstone: !!(JSON.parse(localStorage.getItem('deck_lan_peers_v1') || '{}')['offline-removable-001']?.deleted)
      }));
      assert.equal(afterRemove.hasOldDesktop, false, 'Removed offline peer pill must disappear immediately');
      assert.equal(afterRemove.tombstone, true, 'Removed offline peer must write synced tombstone');

      // Rename THIS PC inline -> "Living Room PC"
      await win.locator('#tvRenameSelfBtn').click();
      await win.locator('#tvRenameInput').fill('Living Room PC');
      await win.locator('#tvRenameInput').press('Enter');
      await win.waitForTimeout(350);

      // Rename remote peer inline -> "3050 Laptop"
      await win.locator('#tvLanBar [data-rename-peer="0"]').click();
      await win.locator('#tvRenameInput').fill('3050 Laptop');
      await win.locator('#tvRenameInput').press('Enter');
      await win.waitForTimeout(350);

      const afterRename = await win.evaluate(() => ({
        stats: document.getElementById('tvLibStats')?.textContent || '',
        selfPill: document.querySelector('#tvLanBar .tv-peer-pill.self')?.textContent?.trim() || '',
        onlinePill: document.querySelector('#tvLanBar .tv-peer-pill.online')?.textContent?.trim() || '',
        demoBadge: Array.from(document.querySelectorAll('#tvLibraryModal .tv-show-card')).find(c => /LanDemoShow/i.test(c.textContent || ''))?.querySelector('.tv-card-dev')?.textContent?.trim() || ''
      }));
      console.log('AFTER_RENAME:', JSON.stringify(afterRename));
      assert.ok(afterRename.stats.includes('Living Room PC'), 'Header stats must reflect renamed local device');
      assert.ok(afterRename.selfPill.includes('Living Room PC'), 'Self chip must reflect renamed local device');
      assert.ok(afterRename.onlinePill.includes('3050 Laptop'), 'Online peer pill must reflect renamed alias');
      assert.ok(afterRename.demoBadge.includes('3050 Laptop'), 'Show poster badge must reflect renamed alias');
      await win.screenshot({ path: path.join(OUT, '02-tv-library-renamed-peers.png') });

      // Right-click LanDemoShow poster card -> verify show context menu + Escape only closes menu
      await win.locator('#tvLibraryModal .tv-show-card', { hasText: 'LanDemoShow' }).click({ button: 'right' });
      await win.waitForTimeout(200);
      const showCtx = await win.evaluate(() => {
        const m = document.querySelector('.tv-ctx-menu');
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return {
          visible: r.width > 120 && r.height > 100,
          zIndex: Number(getComputedStyle(m).zIndex) || 0,
          items: Array.from(m.querySelectorAll('.ctx-item')).map(b => b.textContent.trim())
        };
      });
      console.log('SHOW_CTX_MENU:', JSON.stringify(showCtx));
      assert.ok(showCtx && showCtx.visible, 'Show poster right-click menu must open and be visible');
      assert.ok(showCtx.items.some(t => /Open series/i.test(t)), 'Show menu must include Open series');
      assert.ok(showCtx.items.some(t => /Stream S01E01/i.test(t)), 'Show menu must include Stream S01E01');
      assert.ok(showCtx.items.some(t => /Save all missing episodes/i.test(t)), 'Show menu must include Save all missing episodes');
      assert.ok(showCtx.items.some(t => /Mark all episodes watched/i.test(t)), 'Show menu must include Mark all episodes watched');
      assert.ok(showCtx.items.some(t => /Remove series from library/i.test(t)), 'Show menu must include Remove series from library');
      await win.screenshot({ path: path.join(OUT, '07-ctx-menu-show-card.png') });

      // Escape must close only the context menu, keeping #tvLibraryModal open
      await win.keyboard.press('Escape');
      await win.waitForTimeout(150);
      const afterEsc = await win.evaluate(() => ({
        ctxOpen: !!document.querySelector('.tv-ctx-menu'),
        modalOpen: !!document.getElementById('tvLibraryModal')
      }));
      assert.equal(afterEsc.ctxOpen, false, 'Escape must close TV context menu');
      assert.equal(afterEsc.modalOpen, true, 'Escape on context menu must NOT close TV Library modal');

      // Open LanDemoShow detail view -> verify Hero + Episode rows have renamed device + Stream + Save
      await win.locator('#tvLibraryModal .tv-show-card', { hasText: 'LanDemoShow' }).click();
      await win.waitForTimeout(300);
      await win.screenshot({ path: path.join(OUT, '03-show-detail-stream-save.png') });

      // Right-click streamable Episode 1 row -> verify stream/save/watched/reset/remove actions + live Mark as watched
      await win.locator('#tvLibraryModal .tv-ep-row').first().click({ button: 'right' });
      await win.waitForTimeout(200);
      const epStreamCtx = await win.evaluate(() => {
        const m = document.querySelector('.tv-ctx-menu');
        if (!m) return null;
        return {
          items: Array.from(m.querySelectorAll('.ctx-item')).map(b => b.textContent.trim())
        };
      });
      console.log('EP_STREAM_CTX_MENU:', JSON.stringify(epStreamCtx));
      assert.ok(epStreamCtx && epStreamCtx.items.some(t => /Stream from 3050 Laptop/i.test(t)), 'Episode menu must include Stream from peer');
      assert.ok(epStreamCtx.items.some(t => /Stream in slot/i.test(t)), 'Episode menu must include Stream in slot… submenu');
      assert.ok(epStreamCtx.items.some(t => /Stream in new slot/i.test(t)), 'Episode menu must include Stream in new slot');
      assert.ok(epStreamCtx.items.some(t => /Save to this PC/i.test(t)), 'Episode menu must include Save to this PC');
      assert.ok(epStreamCtx.items.some(t => /Mark as watched/i.test(t)), 'Episode menu must include Mark as watched');
      assert.ok(epStreamCtx.items.some(t => /Reset resume progress/i.test(t)), 'Episode menu must include Reset resume progress');
      assert.ok(epStreamCtx.items.some(t => /Remove from library/i.test(t)), 'Episode menu must include Remove from library');
      await win.screenshot({ path: path.join(OUT, '08-ctx-menu-episode-row.png') });

      // Click Mark as watched -> verify immediate watched update
      await win.locator('.tv-ctx-menu .ctx-item', { hasText: 'Mark as watched' }).click();
      await win.waitForTimeout(200);
      const watchedAfter = await win.evaluate(() => {
        const firstRow = document.querySelector('#tvLibraryModal .tv-ep-row');
        return !!firstRow && firstRow.classList.contains('watched') && /Watched/.test(firstRow.textContent || '');
      });
      assert.equal(watchedAfter, true, 'Mark as watched from context menu must immediately update the episode row');

      // Save Episode 1 -> verify file + .srt + Play transition
      await win.locator('#tvLibraryModal .tv-ep-row').first().locator('.tv-ep-save').click();
      await win.waitForFunction(() => {
        const firstRow = document.querySelector('#tvLibraryModal .tv-ep-row');
        return firstRow && !!firstRow.querySelector('.tv-ep-play') && !firstRow.querySelector('.tv-ep-save');
      }, null, { timeout: 12000 });
      await win.waitForTimeout(300);

      // Right-click now-local Episode 1 row -> verify local file actions
      await win.locator('#tvLibraryModal .tv-ep-row').first().click({ button: 'right' });
      await win.waitForTimeout(200);
      const epLocalCtx = await win.evaluate(() => {
        const m = document.querySelector('.tv-ctx-menu');
        return m ? Array.from(m.querySelectorAll('.ctx-item')).map(b => b.textContent.trim()) : [];
      });
      console.log('EP_LOCAL_CTX_MENU:', JSON.stringify(epLocalCtx));
      assert.ok(epLocalCtx.some(t => /Play in active slot/i.test(t)), 'Local episode menu must include Play in active slot');
      assert.ok(epLocalCtx.some(t => /Play in slot/i.test(t)), 'Local episode menu must include Play in slot… submenu');
      assert.ok(epLocalCtx.some(t => /Open in new slot/i.test(t)), 'Local episode menu must include Open in new slot');
      assert.ok(epLocalCtx.some(t => /Show in folder/i.test(t)), 'Local episode menu must include Show in folder');
      assert.ok(epLocalCtx.some(t => /Copy file path/i.test(t)), 'Local episode menu must include Copy file path');
      assert.ok(epLocalCtx.some(t => /Mark as unwatched/i.test(t)), 'Watched local episode menu must include Mark as unwatched');
      // Hover "Play in slot…" to open the particular-slot submenu and screenshot both menus together
      await win.locator('.tv-ctx-menu .ctx-item', { hasText: /Play in slot/i }).hover();
      await win.waitForTimeout(200);
      const subItems = await win.evaluate(() => {
        const sub = document.querySelector('.tv-ctx-sub');
        if (!sub) return [];
        return Array.from(sub.querySelectorAll('.ctx-item')).map(b => b.textContent.trim());
      });
      console.log('EP_LOCAL_SLOT_SUBMENU:', JSON.stringify(subItems));
      assert.ok(subItems.some(t => /Slot 1/i.test(t)), 'Slot submenu must list Slot 1');
      assert.ok(subItems.some(t => /New slot/i.test(t)), 'Slot submenu must include New slot option');
      await win.screenshot({ path: path.join(OUT, '09-ctx-menu-local-episode.png') });
      // ArrowLeft closes only the slot submenu; Escape closes the main menu while keeping TV Library open
      await win.locator('.tv-ctx-sub .ctx-item').first().focus();
      await win.keyboard.press('ArrowLeft');
      await win.waitForTimeout(120);
      const afterArrowLeft = await win.evaluate(() => ({ sub: !!document.querySelector('.tv-ctx-sub'), main: !!document.querySelector('.tv-ctx-menu') }));
      assert.equal(afterArrowLeft.sub, false, 'ArrowLeft must close slot submenu');
      assert.equal(afterArrowLeft.main, true, 'ArrowLeft must keep main context menu open');
      await win.keyboard.press('Escape');
      await win.waitForTimeout(150);
      const afterEscAll = await win.evaluate(() => ({ sub: !!document.querySelector('.tv-ctx-sub'), main: !!document.querySelector('.tv-ctx-menu'), modal: !!document.getElementById('tvLibraryModal') }));
      assert.equal(afterEscAll.sub, false, 'Escape must leave no orphaned submenu');
      assert.equal(afterEscAll.main, false, 'Escape must close main context menu');
      assert.equal(afterEscAll.modal, true, 'Escape on context menu must keep TV Library open');

      const savedFilePath = path.join(transfersDir, 'LanDemoShow', 'LanDemoShow.S01E01.Pilot.1080p.mp4');
      const savedSubPath = path.join(transfersDir, 'LanDemoShow', 'LanDemoShow.S01E01.Pilot.1080p.srt');
      assert.equal(fs.existsSync(savedFilePath), true, 'Downloaded video must exist on disk');
      assert.equal(fs.existsSync(savedSubPath), true, 'Downloaded sidecar .srt must exist on disk');
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(savedFilePath)).digest('hex'), ep1Sha);
      await win.screenshot({ path: path.join(OUT, '04-after-save-now-local.png') });

      // Stream Episode 2 -> verify tokenized + acct LAN stream URL + clean metadata
      await win.locator('#tvLibraryModal .tv-ep-row').nth(1).locator('.tv-ep-stream').click();
      await win.waitForTimeout(600);
      const streamCheck = await win.evaluate(() => ({
        modalStillOpen: !!document.getElementById('tvLibraryModal'),
        slot: window.__deck25.tvActiveSlotInfo()
      }));
      console.log('STREAM_CHECK:', JSON.stringify({
        modalStillOpen: streamCheck.modalStillOpen,
        hasLanStreamPath: /\/lan\/stream\//.test(streamCheck.slot.url),
        hasToken: /[?&]token=/.test(streamCheck.slot.url),
        hasAcct: /[?&]acct=/.test(streamCheck.slot.url),
        label: streamCheck.slot.label
      }));
      assert.equal(streamCheck.modalStillOpen, false);
      assert.match(streamCheck.slot.url, /\/lan\/stream\//);
      assert.match(streamCheck.slot.url, /[?&]acct=/);
      assert.match(streamCheck.slot.label, /LanDemoShow/i);

      // Verify Now Playing bar thumbnail loads on LAN-streamed file (live video frame capture) + clean title (no double dot!)
      if (hasRealEp2Video) {
        await win.evaluate(() => {
          if (window.__deck25 && window.__deck25.nowPlayingSetAlways) window.__deck25.nowPlayingSetAlways(true);
        });
        await win.waitForFunction(() => {
          const v = document.querySelector('#screens video, .screen-frame video');
          const np = window.__deck25 && window.__deck25.nowPlayingBar ? window.__deck25.nowPlayingBar() : null;
          return !!(v && v.readyState >= 2 && v.videoWidth > 0 && np && np.visible && np.hasThumbImg);
        }, null, { timeout: 10000 });
        await win.waitForTimeout(250);

        const npCheck = await win.evaluate(() => {
          const np = window.__deck25.nowPlayingBar();
          const img = document.querySelector('#npArt img');
          const tipThumb = window.__deck25 && window.__deck25.tvTipThumb ? window.__deck25.tvTipThumb(window.__deck25.tvActiveSlotInfo().url) : '';
          return {
            title: np.title,
            visible: np.visible,
            hasThumbImg: np.hasThumbImg,
            isJpegFrame: /^data:image\/jpeg/i.test(np.thumbSrc || ''),
            naturalWidth: img ? img.naturalWidth : 0,
            naturalHeight: img ? img.naturalHeight : 0,
            hasDoubleDot: /·\s*·/.test(np.title || ''),
            tipThumbIsJpeg: /^data:image\/jpeg/i.test(tipThumb || '')
          };
        });
        console.log('LAN_NP_THUMB_CHECK:', JSON.stringify(npCheck));
        assert.equal(npCheck.visible, true, 'Now Playing bar must be visible when pinned');
        assert.equal(npCheck.hasThumbImg, true, 'Now Playing bar must display real thumbnail for LAN stream');
        assert.equal(npCheck.isJpegFrame, true, 'Now Playing bar must capture live JPEG frame from LAN <video> when no TVMaze art exists');
        assert.ok(npCheck.naturalWidth > 0 && npCheck.naturalHeight > 0, 'Now Playing thumbnail image must decode cleanly');
        assert.equal(npCheck.hasDoubleDot, false, 'Now Playing title must NOT have double middle dot (Cracker · · S01E01), got: ' + npCheck.title);
        assert.equal(npCheck.tipThumbIsJpeg, true, 'deckTipThumb must also return captured frame for LAN stream');
        await win.screenshot({ path: path.join(OUT, '10-now-playing-lan-stream-thumb.png') });

        // Verify broken HTTP thumbnail URL falls back cleanly to live <video> frame instead of blank icon
        await win.evaluate(() => {
          const u = window.__deck25.tvActiveSlotInfo().url;
          window.__deck25.tvSetLanThumb(u, 'http://127.0.0.1:9/dead-thumb.jpg');
          window.__deck25.nowPlayingRefresh();
        });
        await win.waitForFunction(() => {
          const np = window.__deck25.nowPlayingBar();
          return np && np.hasThumbImg && /^data:image\/jpeg/i.test(np.thumbSrc || '');
        }, null, { timeout: 6000 });
        const fallbackCheck = await win.evaluate(() => window.__deck25.nowPlayingBar());
        console.log('BROKEN_THUMB_FALLBACK:', JSON.stringify({ hasThumbImg: fallbackCheck.hasThumbImg, isJpeg: /^data:image\/jpeg/i.test(fallbackCheck.thumbSrc || '') }));

        // Verify Active Devices + Host Streaming Activity + Host-only Stop Stream inside #tvLibraryModal!
        await win.evaluate(async () => {
          await window.__deck25.tvLanPublish(true);
          window.__deck25.tvLibraryOpen();
        });
        await win.waitForSelector('#tvLibraryModal #tvLanBar', { timeout: 10000 });
        await win.waitForTimeout(600);

        // Trigger a real outbound stream from THIS app's own LAN server to a simulated remote client ("Living Room PC")
        const selfLan = await win.evaluate(async () => {
          const info = await window.deck.lanSelfInfo();
          const st = window.__deck25.tvLanState();
          return { info, hostStreams: st && st.hostStreams };
        });
        const selfBase = `http://127.0.0.1:${selfLan.info.port}`;
        const selfCat = await new Promise((resolve, reject) => {
          const req = http.request(`${selfBase}/lan/catalog`, {
            headers: { 'X-Deck-Token': selfLan.info.token, 'X-Deck-Account': selfLan.info.accountTag }
          }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
          });
          req.on('error', reject);
          req.end();
        });
        assert.ok(Array.isArray(selfCat.items) && selfCat.items.length >= 1, 'Host catalog must include locally saved episode');
        const hostFileId = selfCat.items[0].id;
        const hostSid = 'qa-host-stream-001';
        const hostStreamUrl = `${selfBase}/lan/stream/${hostFileId}/${encodeURIComponent(selfCat.items[0].fileName)}?token=${encodeURIComponent(selfLan.info.token)}&acct=${encodeURIComponent(selfLan.info.accountTag)}&client=${encodeURIComponent('Bedroom Tablet')}&clientId=lan-bedroom-tab&sid=${hostSid}&kind=stream`;
        const streamPullStatus = await new Promise((resolve, reject) => {
          const req = http.request(hostStreamUrl, { headers: { Range: 'bytes=0-16383' } }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          });
          req.on('error', reject);
          req.end();
        });
        assert.equal(streamPullStatus, 206, 'Simulated remote client must receive 206 stream from host');

        await win.evaluate(() => window.__deck25.tvLanRefreshActivity());
        await win.waitForSelector('#tvLibraryModal #tvLanActivity .tv-stream-row.is-host [data-stop-stream]', { timeout: 8000 });
        await win.waitForTimeout(250);

        const activityCheck = await win.evaluate(() => {
          const bar = document.getElementById('tvLanBar');
          const act = document.getElementById('tvLanActivity');
          const activeBadge = bar ? (bar.querySelector('.tv-peer-pill.active-count')?.textContent?.trim() || '') : '';
          const selfHosting = bar ? (bar.querySelector('.tv-peer-pill.self .tv-hosting-tag')?.textContent?.trim() || '') : '';
          const rows = act ? Array.from(act.querySelectorAll('.tv-stream-row')).map(r => ({
            isHost: r.classList.contains('is-host'),
            text: r.textContent.replace(/\s+/g, ' ').trim(),
            hasStopBtn: !!r.querySelector('[data-stop-stream]'),
            hasReadonly: !!r.querySelector('.tv-stream-readonly')
          })) : [];
          return { activeBadge, selfHosting, rows };
        });
        console.log('LAN_ACTIVITY_UI_CHECK:', JSON.stringify(activityCheck));
        assert.match(activityCheck.activeBadge, /2 active/i, 'Active devices badge must show 2 active');
        assert.match(activityCheck.selfHosting, /Hosting 1/i, 'This PC pill must show Hosting 1');
        assert.ok(activityCheck.rows.some(r => r.isHost && r.hasStopBtn && /Bedroom Tablet/i.test(r.text)), 'Host stream row must show target device and Stop stream button');
        assert.ok(activityCheck.rows.some(r => !r.isHost && !r.hasStopBtn && r.hasReadonly && /LanDemoShow/i.test(r.text)), 'Remote peer host stream row must be visible and read-only');
        await win.screenshot({ path: path.join(OUT, '11-tv-library-active-devices-and-host-streams.png') });

        // Host clicks "Stop stream" -> stream row disappears and client follow-up gets 403 revoked!
        await win.locator('#tvLibraryModal [data-stop-stream]').first().click();
        await win.waitForFunction(() => !document.querySelector('#tvLibraryModal .tv-stream-row.is-host'), null, { timeout: 6000 });
        await win.waitForTimeout(200);
        const afterStopStatus = await new Promise((resolve, reject) => {
          const req = http.request(hostStreamUrl, { headers: { Range: 'bytes=16384-32767' } }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          });
          req.on('error', reject);
          req.end();
        });
        console.log('HOST_STOP_REVOKED_STATUS:', afterStopStatus);
        assert.equal(afterStopStatus, 403, 'Stopped stream session must return 403 Forbidden to the remote client');
        await win.screenshot({ path: path.join(OUT, '12-tv-library-after-host-stop-stream.png') });

        // Verify show consolidation: exact Harry Potter filenames in F:\Downloads\Potter\ merge into 1 show entity
        // (both same-folder AND TVMaze canonical merge), while distinct spin-offs (Bosch vs Bosch: Legacy) stay separate!
        const mergeCheck = await win.evaluate(() => {
          const epA = window.__deck25.tvParseLocal('', 'file:///F:/Downloads/Potter/Harry.Potter.S01E01.The.Boy.Who.Lived.1080p.WEBRip.10Bit.DDP5.1.mkv');
          const epB = window.__deck25.tvParseLocal('', 'file:///F:/Downloads/Potter/Harry.Potter.and.the.Philosophers.Stone.S01E02.1080p.HEVC.x265-MeGusta.mkv');
          const epC = window.__deck25.tvParseLocal('', 'file:///C:/Videos/Random/Harry.Potter.and.the.Philosophers.Stone.S01E03.1080p.mkv');
          const bosch1 = window.__deck25.tvParseLocal('', 'file:///F:/Downloads/Bosch/Bosch.S01E01.1080p.mkv');
          const bosch2 = window.__deck25.tvParseLocal('', 'file:///F:/Downloads/Bosch.Legacy/Bosch.Legacy.S01E01.1080p.mkv');
          const fakeCache = {
            'harry potter': { at: Date.now(), data: { id: 70001, name: 'Harry Potter', poster: '' } },
            'harry potter and the philosophers stone': { at: Date.now(), data: { id: 70001, name: 'Harry Potter', poster: '' } },
            'bosch': { at: Date.now(), data: { id: 470, name: 'Bosch', poster: '' } },
            'bosch legacy': { at: Date.now(), data: { id: 58958, name: 'Bosch: Legacy', poster: '' } }
          };
          const mkGroup = (ep) => ({
            key: ep.show.toLowerCase(),
            name: ep.show,
            year: '',
            seasons: new Map([[ep.season, [ep]]]),
            episodes: [ep]
          });
          // 1) Same folder WITHOUT TVMaze cache (offline / before fetch)
          const sameFolderMerged = window.__deck25.tvConsolidateShows([mkGroup(epA), mkGroup(epB)], {});
          // 2) Different folders WITH TVMaze cache + spin-off guard
          const tvmazeMerged = window.__deck25.tvConsolidateShows([mkGroup(epA), mkGroup(epC), mkGroup(bosch1), mkGroup(bosch2)], fakeCache);

          // Also seed the two Harry Potter files into deck_resume_v1 and re-open TV Library modal to verify 1 card visually
          const res = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
          res['file:///F:/Downloads/Potter/Harry.Potter.S01E01.The.Boy.Who.Lived.1080p.WEBRip.10Bit.DDP5.1.mkv'] = {
            u: 'file:///F:/Downloads/Potter/Harry.Potter.S01E01.The.Boy.Who.Lived.1080p.WEBRip.10Bit.DDP5.1.mkv',
            t: 100, dur: 3000, label: 'Harry.Potter.S01E01.The.Boy.Who.Lived.1080p.WEBRip.10Bit.DDP5.1.mkv', at: Date.now()
          };
          res['file:///F:/Downloads/Potter/Harry.Potter.and.the.Philosophers.Stone.S01E02.1080p.HEVC.x265-MeGusta.mkv'] = {
            u: 'file:///F:/Downloads/Potter/Harry.Potter.and.the.Philosophers.Stone.S01E02.1080p.HEVC.x265-MeGusta.mkv',
            t: 200, dur: 3000, label: 'Harry.Potter.and.the.Philosophers.Stone.S01E02.1080p.HEVC.x265-MeGusta.mkv', at: Date.now()
          };
          localStorage.setItem('deck_resume_v1', JSON.stringify(res));
          window.__deck25.tvLibraryOpen();
          return {
            sameFolderCount: sameFolderMerged.length,
            sameFolderName: sameFolderMerged[0] && sameFolderMerged[0].name,
            sameFolderEps: sameFolderMerged[0] && sameFolderMerged[0].episodes.length,
            tvmazeCount: tvmazeMerged.length,
            tvmazeNames: tvmazeMerged.map(g => g.name + '(' + g.episodes.length + ')')
          };
        });
        await win.waitForTimeout(350);
        const hpCards = await win.evaluate(() => {
          return Array.from(document.querySelectorAll('#tvLibraryModal .tv-show-card'))
            .filter(c => /harry potter/i.test(c.textContent || ''))
            .map(c => c.textContent.replace(/\s+/g, ' ').trim());
        });
        console.log('SHOW_MERGE_CHECK:', JSON.stringify({ ...mergeCheck, hpCards }));
        assert.equal(mergeCheck.sameFolderCount, 1, 'Same-folder Harry Potter S01E01 + S01E02 must merge into 1 show even without TVMaze');
        assert.equal(mergeCheck.sameFolderName, 'Harry Potter');
        assert.equal(mergeCheck.sameFolderEps, 2);
        assert.equal(mergeCheck.tvmazeCount, 3, 'TVMaze must merge Harry Potter across folders while keeping Bosch & Bosch: Legacy separate');
        assert.equal(hpCards.length, 1, 'TV Library modal must render exactly 1 Harry Potter card, got: ' + JSON.stringify(hpCards));
        assert.match(hpCards[0], /1S · 2E/, 'Merged Harry Potter card must show 1S · 2E');
        await win.screenshot({ path: path.join(OUT, '13-tv-library-consolidated-harry-potter.png') });
        await win.keyboard.press('Escape');
        await win.waitForTimeout(200);
        assert.equal(fallbackCheck.hasThumbImg, true, 'Broken HTTP thumbnail must fall back to live <video> frame');
      }
    }

    // 4. Verify Subtitles dialog with 45 untagged embedded tracks (exact repro of user's Nocturne MKV screenshot!)
    await win.evaluate(() => {
      // Mount a synthetic local video in slot 0 with 45 embedded tracks (matching Nocturne.2026.S01E10)
      const sc = document.querySelector('#screens .screen, .screen-frame .screen');
      if (!sc) return;
      sc.innerHTML = '<div class="nv-wrap"><video class="nv-main"></video></div>';
      const v = sc.querySelector('video');
      v._plFile = 'C:\\Shows\\Nocturne.2026.S01E10.1080p.HEVC.x265-MeGusta[EZTVx.to].mkv';
      const subs = [];
      for (let n = 0; n < 45; n++) {
        subs.push({
          n,
          index: n + 2,
          codec: 'subrip',
          name: 'SRT',
          lang: 'und',
          title: '',
          def: n === 1,
          forced: n === 0,
          text: true
        });
      }
      v._deckInfo = { subs };
      // Simulate Track 1 (forced) and Track 2 attached (with Track 2 showing and lang='und')
      const makeTrack = (label, key, showing, vtt) => {
        const tr = document.createElement('track');
        tr.kind = 'subtitles';
        tr.label = label;
        tr.srclang = 'und';
        tr._deckSub = true;
        tr._deckKey = key;
        tr._deckKind = 'embedded';
        tr._deckLabel = label;
        tr._deckLang = 'und';
        tr.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
        v.appendChild(tr);
        if (tr.track) tr.track.mode = showing ? 'showing' : 'hidden';
      };
      makeTrack('Track 1 (forced)', 'emb:0', false, 'WEBVTT\n\n00:17:19.000 --> 00:17:22.000\nForced caption\n');
      makeTrack('Track 2', 'emb:1', true, 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello world\n');
      if (window.__deck25 && typeof window.__deck25.subOpen === 'function') window.__deck25.subOpen();
    });
    await win.waitForSelector('#subModal', { timeout: 6000 });
    await win.waitForTimeout(350);

    const subsCheck = await win.evaluate(() => {
      const m = document.getElementById('subModal');
      const topBtns = Array.from(m.querySelectorAll('.sub-group-top .sub-track')).map(b => b.textContent.trim());
      const grid = m.querySelector('details[data-g="others"] .sub-grid-scroll');
      const gridBtns = grid ? Array.from(grid.querySelectorAll('.sub-track')).map(b => b.querySelector('b')?.textContent?.trim() || '') : [];
      const inTheFileCount = grid ? grid.querySelectorAll('.sub-tag').length : -1;
      const gridRect = grid ? grid.getBoundingClientRect() : null;
      const toolsRect = m.querySelector('.sub-tools')?.getBoundingClientRect() || null;
      return {
        topCount: topBtns.length,
        topBtns,
        gridCount: gridBtns.length,
        firstFive: gridBtns.slice(0, 5),
        aroundTen: gridBtns.slice(7, 12),
        lastTwo: gridBtns.slice(-2),
        inTheFileCount,
        gridHeight: gridRect ? Math.round(gridRect.height) : 0,
        toolsVisible: !!(toolsRect && toolsRect.bottom <= window.innerHeight)
      };
    });
    console.log('SUBS_45_CHECK:', JSON.stringify(subsCheck));
    assert.equal(subsCheck.topCount, 2, 'Top row must ONLY show Off + active Track 2 (not all 45 tracks!)');
    assert.equal(subsCheck.gridCount, 44, 'Remaining 44 embedded tracks must be inside the bounded grid');
    assert.deepEqual(subsCheck.firstFive, ['Track 1 (forced)', 'Track 3', 'Track 4', 'Track 5', 'Track 6'], 'Tracks must be in exact natural numeric order');
    assert.deepEqual(subsCheck.aroundTen, ['Track 9', 'Track 10', 'Track 11', 'Track 12', 'Track 13'], 'Track 10 must follow Track 9, not Track 1');
    assert.equal(subsCheck.inTheFileCount, 0, 'Must NOT repeat IN THE FILE badge 44 times inside Embedded tracks grid');
    assert.ok(subsCheck.gridHeight > 0 && subsCheck.gridHeight <= 240, 'Embedded tracks grid must be height-bounded and scrollable, got ' + subsCheck.gridHeight);
    assert.equal(subsCheck.toolsVisible, true, 'Subtitle tools (Delay/Size/Background) must remain visible without scrolling past 45 rows');

    await win.screenshot({ path: path.join(OUT, '05-subtitles-45-tracks-orderly.png') });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);

    // 5. Verify header action icons have completely uniform spacing (zero uneven gaps)
    const hdrSpacing = await win.evaluate(() => {
      const ha = document.querySelector('header .header-actions');
      if (!ha) return { count: 0, gaps: [], minGap: 0, maxGap: 0 };
      const items = Array.from(ha.querySelectorAll('button')).filter(b => {
        if (b.closest('.more-menu')) return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden';
      }).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const gaps = [];
      for (let k = 1; k < items.length; k++) {
        const prev = items[k - 1].getBoundingClientRect();
        const cur = items[k].getBoundingClientRect();
        gaps.push(Math.round((cur.left - prev.right) * 10) / 10);
      }
      return {
        count: items.length,
        gaps,
        minGap: gaps.length ? Math.min(...gaps) : 0,
        maxGap: gaps.length ? Math.max(...gaps) : 0
      };
    });
    console.log('HDR_SPACING:', JSON.stringify(hdrSpacing));
    assert.ok(hdrSpacing.count >= 6, 'Expected at least 6 visible header action icons');
    assert.ok((hdrSpacing.maxGap - hdrSpacing.minGap) <= 1.5, 'All header action icon gaps must be uniform (spread <= 1.5px), got gaps: ' + JSON.stringify(hdrSpacing.gaps));
    const hdrBox = await win.locator('header').boundingBox();
    if (hdrBox) {
      await win.screenshot({
        path: path.join(OUT, '06-header-uniform-spacing.png'),
        clip: { x: Math.max(0, hdrBox.x), y: Math.max(0, hdrBox.y), width: Math.min(1600, hdrBox.width), height: Math.min(80, hdrBox.height + 10) }
      });
    }

    // 6. Verify fullscreen auto-hide when Now Playing bar is ON and PINNED
    await win.evaluate(() => {
      localStorage.setItem('deck_np_always_v1', '1');
      const sc = document.querySelector('#screens .screen, .screen-frame .screen');
      const frame = sc ? sc.closest('.screen-frame') : null;
      if (!sc || !frame) return;
      sc.innerHTML = '<div class="nv-wrap controls-visible"><video class="nv-main"></video><div class="nv-bar"><button type="button" id="tFsBtn">FS</button></div></div>';
      frame.classList.add('chrome-visible');
      document.body.classList.add('winfs');
    });
    await win.mouse.move(700, 420);
    await win.waitForTimeout(2400);
    const fsNp = await win.evaluate(() => {
      const np = document.getElementById('deckNowPlayingBar');
      const nvBar = document.querySelector('.nv-wrap > .nv-bar');
      const ctrl = document.querySelector('.screen-frame > .slot-controls');
      const out = {
        pxIdle: document.body.classList.contains('px-cursor-idle'),
        npHidden: np ? getComputedStyle(np).display === 'none' : true,
        nvBarOpacity: nvBar ? getComputedStyle(nvBar).opacity : '0',
        ctrlOpacity: ctrl ? getComputedStyle(ctrl).opacity : '0'
      };
      document.body.classList.remove('winfs', 'px-cursor-idle');
      return out;
    });
    console.log('FS_NP_CHECK:', JSON.stringify(fsNp));
    assert.equal(fsNp.npHidden, true, 'Pinned Now Playing bar must hide in fullscreen');
    assert.equal(fsNp.pxIdle, true, 'px-cursor-idle must engage after 2s idle in fullscreen');
    assert.equal(fsNp.nvBarOpacity, '0', 'Native .nv-bar must hide after idle in fullscreen');
    assert.equal(fsNp.ctrlOpacity, '0', 'Slot controls must hide after idle in fullscreen');

    assert.equal(pageErrors.length, 0, 'Zero page errors expected: ' + pageErrors.join('; '));
    console.log('ALL_PASS: LAN Stream/Transfer + Cloud Sync Auth + Device Rename + Orderly 45-Track Subtitles verified!');
  } finally {
    await app.close().catch(() => {});
    if (remotePeer) remotePeer.stop();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(remoteRoot, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(transfersDir, { recursive: true, force: true }); } catch (_) {}
  }
})();
