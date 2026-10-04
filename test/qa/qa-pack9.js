// Pack 9: AI studio, chat grid, deep search, sub sync, speed/frame. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack9'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— AI studio pure parts + guards ———
  check('aiTss parses', await D(() => window.__deck25.aiTss('1:23') === 83 && window.__deck25.aiTss('1:02:03') === 3723 && window.__deck25.aiTss('xx') === null));
  const ch = await D(() => window.__deck25.aiParseChapters('00:00 - Intro\nbogus line\n05:30 - Middle\n05:30 - Dup\n1:02:03 - End'));
  check('Chapter lines parse/sort/dedupe', ch.length === 3 && ch[0].t === 0 && ch[1].t === 330 && ch[2].t === 3723, JSON.stringify(ch));
  check('AI features need key first (no hang)', await D(async () => {
    const r = [];
    r.push(await window.__deck25.aiChapters(0) === false);
    r.push(await window.__deck25.aiGlossary(0) === false);
    r.push(await window.__deck25.aiChapterSentiment(0) === false);
    r.push(await window.__deck25.aiDJ('test mood') === false);
    return r.every(Boolean);
  }));
  check('Smart search with no pool fails clean', await D(() => window.__deck25.aiSmartSearch('zzzunlikelyquery')) === false);
  check('Dub with no video fails clean', await D(() => window.__deck25.aiDub(0)) === false);
  await D(() => { try { document.getElementById('settingsModal').classList.remove('open'); } catch (e) {} });

  // ——— Chat layout ———
  check('Layout defaults to tabs', await D(() => window.__deck25.chatLayout()) === 'tabs');
  await D(() => window.__deck25.chatLayout('grid'));
  check('Grid persists + restores', await D(() => localStorage.getItem('deck_chat_view') === 'grid'));
  // grid with no chatable slots: placeholder, no crash
  await D(() => window.__deck25.chatLayout('merged'));
  check('Merged restores', await D(() => window.__deck25.chatLayout()) === 'merged');
  await D(() => window.__deck25.chatLayout('tabs'));
  check('Invalid mode ignored', await D(() => window.__deck25.chatLayout('nope')) === 'tabs');

  // ——— Description + quote search ———
  await D(() => localStorage.setItem('deck_desc_v1', JSON.stringify({ 'yt:abc123XYZ78': { desc: 'A rainy essay about trains and fog', ts: Date.now() } })));
  const dd = await D(() => window.__deck25.descText('https://www.youtube.com/watch?v=abc123XYZ78'));
  check('Cached description reads back', dd && dd.indexOf('rainy essay') >= 0, String(dd && dd.slice(0, 40)));
  await D(() => window.__deck25.descSearch('zzz-no-match-here'));
  await page.waitForTimeout(400);
  check('Desc search empty state', await D(() => { const el = document.querySelector('#descSearchModal .ms-empty'); return el ? el.textContent : null; }) !== null);
  await D(() => { const b = document.querySelector('#descSearchModal #dsClose'); if (b) b.click(); });
  await D(() => window.__deck25.quoteSearch('zzz-no-match-here'));
  await page.waitForTimeout(400);
  check('Quote search empty state (no transcripts)', await D(() => { const el = document.querySelector('#quoteSearchModal .ms-empty'); return el ? el.textContent : null; }) !== null);
  await D(() => { const b = document.querySelector('#quoteSearchModal #qsClose'); if (b) b.click(); });
  await D(() => window.__deck25.opsBuilder());
  await page.waitForTimeout(300);
  check('Operators builder opens', await D(() => !!document.getElementById('opsModal')));
  await D(() => {
    document.querySelector('#opsModal #opText').value = 'lofi';
    document.querySelector('#opsModal #opTag').value = '#music';
    document.querySelector('#opsModal #opDur').value = 'dur:>20m';
    document.querySelector('#opsModal #opApply').click();
  });
  await page.waitForTimeout(300);
  check('Builder composes query into library search', await D(() => document.getElementById('librarySearch').value) === 'lofi #music dur:>20m');

  // ——— Subs + speed + frame ———
  const cues = await D(() => window.__deck25.subParse('WEBVTT\n\n00:00.500 --> 00:02.000\nHello\n\n00:05,000 --> 00:07,000\nWorld'));
  check('SRT/VTT cues parse with ends', cues.length === 2 && Math.abs(cues[0].start - 0.5) < 0.01 && Math.abs(cues[1].start - 5) < 0.01 && Math.abs(cues[1].end - 7) < 0.01, JSON.stringify(cues));
  check('Sub shift with no track fails clean', await D(() => window.__deck25.subShift(0, 500)) === false);
  check('Sub offset round-trips', await D(() => { window.__deck25.subOffset('https://example.com/v.mp4', 1200); const v = window.__deck25.subOffset('https://example.com/v.mp4'); window.__deck25.subOffset('https://example.com/v.mp4', 0); return v; }) === 1200);
  check('Auto-sync with no video fails clean', await D(() => window.__deck25.subAutoSync(5)) === false);
  check('Exact speed on empty slot fails clean', await D(() => window.__deck25.speedExact(5, 4)) === false);
  check('Frame step on empty slot fails clean', await D(() => window.__deck25.stepFrame(5, 1)) === false);

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  const need = ['AI chapters', 'AI glossary', 'AI chapter mood', 'AI smart search', 'AI DJ', 'AI dub preview', 'Dub: stop',
    'Chat layout', 'Search video descriptions', 'Which video said', 'Build a library filter',
    'Subtitles: auto-sync', 'Speed: exact rate'];
  const missing = need.filter(n => !labels.some(l => l.indexOf(n) >= 0));
  check('All pack9 palette entries registered', missing.length === 0, JSON.stringify(missing));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK9: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
