// Per-channel chat visibility memory. Offline (synthetic slots).
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-chatmem'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  check('Chat starts visible', await D(() => window.__deck25.chatVis()) === true);
  await D(() => window.__deck25.chatPref('twitch:xqc', false));
  check('Hidden pref stored', await D(() => window.__deck25.chatPref('twitch:xqc')) === false);
  check('Unknown channel follows global', await D(() => window.__deck25.chatPref('twitch:someone')) === true);

  // Synthetic xQc slot -> switching to it hides chat.
  await D(() => window.__deck25.sleepTestSlot(2, { url: 'https://www.twitch.tv/xqc', label: 'xQc', parsed: { kind: 'twitch', channel: 'xQc' } }));
  check('Channel key resolves', await D(() => window.__deck25.chatKey(2)) === 'twitch:xqc');
  await D(() => { window.__deck25.slotGo(2); });
  await page.waitForTimeout(300);
  check('Activating xQc hides chat', await D(() => window.__deck25.chatVis()) === false);

  // Toggle button saves the choice for the channel.
  await D(() => { document.getElementById('chatToggle').click(); });
  await page.waitForTimeout(300);
  check('Toggle shows chat', await D(() => window.__deck25.chatVis()) === true);
  check('Toggle saved visible for xQc', await D(() => window.__deck25.chatPref('twitch:xqc')) === true);
  await D(() => { window.__deck25.slotGo(0); window.__deck25.sleepTestSlot(2, null); });
  await page.waitForTimeout(300);

  // Palette entries registered.
  const labels = await D(() => window.__deck25.paletteLabels());
  check('Palette has channel chat entries', ['remember visible', 'remember hidden', 'forget this channel'].every(n => labels.some(l => l.indexOf(n) >= 0)));

  // Cleanup prefs.
  await D(() => localStorage.removeItem('deck_chat_perchan_v1'));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nCHATMEM: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
