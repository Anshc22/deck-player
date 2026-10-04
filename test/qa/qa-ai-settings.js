// AI Settings section + audited toggles. Offline (models refresh hits dead port).
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ais'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  const ids = ['aiKey', 'aiBase', 'aiModel', 'aiImportCli', 'aiModelsRefresh', 'aiTest', 'aiCliStatus', 'aiTestStatus',
    'setSleepFade', 'setSleepSndVol', 'setPersonalEQ', 'setAutoDuck', 'setLevelSlots', 'setDvrRate',
    'setSmartFill', 'setArrivals', 'setGestures', 'setSlotTpl'];
  const missing = await D((list) => list.filter(id => !document.getElementById(id)), ids);
  check('All new settings rows exist', missing.length === 0, JSON.stringify(missing));

  await D(() => window.__deck25.aiPreset('go'));
  check('Go preset fills endpoint', await D(() => document.getElementById('aiBase').value) === 'https://opencode.ai/zen/go/v1');

  const imp = await D(() => window.__deck25.aiImportCli());
  const cliStatus = await D(() => document.getElementById('aiCliStatus').textContent);
  const keyLen = await D(() => document.getElementById('aiKey').value.length);
  check('CLI import finds Go key', imp === true && /opencode-go/.test(cliStatus) && keyLen > 20, cliStatus + ' len=' + keyLen);

  // Save path: import persists through Save, then fade + smartfill.
  await D(() => { document.getElementById('settingsSave').click(); });
  await page.waitForTimeout(300);
  check('Imported key saved', await D(() => (localStorage.getItem('deck_ai_key') || '').length) > 20);
  await D(() => {
    window.__deck25.aiRowsSync();
    document.getElementById('setSleepFade').value = '12';
    document.getElementById('setSmartFill').checked = false;
    document.getElementById('settingsSave').click();
  });
  await page.waitForTimeout(300);
  check('Fade seconds saved', await D(() => localStorage.getItem('deck_sleep_fade')) === '12');
  check('Smart fill toggle saved', await D(() => localStorage.getItem('deck_smartfill')) === '0');
  // Sync path reflects stored values back.
  await D(() => { localStorage.setItem('deck_sleep_fade', '8'); window.__deck25.aiRowsSync(); });
  check('Sync restores field', await D(() => document.getElementById('setSleepFade').value) === '8');

  // Session id: stable + UUID-shaped.
  const sid = await D(() => ({ a: window.__deck25.aiSession(), b: window.__deck25.aiSession() }));
  check('Session id stable + UUID', sid.a === sid.b && /^[0-9a-f-]{36}$/i.test(sid.a), sid.a);

  // Bridge forwards custom headers: local echo server records them.
  const http = require('http');
  let seenHeaders = null;
  const echoSrv = http.createServer((req, res) => {
    seenHeaders = req.headers;
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true}');
  });
  await new Promise(res => echoSrv.listen(19239, '127.0.0.1', res));
  const sidEcho = await D(() => window.__deck25.aiSession());
  const er = await D((sid) => window.deck.aiFetch({ url: 'http://127.0.0.1:19239/echo', key: 'k', method: 'POST', body: '{}', headers: { 'x-opencode-session': sid } }), sidEcho);
  await new Promise(res => echoSrv.close(res));
  check('x-opencode-session traverses the bridge', er && er.ok === true && seenHeaders && seenHeaders['x-opencode-session'] === sidEcho, JSON.stringify({ ok: er && er.ok, got: seenHeaders && seenHeaders['x-opencode-session'] }));
  await D(() => { document.getElementById('aiBase').value = 'http://127.0.0.1:1/v1'; });
  const mr = await D(() => window.__deck25.aiModelsRefresh());
  const mrStatus = await D(() => document.getElementById('aiTestStatus').textContent);
  check('Models refresh fails clean offline', mr === false && /failed|offline/i.test(mrStatus), String(mrStatus));

  // Fallback + token floor: echo server rejects chat format, serves responses.
  const http2 = require('http');
  let responsesBody = null;
  const echoSrv2 = http2.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url.indexOf('/chat/completions') >= 0) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { type: 'ModelError', message: 'Model echo-model is not supported for format oa-compat' } }));
      } else {
        try { responsesBody = JSON.parse(body); } catch (e) { responsesBody = null; }
        res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }] }));
      }
    });
  });
  await new Promise(res => echoSrv2.listen(19240, '127.0.0.1', res));
  await D(() => {
    localStorage.removeItem('deck_ai_format');
    document.getElementById('aiBase').value = 'http://127.0.0.1:19240';
    document.getElementById('aiKey').value = 'test-key';
    const sel = document.getElementById('aiModel');
    if (!Array.from(sel.options).some(o => o.value === 'echo-model')) {
      const o = document.createElement('option'); o.value = 'echo-model'; o.textContent = 'echo-model'; sel.appendChild(o);
    }
    sel.value = 'echo-model';
  });
  const fb = await D(() => window.__deck25.aiTestNow());
  const fbStatus = await D(() => document.getElementById('aiTestStatus').textContent);
  await new Promise(res => echoSrv2.close(res));
  check('Chat→responses fallback succeeds', fb === true && /Works/.test(fbStatus), String(fbStatus).slice(0, 120));
  check('Responses token floor respected (>=16)', responsesBody && responsesBody.max_output_tokens >= 16, JSON.stringify(responsesBody && { m: responsesBody.model, t: responsesBody.max_output_tokens }));
  check('Winning format remembered', await D(() => { try { return JSON.parse(localStorage.getItem('deck_ai_format') || '{}')['http://127.0.0.1:19240']; } catch (e) { return ''; } }) === 'responses');
  const bridge = await D(() => window.deck.aiFetch({ url: 'http://127.0.0.1:1/v1/models', key: 'x' }));
  check('Bridge reports transport failure cleanly', bridge && bridge.ok === false && !/CORS|origin/i.test(bridge.error || ''), JSON.stringify(bridge).slice(0, 120));

  // Go endpoint with a bogus key: must come back HTTP 401, never "offline?".
  await D(() => {
    document.getElementById('aiBase').value = 'https://opencode.ai/zen/go/v1';
    const sel = document.getElementById('aiModel');
    if (!Array.from(sel.options).some(o => o.value === 'grok-4.6')) {
      const o = document.createElement('option'); o.value = 'grok-4.6'; o.textContent = 'grok-4.6'; sel.appendChild(o);
    }
    sel.value = 'grok-4.6';
    document.getElementById('aiKey').value = 'bogus-key-for-probe';
  });
  const tbad = await D(() => window.__deck25.aiTestNow());
  const tbadStatus = await D(() => document.getElementById('aiTestStatus').textContent);
  check('Bogus key reports HTTP 401, not offline', tbad === false && /HTTP 401/.test(tbadStatus) && !/offline/i.test(tbadStatus), String(tbadStatus).slice(0, 160));

  // Palette: new setup entry, old askText entry gone.
  const labels = await D(() => window.__deck25.paletteLabels());
  check('Palette has AI setup', labels.some(l => l.indexOf('AI setup') >= 0));
  check('Old key-dialog entry gone', !labels.some(l => l.indexOf('AI: set key / endpoint') >= 0));

  // Settings search sees the AI section.
  await D(() => { document.getElementById('settingsBtn').click(); });
  await page.waitForTimeout(500);
  check('AI section in dialog', await D(() => { const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section')); return secs.some(s => /^AI\b/.test((s.textContent || '').trim())); }));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nAISET: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
