// Audio pro: master EQ / width, LUFS meter, per-slot EQ presets + share codes,
// auto-ducking, slot leveling, output routing, mixer analyzer UI, ad-mute v2.
// Usage: node test/qa/qa-audio-pack.js   (ONLY=master,presets,duck,level,route,ads)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const http = require('http');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-audio'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'audio-pack'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);

// 16-bit WAV from a sample function: f(t) -> [l, r]
function wavOf(secs, fn, rate) {
  rate = rate || 22050;
  const n = Math.round(rate * secs), buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const [l, r] = fn(i / rate); buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), 44 + i * 4); buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), 46 + i * 4); }
  return buf;
}
const tone = (f, a) => (t) => { const v = Math.sin(2 * Math.PI * f * t) * a; return [v, v]; };
const speech = (t) => {
  const phrase = (t % 1.9) < 1.5 ? 1 : 0.02;
  const syl = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 4.2 * t), 1.6);
  const f0 = 140 + 15 * Math.sin(2 * Math.PI * 0.7 * t);
  let v = 0; for (let h = 1; h <= 20; h++) { const f = f0 * h; if (f > 3300) break; v += Math.sin(2 * Math.PI * f * t) * (1 / Math.sqrt(h)) * (f > 500 && f < 2600 ? 1.6 : 0.6); }
  const s = v * 0.09 * phrase * (0.15 + syl);
  return [s, s];
};
const music = (t) => { let v = 0; [110, 220, 440, 880, 1760, 3520, 7040].forEach(f => { v += Math.sin(2 * Math.PI * f * t) * 0.07; }); return [v, v]; };
const files = {
  '/t1500.wav': wavOf(40, tone(1500, 4000 / 32768)),
  '/t1000q.wav': wavOf(60, tone(1000, 2000 / 32768)),
  '/t1000l.wav': wavOf(60, tone(1000, 12000 / 32768)),
  '/left.wav': wavOf(40, (t) => [Math.sin(2 * Math.PI * 1000 * t) * 0.12, 0]),
  '/speech.wav': wavOf(50, speech),
  '/music.wav': wavOf(50, music)
};

(async () => {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
    const b = files[u.pathname];
    if (!b) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': b.length, 'Accept-Ranges': 'bytes' }); res.end(b);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const load = async (u, slot) => { await D(([u, s]) => loadUrl_(u, s), [u, slot]).catch(() => {}); };
  const play = async (u, slot, wait) => {
    if (slot > 0 && !(await D(() => /2 streams/.test(document.getElementById('layoutToggle').textContent)))) { await D(() => window.__deck25.loadInto('/layout 2', 0)); await page.waitForTimeout(500); }
    await page.evaluate(([u, s]) => { const inp = document.getElementById('urlInput'); return window.__deck25.loadInto ? window.__deck25.loadInto(u, s) : null; }, [u, slot]);
    await page.waitForTimeout(wait || 2500);
  };
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});
  await page.keyboard.press('Space').catch(() => {});

  if (want('master')) {
    await play(base + '/t1500.wav', 0, 4500);
    await D(() => window.__deck25.apSetMaster({ eq: [0, 0, 0, 0, 0], eqOn: true, width: 100, bal: 0 }));
    await page.waitForTimeout(500);
    await D(() => window.__deck25.apReset());
    await page.waitForTimeout(4500);
    let m = await D(() => window.__deck25.apMaster());
    check('Master bus has the pro stage and a loudness meter', !!m && m.blocks > 20, JSON.stringify(m));
    // amplitude 4000/32768 mono-in-both-channels → about −18.3 LUFS
    check('Short-term loudness of a known tone is right (−18.3 LUFS in, +3 dB master compressor make-up)', m && m.short > -16 && m.short < -11, m && m.short);
    check('Integrated loudness agrees', m && m.int > -16 && m.int < -11, m && m.int);
    check('Peak reads the tone (−18.1 dBFS in, +3 dB make-up)', m && m.peak > -17.5 && m.peak < -13, m && m.peak);
    const base0 = m.short;
    await D(() => window.__deck25.apSetMaster({ eq: [0, 0, 6, 0, 0] }));
    await page.waitForTimeout(3500);
    m = await D(() => window.__deck25.apMaster());
    check('Master EQ +6 dB at 1.5 kHz raises that tone by ≈ 6 dB', m.short - base0 > 4.5 && m.short - base0 < 7.5, (m.short - base0).toFixed(2));
    await D(() => window.__deck25.apSetMaster({ eq: [0, 0, 0, 0, 0] }));
    // width on a left-only stereo file: width 0 folds to mono → −3 dB
    await play(base + '/left.wav', 0, 3500);
    await page.waitForTimeout(3500);
    const w100 = (await D(() => window.__deck25.apMaster())).short;
    await D(() => window.__deck25.apSetMaster({ width: 0 }));
    await page.waitForTimeout(3500);
    const w0 = (await D(() => window.__deck25.apMaster())).short;
    check('Master stereo width 0 folds a hard-left signal to mono (≈ −3 dB)', w100 - w0 > 2 && w100 - w0 < 4, (w100 - w0).toFixed(2));
    await D(() => window.__deck25.apSetMaster({ width: 100 }));
    // Per-slot width uses the same stage.
    await D(() => { window.__deck25.setSlotAudio && 0; });
    // Mixer UI
    await page.click('#mixerToggle');
    await page.waitForTimeout(1500);
    check('Mixer shows Master Pro (EQ, width, LUFS, analyzer)', await D(() => !!document.getElementById('mixPro') && !!document.getElementById('mpSpec') && !!document.getElementById('mpHist')));
    const lufsTxt = await D(() => document.getElementById('mpS').textContent);
    check('…with a live short-term LUFS readout', /^-?\d+\.\d$/.test(lufsTxt), lufsTxt);
    console.log('  spec', JSON.stringify(await D(() => window.__deck25.apSpecMax())));
    const pixels = await D(() => { const c = document.getElementById('mpSpec'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let g = 0; for (let k = 0; k < d.length; k += 4) if ((d[k + 1] > 150 && d[k] < 120) || (d[k] > 200 && d[k + 1] < 120)) g++; return g; });
    check('…and the spectrum analyzer is drawing', pixels > 40, pixels);
    await shot('mixer-pro');
    await page.click('#mixerClose');
  }

  if (want('presets')) {
    await play(base + '/t1500.wav', 0, 3000);
    await D(() => window.__deck25.apPreset(0, 'Voice'));
    const st = await D(() => JSON.parse(localStorage.getItem('deck_audio_v1'))[0]);
    check('“Voice” preset sets the slot EQ curve + compressor', st && JSON.stringify(st.eq) === '[-6,-2,3,4,-3]' && st.comp === true, JSON.stringify(st));
    await D(() => window.__deck25.apPreset(0, 'Flat'));
    const st2 = await D(() => JSON.parse(localStorage.getItem('deck_audio_v1'))[0]);
    check('“Flat” resets it', JSON.stringify(st2.eq) === '[0,0,0,0,0]' && st2.comp === false);
    const code = await D(() => window.__deck25.apEncode('My curve', { eq: [3, -2, 0, 5, -12], comp: true }));
    const dec = await D((c) => window.__deck25.apDecode(c), code);
    check('Share code round-trips (deckeq1.…)', /^deckeq1\./.test(code) && dec && dec.name === 'My curve' && JSON.stringify(dec.preset.eq) === '[3,-2,0,5,-12]' && dec.preset.comp === true, code);
    check('Garbage codes are rejected', (await D(() => window.__deck25.apDecode('deckeq1.@@@'))) === null && (await D(() => window.__deck25.apDecode('hello'))) === null);
    // UI: preset buttons exist in the slot's EQ strip
    await page.click('#mixerToggle');
    await page.waitForTimeout(800);
    await page.click('#mixerList .mix-eq-toggle');
    await page.waitForTimeout(600);
    const btns = await D(() => Array.from(document.querySelectorAll('#mixerList .ap-pre button')).map(b => b.textContent));
    check('Slot EQ strip lists Flat / Voice / Bass boost / Night mode', ['Flat', 'Voice', 'Bass boost', 'Night mode'].every(n => btns.includes(n)), JSON.stringify(btns));
    await page.click('#mixerList .ap-pre button[data-p="Bass boost"]');
    await page.waitForTimeout(500);
    check('Clicking a preset applies it', JSON.stringify((await D(() => JSON.parse(localStorage.getItem('deck_audio_v1'))[0])).eq) === '[8,4,0,0,1]');
    await shot('eq-presets');
    await page.click('#mixerClose');
    await D(() => window.__deck25.apPreset(0, 'Flat'));
  }

  if (want('duck')) {
    await play(base + '/speech.wav', 0, 2500);
    await play(base + '/t1000q.wav', 1, 3500);
    await D(() => { localStorage.setItem('deck_autoduck', '1'); localStorage.setItem('deck_duck_db', '12'); });
    await page.keyboard.press('Alt+1');
    let vad = null, best = null;
    for (let k = 0; k < 25; k++) { vad = await D(() => window.__deck25.apVad(0)); if (vad && vad.speech) { best = vad; break; } await page.waitForTimeout(200); }
    check('Speech-like audio is detected as speech (voice band + syllable bursts)', !!best, JSON.stringify(vad));
    let s1 = null;
    for (let k = 0; k < 25; k++) { s1 = await D(() => window.__deck25.apSlot(1)); if (s1 && s1.apg < 0.5) break; await page.waitForTimeout(200); }
    await page.waitForTimeout(900); s1 = await D(() => window.__deck25.apSlot(1));
    check('…the other slot ducks by 12 dB while the active slot speaks', s1 && Math.abs(20 * Math.log10(s1.apg) + 12) < 2.5, JSON.stringify(s1));
    check('…and the active slot is left alone', (await D(() => window.__deck25.apSlot(0))).apg > 0.95, JSON.stringify(await D(() => window.__deck25.apSlot(0))));
    await page.waitForTimeout(600);
    // music in the active slot: no ducking
    await play(base + '/music.wav', 0, 3500);
    let vm = await D(() => window.__deck25.apVad(0));
    await page.waitForTimeout(2500);
    s1 = await D(() => window.__deck25.apSlot(1));
    check('Steady music is not speech → the other slot returns to full level', vm && !vm.speech && s1 && s1.apg > 0.9, JSON.stringify(vm) + ' ' + JSON.stringify(s1));
    await D(() => localStorage.setItem('deck_autoduck', '0'));
  }

  if (want('level')) {
    await D(() => { localStorage.setItem('deck_level_min_s', '3'); localStorage.setItem('deck_level_target', '-16'); localStorage.setItem('deck_autoduck', '0'); });
    await play(base + '/t1000q.wav', 0, 2500);
    await play(base + '/t1000l.wav', 1, 1500);
    console.log('  state', JSON.stringify(await D(() => [0,1].map(i => { const v = document.querySelector('#screen' + i + ' .nv-main'); return { has: !!v, t: v && v.currentTime, paused: v && v.paused, err: v && v.error && v.error.code, src: v && v.currentSrc.slice(-14), graph: v && !!v._deckSrc, ap: window.__deck25.apSlot(i) }; }))));
    await D(() => localStorage.setItem('deck_level_on', '1'));
    let a = null, b = null;
    for (let k = 0; k < 90; k++) { a = await D(() => window.__deck25.apSlot(0)); b = await D(() => window.__deck25.apSlot(1)); if (a && b && Math.abs(a.rgDb - 8.9) < 1.5 && Math.abs(b.rgDb + 6.6) < 1.5) break; await page.waitForTimeout(500); }
    check('Quiet slot (−24.9 LUFS) is lifted toward −16 (≈ +9 dB)', a && a.rgDb > 7 && a.rgDb < 10.5, JSON.stringify(a));
    check('Loud slot (−9.4 LUFS) is trimmed toward −16 (≈ −6.6 dB)', b && b.rgDb < -5 && b.rgDb > -8, JSON.stringify(b));
    check('…measured loudness of the two now agrees within 2 dB', a && b && Math.abs((a.lufs + a.rgDb) - (b.lufs + b.rgDb)) < 2, ((a.lufs + a.rgDb) - (b.lufs + b.rgDb)).toFixed(2));
    await D(() => localStorage.setItem('deck_level_on', '0'));
    await page.waitForTimeout(1500);
    check('Turning leveling off returns them to 0 dB', Math.abs((await D(() => window.__deck25.apSlot(0))).rgDb) < 0.5);
  }

  if (want('route')) {
    const devs = await D(() => window.__deck25.apDevices(true));
    check('Audio output devices can be listed', devs.length >= 1, JSON.stringify(devs.map(d => d.label)));
    const other = devs.find(d => d.id && d.id !== 'default' && d.id !== 'communications');
    if (other) {
      await D((id) => { const i = 0; const a = JSON.parse(localStorage.getItem('deck_audio_v1') || '{}'); a[0] = Object.assign(a[0] || {}, { out: id }); localStorage.setItem('deck_audio_v1', JSON.stringify(a)); }, other.id);
      await D(() => window.__deck25.apPreset(0, 'Flat'));
      await page.waitForTimeout(1500);
      check('Slot routed to another device (MediaStream → setSinkId)', (await D(() => window.__deck25.apSlot(0))).route === other.id, JSON.stringify(await D(() => window.__deck25.apSlot(0))));
    } else console.log('INFO | only one audio output on this machine — routing to a second device not exercised');
    check('AudioContext supports a master output device (setSinkId)', await D(() => 'setSinkId' in AudioContext.prototype));
  }

  if (want('ads')) {
    await page.evaluate(() => window.__deck25.loadInto('https://www.youtube.com/watch?v=jNQXAC9IVRw', 0));
    let fr = null;
    for (let k = 0; k < 40; k++) { fr = page.frames().find(x => /youtube\.com\/embed\/jNQXAC9IVRw/.test(x.url())); if (fr && await fr.evaluate(() => !!document.querySelector('video') && !!document.getElementById('movie_player')).catch(() => false)) break; await page.waitForTimeout(500); }
    check('YouTube player frame is up', !!fr);
    const muted = () => fr.evaluate(() => { const v = document.querySelector('video'); return v ? v.muted : null; });
    await D(() => { localStorage.setItem('deck_ad_cfg_v1', JSON.stringify({ twitch: 'normal', youtube: 'normal', unmuteDelay: 1500 })); window.__deck25.adSync(); });
    await page.waitForTimeout(1200);
    // Normal: the player's own ad class.
    await fr.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing'));
    await page.waitForTimeout(1200);
    check('Ad shown (player class) → the player is muted', (await muted()) === true);
    for (let k = 0; k < 10; k++) { await D(() => window.__deck25.adPollNow()); if (await D(() => Object.keys(window.__deck25.adActive()).length)) break; await page.waitForTimeout(400); }
    await page.waitForTimeout(1300);
    const pill = await D(() => { const e = document.querySelector('.screen-frame[data-slot="0"] .pb-pill.ad'); return e ? e.textContent : null; });
    check('…and the slot shows an AD badge with a running timer', pill && /^AD \d+:\d\d$/.test(pill), pill);
    await shot('ad-badge');
    await fr.evaluate(() => document.getElementById('movie_player').classList.remove('ad-showing'));
    await page.waitForTimeout(400);
    check('Ad over, but the unmute delay (1.5 s) holds the sound a moment', (await muted()) === true);
    await page.waitForTimeout(2500);
    check('…then the sound comes back', (await muted()) === false);
    for (let k = 0; k < 8; k++) { await D(() => window.__deck25.adPollNow()); if ((await D(() => window.__deck25.adHistory())).length) break; await page.waitForTimeout(500); }
    const h = await D(() => window.__deck25.adHistory());
    check('The ad lands in the history (platform, seconds)', h.length === 1 && h[0].platform === 'youtube' && h[0].dur >= 1 && h[0].dur < 10, JSON.stringify(h));
    // Sensitivity: an ad overlay element only counts at Sensitive.
    await fr.evaluate(() => { const d = document.createElement('div'); d.className = 'ytp-ad-text'; d.id = 'fakead'; document.getElementById('movie_player').appendChild(d); });
    await page.waitForTimeout(1200);
    check('Normal sensitivity ignores a mere ad overlay', (await muted()) === false);
    await D(() => { localStorage.setItem('deck_ad_cfg_v1', JSON.stringify({ twitch: 'normal', youtube: 'sensitive', unmuteDelay: 0 })); window.__deck25.adSync(); });
    await page.waitForTimeout(1500);
    check('Sensitive mutes on it', (await muted()) === true);
    await fr.evaluate(() => { const d = document.getElementById('fakead'); if (d) d.remove(); });
    await page.waitForTimeout(1200);
    check('…and unmutes right away (delay 0) when it is gone', (await muted()) === false);
    await D(() => { localStorage.setItem('deck_ad_cfg_v1', JSON.stringify({ twitch: 'normal', youtube: 'off', unmuteDelay: 0 })); window.__deck25.adSync(); });
    await page.waitForTimeout(1200);
    await fr.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing'));
    await page.waitForTimeout(1200);
    check('YouTube detection “off” leaves ads audible', (await muted()) === false);
    await fr.evaluate(() => document.getElementById('movie_player').classList.remove('ad-showing'));
    await D(() => window.__deck25.adOpen());
    check('Ad history dialog opens with totals', await D(() => !!document.querySelector('#adModal .ad-sum')));
    await shot('ad-history');
    await D(() => { const m = document.getElementById('adModal'); if (m) m.remove(); });
  }

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close(); srv.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
