// All-channels includes every favorite channel (direct + behind videos/VODs).
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-vbfav'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };
const TW = 'https://www.twitch.tv/necros';
const YTCH = 'https://www.youtube.com/@Hutch';
const YTVID = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const KICKVOD = 'https://kick.com/destiny/videos/abc123XYZ';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // Seed: twitch channel + youtube channel + youtube video (vinfo known) + kick VOD (channel in URL).
  await D(([tw, yc, yv]) => {
    window.__deck25.favAdd(tw, 'necros', []);
    window.__deck25.favAdd(yc, 'Hutch', []);
    window.__deck25.favAdd(yv, 'Big Buck Bunny', []);
    window.__deck25.vinfoSet(yv, { channelId: 'UCblender999', channel: 'Blender' });
  }, [TW, YTCH, YTVID]);
  await D((u) => window.__deck25.favAdd(u, 'Destiny VOD', []), KICKVOD);

  const list = await D(() => window.__deck25.vbFavChannels());
  const plats = list.map(c => c.platform + ':' + c.channel);
  check('Twitch channel included', plats.some(x => x === 'twitch:necros'), JSON.stringify(plats));
  check('YouTube channel included', plats.some(x => x.indexOf('youtube:') === 0 && /hutch/i.test(x)), JSON.stringify(plats));
  check('Channel behind favorited video included', plats.some(x => x === 'youtube:UCblender999'), JSON.stringify(plats));
  check('Kick VOD channel included', plats.some(x => x === 'kick:destiny'), JSON.stringify(plats));
  check('No undefined channels', !plats.some(x => /undefined|null/.test(x)), JSON.stringify(plats));
  check('Deduped', plats.length === new Set(plats).size, JSON.stringify(plats));

  // Duplicate favorite (same channel, different URL form) collapses.
  await D((tw) => window.__deck25.favAdd('https://www.twitch.tv/NECROS', 'NECROS', []), [TW]);
  const list2 = await D(() => window.__deck25.vbFavChannels());
  check('Case-variant duplicate collapses', list2.filter(c => c.platform === 'twitch' && c.channel.toLowerCase() === 'necros').length === 1);

  // Unknown YouTube video (no vinfo) is skipped, not a video-id "channel".
  await D(() => window.__deck25.favAdd('https://www.youtube.com/watch?v=zzzzzzzzzzz', 'Mystery', []));
  const list3 = await D(() => window.__deck25.vbFavChannels());
  check('Unknown video skipped (no video-id channel)', !list3.some(c => c.channel === 'zzzzzzzzzzz'), JSON.stringify(list3.map(c => c.channel)));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nVBFAV: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
