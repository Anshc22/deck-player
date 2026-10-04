// Pack 7: audio suite, vision+palette, transcript/library, AI. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack7'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Audio suite ———
  check('Lip delay on empty slot fails clean', await D(() => window.__deck25.lipDelay(0, 120)) === false);
  check('Lip nudge on empty slot → null', await D(() => window.__deck25.lipNudge(0, 10)) === null);
  check('Channel mode default stereo', await D(() => window.__deck25.chanMode(0)) === 'stereo');
  check('Night mode default off', await D(() => window.__deck25.nightMode(0)) === false);
  check('Night mode toggles + persists', await D(() => { window.__deck25.nightMode(0, true); const on = window.__deck25.nightMode(0); window.__deck25.nightMode(0, false); return on === true && window.__deck25.nightMode(0) === false; }));
  check('Background audio defaults on', await D(() => window.__deck25.bgAudio()) === true);
  await D(() => window.__deck25.bgAudio(false));
  check('Background audio toggles', await D(() => { const off = window.__deck25.bgAudio(); window.__deck25.bgAudio(true); return off === false && window.__deck25.bgAudio() === true; }));
  const hear = await D(() => window.__deck25.hearOffsets({ 250: 8, 500: 5, 1000: 5, 2000: 5, 4000: 5, 8000: 2 }));
  check('Hearing offsets lift quiet bands', hear && hear[0] === -3.6 && hear[4] === 3.6 && hear[2] === 0, JSON.stringify(hear));
  check('Scopes with no tap fail clean', await D(() => window.__deck25.scopes(0)) === false);
  check('Sleep sounds start/stop', await D(() => { const on = window.__deck25.sleepSounds('rain'); const mid = window.__deck25.sleepSounds(); window.__deck25.sleepSounds(''); return on === 'rain' && mid === 'rain' && window.__deck25.sleepSounds() === null; }));

  // ——— Vision + palette ———
  check('Color vision defaults off', await D(() => window.__deck25.cvision().mode) === 'off');
  await D(() => window.__deck25.cvision('protan'));
  check('Color vision defs injected', await D(() => !!document.getElementById('deckCvDefs')));
  const cvf = await D(() => { const fr = document.querySelector('.screen-frame'); return { mode: window.__deck25.cvision().mode, filter: fr ? fr.style.filter : 'no-frame' }; });
  check('Protan applies to frames', cvf.mode === 'protan' && /deckCv-protan/.test(cvf.filter), JSON.stringify(cvf));
  await D(() => window.__deck25.cvision('off'));
  check('Fuzzy exact still scores', await D(() => window.__deck25.fuzzyScore('Lip-sync delay', 'lip-sync')) >= 0);
  check('Fuzzy forgives a transposition', await D(() => window.__deck25.fuzzyScore('abc sync def', 'snyc')) >= 0);
  check('Fuzzy still rejects junk', await D(() => window.__deck25.fuzzyScore('abc', 'zzzqqq')) === -1);
  check('Calc: 2+2*3 = 8', await D(() => window.__deck25.calc('2+2*3')) === 8);
  check('Calc: sqrt + parens', await D(() => window.__deck25.calc('(2+6)*sqrt(16)')) === 32);
  check('Calc rejects non-math', await D(() => window.__deck25.calc('sleep timer')) === null);
  const km = await D(() => window.__deck25.convert('10 km to mi'));
  check('Convert km→mi', km && km.indexOf('6.2137') === 0, String(km));
  check('Convert 32f→0C', await D(() => window.__deck25.convert('32 f to c')) === '0 °C');
  check('Convert mismatched dims → null', await D(() => window.__deck25.convert('10 km to kg')) === null);

  // ——— Transcript / library ———
  const parsed = await D(() => window.__deck25.transcriptParse('WEBVTT\n\n00:00.500 --> 00:02.000\nHello world\n\n00:05 --> 00:07\nSecond line'));
  check('VTT parses with times', parsed.length === 2 && parsed[0].t === 0 && parsed[1].t === 5 && /Second/.test(parsed[1].text), JSON.stringify(parsed));
  const tsLines = await D(() => window.__deck25.transcriptParse('00:01 intro here\n[02:30] main part'));
  check('Timestamped lines parse', tsLines.length === 2 && tsLines[0].t === 1 && tsLines[1].t === 150, JSON.stringify(tsLines));
  const saved = await D(() => window.__deck25.transcriptPasteSave('TESTVID123', '00:01 hello\n00:05 world'));
  check('Pasted transcript saves', saved === 2, String(saved));
  const got = await D(() => window.__deck25.transcriptGet('TESTVID123'));
  check('Pasted transcript reads back', got && got.ok && got.pasted && got.segments.length === 2, JSON.stringify(got && { ok: got.ok, n: got.segments.length }));
  await D(() => { localStorage.removeItem('deck_transcripts_custom_v1'); });
  check('Transcript on empty slot fails clean', await D(() => window.__deck25.transcriptOpen(0)) === false);
  check('Arrivals toggle round-trips', await D(() => { window.__deck25.arrivals(false); const off = window.__deck25.arrivals(); window.__deck25.arrivals(true); return off === false && window.__deck25.arrivals() === true; }));
  await D(() => window.__deck25.recCal());
  await page.waitForTimeout(800);
  check('Recordings modal opens', await D(() => !!document.getElementById('recCalModal')));
  await D(() => { const b = document.querySelector('#recCalModal #recClose'); if (b) b.click(); });

  // ——— AI ———
  check('AI starts unconfigured', await D(() => window.__deck25.aiConfigured()) === false);
  check('AI base defaults to OpenAI', (await D(() => window.__deck25.aiBase())).indexOf('openai.com') >= 0);
  check('AI model round-trips', await D(() => { window.__deck25.aiModel('test-model'); const m = window.__deck25.aiModel(); window.__deck25.aiModel('gpt-4o-mini'); return m; }) === 'test-model');
  const aiErr = await D(() => window.__deck25.aiChat([{ role: 'user', content: 'hi' }]).then(() => 'resolved', (e) => String(e && e.message)));
  check('AI chat without key rejects clean', aiErr === 'no-key', String(aiErr));
  check('AI cache clear ok', await D(() => window.__deck25.aiCacheClear()) === true);

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  const need = ['Lip-sync', 'Channels:', 'Night mode', 'Background audio', 'Hearing test', 'Scopes', 'Sleep sounds', 'Color vision', 'Calculator', 'Transcript', 'New arrivals', 'Recordings calendar', 'AI recap', 'AI comment mood', 'AI vertical picks', 'AI quiz', 'AI setup'];
  const missing = need.filter(n => !labels.some(l => l.indexOf(n) >= 0));
  check('All pack7 palette entries registered', missing.length === 0, JSON.stringify(missing));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK7: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
