// Pack 3: decoder watchdog, highlights, subs/audio, clips, dupes, chat
// stats, quarantine, diagnostics, net pill, BT pause, profiles, engines, OBS.
// Mostly offline; Twitch clips + OBS mock need loopback only… clips need net.
// Usage: node test/qa/qa-pack3.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const net = require('net'); const crypto = require('crypto');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack3'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'pack3'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };

// Minimal OBS v5 mock: HTTP upgrade + WS text frames, captures client msgs.
function obsMock(onMsg) {
  const st = { identify: null, requests: [] };
  const srv = net.createServer((sock) => {
    let buf = Buffer.alloc(0), upgraded = false;
    const send = (obj) => {
      const s = JSON.stringify(obj), b = Buffer.from(s);
      const h = Buffer.alloc(2); h[0] = 0x81;
      if (b.length < 126) { h[1] = b.length; sock.write(Buffer.concat([h, b])); }
      else { h[1] = 126; const l = Buffer.alloc(2); l.writeUInt16BE(b.length); sock.write(Buffer.concat([h, l, b])); }
    };
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) {
        const at = buf.indexOf('\r\n\r\n');
        if (at < 0) return;
        const head = buf.slice(0, at).toString();
        const key = (head.match(/sec-websocket-key:\s*(\S+)/i) || [])[1];
        const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
        buf = buf.slice(at + 4); upgraded = true;
        send({ op: 0, d: { obsWebSocketVersion: '5.0.0', rpcVersion: 1, authentication: { challenge: 'mockchallenge123', salt: 'mocksalt456' } } });
        return;
      }
      while (buf.length >= 2) {
        const b0 = buf[0], b1 = buf[1];
        let len = b1 & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        const masked = !!(b1 & 0x80);
        if (buf.length < off + (masked ? 4 : 0) + len) return;
        let payload = buf.slice(off + (masked ? 4 : 0), off + (masked ? 4 : 0) + len);
        if (masked) { const m = buf.slice(off, off + 4); const u = Buffer.from(payload); for (let i = 0; i < u.length; i++) u[i] ^= m[i % 4]; payload = u; }
        buf = buf.slice(off + (masked ? 4 : 0) + len);
        if ((b0 & 0x0f) === 0x1) {
          let m = null;
          try { m = JSON.parse(payload.toString()); } catch (e) {}
          if (m) {
            if (m.op === 1) { st.identify = m.d; send({ op: 2, d: {} }); }
            else if (m.op === 6) st.requests.push(m.d);
            try { onMsg && onMsg(m); } catch (e) {}
          }
        } else if ((b0 & 0x0f) === 0x8) { try { sock.end(); } catch (e) {} return; }
      }
    });
  });
  return { srv, st };
}
function obsExpected(pw, salt, challenge) {
  const secret = crypto.createHash('sha256').update(String(pw) + String(salt)).digest('base64');
  const both = Buffer.concat([Buffer.from(secret, 'base64'), Buffer.from(String(challenge))]);
  return crypto.createHash('sha256').update(both).digest('base64');
}

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Decoder watchdog ———
  const dw = await D(() => { const f = window.__deck25.dwDecide; return [f(0, 1000, 0, false, true), f(200, 1000, 0, false, true), f(200, 1000, 2, false, true), f(200, 1000, 3, true, false), f(200, 1000, 3, true, true), f(5, 1000, 9, false, true), f(50, 200, 5, false, true)]; });
  check('Decide: healthy/watch/stepdown/audioonly/floor-off/thin-data/walk', JSON.stringify(dw) === JSON.stringify([null, 'watch', 'stepdown', 'audioonly', null, null, 'stepdown']), JSON.stringify(dw));
  check('Watchdog defaults on', (await D(() => window.__deck25.dwCfg())).on === true);
  await D(() => window.__deck25.dwCfg(false));
  check('…toggles', (await D(() => window.__deck25.dwCfg())).on === false);
  await D(() => window.__deck25.dwCfg(true));
  check('Empty slot tick', await D(() => window.__deck25.dwTick(0)) === 'empty');

  // ——— Highlights ———
  const sp = await D(() => { const f = window.__deck25.hlSpikes; return [f([1, 1, 2, 1, 30]), f([3, 3, 3, 3]), f([0, 0, 5, 0]), f([10, 10, 10, 25]), f([10, 10, 10, 31])]; });
  check('Spikes: burst / flat / small / under-3x / over-3x', JSON.stringify(sp) === JSON.stringify([[4], [], [], [], [3]]), JSON.stringify(sp));
  await D(() => { window.__deck25.hlClear(); window.__deck25.hlAdd({ slot: 1, label: 'Test', pos: 90 }); });
  const hl = await D(() => window.__deck25.hlList());
  check('Highlight store roundtrip', hl.length === 1 && hl[0].pos === 90, JSON.stringify(hl));
  await D(() => window.__deck25.hlClear());
  check('…clears', (await D(() => window.__deck25.hlList())).length === 0);
  check('Highlights default off', await D(() => window.__deck25.hlOn()) === false);

  // ——— Dupes ———
  const dn = await D(() => { const f = window.__deck25.dupNorm; return f('EP 12: GTA V LIVE!!') === f('gta v live ep 12'); });
  check('Title normalization matches variants', dn === true);
  const dg = await D(() => window.__deck25.dupGroups([
    { url: 'https://www.twitch.tv/videos/1', title: 'Chess Monday Fun', dur: 3600, ts: 1000000000000 },
    { url: 'https://www.youtube.com/watch?v=abc', title: 'Chess Monday FUN (VOD)', dur: 3620, ts: 1000086400000 },
    { url: 'https://kick.com/x/videos/2', title: 'Totally different night', dur: 3600, ts: 1000000000000 },
    { url: 'https://www.twitch.tv/videos/3', title: 'Chess Monday Fun', dur: 9000, ts: 1000000000000 },
    { url: 'https://www.youtube.com/watch?v=def', title: 'Chess Monday Fun', dur: 3600, ts: 1000000000000 }
  ]));
  check('Groups cross-platform pair, skips loner/dur-mismatch', dg.length === 1 && dg[0].items.length === 3, JSON.stringify(dg.map(g => g.items.length)));

  // ——— Chat stats ———
  const cs = await D(() => window.__deck25.chatAgg([
    { user: 'a', text: 'hi Kappa hi' }, { user: 'b', text: 'Kappa LUL' }, { user: 'a', text: 'gg' },
    { user: 'c', text: 'x', tw: { 1: 'Kappa' } }, { user: 'd', text: '[emote:9:Boat] go' }
  ], { Kappa: 'http://k', LUL: 'http://l' }));
  check('Agg: chatters/emotes/total', cs.total === 5 && cs.topChatters[0].name === 'a' && cs.topChatters[0].n === 2 &&
    cs.topEmotes[0].name === 'Kappa' && cs.topEmotes[0].n === 3 && cs.topEmotes.some(e => e.name === 'Boat'), JSON.stringify(cs.topEmotes));
  const cr = await D(() => { const now = Date.now(); return window.__deck25.chatRate([{ at: now - 30000 }, { at: now - 90000 }, { at: now - 40 * 60000 }], now); });
  check('Rate buckets sum to in-window count', cr.reduce((a, b) => a + b, 0) === 2 && cr.length === 30);

  // ——— Quarantine ———
  const TQ = 'deck_alive_v1', TU = 'http://toxic.test/v/1';
  // Atomic write+check (the app's own 5s heartbeat must not interleave).
  const crashOnce = () => D(([k, u]) => {
    localStorage.setItem(k, JSON.stringify({ urls: [u], ts: Date.now(), clean: false }));
    return { fresh: window.__deck25.tqBootCheck(Date.now()), quar: window.__deck25.tqIs(u) };
  }, [TQ, TU]);
  const c1 = await crashOnce();
  check('First crash: toxic but free', c1.fresh.length === 0 && c1.quar === false, JSON.stringify(c1));
  const c2 = await crashOnce();
  check('Second crash: quarantined', c2.fresh.length === 1 && c2.quar === true, JSON.stringify(c2));
  check('Forget clears it', await D((u) => { window.__deck25.tqForget(u); return window.__deck25.tqIs(u); }, TU) === false);
  await D(() => window.__deck25.tqHeartbeat());
  check('Heartbeat writes alive urls', await D((k) => { try { const a = JSON.parse(localStorage.getItem(k)); return Array.isArray(a.urls); } catch (e) { return false; } }, TQ));

  // ——— Diagnostics bundle ———
  const gi = await D(() => window.deck.gpuInfo());
  check('gpu-info answers with feature table', gi && gi.ok === true && gi.gpu && typeof gi.gpu === 'object', JSON.stringify(Object.keys(gi.gpu || {}).slice(0, 5)));
  const red = await D(() => window.__deck25.redact({ youtubeApiKey: 'x', twitchClientSecret: 'y', twitchClientId: 'z', theme: 'a' }));
  check('Secrets redacted, ids kept', red.youtubeApiKey === '<redacted>' && red.twitchClientSecret === '<redacted>' && red.twitchClientId === 'z' && red.theme === 'a', JSON.stringify(red));
  const bun = await D(() => window.__deck25.debugBundle());
  check('Bundle has gpu/settings(redacted)/slots', !!bun.gpu && !!bun.settings && Array.isArray(bun.slots) && bun.settings.youtubeApiKey !== 'x', Object.keys(bun).join(','));

  // ——— Network pill ———
  const nf = await D(() => [window.__deck25.netFmt(12e6), window.__deck25.netFmt(800e3), window.__deck25.netFmt(null)]);
  check('Bandwidth formatting', JSON.stringify(nf) === JSON.stringify(['12 Mbps', '800 Kbps', '?']), JSON.stringify(nf));
  check('Estimate accessor sane', await D(() => { const e = window.__deck25.netEst(); return e === null || (typeof e === 'number' && e > 0); }));

  // ——— BT pause ———
  const bt = await D(() => window.__deck25.btDiff([{ kind: 'audiooutput', id: 'a' }, { kind: 'audioinput', id: 'b' }], [{ kind: 'audioinput', id: 'b' }]));
  check('Unplugged outputs detected', JSON.stringify(bt) === '["a"]', JSON.stringify(bt));
  check('BT default on', await D(() => window.__deck25.btCfg()) === true);

  // ——— Profiles ———
  const pw = await D(() => [window.__deck25.prfInWindow('18:00', '23:00', 20 * 60), window.__deck25.prfInWindow('22:00', '06:00', 23 * 60), window.__deck25.prfInWindow('22:00', '06:00', 12 * 60), window.__deck25.prfInWindow('09:00', '17:00', 12 * 60)]);
  check('Time windows incl. overnight', JSON.stringify(pw) === JSON.stringify([true, true, false, true]), JSON.stringify(pw));
  const pm = await D(() => [
    window.__deck25.prfMatch({ kind: 'net', netId: 'net1', enabled: true }, { mins: 0, netId: 'net1' }),
    window.__deck25.prfMatch({ kind: 'net', netId: 'net1', enabled: false }, { mins: 0, netId: 'net1' }),
    window.__deck25.prfMatch({ kind: 'net', netId: 'net2', enabled: true }, { mins: 0, netId: 'net1' })
  ]);
  check('Net matching + enabled flag', JSON.stringify(pm) === JSON.stringify([true, false, false]));
  await D(() => { window.__deck25.prfClear(); window.__deck25.prfAdd({ id: 't1', name: 'T', kind: 'time', from: '00:00', to: '23:59', layout: 1, urls: [], enabled: true }); });
  check('Profile CRUD', (await D(() => window.__deck25.prfList())).length === 1);
  check('Apply empty-url profile (layout only)', await D(() => window.__deck25.prfApply(0)) === true);
  await D(() => window.__deck25.prfClear());

  // ——— Engines ———
  const eu = await D(() => [
    window.__deck25.engUrl({ url: 'https://x/?q=%s' }, 'a b'),
    window.__deck25.engUrl({ url: 'https://x/s?q=' }, 'a b'),
    window.__deck25.engUrl({ url: 'ftp://x' }, 'a b'),
    window.__deck25.engItems('ab').length
  ]);
  check('URL building + min length', JSON.stringify(eu) === JSON.stringify(['https://x/?q=a%20b', 'https://x/s?q=a%20b', null, 0]), JSON.stringify(eu));
  await D(() => { window.__deck25.engClear(); window.__deck25.engAdd({ id: 'm', name: 'MDN', url: 'https://m/?q=%s', inDeck: false }); });
  const ei = await D(() => window.__deck25.engItems('flexbox'));
  check('Palette items from engines', ei.length === 1 && ei[0].label === 'Search MDN: flexbox', JSON.stringify(ei));
  await D(() => window.__deck25.engClear());

  // ——— OBS: template + real handshake against mock ———
  check('Scene template', await D(() => window.__deck25.obsScene('Deck S{n} - {label}', 2, 'Zoo')) === 'Deck S2 - Zoo');
  const mock = obsMock();
  await new Promise(res => mock.srv.listen(0, '127.0.0.1', res));
  const port = mock.srv.address().port;
  const expAuth = obsExpected('secret', 'mocksalt456', 'mockchallenge123');
  await D(([p, pw]) => window.__deck25.obsCfg({ host: '127.0.0.1', port: p, pass: pw, tpl: 'Deck S{n}', on: false }), [port, 'secret']);
  await D(() => window.__deck25.obsOpen());
  await page.click('#obsTest');
  await page.waitForTimeout(4000);
  check('Identify carries correct v5 auth', !!(mock.st.identify && mock.st.identify.authentication === expAuth), JSON.stringify((mock.st.identify || {}).authentication));
  check('Scene request follows (Deck S1)', mock.st.requests.some(r => r.requestType === 'SetCurrentProgramScene' && r.requestData && r.requestData.sceneName === 'Deck S1'), JSON.stringify(mock.st.requests.map(r => r.requestType + ':' + ((r.requestData || {}).sceneName || ''))));
  await D(() => document.getElementById('obsModal').remove());
  await D(() => window.__deck25.obsCfg({ on: false }));
  mock.srv.close();

  // ——— Subs/audio + clips browser surface ———
  check('OpenSubtitles URL builder', await D(() => window.__deck25.subSearchUrl('a b')) === 'https://api.opensubtitles.com/api/v1/subtitles?query=a%20b&languages=en');
  check('No tracks on empty slot', JSON.stringify(await D(() => window.__deck25.subTracks(0))) === '[]' && JSON.stringify(await D(() => window.__deck25.subAudio(0))) === '[]');
  await D(() => window.__deck25.subOpen());
  check('Subs dialog opens', await D(() => !!document.getElementById('subModal')));
  await D(() => document.getElementById('subModal').remove());
  const clips = await D(() => window.__deck25.clipsOf('xqc', 'week'));
  check('Twitch top clips load (network)', clips && clips.ok === true && clips.clips.length > 0 && /^https:\/\/clips\.twitch\.tv\//.test(clips.clips[0].url), JSON.stringify((clips.clips || []).length) + ' first=' + ((clips.clips || [])[0] || {}).slug);
  await D(() => window.__deck25.favAdd('https://www.twitch.tv/xqc', 'xQc', []));
  await D(() => window.__deck25.clipsOpen());
  await page.waitForSelector('#cbModal .cat-card', { timeout: 20000 }).catch(() => {});
  check('Clips browser shows cards', (await D(() => document.querySelectorAll('#cbModal .cat-card').length)) >= 3);
  await page.screenshot({ path: path.join(OUT, 'clips.png') }).catch(() => {});
  await D(() => { const m = document.getElementById('cbModal'); if (m) m.remove(); });

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
