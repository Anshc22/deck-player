// Chapter sidecars for local files: <video>.chapters.json read/write, with
// legacy import from recording .markers.json sidecars.
'use strict';
const fs = require('fs');
const path = require('path');
const { resolveVideoPath } = require('./subs');

const MAX_CHAPTERS = 500;

function sidecarFor(videoPath) {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath).replace(/\.[^.]+$/, '');
  return path.join(dir, base + '.chapters.json');
}
function markersFor(videoPath) {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath).replace(/\.[^.]+$/, '');
  return path.join(dir, base + '.markers.json');
}

function cleanChapters(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(c => c && isFinite(+c.t) && +c.t >= 0)
    .map(c => ({ t: Math.round(+c.t * 10) / 10, title: String(c.title || c.label || 'Chapter').slice(0, 120) }))
    .sort((a, b) => a.t - b.t)
    .slice(0, MAX_CHAPTERS);
}

function readChapters(videoPath) {
  try {
    const raw = fs.readFileSync(sidecarFor(videoPath), 'utf8');
    const j = JSON.parse(raw);
    const list = cleanChapters(j.chapters || j.markers || j);
    return { ok: true, chapters: list, source: 'chapters.json' };
  } catch (_) {}
  try {
    const raw = fs.readFileSync(markersFor(videoPath), 'utf8');
    const j = JSON.parse(raw);
    const list = cleanChapters(j.markers || j.chapters || j);
    if (!list.length) return { ok: false, error: 'no chapters' };
    return { ok: true, chapters: list, source: 'markers.json', imported: true };
  } catch (_) {}
  return { ok: false, error: 'no chapters' };
}

function writeChapters(videoPath, chapters) {
  try {
    const list = cleanChapters(chapters);
    const payload = { file: path.basename(videoPath), chapters: list, updatedAt: new Date().toISOString() };
    fs.writeFileSync(sidecarFor(videoPath), JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, count: list.length, file: sidecarFor(videoPath) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
}

module.exports = { resolveVideoPath, sidecarFor, cleanChapters, readChapters, writeChapters };
