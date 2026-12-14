'use strict';
// Daily platform gate: rebuilds the renderer, then runs the live-chat suite and
// the live/VOD playback suite against the real app. Each suite keeps its own
// evidence folder; this script merges both into one report and exits non-zero
// if either fails, so a chat failure never hides a playback result.
//
// Usage: npm run audit:platforms   (or: node scripts/qa-platforms-daily.js)
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'test/output/platforms-daily');
const SUITES = [
  { name: 'chat', file: 'test/qa/qa-chat-platforms-ui.js', dir: 'test/output/chat-platforms' },
  { name: 'playback', file: 'test/qa/qa-stream-vod-ui.js', dir: 'test/output/stream-vod' }
];

const BUILD_TIMEOUT_MS = 120 * 1000;
const SUITE_TIMEOUT_MS = 10 * 60 * 1000;
const SUITE_RETRIES = 1;

fs.mkdirSync(OUT, { recursive: true });
const LOCK_FILE = path.join(OUT, '.lock');
try {
  if (fs.existsSync(LOCK_FILE)) {
    const stat = fs.statSync(LOCK_FILE);
    if (Date.now() - stat.mtimeMs < 25 * 60 * 1000) {
      console.error('qa-platforms-daily is already running (lock: ' + LOCK_FILE + ')');
      process.exit(1);
    }
    fs.rmSync(LOCK_FILE, { force: true });
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid) + ' ' + new Date().toISOString(), 'utf8');
} catch (_) {}
const releaseLock = () => { try { fs.rmSync(LOCK_FILE, { force: true }); } catch (_) {} };
process.on('exit', releaseLock);
process.on('SIGINT', () => { releaseLock(); process.exit(130); });
process.on('SIGTERM', () => { releaseLock(); process.exit(143); });
const build = spawnSync(process.execPath, ['scripts/build-renderer.js'], { cwd: ROOT, stdio: 'inherit', timeout: BUILD_TIMEOUT_MS });
if (build.error || build.status !== 0) {
  console.error('renderer build failed — platform checks not run', build.error ? build.error.message : '');
  process.exit(1);
}

// Both suites run concurrently: distinct evidence dirs (chat-platforms vs
// stream-vod) and profiles, so parallel boots cannot collide. Retries stay
// per-suite sequential. Output interleaves in the daily log; verdicts come
// from each suite's own verification.json/failure.json, never from stdout.
function runSuiteProcess(suite) {
  return new Promise((resolve) => {
    const env = Object.assign({}, process.env);
    if (process.env.DECK_TEST_PROFILE) {
      env.DECK_TEST_PROFILE = path.join(process.env.DECK_TEST_PROFILE, suite.name);
    }
    const child = spawn(process.execPath, ['--require', './test/qa/lib/silent-electron.js', suite.file], { cwd: ROOT, stdio: 'inherit', env, windowsHide: true, detached: process.platform !== 'win32' });
    let settled = false, timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { if (process.platform === 'win32') require('node:child_process').execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else process.kill(-child.pid, 'SIGKILL'); } catch (_) {} }, SUITE_TIMEOUT_MS);
    const finish = (status, error) => { if (settled) return; settled = true; clearTimeout(timer); resolve({ status, error: timedOut ? Object.assign(new Error('suite timed out'), { code: 'ETIMEDOUT' }) : error }); };
    child.once('error', (e) => finish(null, e));
    child.once('close', (code) => finish(code, null));
  });
}

async function runSuite(suite) {
  const dir = path.join(ROOT, suite.dir);
  let lastResult = null;
  for (let attempt = 1; attempt <= SUITE_RETRIES + 1; attempt++) {
    // Clear previous reports AND screenshots first: a failed run must never leave
    // last run's green verification.json or PNGs behind as today's evidence.
    fs.rmSync(path.join(dir, 'verification.json'), { force: true });
    fs.rmSync(path.join(dir, 'failure.json'), { force: true });
    try {
      for (const f of fs.readdirSync(dir)) {
        if (/\.png$/i.test(f)) fs.rmSync(path.join(dir, f), { force: true });
      }
    } catch (_) {}
    const run = await runSuiteProcess(suite);
    let report = null, failure = null;
    try { report = JSON.parse(fs.readFileSync(path.join(dir, 'verification.json'), 'utf8')); } catch (_) {}
    try { failure = JSON.parse(fs.readFileSync(path.join(dir, 'failure.json'), 'utf8')); } catch (_) {}
    const timedOut = !!(run.error && run.error.code === 'ETIMEDOUT');
    lastResult = {
      exit: run.status,
      timedOut,
      ok: !timedOut && !run.error && run.status === 0 && !!report,
      attempts: attempt,
      passedOnRetry: !timedOut && !run.error && run.status === 0 && !!report && attempt > 1,
      passed: report ? report.passed : 0,
      checks: report ? report.checks : (failure && failure.checks) || [],
      error: timedOut
        ? 'suite timed out after ' + Math.round(SUITE_TIMEOUT_MS / 1000) + 's'
        : (failure && failure.error
            ? String(failure.error).split('\n')[0]
            : (run.error ? String(run.error.message || run.error) : (run.status === 0 ? '' : 'suite exited ' + run.status + ' without a report'))),
      results: report ? report.results : null
    };
    if (lastResult.ok) break;
    if (attempt <= SUITE_RETRIES) {
      console.log('RETRY ' + suite.name + ' (attempt ' + (attempt + 1) + ') after failure: ' + lastResult.error);
    }
  }
  console.log((lastResult.ok ? 'OK ' : 'FAIL ') + suite.name + ' — ' + lastResult.passed + ' checks' + (lastResult.error ? ' — ' + lastResult.error : ''));
  return lastResult;
}

(async () => {
  const results = Object.fromEntries(await Promise.all(SUITES.map(async (suite) => [suite.name, await runSuite(suite)])));
  const ok = Object.values(results).every((r) => r.ok);
  fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ ok, at: new Date().toISOString(), results }, null, 2));
  console.log(JSON.stringify({ ok, chat: { ok: results.chat.ok, passed: results.chat.passed }, playback: { ok: results.playback.ok, passed: results.playback.passed } }));
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e.stack); process.exit(1); });
