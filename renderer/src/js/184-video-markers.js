  // Personal video markers are independent of provider / file chapters and
  // recording sidecars. deck_* storage participates in Deck backups on quit.
  const VIDEO_MARKERS_KEY = 'deck_video_markers_v1';
  let videoMarkerPending = false;
  function videoMarkerKey(url, parsed) {
    const original=window.DeckMediaIdentity?.canonical(url);if(original&&original!==url){url=original;parsed=null;}
    const p = parsed || parseUrl(String(url || ''));
    if (!p) return null;
    if (p.kind === 'youtube' || p.kind === 'youtube-channel') return p.id ? 'yt:' + p.id : null;
    if (p.kind === 'twitch-vod') return p.video ? 'twv:' + p.video : null;
    if (p.kind === 'kick-vod') return p.video ? 'kkv:' + String(p.video).toLowerCase() : null;
    if (!/^local/.test(p.kind || '') || (p.blobUrl && !p.file)) return null;
    let file = p.file || (/^file:/i.test(url || '') ? url : null);
    if (file) {
      if (/^file:/i.test(file)) { try { const u = new URL(file); file = (u.hostname ? '//' + u.hostname : '') + decodeURIComponent(u.pathname); } catch (e) { return null; } }
      file = file.replace(/\\/g, '/').replace(/^\/(?=[a-z]:\/)/i, '').toLowerCase();
      return 'file:' + file;
    }
    // Remote direct links can be case sensitive: preserve the full resource.
    const href = p.href || url;
    if (!/^https?:/i.test(href || '')) return null;
    try { const u = new URL(href); u.hash = ''; return 'direct:' + u.href; } catch (e) { return null; }
  }
  function videoMarkerTarget(i) {
    const s = slots[i];
    if (!s || !s.url || pbLive(i)) return null;
    const key = videoMarkerKey(s.url, s.parsed);
    return key ? { key, url:s.url, label:s.label || 'Video', slot:i } : null;
  }
  function videoMarkersRead() {
    const all = JSON.parse(localStorage.getItem(VIDEO_MARKERS_KEY) || '{}');
    if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('Saved marker data is invalid');
    return all;
  }
  function videoMarkersClean(list) {
    return (Array.isArray(list) ? list : []).filter(m => m && typeof m.id === 'string' && Number.isFinite(m.t) && m.t >= 0)
      .map(m => ({ id:m.id, t:Math.round(m.t * 10) / 10, title:String(m.title || 'Marker').slice(0,120) })).sort((a,b) => a.t - b.t);
  }
  function videoMarkersList(key) {
    try { return videoMarkersClean(videoMarkersRead()[key]); } catch (e) { return []; }
  }
  function videoMarkersChange(key, edit) {
    try {
      const all = videoMarkersRead(), list = videoMarkersClean(all[key]);
      edit(list);
      if (list.length > 500) throw new Error('This video already has 500 markers');
      const clean = videoMarkersClean(list);
      if (clean.length) all[key] = clean; else delete all[key];
      localStorage.setItem(VIDEO_MARKERS_KEY, JSON.stringify(all));
      try { videoMarkersSync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-video-markers:49', e); }
      return true;
    } catch (e) { errorLine.textContent = 'Markers could not be saved: ' + String(e.message || e).slice(0,100); return false; }
  }
  function videoMarkerTime(text) {
    const s = String(text).trim();
    if (!/^\d+(?:\.\d+)?$/.test(s) && !/^\d+(?::[0-5]\d){1,2}(?:\.\d+)?$/.test(s)) return null;
    const t = s.split(':').reduce((n,v) => n * 60 + Number(v), 0);
    return Number.isFinite(t) ? Math.round(t * 10) / 10 : null;
  }
  function videoMarkerStamp(t) {
    return fmtTime(Math.floor(t)) + (Math.round(t * 10) % 10 ? '.' + Math.round(t * 10) % 10 : '');
  }
  function videoMarkerSlot(target) {
    if (videoMarkerTarget(target.slot)?.key === target.key) return target.slot;
    for (let i=0; i<MAX_SLOTS; i++) if (videoMarkerTarget(i)?.key === target.key) return i;
    return -1;
  }
  function videoMarkerSeek(target, t) {
    const i = videoMarkerSlot(target);
    if (i < 0) { errorLine.textContent = 'Reopen this video to jump to its markers.'; return false; }
    const ok = deckSeekSlot(i,t);
    if (!ok) errorLine.textContent = 'The video player is not ready to seek yet.';
    return ok;
  }
  async function videoMarkerAdd(i) {
    if (videoMarkerPending) return false;
    if (typeof i !== 'number') i = activeSlot;
    const target = videoMarkerTarget(i), p = target && pbPos(i);
    if (!target) { errorLine.textContent = 'Open a video or VOD to add saved markers. Live channels and temporary files do not have a replayable video timeline.'; return false; }
    if (!p || !Number.isFinite(p.t) || p.t < 0) { errorLine.textContent = 'Wait for the video player to report its time, then add a marker.'; return false; }
    const t = Math.round(p.t * 10) / 10;
    let name;
    videoMarkerPending = true;
    try { name = await askText('Video marker at ' + videoMarkerStamp(t), 'Marker ' + (videoMarkersList(target.key).length + 1)); }
    finally { videoMarkerPending = false; }
    if (name == null) return false;
    const id = crypto.randomUUID();
    const ok = videoMarkersChange(target.key, list => list.push({ id, t, title:String(name).trim().slice(0,120) || 'Marker' }));
    if (ok) errorLine.textContent = 'Video marker saved at ' + videoMarkerStamp(t) + ' — it will return on replay.';
    return ok;
  }
  function videoMarkersOpen(i) {
    if (typeof i !== 'number') i = activeSlot;
    const target = videoMarkerTarget(i);
    if (!target) { errorLine.textContent = 'Open a video or VOD to view its saved markers.'; return false; }
    const bd = msModal('videoMarkersModal', '<h2></h2><p class="hint">Saved automatically for this video, including after restarting Deck. Click Jump to seek. Times accept seconds or h:mm:ss.</p><div class="ev-list vm-list"></div><p class="hint" role="status" aria-live="polite"></p><div class="actions"><button type="button" class="vm-add">+ At current time</button><button type="button" class="vm-export">Export .txt</button><button type="button" class="primary vm-done">Done</button></div>', 'ms-modal');
    const modal = bd.querySelector('.modal'); modal.setAttribute('role','dialog'); modal.setAttribute('aria-modal','true'); modal.setAttribute('aria-labelledby','videoMarkersTitle');
    bd.querySelector('h2').id='videoMarkersTitle';
    bd.querySelector('h2').textContent = 'Video markers — ' + String(target.label).slice(0,70);
    const box = bd.querySelector('.vm-list'), status = bd.querySelector('[role="status"]');
    const save = (id, patch) => {
      const ok = videoMarkersChange(target.key, list => {
        const n = list.findIndex(m => m.id === id);
        if (n < 0) return;
        if (patch) Object.assign(list[n],patch); else list.splice(n,1);
      });
      status.textContent = ok ? 'Saved.' : errorLine.textContent;
      return ok;
    };
    const paint = () => {
      box.replaceChildren();
      const list = videoMarkersList(target.key);
      if (!list.length) { const empty = document.createElement('p'); empty.className='ms-empty'; empty.textContent='No markers yet. Add one at the current video time.'; box.appendChild(empty); }
      list.forEach(m => {
        const row = document.createElement('div'); row.className='vm-row';
        const time = document.createElement('input'); time.type='text'; time.className='vm-time'; time.value=videoMarkerStamp(m.t); time.setAttribute('aria-label','Marker time');
        const title = document.createElement('input'); title.type='text'; title.className='vm-title'; title.maxLength=120; title.value=m.title; title.setAttribute('aria-label','Marker name');
        const jump = document.createElement('button'); jump.type='button'; jump.textContent='Jump'; jump.setAttribute('aria-label','Jump to ' + m.title);
        const del = document.createElement('button'); del.type='button'; del.textContent='×'; del.title='Delete marker'; del.setAttribute('aria-label','Delete ' + m.title);
        time.addEventListener('change', () => {
          const t=videoMarkerTime(time.value);
          if (t == null) { time.setAttribute('aria-invalid','true'); status.textContent='Enter seconds or a time such as 1:23.5.'; return; }
          time.removeAttribute('aria-invalid');
          if (save(m.id,{t})) { m.t=t; time.value=videoMarkerStamp(t); }
        });
        title.addEventListener('change', () => { if (save(m.id,{title:title.value.trim() || 'Marker'})) m.title=title.value.trim() || 'Marker'; });
        jump.addEventListener('click', () => videoMarkerSeek(target,m.t));
        del.addEventListener('click', () => { if (save(m.id,null)) paint(); });
        row.append(time,title,jump,del); box.appendChild(row);
      });
    };
    paint();
    bd.querySelector('.vm-add').addEventListener('click', async () => {
      const slot=videoMarkerSlot(target);
      if (slot<0) { status.textContent='Reopen this video to add a marker at its current time.'; return; }
      await videoMarkerAdd(slot); if (bd.isConnected) paint();
    });
    bd.querySelector('.vm-export').addEventListener('click', () => chEdSaveFile('video-markers','.txt',chEdToText(videoMarkersList(target.key))));
    bd.querySelector('.vm-done').addEventListener('click', () => bd.remove());
    (bd.querySelector('.vm-title') || bd.querySelector('.vm-add')).focus();
    return true;
  }
  let vmHasStrips = false;
  function videoMarkersSync() {
    const anySlot = slots.some(Boolean);
    if (!anySlot && !vmHasStrips) return;
    let all;
    try { all=videoMarkersRead(); } catch (e) { all={}; }
    let mounted = false;
    for (let i=0; i<MAX_SLOTS; i++) {
      const fr=frames[i]; if (!fr) continue;
      const target=videoMarkerTarget(i), list=target ? videoMarkersClean(all[target.key]) : [];
      let strip=fr.querySelector(':scope > .deck-video-markers');
      const sig=JSON.stringify([target?.key,list]);
      if (!list.length) { if (strip) strip.remove(); }
      else if (!strip || strip._vmSig !== sig) {
        if (strip) strip.remove();
        strip=document.createElement('div'); strip.className='deck-video-markers'; strip._vmSig=sig;
        strip.setAttribute('role','group'); strip.setAttribute('aria-label','Saved video markers');
        const tag=document.createElement('span'); tag.textContent='Markers'; strip.appendChild(tag);
        list.forEach(m => {
          const b=document.createElement('button'); b.type='button'; b.dataset.t=String(m.t); b.textContent=videoMarkerStamp(m.t) + ' · ' + m.title;
          b.title=m.title + ' · ' + videoMarkerStamp(m.t) + ' — jump to marker'; b.addEventListener('click',e => { e.stopPropagation(); videoMarkerSeek(target,m.t); }); strip.appendChild(b);
        });
        const edit=document.createElement('button'); edit.type='button'; edit.textContent='Edit…'; edit.addEventListener('click',e => { e.stopPropagation(); videoMarkersOpen(i); }); strip.appendChild(edit);
        fr.appendChild(strip);
      }
      if (strip && list.length) {
        mounted = true;
        const p=pbPos(i); let active=-1;
        if (p && Number.isFinite(p.t)) list.forEach((m,j) => { if (m.t<=p.t) active=j; });
        strip.querySelectorAll('button[data-t]').forEach((b,j) => { b.classList.toggle('on',j===active); if (j===active) b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current'); });
      }
      const v=pbMedia(i), track=v?.closest('.nv-wrap')?.querySelector('.nv-track');
      if (track) {
        const ticksSig=JSON.stringify([sig,v.duration]);
        if (track._vmSig !== ticksSig) {
          track._vmSig=ticksSig; track.querySelectorAll('.vm-tick').forEach(x => x.remove());
          if (Number.isFinite(v.duration) && v.duration>0) list.filter(m => m.t>0 && m.t<v.duration).forEach(m => {
            const tick=document.createElement('button'); tick.type='button'; tick.className='vm-tick'; tick.style.left=(m.t/v.duration*100)+'%'; tick.title=m.title+' · '+videoMarkerStamp(m.t); tick.setAttribute('aria-label','Jump to marker '+m.title);
            tick.addEventListener('pointerdown',e => e.stopPropagation()); tick.addEventListener('click',e => { e.stopPropagation(); videoMarkerSeek(target,m.t); }); track.appendChild(tick);
          });
        }
      }
    }
    vmHasStrips = mounted;
  }
  document.getElementById('videoMarkerAddBtn')?.addEventListener('click',() => videoMarkerAdd(activeSlot));
  document.getElementById('videoMarkersBtn')?.addEventListener('click',() => videoMarkersOpen(activeSlot));
  deckPaletteExtra.push(
    {label:'Add a saved video marker at current time…', run:() => videoMarkerAdd(activeSlot), hay:'bookmark marker timestamp video chapter'},
    {label:'Video markers: jump, rename, change time, delete…', run:() => videoMarkersOpen(activeSlot), hay:'bookmarks saved markers chapters'}
  );
  deckEvery(500, videoMarkersSync);
  Object.assign(window.__deck25, {videoMarkerKey, videoMarkerTime, videoMarkersList, videoMarkersChange, videoMarkerAdd, videoMarkersOpen, videoMarkersSync});
