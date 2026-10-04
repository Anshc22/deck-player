// Pack 6: finder/defaults/template, sleep fade, heat/storyboard, queue,
// notes search, DVR disk, chapters, chat people. Offline except where noted.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack6'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };
const SBSPEC = 'https://i.ytimg.com/sb/X/storyboard3_L$L/$N.jpg?sqp=AAA|48#27#100#10#10#0#default#rs$SIGH0|160#90#128#5#5#5000#M$M#rs$SIGH2';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Slot finder ———
  check('Finder empty on fresh boot', JSON.stringify(await D(() => window.__deck25.slotFinder('x'))) === '[]');
  await D(() => window.__deck25.sleepTestSlot(0, { url: 'https://example.com/buck-bunny', label: 'Buck Bunny' }));
  const found = await D(() => window.__deck25.slotFinder('buck'));
  check('Finder matches label fuzzily', found.length === 1 && found[0].slot === 1, JSON.stringify(found));
  check('Finder slot: prefix stripped', (await D(() => window.__deck25.slotFinder('slot:buck'))).length === 1);
  check('slotGo activates', await D(() => window.__deck25.slotGo(0)) === true);
  await D(() => window.__deck25.sleepTestSlot(0, null));

  // ——— Template + channel defaults ———
  await D(() => window.__deck25.slotTemplate({ on: true, speed: 1.5, volume: 80 }));
  const tpl = await D(() => window.__deck25.slotTemplate());
  check('Template round-trips', tpl && tpl.speed === 1.5 && tpl.volume === 80, JSON.stringify(tpl));
  await D(() => window.__deck25.chanDefaults('twitch:xqc', { speed: 2, name: 'xQc' }));
  const cf = await D(() => window.__deck25.chanFlags({ kind: 'twitch', channel: 'xQc' }));
  check('Channel flags resolve (case-insensitive)', cf && cf.speed === 2, JSON.stringify(cf));
  check('Unknown channel → no flags', JSON.stringify(await D(() => window.__deck25.chanFlags({ kind: 'kick', channel: 'nobody' }))) === '{}');
  await D(() => { window.__deck25.chanDefaults('twitch:xqc', null); window.__deck25.slotTemplate({ on: false }); });

  // ——— Sleep fade ———
  await D(() => window.__deck25.sleepFadeSecs(9));
  check('Fade seconds persist', await D(() => window.__deck25.sleepFadeSecs()) === 9);
  check('Fade curve: half time = quarter volume', await D(() => window.__deck25.sleepFadeLevel(100, 4000, 8000)) === 25);
  check('Fade curve: done = 0', await D(() => window.__deck25.sleepFadeLevel(100, 9000, 8000)) === 0);
  check('Sleep-at-end on empty slot fails clean', await D(() => window.__deck25.sleepAtEnd(5)) === false);
  await D(() => window.__deck25.sleepTestSlot(5, { url: 'https://example.com/v', ytTime: 599, ytDur: 600 }));
  check('Sleep-at-end arms', await D(() => window.__deck25.sleepAtEnd(5)) === true);
  check('End detected at 599/600', await D(() => window.__deck25.sleepEndCheck()) === 'ended');
  await D(() => window.__deck25.sleepTestSlot(5, { url: 'https://example.com/v', ytTime: 10, ytDur: 600 }));
  check('Playing detected at 10/600', await D(() => window.__deck25.sleepEndCheck()) === 'playing');
  await D(() => { window.__deck25.sleepAtEnd(null); window.__deck25.sleepTestSlot(5, null); window.__deck25.sleepFadeSecs(8); });
  check('Sleep-at-end disarmed', await D(() => window.__deck25.sleepAtEndState()) === null);

  // ——— Heat / storyboard / calendar ———
  check('Heat unknown video → null', await D(() => window.__deck25.heatFor('https://example.com/nope')) === null);
  const dayN = await D(() => window.__deck25.dayAdd(120));
  check('Day seconds accumulate', dayN >= 120, String(dayN));
  const sb = await D((s) => { const p = window.__deck25.sbParse(s); return p && { boards: p.boards.length, w: p.boards[1].w }; }, SBSPEC);
  check('Storyboard spec parses (2 levels)', sb && sb.boards === 2 && sb.w === 160, JSON.stringify(sb));
  await D((s) => localStorage.setItem('deck_sb_v1', JSON.stringify({ VID12345678: { spec: s, ts: Date.now() } })), SBSPEC);
  const tile = await D(() => window.__deck25.sbThumb('VID12345678', 100));
  check('Tile URL: L1 M-model + sigh', tile && /storyboard3_L1\/M\d+\.jpg/.test(tile.url) && /sigh=/.test(tile.url) && tile.w === 160, JSON.stringify(tile && tile.url.slice(0, 100)));
  await D(() => { localStorage.removeItem('deck_sb_v1'); window.__deck25.dayCal(); });
  await page.waitForTimeout(300);
  check('Calendar modal paints a year of cells', await D(() => document.querySelectorAll('#dayCalModal .deck-cal-d').length) === 365);
  await D(() => { const b = document.querySelector('#dayCalClose'); if (b) b.click(); });
  check('Resume thumbs store empty', await D(() => window.__deck25.resumeThumbs()) === 0);

  // ——— Queue ———
  check('Queue history starts empty', JSON.stringify(await D(() => window.__deck25.queueHist())) === '[]');
  check('Snapshot empty queue → false', await D(() => window.__deck25.queueSnapshot()) === false);
  check('Save empty queue → 0', await D(() => window.__deck25.queueSavePlaylist('Q')) === 0);
  await D(() => window.__deck25.smartFill(false));
  check('Smart fill toggles', await D(() => { const off = window.__deck25.smartFill(); window.__deck25.smartFill(true); return off === false && window.__deck25.smartFill() === true; }));
  const mir = await D(() => window.__deck25.mirrorParse('"videoId":"AAAAAAAAAAA","title":{"runs":[{"text":"Dead Video Title Here"}]} "videoId":"BBBBBBBBBBB","title":{"runs":[{"text":"Dead Video Title Here reupload"}]} "videoId":"AAAAAAAAAAA"', 'AAAAAAAAAAA', 'Dead Video Title Here'));
  check('Mirror parse dedupes + drops the dead id', mir.length === 1 && mir[0].id === 'BBBBBBBBBBB', JSON.stringify(mir));

  // ——— Notes / DVR / chapters ———
  check('Note search with no hits → []', JSON.stringify(await D(() => window.__deck25.noteSearch('zzz-no-such-note'))) === '[]');
  check('DVR disk idle → null', await D(() => window.__deck25.dvrDisk(0)) === null);
  check('DVR persisted state shape', JSON.stringify(await D(() => window.__deck25.dvrPersisted())) === '{}');
  check('Silence chapters start empty', JSON.stringify(await D(() => window.__deck25.silGet())) === '{}');

  // ——— Chat people ———
  const ck = await D(() => window.__deck25.chatNote(0, 'SomeUser', 'is a mod'));
  check('Chat note key scoped', typeof ck === 'string' && ck.indexOf('someuser') >= 0, String(ck));
  check('Chat note stored', await D(() => Object.keys(window.__deck25.chatNotes()).length) === 1);
  await D(() => window.__deck25.chatNote(0, 'SomeUser', null));
  check('Chat note cleared', await D(() => Object.keys(window.__deck25.chatNotes()).length) === 0);
  check('Replay jump with no replay fails clean', await D(() => window.__deck25.replayJump(1)) === false);
  check('Emote panel with no emotes fails clean', await D(() => window.__deck25.emotePanel(0)) === false);

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  const need = ['Go to slot', 'Slot template', 'Channel defaults', 'Sleep at end', 'Sleep fade', 'Watch calendar', 'Save queue as playlist', 'Queue history', 'Smart queue fill', 'Find a mirror', 'Search all timestamped notes', 'Silence-split', 'Chat replay', 'Emotes', 'Chat user notes'];
  const missing = need.filter(n => !labels.some(l => l.indexOf(n) >= 0));
  check('All pack6 palette entries registered', missing.length === 0, JSON.stringify(missing));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK6: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
