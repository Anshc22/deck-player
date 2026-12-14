'use strict';
// Release-name analysis: quality tags, content type and fake/poison heuristics.
// Titles are matched loosely ("Movie.2020.1080p.WEB-DL.x265"), so underscores
// become spaces and every pattern is anchored on word boundaries.
const RESOLUTIONS = [['2160p', /\b(?:2160p|4k|uhd)\b/i], ['1080p', /\b1080[pi]\b/i], ['720p', /\b720p\b/i], ['480p', /\b(?:480p|576p)\b/i]];
const TAGS = [
  ['REMUX', /\bremux\b/i], ['BluRay', /\b(?:blu-?ray|bdrip|brrip|bdremux)\b/i], ['WEB-DL', /\bweb-?dl\b/i], ['WEBRip', /\bweb-?rip\b/i],
  ['HDTV', /\bhdtv\b/i], ['DVDRip', /\bdvd-?rip\b/i], ['CAM', /\b(?:cam-?rip|hdcam|telesync|hdts|camrip)\b/i], ['HDR', /\b(?:hdr10\+?|hdr|dolby[ .-]?vision|dovi)\b/i],
  ['x265', /\b(?:x265|h[ .]?265|hevc)\b/i], ['x264', /\b(?:x264|h[ .]?264|avc)\b/i], ['AV1', /\bav1\b/i],
  ['Atmos', /\batmos\b/i], ['TrueHD', /\btruehd\b/i], ['DTS', /\bdts(?:-?hd|-?x|-?ma)?\b/i], ['AC3', /\b(?:ac3|e-?ac-?3|ddp?\+?[ .]?5[ .]1|dd\+)\b/i],
  ['AAC', /\baac\b/i], ['FLAC', /\bflac\b/i], ['MP3', /\bmp3\b/i], ['Opus', /\bopus\b/i]
];
const TYPES = ['movies', 'tv', 'anime', 'music', 'software', 'books', 'other'];
const ANIME_SOURCES = new Set(['nyaa', 'animetosho', 'subsplease', 'nekobt', 'dmhy', 'mikan', 'tokyotosho']);
const VIDEO_EXT = /\.(?:mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpe?g|flv)$/i, AUDIO_EXT = /\.(?:flac|mp3|m4a|aac|ogg|opus|wav|wma|alac|ape)$/i;
const EXEC_EXT = /\.(?:exe|scr|bat|cmd|com|msi|lnk|vbs|vbe|js|jse|ps1|jar|pif|hta|url)$/i, ARCHIVE_EXT = /\.(?:rar|r\d{2}|zip|7z|z\d{2})$/i;
const norm = title => String(title || '').replace(/_/g, ' ');
function quality(title) {
  const t = norm(title), resolution = (RESOLUTIONS.find(([, re]) => re.test(t)) || [])[0] || '';
  return { resolution, tags: TAGS.filter(([, re]) => re.test(t)).map(([name]) => name) };
}
function contentType(title, kind = '', sourceId = '') {
  const t = norm(title), k = String(kind || '').toLowerCase();
  if (/\banime\b/.test(k) || ANIME_SOURCES.has(sourceId)) return 'anime';
  if (/\b(?:tv|series|episode)\b/.test(k)) return 'tv';
  if (/\b(?:movie|film)/.test(k)) return 'movies';
  if (/\b(?:audio|music)\b/.test(k)) return 'music';
  if (/\b(?:books?|ebook)\b/.test(k)) return 'books';
  if (/\b(?:pc|software|apps?|games?|unix|mac)\b/.test(k)) return 'software';
  if (/\bS\d{1,2}[ .]?E\d{1,3}\b|\bS\d{1,2}\b(?![ .]?E)|\bseason[ .]\d+|\bcomplete[ .]series\b/i.test(t)) return 'tv';
  if (/^\[[^\]]{2,40}\]\s*.+\s-\s\d{1,4}\b/.test(t)) return 'anime';
  if (/\b(?:flac|mp3|\d{3}\s?kbps|discography|album|24[ -]?bit|ost|soundtrack|vinyl)\b/i.test(t)) return 'music';
  if (/\b(?:epub|pdf|mobi|azw3|ebook|audiobook|cbz|cbr)\b/i.test(t)) return 'books';
  if (/\b(?:x64|x86|win(?:dows)?\s?\d*|macos|iso|portable|setup|keygen|crack(?:ed)?|plugin|vst)\b/i.test(t) && !/\b(?:1080p|720p|2160p)\b/i.test(t)) return 'software';
  if (RESOLUTIONS.some(([, re]) => re.test(t)) || /\b(?:19|20)\d{2}\b.*\b(?:bluray|web-?dl|webrip|dvdrip|hdtv|x26[45])\b/i.test(t)) return 'movies';
  return 'other';
}
const MB = 1024 * 1024;
// Heuristics only: each warning explains itself so people can judge.
function warnings({ title, size, seeds, type, resolution }) {
  const out = [], t = norm(title), video = ['movies', 'tv', 'anime'].includes(type);
  if (Number.isFinite(size) && size > 0) {
    if ((seeds || 0) >= 1000 && size < 20 * MB && (video || type === 'music')) out.push({ level: 'danger', text: 'Tiny file with an unusually high seed count' });
    const floor = { '2160p': 250, '1080p': 80, '720p': 40 }[resolution];
    if (floor && type !== 'tv' && type !== 'anime' && size < floor * MB) out.push({ level: 'warn', text: 'Too small for its stated ' + resolution + ' quality' });
  }
  if (/\.(?:exe|scr|bat|msi|lnk|vbs)\b/i.test(t) && (video || type === 'music')) out.push({ level: 'danger', text: 'Executable named in a media release' });
  if (/\b(?:password(?:ed)?|passwd|pwd)\b/i.test(t)) out.push({ level: 'warn', text: 'Mentions a password' });
  return out;
}
// File-list checks: run when the real file list is known (preview or client).
function fileWarnings(files, type) {
  const out = [], names = (files || []).map(f => String(f.path || f.name || ''));
  if (!names.length) return out;
  const media = names.filter(n => VIDEO_EXT.test(n) || AUDIO_EXT.test(n)).length, execs = names.filter(n => EXEC_EXT.test(n)), archives = names.filter(n => ARCHIVE_EXT.test(n));
  const wantsMedia = ['movies', 'tv', 'anime', 'music'].includes(type);
  if (execs.length && (wantsMedia || media)) out.push({ level: 'danger', text: 'Contains programs or shortcuts (' + execs.slice(0, 3).map(n => n.split('/').pop()).join(', ') + ') alongside media' });
  if (archives.length && wantsMedia && !media) out.push({ level: 'danger', text: 'Media is packed in archives — often passworded' });
  if (/password|pass\.txt|unlock/i.test(names.join('\n')) && (archives.length || execs.length)) out.push({ level: 'warn', text: 'Includes password or unlock instructions' });
  return out;
}
function dateMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value > 1e12 ? value : value > 1e9 ? value * 1000 : null;
  const ms = Date.parse(String(value || '').trim());
  return Number.isFinite(ms) && ms > 946684800000 && ms < Date.now() + 86400000 ? ms : null;
}
function analyze({ title, size, seeds, kind, sourceId }) {
  const q = quality(title), type = contentType(title, kind, sourceId);
  return { resolution: q.resolution, tags: q.tags, type, warnings: warnings({ title, size, seeds, type, resolution: q.resolution }) };
}
module.exports = { analyze, quality, contentType, warnings, fileWarnings, dateMs, TYPES, VIDEO_EXT, AUDIO_EXT };
