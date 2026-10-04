// Round 6: speed button (+0.25× to 3×) with a 0–3× slider, channel speeds
// that learn, multi-key shortcuts, Settings arrow keys, menu icons, queue
// rows that survive a removal, audio-only without a picture, smart Up Next.
// Usage: node test/qa/qa-round6.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = process.env.SHOTS || OUT;
const PROFILE = path.join(__dirname, '.tmp-r6'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-r6-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 400) : '')); };
const ONLY = process.env.ONLY || '';
const want = (k) => !ONLY || ONLY.split(',').includes(k);
(async () => {
  const files = [];
  for (let n = 1; n <= 4; n++) {
    const f = path.join(MEDIA, 'Show.S01E0' + n + '.mp4'); files.push(f);
    cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine', '-t', n === 1 ? '120' : '8', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]);
  }
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 900 }); await page.waitForTimeout(2500);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.evaluate((p) => __deck25.openLocalPaths(p, 0), files);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.t > 1; }, null, { timeout: 25000 }).catch(() => {});
  const box = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right, h: b.height, w: b.width, x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  const vid = await box('.screen-frame[data-slot="0"] .nv-main');
  const show = async () => { await page.mouse.move(vid.x - 40, vid.y); await page.mouse.move(vid.x - 20, vid.y + 5); await page.waitForTimeout(200); };

  if (want('speed')) {
    await show();
    await page.click('.screen-frame[data-slot="0"] .pl-speed');
    const pop = await page.evaluate(() => { const p = document.querySelector('.pc-spd-pop input[type=range]'); return p && { min: p.min, max: p.max, step: p.step }; });
    check('Speed button opens a 0–3× slider in 0.01 steps', pop && pop.min === '0' && pop.max === '3' && pop.step === '0.01', JSON.stringify(pop));
    const seq = [];
    for (let k = 0; k < 9; k++) { await page.click('.screen-frame[data-slot="0"] .pl-speed'); seq.push(await page.evaluate(() => __deck25.r6Speed(0))); }
    check('Each click steps +0.25× up to 3×, then back to 0.25×', seq.join(',') === '1.25,1.5,1.75,2,2.25,2.5,2.75,3,0.25', seq.join(','));
    check('Slider stays open while stepping', await page.evaluate(() => !!document.querySelector('.pc-spd-pop')));
    await page.evaluate(() => { const r = document.querySelector('.pc-spd-pop input'); r.value = '1.37'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    const fine = await page.evaluate(() => ({ s: __deck25.r6Speed(0), label: document.querySelector('.screen-frame[data-slot="0"] .pl-speed').textContent, v: document.querySelector('.pc-spd-pop .pc-spd-v').textContent }));
    check('Slider sets 1.37× exactly', fine.s === 1.37 && fine.label === '1.37×' && fine.v === '1.37×', JSON.stringify(fine));
    await page.screenshot({ path: path.join(SHOTS, '1-speed-slider.png') });
    await page.mouse.click(vid.x - 200, vid.t + 60); await page.waitForTimeout(300);
    check('Click on the video closes the slider', !(await page.evaluate(() => !!document.querySelector('.pc-spd-pop'))));
    await page.evaluate(() => { const v = document.querySelector('.nv-main'); v.playbackRate = 1; if (v.paused) v.play(); });
  }

  if (want('chan')) {
    const r = await page.evaluate(async () => {
      __deck25.r6FakeChannel({ key: 'youtube:testchan', name: 'Test Channel' });
      const before = Object.keys(__deck25.r6ChanSpeeds()).length;
      __deck25.r6SlotSpeed(0, 1.75);              // the user changes this video's speed
      await new Promise(r => setTimeout(r, 1600));
      const learned = __deck25.r6ChanSpeeds()['youtube:testchan'];
      const next = __deck25.r6SlotSpeed(0, null);  // a new video from the same channel
      __deck25.r6FakeChannel(null);
      return { before, learned, next };
    });
    check('Changing speed teaches the channel; its next video opens at it', r.before === 0 && r.learned && r.learned.v === 1.75 && r.next === 1.75, JSON.stringify(r));
  }

  if (want('upnext')) {
    const r = await page.evaluate(async () => {
      for (let k = 0; k < 3; k++) __deck25.unLearn({ url: 'x' + k, title: 'Speedrun world record any% ' + k, channel: 'RunnerChan' }, 1.5);
      const mk = (n, ch, title, views) => ({ url: 'https://www.youtube.com/watch?v=' + ('vid' + n).padEnd(11, 'x'), title, channel: ch, sub: ch, views, tag: 'video', thumb: '' });
      const items = [
        mk(1, 'Alpha', 'Cooking pasta at home', 120000), mk(2, 'Alpha', 'Cooking pasta part two', 90000), mk(3, 'Alpha', 'Cooking pasta part three', 80000),
        mk(4, 'Beta', 'Gardening tips for spring', 5000), mk(5, 'Gamma', 'Travel vlog Japan', 300000), mk(6, 'Delta', 'Music mix 2026', 2000000),
        mk(7, 'Alpha', 'Cooking pasta part four', 70000), mk(8, 'RunnerChan', 'New speedrun world record attempt', 40000), mk(9, 'Eps', 'Chess tactics', 10000)
      ];
      const ranked = __deck25.unRank(items);
      const pos = ranked.findIndex(x => /vid8/.test(x.url));
      const top5ch = ranked.slice(0, 5).map(x => items.find(i => i.url === x.url).channel);
      const alphaTop5 = top5ch.filter(c => c === 'Alpha').length;
      return { pos, why: ranked[pos] && ranked[pos].why, alphaTop5, order: ranked.map(x => x.url.slice(-11, -8) + ':' + x.why).join(' | ') };
    });
    check('A channel you watch moves up, with its reason', r.pos >= 0 && r.pos <= 2 && /You watch|Like videos you finish/.test(r.why), JSON.stringify(r));
    check('No wall of one channel at the top', r.alphaTop5 <= 2, JSON.stringify(r));
    // Panel + Not interested
    await page.evaluate(() => { const b = document.getElementById('relatedBtn'); if (b) b.click(); });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const mk = (n, ch, title, views) => ({ url: 'https://www.youtube.com/watch?v=' + ('vid' + n).padEnd(11, 'x'), title, channel: ch, sub: ch, views, tag: 'video', thumb: 'https://i.ytimg.com/vi/x/mqdefault.jpg' });
      __deck25.relSet([mk(1, 'Alpha', 'Cooking pasta at home', 120000), mk(2, 'Alpha', 'Cooking pasta part two', 90000), mk(4, 'Beta', 'Gardening tips for spring', 5000),
        mk(5, 'Gamma', 'Travel vlog Japan', 300000), mk(8, 'RunnerChan', 'New speedrun world record attempt', 40000), mk(9, 'Eps', 'Chess tactics', 10000)]);
    });
    await page.waitForTimeout(400);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item')].map(r => ({ u: r.dataset.tipUrl.slice(-11, -8), why: (r.querySelector('.rel-why') || {}).textContent || '', x: !!r.querySelector('.rel-nope') })));
    check('Up Next rows show no reason text, just the item and a Not interested ✕', rows.length >= 5 && rows.every(x => !x.why) && rows.every(x => x.x), JSON.stringify(rows));
    await page.screenshot({ path: path.join(SHOTS, '6-upnext.png') });
    await page.evaluate(() => { const r = document.querySelector('#relatedList .rel-item'); r.querySelector('.rel-nope').click(); });
    const after = await page.evaluate(() => ({ n: document.querySelectorAll('#relatedList .rel-item').length, hidden: Object.keys(__deck25.unState().hide).length }));
    check('✕ hides it and remembers', after.n === rows.length - 1 && after.hidden === 1, JSON.stringify(after));
  }

  if (want('icons')) {
    const ic = await page.evaluate(() => { document.getElementById('moreBtn').click(); const r = ['memoryBtn', 'snapLeftBtn', 'snapRightBtn', 'snapCenterBtn', 'rememberWindowBtn'].map(id => { const b = document.getElementById(id); return id + ':' + !!(b && b.querySelector('svg.dk-ic')); }); return r; });
    check('Memory usage (and the Window items) have icons', ic.every(x => /:true$/.test(x)), ic.join(' '));
    const mem = await box('#memoryBtn');
    if (mem) { await page.evaluate(() => document.getElementById('memoryBtn').scrollIntoView({ block: 'center' })); await page.screenshot({ path: path.join(SHOTS, '2-memory-icon.png') }); }
    await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  }

  if (want('queue')) {
    await page.evaluate(() => document.body.classList.remove('queue-hidden'));
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => { const rows = [...document.querySelectorAll('#queueList .queue-item')]; window.__qimgs = rows.map(r => r.querySelector('img')); return rows.length; });
    await page.evaluate(() => { const rows = [...document.querySelectorAll('#queueList .queue-item')]; rows[2].querySelector('button[title="Remove"]').click(); });
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => { const rows = [...document.querySelectorAll('#queueList .queue-item')]; const imgs = rows.map(r => r.querySelector('img')); return { n: rows.length, kept: imgs.filter(im => im && window.__qimgs.includes(im)).length, withImg: imgs.filter(Boolean).length, src: imgs.map(im => im && (im.getAttribute('src') || '').slice(0, 60) + (window.__qimgs.includes(im) ? '=' : '*')), old: window.__qimgs.map(im => im && (im.getAttribute('src') || '').slice(0, 60) + ':' + im.complete + im.naturalWidth) }; });
    check('Removing one queue item keeps the other rows\' pictures (no reload)', after.n === before - 1 && after.kept === after.withImg && after.withImg >= 2, JSON.stringify({ before, after }));
  }

  if (want('settings')) {
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    await page.waitForTimeout(700);
    const f0 = await page.evaluate(() => document.activeElement && document.activeElement.className);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    const nav = await page.evaluate(() => ({ cls: document.activeElement.className, text: document.activeElement.textContent.trim() }));
    check('Settings opens on the sidebar; ↓ moves between sections', /set-nav-item/.test(f0) && /set-nav-item/.test(nav.cls) && /Updates/.test(nav.text), JSON.stringify({ f0, nav }));
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
    const in1 = await page.evaluate(() => { const a = document.activeElement; const row = a.closest('.row, .settings-section'); return { tag: a.tagName, id: a.id, row: row && row.textContent.trim().slice(0, 50), kb: !!document.querySelector('.kb-row') }; });
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150);
    const in2 = await page.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, id: a.id }; });
    check('→ enters the section; ↓ moves to the next setting', in1.kb && in1.id && in2.id && in2.id !== in1.id, JSON.stringify({ in1, in2 }));
    await page.screenshot({ path: path.join(SHOTS, '3-settings-keys.png') });
    const cbBefore = await page.evaluate(() => { const a = document.activeElement; return a.type === 'checkbox' ? a.checked : null; });
    if (cbBefore !== null) { await page.keyboard.press('Enter'); const cbAfter = await page.evaluate(() => document.activeElement.checked); check('Enter toggles a checkbox', cbAfter === !cbBefore); await page.keyboard.press('Enter'); }
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
    const back = await page.evaluate(() => document.activeElement.className);
    check('← goes back to the sidebar', /set-nav-item/.test(back), back);
    // Shortcut recording: Ctrl+Alt+Space and a two-key combo.
    await page.evaluate(() => { const l = document.getElementById('shortcutList'); l.scrollIntoView(); });
    const rec = async (keysDown, keysUp) => {
      await page.evaluate(() => document.querySelector('#shortcutList .shortcut-row .sc-keys').click());
      for (const k of keysDown) await page.keyboard.down(k);
      await page.waitForTimeout(100);
      for (const k of keysUp) await page.keyboard.up(k);
      await page.waitForTimeout(200);
      return page.evaluate(() => document.querySelector('#shortcutList .shortcut-row .sc-keys').textContent);
    };
    const c1 = await rec(['Control', 'Alt', 'Space'], ['Space', 'Alt', 'Control']);
    check('Records Ctrl+Alt+Space', c1 === 'Ctrl+Alt+Space', c1);
    const c2 = await rec(['Control', 'KeyK', 'KeyJ'], ['KeyJ', 'KeyK', 'Control']);
    check('Records two keys held together (Ctrl+K+J)', c2 === 'Ctrl+K+J', c2);
    await page.screenshot({ path: path.join(SHOTS, '4-shortcut-multi.png') });
    const firstId = await page.evaluate(() => document.querySelector('#shortcutList .shortcut-row .sc-label').textContent);
    const c3 = await rec(['Alt', 'KeyQ', 'KeyW'], ['KeyW', 'KeyQ', 'Alt']);
    check('Records Alt+Q+W', c3 === 'Alt+Q+W', c3);
    await page.evaluate(() => document.getElementById('settingsSave') && document.getElementById('settingsSave').click());
    await page.waitForTimeout(400);
    const m0 = await page.evaluate(() => __deck25.pcBarMuted(0));
    await page.keyboard.down('Alt'); await page.keyboard.down('KeyQ'); await page.keyboard.down('KeyW');
    await page.keyboard.up('KeyW'); await page.keyboard.up('KeyQ'); await page.keyboard.up('Alt');
    await page.waitForTimeout(300);
    const m1 = await page.evaluate(() => __deck25.pcBarMuted(0));
    check('Alt+Q+W runs its action (' + firstId + ')', m0 === !m1, m0 + ' → ' + m1);
    await page.evaluate(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.evaluate(() => { const c = document.getElementById('settingsCancel'); if (c) c.click(); });
    await page.waitForTimeout(300);
  }

  if (want('aspect')) {
    const tf = () => page.evaluate(() => (__deck25.plInfo(0) || {}).transform || '');
    await page.evaluate(() => __deck25.plMenu(0));
    await page.evaluate(() => { const sel = document.querySelector('.pl-menu select[data-k="aspect"]'); sel.value = '4:3'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.keyboard.press('Escape');
    const t0 = await tf();
    await page.evaluate(() => __deck25.r6Chrome()); await show(); await page.waitForTimeout(2600);
    const t1 = await tf();
    check('Aspect 4:3 stays after the player refreshes', /scale\(/.test(t0) && t1 === t0, t0 + ' → ' + t1);
    await page.evaluate(() => __deck25.r6Rot(0, 180)); await page.waitForTimeout(200);
    const t2 = await tf();
    check('…and combines with rotate', /rotate\(180deg\)/.test(t2) && (t2.match(/scale\(/g) || []).length === 2, t2);
    await page.evaluate(() => __deck25.r6Rot(0, 0));
    await page.evaluate(() => __deck25.plKey('n'));
    await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && /E02/.test(x.file || '') && x.w > 0; }, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
    const t3 = await page.evaluate(() => { const x = __deck25.plInfo(0) || {}; return { f: x.file, t: x.transform }; });
    check('…and carries to the next file in the slot', /E02/.test(t3.f || '') && /scale\(/.test(t3.t || ''), JSON.stringify(t3));
    await page.evaluate(() => __deck25.plMenu(0));
    await page.evaluate(() => { const sel = document.querySelector('.pl-menu select[data-k="aspect"]'); sel.value = 'default'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.keyboard.press('Escape');
    check('Default clears it', !(await tf()), await tf());
  }

  if (want('audio')) {
    await page.evaluate(() => __deckUX.setAudioOnly(true));
    await page.waitForTimeout(800);
    const ao = await page.evaluate(() => {
      const f = document.querySelector('.screen-frame[data-slot="0"]'); const v = f.querySelector('.nv-main');
      return { h: Math.round(f.getBoundingClientRect().height), vop: getComputedStyle(v).opacity, card: f.querySelector('.ao-card .ao-t') && f.querySelector('.ao-card .ao-t').textContent, bar: getComputedStyle(f.querySelector('.nv-bar')).display, playing: !v.paused };
    });
    check('Audio-only: no picture, a slim card with the title and the bar', ao.vop === '0' && ao.h < 110 && ao.card && ao.bar === 'flex' && ao.playing, JSON.stringify(ao));
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach(e => { if (e.scrollTop) e.scrollTop = 0; }); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, '5-audio-only.png') });
    await page.evaluate(() => __deckUX.setAudioOnly(false));
  }

  check('No page errors', errors.length === 0, errors.join(' | '));
  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
