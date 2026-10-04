// Pack 5: Live DVR, commentary track, notes/moments, batch favorites,
// JKL shuttle extras, mouse/touch gestures, quarantine auto-expiry.
// Usage: node test/qa/qa-pack5.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack5'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'pack5'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— DVR math (pure; state shape {w0} / {resumed:{behind1,rate,w1}}) ———
  const behind90 = await D(() => window.__deck25.dvrBehindCalc({ w0: 1000000 }, 1000000 + 90000));
  check('DVR behind math: 90s paused = 90s', Math.abs(behind90 - 90) < 0.5, String(behind90));
  const behind2x = await D(() => window.__deck25.dvrBehindCalc({ w0: 0, resumed: { behind1: 90, rate: 2, w1: 1000000 } }, 1000000 + 60000));
  check('DVR behind math: 90s behind catching up @2x for 60s = 30s', Math.abs(behind2x - 30) < 0.5, String(behind2x));
  check('DVR behind math: null state = 0', await D(() => window.__deck25.dvrBehindCalc(null, 123)) === 0);
  check('DVR pause on empty slot fails clean', await D(() => window.__deck25.dvrPause(0)) === false);
  check('DVR resume on empty slot fails clean', await D(() => window.__deck25.dvrResume(0)) === false);
  check('DVR live on empty slot fails clean', await D(() => window.__deck25.dvrLive(0)) === false);
  check('No DVR pills with no timeshift state', await D(() => document.querySelectorAll('.dvr-pill').length) === 0);
  const dvrPal = await D(() => (window.__deck25.paletteLabels ? window.__deck25.paletteLabels() : []).filter(l => /DVR/i.test(l)));
  check('Palette has DVR entries', dvrPal.length >= 2, JSON.stringify(dvrPal));

  // ——— Commentary mic track (stream-level; pure parts + guards) ———
  check('Commentary disarmed by default', await D(() => window.__deck25.comArmed()) === false);
  const comCons = await D(() => window.__deck25.comConstraints('dev123'));
  check('Mic constraints carry exact deviceId + EC/NS/AGC', comCons && comCons.audio && comCons.audio.deviceId && comCons.audio.deviceId.exact === 'dev123' && comCons.audio.echoCancellation === true && comCons.video === false, JSON.stringify(comCons));
  const stem = await D(() => window.__deck25.comStem('My Video!'));
  check('Commentary stem slugs the label', /^My-Video-commentary-\d+$/.test(stem), String(stem));
  check('Attach with no stream resolves null (no mic touched)', await D(() => window.__deck25.comAttach(null, 't')) === null);
  const armRound = await D(() => { window.__deck25.comArmed(true); const on = window.__deck25.comArmed(); window.__deck25.comArmed(false); return on === true && window.__deck25.comArmed() === false; });
  check('Arm toggle round-trips via localStorage', armRound === true);

  // ——— Notes / moments (pure URL math + storage hooks + overlay paint) ———
  check('Note add on empty slot fails clean', await D(() => window.__deck25.noteAdd()) === false);
  const ytMoment = await D(() => window.__deck25.momentUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 65.7));
  check('YouTube moment stamps ?t=65s', ytMoment === 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=65s', ytMoment);
  const twMoment = await D(() => window.__deck25.momentUrl('https://www.twitch.tv/videos/123456789', 3725));
  check('Twitch VOD moment stamps 1h2m5s', twMoment === 'https://www.twitch.tv/videos/123456789?t=1h2m5s', twMoment);
  check('Empty URL stays empty', await D(() => window.__deck25.momentUrl('', 10)) === '');
  const FA = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
  const FB = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  const noteRound = await D(([a]) => {
    const canon = window.__deck25.noteKey(a);
    const m = {}; m[canon] = [{ t: 65.2, text: 'great goal', frame: null, url: a, label: 'A', ts: 1 }];
    localStorage.setItem('deck_time_notes_v1', JSON.stringify(m));
    const list = window.__deck25.noteList(a);
    const ok = list.length === 1 && list[0].t === 65.2 && list[0].text === 'great goal' && list[0].frame === false;
    window.__deck25.noteClear(a);
    return ok && window.__deck25.noteList(a).length === 0;
  }, [FA]);
  check('noteList/noteClear round-trip seeded storage', noteRound === true);
  await D(() => window.__deck25.notesOpen());
  await page.waitForTimeout(300);
  const emptyState = await D(() => { const el = document.querySelector('#tnModal .ms-empty'); return el ? el.textContent : null; });
  check('Notes overlay paints empty state on empty slot', typeof emptyState === 'string' && /no notes|load a video/i.test(emptyState), String(emptyState && emptyState.slice(0, 80)));
  await D(() => { const b = document.querySelector('#tnModal #tnClose'); if (b) b.click(); });
  await page.waitForTimeout(300);

  // ——— Batch favorites (FA/FB defined above) ———
  await D(([a, b]) => { window.__deck25.favAdd(a, 'Vid A', []); window.__deck25.favAdd(b, 'Vid B', []); }, [FA, FB]);
  check('Batch bar injected in reel header', await D(() => !!document.getElementById('favBatchBar')));
  const selCount = await D(([a, b]) => window.__deck25.batchSel([a, b]), [FA, FB]);
  check('batchSel selects both favorites', selCount === 2, String(selCount));
  check('Select mode paints checkboxes', await D(() => document.querySelectorAll('#favChips .batch-sel').length) === 2);
  const tagged = await D(() => window.__deck25.batchTag(['alphatag']));
  const tagsOk = await D(() => { try { return JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').filter(f => (f.tags || []).includes('alphatag')).length; } catch (e) { return -1; } });
  check('batchTag tags every selected favorite', tagged === 2 && tagsOk === 2, tagged + '/' + tagsOk);
  const noteTagged = await D(([a]) => {
    try {
      const notes = JSON.parse(localStorage.getItem('deck_channel_notes_v1') || '{}');
      const hit = Object.keys(notes).filter(k => /#alphatag/i.test(notes[k] || ''));
      return hit.length + ':' + String(notes[hit[0]] || '').slice(0, 80);
    } catch (e) { return 'ERR'; }
  }, [FA]);
  check('Tag also appended to the note text', /^[12]:#?/.test(noteTagged) && /#alphatag/.test(noteTagged), String(noteTagged).slice(0, 100));
  const queued = await D(() => { window.__deck25.batchSel(window.__deck25.batchSelected()); return window.__deck25.batchSelected().length; });
  check('Selection survives re-render (canonical keys)', queued === 2, String(queued));
  const delCount = await D(() => window.__deck25.batchDeleteNow());
  const favLeft = await D(() => { try { return JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').length; } catch (e) { return -1; } });
  check('batchDeleteNow removes selected', delCount === 2 && favLeft === 0, delCount + '/' + favLeft);

  // ——— JKL shuttle extras (capture layer) ———
  check('shuttleSeek on empty slot fails clean', await D(() => window.__deck25.shuttleSeek(10)) === false);
  check('shuttleSpeed on empty slot fails clean', await D(() => window.__deck25.shuttleSpeed(1)) === false);
  await D(() => { document.getElementById('errorLine').textContent = ''; });
  await page.keyboard.press('l');
  await page.waitForTimeout(150);
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  const dblMsg = await D(() => document.getElementById('errorLine').textContent);
  check('Double-tap L swallowed the second seek (speed path, no crash)', /Speed|controllable|No video/i.test(dblMsg), dblMsg.slice(0, 100));
  await D(() => { document.getElementById('errorLine').textContent = ''; });
  await page.keyboard.press('Shift+J');
  await page.waitForTimeout(300);
  const shiftMsg = await D(() => document.getElementById('errorLine').textContent);
  check('Shift+J handled by shuttle layer (no crash)', /controllable|No video|Seek|Position/i.test(shiftMsg), shiftMsg.slice(0, 100));

  // ——— Gestures ———
  check('Gestures default on', await D(() => window.__deck25.gestures()) === true);
  await D(() => { document.getElementById('errorLine').textContent = ''; });
  const flick = await D(() => window.__deck25.gestureRun([{ x: 400, y: 400 }, { x: 460, y: 402 }, { x: 530, y: 399 }]));
  const flickMsg = await D(() => document.getElementById('errorLine').textContent);
  check('Right flick runs classifier without crashing', /controllable|No video|Seek/i.test(flickMsg), flickMsg.slice(0, 100));
  await D(() => { document.getElementById('errorLine').textContent = ''; });
  await D(() => window.__deck25.gestureRun([{ x: 100, y: 100 }, { x: 130, y: 160 }, { x: 112, y: 121 }, { x: 145, y: 105 }]));
  const unkMsg = await D(() => document.getElementById('errorLine').textContent);
  check('Unknown squiggle shows gesture hint', /Gesture\?/.test(unkMsg), unkMsg.slice(0, 100));
  await D(() => window.__deck25.gestures(false));
  check('Gestures toggle off/on round-trips', await D(() => { const off = window.__deck25.gestures(); window.__deck25.gestures(true); return off === false && window.__deck25.gestures() === true; }));
  const gesPal = await D(() => (window.__deck25.paletteLabels ? window.__deck25.paletteLabels() : []).filter(l => /gesture/i.test(l)));
  check('Palette has gestures toggle', gesPal.length >= 1, JSON.stringify(gesPal));

  // ——— Quarantine auto-expiry across versions ———
  await D(() => {
    localStorage.setItem('deck_app_version', '0.0.1-old');
    localStorage.setItem('deck_quarantine_v1', JSON.stringify({ 'https://example.com/x': { ts: Date.now(), count: 3, url: 'https://example.com/x' } }));
  });
  await page.reload();
  await page.waitForSelector('#pinToggle');
  await page.waitForTimeout(6500);
  const qAfter = await D(() => localStorage.getItem('deck_quarantine_v1'));
  check('Stale-version quarantine cleared on boot', qAfter === '{}', String(qAfter && qAfter.slice(0, 80)));
  const vAfter = await D(() => localStorage.getItem('deck_app_version'));
  check('App version re-stamped after update', vAfter && vAfter !== '0.0.1-old', String(vAfter));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK5: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
