#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const lastArg = args.find((a) => a.startsWith('--last='));
const fileArg = args.find((a) => a.startsWith('--file='));
const rollingN = lastArg ? Math.max(1, parseInt(lastArg.split('=')[1], 10) || 20) : 20;
const changelogPath = path.resolve(fileArg ? fileArg.split('=')[1] : path.join(__dirname, '..', 'CHANGELOG.md'));

if (!fs.existsSync(changelogPath)) {
  console.error(`CHANGELOG not found: ${changelogPath}`);
  process.exit(1);
}

const lines = fs.readFileSync(changelogPath, 'utf8').split(/\r?\n/);
let curDate = '';
const rows = [];

const TIME_RE = /time:\s*(?:(\d+)\s*(?:min|m)(?:\s*(\d+)\s*s)?|(\d+)\s*s)(?:\s+active)?\s*\(predicted\s*(\d+)\s*(?:min|m)(?:\s*(\d+)\s*s)?([^)]*)\)/i;

function classify(title) {
  const t = title.toLowerCase();
  if (/^environment\b|release\b|shipped|promoted/.test(t)) return 'release';
  if (/\baudit\b|regression|findings|issues\s+\d/.test(t)) return 'audit';
  if (/\bperf|ram\b|memory|lazy|wave\s+\d|optimization|budget/.test(t)) return 'perf';
  return 'feature/fix';
}

for (const line of lines) {
  const dm = /^##\s+(\d{4}-\d{2}-\d{2})/.exec(line);
  if (dm) { curDate = dm[1]; continue; }
  if (!/^-\s/.test(line)) continue;
  const m = TIME_RE.exec(line);
  if (!m) continue;

  const actualMin = m[1] != null ? (Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0)) : (Number(m[3]) / 60);
  let predMin = Number(m[4]) + (m[5] ? Number(m[5]) / 60 : 0);
  const note = m[6] || '';
  const revAbs = /revised\s+(\d+)\s*(?:min|m)/i.exec(note);
  const revPlus = /revised\s*\+\s*(\d+)\s*(?:min|m)/i.exec(note);
  if (revAbs) predMin = Number(revAbs[1]);
  else if (revPlus) predMin += Number(revPlus[1]);

  if (predMin <= 0) continue;
  const titleMatch = /^-\s+\*\*([^*]+)\*\*/.exec(line);
  const title = titleMatch ? titleMatch[1].trim() : line.slice(2, 60).trim();
  rows.push({
    date: curDate,
    title,
    kind: classify(title),
    actual: actualMin,
    pred: predMin,
    diff: actualMin - predMin,
    ratio: actualMin / predMin,
  });
}

if (!rows.length) {
  console.log('No measurable time predictions found in', changelogPath);
  process.exit(0);
}

const median = (arr) => {
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;

function summarize(label, list) {
  const over = list.filter((r) => r.diff > 0).length;
  const within25 = list.filter((r) => Math.abs(r.ratio - 1) <= 0.25).length;
  const mae = mean(list.map((r) => Math.abs(r.diff)));
  const medRatio = median(list.map((r) => r.ratio));
  const actSum = list.reduce((a, r) => a + r.actual, 0);
  const predSum = list.reduce((a, r) => a + r.pred, 0);
  console.log(
    `${label.padEnd(14)} n=${String(list.length).padStart(2)} | median=${Math.round(medRatio * 100)}% | MAE=${mae.toFixed(1)}m | over=${over}/${list.length} (${Math.round((over / list.length) * 100)}%) | ±25%=${within25}/${list.length} | actual/pred=${Math.round(actSum)}/${Math.round(predSum)}m`
  );
}

console.log(`Time-prediction calibration (${path.basename(changelogPath)})\n`);
summarize(`Last ${Math.min(rollingN, rows.length)}`, rows.slice(0, rollingN));
summarize('All-time', rows);

console.log('\nBy category (all-time):');
const byKind = {};
for (const r of rows) (byKind[r.kind] ||= []).push(r);
for (const kind of ['feature/fix', 'release', 'audit', 'perf']) {
  const list = byKind[kind];
  if (!list || !list.length) continue;
  const over = list.filter((r) => r.diff > 0).length;
  const medAct = median(list.map((r) => r.actual));
  const medRatio = median(list.map((r) => r.ratio));
  console.log(
    `  ${kind.padEnd(12)} n=${String(list.length).padStart(2)} | median actual=${medAct.toFixed(1)}m | median ratio=${Math.round(medRatio * 100)}% | over=${over}`
  );
}
