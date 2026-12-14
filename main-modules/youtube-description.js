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

module.exports = { fromWatchHtml, parseChapters };
