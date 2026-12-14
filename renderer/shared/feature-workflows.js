(function(root) {
  'use strict';
  const num = v => typeof v === 'number' && Number.isFinite(v);
  function queueEstimate(items) {
    let seconds = 0, unknown = 0, live = 0;
    for (const item of items) {
      if (item.live) { live++; continue; }
      if (!num(item.duration) || item.duration <= 0) { unknown++; continue; }
      seconds += Math.max(0, item.duration - (num(item.position) ? Math.max(0,item.position) : 0)) / (num(item.speed) && item.speed > 0 ? item.speed : 1);
    }
    return { seconds, unknown, live, complete: !unknown && !live };
  }
  function fairOrder(items, maxRun = 2, keyOf = x => x.channel, prefix = []) {
    const out = prefix.slice(), rest = items.slice(); let constrained = 0;
    maxRun = Math.max(1, Math.floor(+maxRun || 1));
    const allowed = (item, past=out) => { const key = keyOf(item); return !key || !past.slice(-maxRun).every(x => keyOf(x) === key) || past.length < maxRun; };
    for (let i = 0; i < items.length; i++) {
      const pinned = items[i]?.pinned || items[i]?.pin;
      const fits = item => {if(!allowed(item))return false;const past=[...out,item];for(let n=i+1;n<items.length&&(items[n]?.pinned||items[n]?.pin);n++){if(!allowed(items[n],past))return false;past.push(items[n]);}return true;};
      let k = pinned ? rest.indexOf(items[i]) : rest.findIndex(x => !(x.pinned || x.pin) && fits(x));
      if(pinned&&!allowed(items[i]))constrained++;
      if (k < 0) { k = rest.findIndex(x => !(x.pinned || x.pin)); if (k < 0) k = 0; constrained++; }
      out.push(rest.splice(k, 1)[0]);
    }
    return { items: out.slice(prefix.length), constrained };
  }
  function anchors(raw) {
    const seen = new Map();
    for (const a of raw || []) if (num(+a.media) && +a.media >= 0 && num(+a.source) && +a.source >= 0) seen.set(+a.media, { media: +a.media, source: +a.source });
    return Array.from(seen.values()).sort((a,b) => a.media - b.media);
  }
  function replayClock(media, list, offset = 0) {
    let chosen = null; for (const a of anchors(list)) { if (a.media > media) break; chosen = a; }
    return Math.max(0, media + (chosen ? chosen.source - chosen.media : +offset || 0));
  }
  function clockSeconds(text) {
    const parts = String(text).trim().split(':'); if (!parts.length || parts.length > 3 || parts.some(x => !/^\d+(?:\.\d+)?$/.test(x))) return null;
    if (parts.slice(1).some(x => +x >= 60)) return null;
    return parts.reduce((a,x) => a * 60 + +x, 0);
  }
  function jump(text, context = {}) {
    text = String(text || '').trim(); let value, label;
    let m = /^end\s*([+-])?\s*([\d:.]+)?$/i.exec(text);
    if (m) { if (!(Number.isFinite(context.duration) && context.duration > 0)) return { error: 'Duration is unavailable.' }; const delta = m[2] ? clockSeconds(m[2]) : 0; if (delta == null || !!m[2] !== !!m[1]) return { error: 'Use end-1:30 or end.' }; value = context.duration + (m[1] === '-' ? -delta : delta); label = 'End relative'; }
    else if ((m = /^chapter\s+(.+?)(?:\s*([+-])\s*([\d:.]+))?$/i.exec(text))) {
      const chapters = context.chapters || [], q = m[1].trim().toLowerCase();
      const matches = /^\d+$/.test(q) ? [chapters[+q - 1]].filter(Boolean) : chapters.filter(c => String(c.title).toLowerCase().includes(q));
      if (matches.length !== 1) return { error: matches.length ? 'Several chapters match. Use its number or full name.' : 'No chapter matches.' };
      const delta = m[3] ? clockSeconds(m[3]) : 0; if (delta == null) return { error: 'Invalid chapter offset.' };
      value = Number(matches[0].t) + (m[2] === '-' ? -delta : delta); label = matches[0].title;
    } else if ((m = /^event\s+([\d:.]+)$/i.exec(text))) {
      const t = clockSeconds(m[1]); if (t == null || !num(context.eventOffset)) return { error: 'Set an event-clock anchor first.' }; value = t - context.eventOffset; label = 'Event clock';
    } else { const relative = /^[+-]/.test(text); const t = clockSeconds(text.replace(/^[+-]/,'')); if (t == null) return { error: 'Use 1:23, +10, end-1:30, chapter 2+5 or event 12:34.' }; value = relative ? (+context.position || 0) + (text[0] === '-' ? -t : t) : t; label = relative ? 'Relative jump' : 'Media time'; }
    if (!Number.isFinite(value) || value < 0 || context.duration > 0 && value > context.duration) return { error: 'The target is outside this recording.' };
    return { target: context.duration > 0 ? Math.min(value, Math.max(0, context.duration - .001)) : value, label };
  }
  function runway({ buffered = 0, downloadRate, bitrate, peers, samples = 0 }) {
    if (!(num(bitrate) && bitrate > 0) || !num(downloadRate)) return { available: false, reason: 'Throughput or consumption rate is unavailable.' };
    const consumption = bitrate / 8, ratio = downloadRate / consumption;
    return { available: true, buffered, ratio, seconds: ratio >= 1 ? null : Math.max(0, buffered / Math.max(.001,1-ratio)), confidence: samples >= 3 && peers > 0 ? 'medium' : 'low', low: Math.max(0,buffered/(Math.max(.05,1-ratio*.7))), high: ratio*1.3 >= 1 ? null : buffered/(1-ratio*1.3) };
  }
  function queueFinish(items,{index=0,running=false,automatic=false,boundary=false,parallel=false,now=Date.now()}={}){
    const remaining=queueEstimate(items.slice(Math.max(0,index))),paused=items.slice(Math.max(0,index)).some(item=>item.paused);
    const reason=!remaining.complete?'Live or unknown-length items':boundary?'Queue repeat or segment boundary':parallel?'Multiple queued players':paused?'Paused':!running?'Not currently playing':!automatic&&items.length-index>1?'Autoplay is off':null;
    return {...remaining,reason,finish:reason?null:now+remaining.seconds*1000};
  }
  const api = { queueEstimate, queueFinish, fairOrder, anchors, replayClock, clockSeconds, jump, runway };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.DeckFeatureWorkflows = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
