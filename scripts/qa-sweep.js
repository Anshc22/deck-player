// Full QA sweep: runs test/qa/qa-*.js with bounded concurrency (QA_SWEEP_JOBS,
// default 4), one Electron app per suite. Report-only aggregation — individual
// files decide pass/fail by exit code. Writes test/output/qa-sweep/results.json.
// Usage: node scripts/qa-sweep.js [substring-filter] [--all] [--list]
//   default   KEEP tier only (qa-gate SUITE or package.json-wired suites)
//   --all     include orphans nothing runs automatically (see scripts/audit-test-value.js)
//   --list    print the selected files and exit without running them
// Each suite gets its own DECK_AUDIT_OUTPUT/DECK_TEST_PROFILE under
// test/output/qa-sweep/work/<stem> so concurrent boots cannot share a profile.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const PROJECT = path.resolve(__dirname, '..');
const QA = path.join(PROJECT, 'test', 'qa');
const OUT = path.join(PROJECT, 'test', 'output', 'qa-sweep');
const WORK = path.join(OUT, 'work');
fs.mkdirSync(WORK, { recursive: true });

const args = process.argv.slice(2);
const all = args.includes('--all');
const listOnly = args.includes('--list');
const filter = (args.find((a) => !a.startsWith('--')) || '').toLowerCase();
const JOBS = Math.max(1, parseInt(process.env.QA_SWEEP_JOBS || '4', 10) || 4);

const gateText = fs.readFileSync(path.join(PROJECT, 'scripts', 'qa-gate.js'), 'utf8');
const gateSuites = new Set([...gateText.matchAll(/'(qa-[a-z0-9-]+)'/g)].map((m) => m[1]));
const pkgText = fs.readFileSync(path.join(PROJECT, 'package.json'), 'utf8');
const tierOf = (f) => (gateSuites.has(f.replace(/\.js$/, '')) ? 'gated' : pkgText.includes(f) ? 'npm' : 'orphan');

const files = fs.readdirSync(QA).filter((f) => /^qa-.*\.js$/.test(f)).sort()
  .filter((f) => all || tierOf(f) !== 'orphan')
  .filter((f) => !filter || f.toLowerCase().includes(filter));

if (listOnly) {
  const counts = {};
  for (const f of files) counts[tierOf(f)] = (counts[tierOf(f)] || 0) + 1;
  console.log(files.join('\n'));
  console.log(`--list: ${files.length} suites (jobs=${JOBS}, all=${all}) tiers=` + JSON.stringify(counts));
  process.exit(0);
}

// Slow crawls get a longer budget.
const LONG = /qa-all|qa-v28|qa-v29|qa-v27|qa-final|qa-verify-fixes|qa-windows-pack|qa-media-pack/;
const timeoutOf = (f) => (LONG.test(f) ? 600000 : 300000);

function killTree(pid) {
  try {
    if (process.platform === 'win32') require('node:child_process').execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch (_) {}
}

function runOne(f) {
  return new Promise((resolve) => {
    const stem = f.replace(/\.js$/, '');
    const work = path.join(WORK, stem);
    fs.mkdirSync(work, { recursive: true });
    // Fresh profile per run: work dirs persist across sweeps (same dirty-state
    // flake class as qa-gate job profiles).
    fs.rmSync(path.join(work, 'profile'), { recursive: true, force: true });
    const started = Date.now();
    let tail = '', settled = false, timedOut = false;
    const child = spawn(process.execPath, [path.join(QA, f)], {
      cwd: PROJECT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
      env: { ...process.env, DECK_AUDIT_OUTPUT: work, DECK_TEST_PROFILE: path.join(work, 'profile'), DECK_SKIP_UPDATE: '1' }
    });
    const capture = (d) => { tail = (tail + d).slice(-1024 * 1024); };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutOf(f));
    const finish = (code, error) => {
      if (settled) return; settled = true; clearTimeout(timer);
      const secs = Math.round((Date.now() - started) / 1000);
      const status = timedOut ? 'timeout' : (!error && code === 0 ? 'pass' : 'fail');
      const tail4 = String(tail).trim().split('\n').slice(-4).join(' | ').slice(0, 400);
      resolve({ file: f, status, secs, tail: tail4 });
    };
    child.once('error', (e) => finish(null, e));
    child.once('close', (code) => finish(code));
  });
}

(async () => {
  const rows = [];
  let next = 0;
  console.log(`[qa-sweep] ${files.length} suites, concurrency=${JOBS}, tiers=` + JSON.stringify(files.reduce((c, f) => { c[tierOf(f)] = (c[tierOf(f)] || 0) + 1; return c; }, {})));
  await Promise.all(Array.from({ length: Math.min(JOBS, files.length) }, async () => {
    while (next < files.length) {
      const row = await runOne(files[next++]);
      rows.push(row);
      console.log(row.status.toUpperCase() + ' | ' + row.secs + 's | ' + row.file + ' | ' + row.tail.slice(0, 160));
    }
  }));
  rows.sort((a, b) => a.file.localeCompare(b.file));
  const pass = rows.filter((r) => r.status === 'pass').length;
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ ts: new Date().toISOString(), pass, total: rows.length, rows }, null, 1));
  console.log('\nSWEEP: ' + pass + '/' + rows.length + ' files passed');
  process.exit(rows.length > 0 && pass === rows.length ? 0 : 1);
})().catch((e) => { console.error(e.stack); process.exit(1); });
