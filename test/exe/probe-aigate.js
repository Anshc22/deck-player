const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-aigate-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1200);
    // No key/model: enabling must be refused.
    const r1 = await page.evaluate(() => {
      try {
        document.getElementById('settingsBtn').click();
        return new Promise((res) => setTimeout(() => {
          try {
            document.getElementById('setAiAutoChap').checked = true;
            document.getElementById('settingsSave').click();
            setTimeout(() => {
              res({ stored: localStorage.getItem('deck_ai_autochap'), err: document.getElementById('errorLine').textContent.slice(0, 80) });
            }, 400);
          } catch (e) { res({ err: String(e).slice(0, 60) }); }
        }, 700));
      } catch (e) { return { err: String(e).slice(0, 60) }; }
    });
    check('refused without key+model', r1.stored === '0', JSON.stringify(r1).slice(0, 130));
    // With key+model typed: saves on.
    const r2 = await page.evaluate(() => {
      try {
        document.getElementById('aiKey').value = 'k-test';
        document.getElementById('aiModel').value = 'm-test';
        document.getElementById('setAiAutoChap').checked = true;
        document.getElementById('settingsSave').click();
        return new Promise((res) => setTimeout(() => {
          res({ stored: localStorage.getItem('deck_ai_autochap'), getter: window.__deck25.aiAutoChapGet(), modelCfg: window.__deck25.aiModelConfiguredGet() });
        }, 400));
      } catch (e) { return { err: String(e).slice(0, 60) }; }
    });
    check('saves on with key+model', r2.stored === '1' && r2.getter === true && r2.modelCfg === true, JSON.stringify(r2));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 200));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
