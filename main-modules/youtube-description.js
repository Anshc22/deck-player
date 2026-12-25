'use strict';

function decodeHTML(text) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, value) => {
    if (value[0] !== '#') return entities[value.toLowerCase()] || whole;
    const code = value[1].toLowerCase() === 'x' ? parseInt(value.slice(2), 16) : parseInt(value.slice(1), 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// Read the full JSON string before considering the truncated page preview.
// JSON.parse preserves paragraphs, quotes, Unicode and escaped URL characters.
function fromWatchHtml(html) {
  html = String(html || '');
  const match = html.match(/"shortDescription"\s*:\s*("(?:[^"\\]|\\[\s\S])*")/);
  if (match) {
    try { return { desc: JSON.parse(match[1]).slice(0, 12000), descriptionLimited: false }; } catch (_) {}
  }
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = {};
    for (const m of tag.matchAll(/\b(property|name|content)\s*=\s*(["'])(.*?)\2/gi)) attrs[m[1].toLowerCase()] = m[3];
    if (/^(og:description|description)$/i.test(attrs.property || attrs.name || '') && attrs.content != null) {
      return { desc: decodeHTML(attrs.content).slice(0, 12000), descriptionLimited: true };
    }
  }
  return { desc: null, descriptionLimited: true };
}

function parseClockSeconds(text) {
  const m = String(text || '').trim().match(/^((?:\d{1,3}:)?\d{1,2}:[0-5]\d)$/);
  if (!m) return null;
  const parts = m[1].split(':').map(Number);
  if (parts.length === 3 && parts[1] > 59) return null;
  return parts.reduce((seconds, value) => seconds * 60 + value, 0);
}

function ytRunText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  if (typeof node.simpleText === 'string') return node.simpleText.trim();
  if (Array.isArray(node.runs)) return node.runs.map(r => (r && typeof r.text === 'string' ? r.text : '')).join('').trim();
  return '';
}

function normalizeStructuredChapters(list) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    if (!item || !Number.isFinite(item.t) || item.t < 0) continue;
    const title = String(item.title || '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const t = Math.floor(item.t);
    if (seen.has(t)) continue;
    seen.add(t);
    out.push({ t, title });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

// Extract structured YouTube chapters (DESCRIPTION_CHAPTERS or AUTO_CHAPTERS)
// from ytInitialData or InnerTube /youtubei/v1/next JSON payloads.
function parseStructuredChapters(data) {
  if (!data || typeof data !== 'object') return [];
  const overlay = data.playerOverlays && data.playerOverlays.playerOverlayRenderer;
  const decOuter = overlay && overlay.decoratedPlayerBarRenderer;
  const decBar = (decOuter && decOuter.decoratedPlayerBarRenderer) || decOuter;
  const multi = decBar && decBar.playerBar && decBar.playerBar.multiMarkersPlayerBarRenderer;
  const markersMap = multi && Array.isArray(multi.markersMap) ? multi.markersMap : [];

  // Prefer creator DESCRIPTION_CHAPTERS over YouTube AUTO_CHAPTERS when both exist.
  const ordered = [];
  for (const preferred of ['DESCRIPTION_CHAPTERS', 'AUTO_CHAPTERS']) {
    for (const entry of markersMap) {
      if (entry && entry.key === preferred && entry.value && Array.isArray(entry.value.chapters) && entry.value.chapters.length) {
        ordered.push(entry.value.chapters);
      }
    }
  }
  for (const entry of markersMap) {
    if (!entry || entry.key === 'DESCRIPTION_CHAPTERS' || entry.key === 'AUTO_CHAPTERS') continue;
    if (entry.value && Array.isArray(entry.value.chapters) && entry.value.chapters.length) {
      ordered.push(entry.value.chapters);
    }
  }
  for (const rawList of ordered) {
    const parsed = [];
    for (const row of rawList) {
      const cr = row && row.chapterRenderer;
      if (!cr) continue;
      const ms = Number(cr.timeRangeStartMillis);
      const title = ytRunText(cr.title);
      if (!Number.isFinite(ms) || ms < 0 || !title) continue;
      parsed.push({ t: Math.floor(ms / 1000), title });
    }
    const clean = normalizeStructuredChapters(parsed);
    if (clean.length) return clean;
  }

  // Fallback: engagementPanels / structuredDescriptionContentRenderer macroMarkersListItemRenderer cards.
  const macroItems = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 22) return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walk(node[i], depth + 1);
      return;
    }
    const mm = node.macroMarkersListItemRenderer;
    if (mm && typeof mm === 'object') {
      const t = parseClockSeconds(ytRunText(mm.timeDescription));
      const title = ytRunText(mm.title);
      if (t != null && title) macroItems.push({ t, title });
      return;
    }
    if (node.engagementPanels) walk(node.engagementPanels, depth + 1);
    else {
      for (const k of Object.keys(node)) {
        if (k === 'thumbnail' || k === 'trackingParams' || k === 'loggingDirectives') continue;
        walk(node[k], depth + 1);
      }
    }
  };
  if (Array.isArray(data.engagementPanels)) walk(data.engagementPanels, 0);
  return normalizeStructuredChapters(macroItems);
}

function extractBalancedJson(text, startIdx) {
  let depth = 0, quoted = false, escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(startIdx, i + 1);
  }
  return null;
}

function chaptersFromWatchHtml(html) {
  html = String(html || '');
  if (!html.includes('chapterRenderer') && !html.includes('macroMarkersListItemRenderer')) return [];
  const marker = /(?:var\s+ytInitialData|window\[["']ytInitialData["']\])\s*=\s*\{/.exec(html);
  if (!marker) return [];
  const jsonStr = extractBalancedJson(html, marker.index + marker[0].length - 1);
  if (!jsonStr) return [];
  try {
    return parseStructuredChapters(JSON.parse(jsonStr));
  } catch (_) {
    return [];
  }
}

function parseChapters(description) {
  const chapters=[];
  for(const line of String(description||'').slice(0,12000).split(/\r?\n/)){
    const match=line.match(/(?:^|[\s[(])((?:\d{1,3}:)?\d{1,2}:[0-5]\d)[)\]]?(?:\s*[-–—|]\s*|\s+)(\S.*)$/u);
    if(!match)continue;
    const parts=match[1].split(':').map(Number);
    if(parts.length===3&&parts[1]>59)continue;
    chapters.push({t:parts.reduce((seconds,value)=>seconds*60+value,0),title:match[2].trim()});
  }
  return chapters;
}

module.exports = { fromWatchHtml, parseChapters, parseStructuredChapters, chaptersFromWatchHtml };
