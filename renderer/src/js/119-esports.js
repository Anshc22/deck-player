  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("event-browser",run);else run();})(function(){
  // ═══ Esports results with spoiler / score-hiding mode ═══
  // Key-free results via the main process (Liquipedia). Scores stay hidden
  // while spoiler mode is on (default): each finished match shows "? – ?"
  // until revealed, so browsing upcoming games never spoils a VOD.
  const ES = { game: 'cs2', revealed: new Set(), busy: false, items: [], err: null, all: {} };
  const ES_GAMES = [['all','All games'],['cs2', 'CS2'], ['lol', 'LoL'], ['dota2', 'Dota 2'], ['valorant', 'Valorant'], ['rocketleague', 'Rocket League'], ['overwatch', 'Overwatch']];
  function esGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function esPut(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:8', e); } }
  function esSpoiler() { return esGet('deck_esport_spoiler', '1') === '1'; }
  function esGame() { const g = esGet('deck_esport_game', 'cs2'); return ES_GAMES.some(x => x[0] === g) ? g : 'cs2'; }
  function esWhen(ts) {
    try {
      if (!ts) return '';
      const d = new Date(ts), now = Date.now();
      if (ts > now) {
        const mins = Math.round((ts - now) / 60000);
        if (mins < 60) return 'in ' + mins + 'm';
        if (mins < 60 * 48) return 'in ' + Math.round(mins / 60) + 'h';
        return deckDateTime(d);
      }
      return deckDateTime(d);
    } catch (e) { return ''; }
  }
  async function esFetch(game, mock) {
    if (!window.deck || !window.deck.esportsResults) return { ok: false, error: 'Restart Deck for esports results.' };
    return window.deck.esportsResults({ game: game || esGame(), limit: 200, mock });
  }
  async function esLoad(mock) {
    const game=ES.game,request=ES.request=(ES.request||0)+1;
    ES.busy=true;ES.err=null;ES.stale=false;esPaint();
    try{
      const r=await esFetch(game,mock);if(request!==ES.request||ES.game!==game)return;
      if(r?.ok){ES.items=r.matches||[];ES.via=r.via||'';ES.stale=!!r.stale;ES.partial=r.partial||[];ES.all[game]=ES.items;if(game==='all')ES_GAMES.filter(g=>g[0]!=='all').forEach(([g])=>ES.all[g]=ES.items.filter(m=>m.game===g));}
      else{ES.items=[];ES.err=r?.error||'Results unavailable';}
    }catch(e){if(request!==ES.request||ES.game!==game)return;ES.items=[];ES.err=String(e?.message||e).slice(0,120);}
    ES.busy=false;esPaint();
  }
  // Team form: last-5 W/L in this title (winner flags come from the page).
  function esTeamKey(n) { try { return String(n || '').toLowerCase(); } catch (e) { return ''; } }
  function esForm(team, game=ES.game) {
    try {
      const items = ((ES.all && ES.all[game]) || (game===ES.game?ES.items:[]) || []);
      const k = esTeamKey(team);
      const mine = items
        .filter(m => m && m.over && m.winnerA != null && (esTeamKey(m.teamA) === k || esTeamKey(m.teamB) === k))
        .sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 5);
      const res = mine.map(m => ((esTeamKey(m.teamA) === k) ? !!m.winnerA : !!m.winnerB) ? 'W' : 'L');
      let streak = 0;
      if (res[0]) { for (const r of res) { if (r === res[0]) streak++; else break; } }
      return { res, streak, dir: res[0] || null };
    } catch (e) { return { res: [], streak: 0, dir: null }; }
  }
  function esFormHtml(team, mid) {
    try {
      const f = esForm(team,ES.items.find(m=>m.id===mid)?.game||ES.game);
      if (!f.res.length) return '';
      const hidden = esSpoiler() && !ES.revealed.has(mid);
      const txt = (f.dir || '') + (f.streak || '');
      const tip = 'Last ' + f.res.length + ': ' + f.res.join('');
      if (hidden) return '<button type="button" data-no-action-icon class="es-form es-hidden" data-reveal="' + escHtml(mid) + '" title="Reveal form" aria-label="Reveal recent form">?</button>';
      return '<em class="es-form es-' + (f.dir === 'W' ? 'w' : 'l') + '" title="' + escHtml(tip) + '">' + escHtml(txt) + '</em>';
    } catch (e) { return ''; }
  }
  // Head-to-head: prior meetings between the same pair (any order, this title
  // first, then the rest of the session). Explicit action: scores always shown.
  function esH2HMeetings(a, b, beforeTs) {
    const out = [];
    try {
      const ka = esTeamKey(a), kb = esTeamKey(b);
      const games = [ES.game].concat(Object.keys(ES.all || {}).filter(g => g !== ES.game)).filter(g=>g!=='all');
      games.forEach(g => {
        ((ES.all && ES.all[g]) || []).forEach(m => {
          if (!m || m.teamA === 'TBD' || m.teamB === 'TBD') return;
          const ma = esTeamKey(m.teamA), mb = esTeamKey(m.teamB);
          if (!((ma === ka && mb === kb) || (ma === kb && mb === ka))) return;
          if (beforeTs && m.ts >= beforeTs) return;
          out.push(Object.assign({ _g: g }, m));
        });
      });
      const seen = new Set();
      const uniq = out.filter(m => { const key=(m.game||m._g)+':'+m.id;if (seen.has(key)) return false; seen.add(key); return true; });
      uniq.sort((x, y) => (y.ts || 0) - (x.ts || 0));
      return uniq.slice(0, 12);
    } catch (e) { return out; }
  }
  function esH2HOpen(mid) {
    const m=ES.items.find(x=>x.id===mid);if(!m)return;
    const meets=esH2HMeetings(m.teamA,m.teamB,m.ts);document.getElementById('esH2H')?.remove();
    const form=f=>f.res.length?f.dir+f.streak+' ('+f.res.join('')+')':'No recent form',caption=m.teamA+' '+form(esForm(m.teamA,m.game||ES.game))+' vs '+m.teamB+' '+form(esForm(m.teamB,m.game||ES.game))+(m.event?' · '+m.event:'');
    const bd=msModal('esH2H','<h2>Head-to-head</h2><p class="hint es-h2h-caption" title="'+escHtml(caption)+'">'+escHtml(caption)+'</p><div id="esMeetings"></div><div class="actions"><button type="button" id="esH2HClose" class="primary">Close</button></div>','ms-modal esports-modal');
    DeckTables.mount(bd.querySelector('#esMeetings'),{id:'esports-meetings',label:'Previous meetings',rows:meets,defaultSort:'date',defaultDir:-1,rowKey:m=>m.id,empty:'No prior meetings found in the loaded results.',columns:[
      {id:'date',label:'Date & time',value:m=>m.ts||null,text:m=>m.ts?deckDateTime(new Date(m.ts)):'TBA'},
      {id:'teams',label:'Teams & score',value:m=>m.teamA+' '+m.teamB,render:m=>esMatchCells(m,true)[2],exportText:m=>m.teamA+' '+String(m.scoreA??'–')+' – '+String(m.scoreB??'–')+' '+m.teamB},
      {id:'event',label:'Event',value:m=>m.event||'',render:m=>esMatchCells(m,true)[3]}
    ]});bd.querySelector('#esH2HClose').onclick=()=>bd.remove();
  }
  function esScrollKeys(list){list?.addEventListener('keydown',event=>{if(!event.altKey&&!event.metaKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))event.stopPropagation();});}
  function esScore(m) {
    const hidden = esSpoiler() && m.over && !ES.revealed.has(m.id);
    if (m.scoreA == null && m.scoreB == null) return '<span class="es-vs">vs</span>';
    if (hidden) return '<button type="button" data-no-action-icon class="es-score es-hidden" data-reveal="' + escHtml(m.id) + '" title="Reveal the score" aria-label="Reveal score for '+escHtml(m.teamA)+' versus '+escHtml(m.teamB)+'">? – ?</button>';
    return '<span class="es-score">' + escHtml(String(m.scoreA ?? '–')) + ' – ' + escHtml(String(m.scoreB ?? '–')) + '</span>';
  }
  function esLogo(url,team='') {
    const initials=team==='TBD'?'?':String(team).split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();
    const image=/^https?:\/\//i.test(String(url||''))?'<img class="es-logo" loading="lazy" alt="" src="'+escHtml(url)+'">':'';
    return '<span class="es-team-badge" aria-hidden="true"><span>'+escHtml(initials||'?')+'</span>'+image+'</span>';
  }
  function esMatchCells(m,meeting=false){
    const game=m._g||m.game||ES.game,name=DeckGameIcons.get(game)?.name||game;
    const form=team=>meeting?'':esFormHtml(team,m.id);
    const team=(side)=>{const value=m['team'+side]||'TBD';return '<span class="es-team">'+esLogo(m['logo'+side],value)+(meeting?'<b class="es-team-name" title="'+escHtml(value)+'">'+escHtml(value)+'</b>':'<button type="button" class="es-team-name" data-h2h="'+escHtml(m.id)+'" title="'+escHtml(value)+' \u00b7 Head-to-head (shows previous scores)">'+escHtml(value)+'</button>')+form(value)+'</span>';};
    const score=meeting?'<span class="es-score">'+escHtml(String(m.scoreA??'\u2013')+' \u2013 '+String(m.scoreB??'\u2013'))+'</span>':esScore(m);
    const event=[m.event,m.format?'('+m.format+')':''].filter(Boolean).join(' ');
    return ['<span class="es-game-cell" title="'+escHtml(name)+'">'+DeckGameIcons.html(game)+'</span>','<span class="es-when">'+(m.live?'<span class="es-live">LIVE</span>':'<time class="es-time" title="'+escHtml(m.ts?deckDateTime(new Date(m.ts)):'Time not announced')+'">'+escHtml(esWhen(m.ts)||'TBA')+'</time>')+'</span>','<span class="es-matchup">'+team('A')+score+team('B')+'</span>','<span class="es-event" title="'+escHtml(event)+'">'+escHtml(event)+'</span>','<button type="button" class="es-event-action" data-a="event" title="Open the event page"'+(!m.url?' disabled':'')+'>Event</button>'];
  }
  function esMatchRow(m,meeting=false){return '<div class="es-row'+(meeting?' es-meeting':'')+'" data-id="'+escHtml(m.id)+'">'+esMatchCells(m,meeting).slice(0,meeting?4:5).join('')+'</div>';}
  function esPaint(){
    const list=document.getElementById('esList');if(!list)return;
    const game=DeckGameIcons.get(ES.game),crumb=document.getElementById('esCrumb');
    if(crumb)crumb.textContent=ES.busy?'Loading matches\u2026':ES.err||ES.items.length+' matches \u00b7 '+(ES.game==='all'?'All games':game?.name||ES.game)+(ES.stale?' \u00b7 cached':'')+(ES.partial?.length?' \u00b7 unavailable: '+ES.partial.join(', '):'');
    const icon=document.getElementById('esGameIcon');if(icon&&icon.dataset.game!==ES.game){icon.innerHTML=ES.game==='all'?deckIcon('grid'):DeckGameIcons.html(ES.game);icon.dataset.game=ES.game;}
    const sp=document.getElementById('esSpoiler');if(sp)sp.checked=esSpoiler();const gs=document.getElementById('esGame');if(gs)gs.value=ES.game;
    const refresh=document.getElementById('esRefresh');if(refresh)refresh.disabled=ES.busy;
    list.setAttribute('aria-busy',String(ES.busy));
    const status=m=>m.live?'Live':m.over?'Finished':'Upcoming';
    const cells=new Map(),cell=(m,i)=>{if(!cells.has(m))cells.set(m,esMatchCells(m));return cells.get(m)[i];};
    DeckTables.mount(list,{id:'esports',label:'Esports matches',rows:ES.items,busy:ES.busy,error:ES.err,defaultSort:'date',defaultDir:-1,rowKey:m=>m.id,rowAttributes:m=>'data-id="'+escHtml(m.id)+'"',empty:'No matches available. Try another game or Refresh.',columns:[
      {id:'game',label:'Game',value:m=>m._g||m.game||ES.game,render:m=>cell(m,0)},
      {id:'date',label:'Date & time',value:m=>m.ts||null,text:m=>m.ts?deckDateTime(new Date(m.ts)):'TBA',render:m=>cell(m,1)},
      {id:'teams',label:'Teams',value:m=>m.teamA+' '+m.teamB,render:m=>cell(m,2),exportText:m=>m.teamA+' '+(esSpoiler()&&m.over&&!ES.revealed.has(m.id)?'? – ?':String(m.scoreA??'vs')+' – '+String(m.scoreB??''))+' '+m.teamB},
      {id:'event',label:'Event',value:m=>m.event||'',render:m=>cell(m,3)},
      {id:'status',label:'Status',value:status},
      {id:'actions',label:'Actions',sort:false,search:false,hideable:false,export:false,render:m=>cell(m,4)}
    ],filters:[{id:'status',label:'Match status',allLabel:'Any status',options:['Live','Upcoming','Finished'],test:(m,v)=>status(m)===v},{id:'event',label:'Event',allLabel:'Any event',options:rows=>[...new Set(rows.map(m=>m.event).filter(Boolean))].sort(),test:(m,v)=>m.event===v}]});
  }
  function esOpen(mock) {
    ES.game = esGame();
    let bd = document.getElementById('esModal');
    if (bd) { esLoad(mock); return bd; }
    bd = msModal('esModal', '<h2>Esports results</h2>' +
      '<div class="cat-top"><label class="es-game-picker"><span id="esGameIcon"></span><select id="esGame" aria-label="Game" title="Game">' + ES_GAMES.map(g => '<option value="' + g[0] + '">' + g[1] + '</option>').join('') + '</select></label>' +
      '<label class="mp-t" title="Hide finished scores until you reveal them"><input type="checkbox" id="esSpoiler"> Spoiler mode</label>' +
      '<button type="button" id="esRefresh">Refresh</button></div>' +
      '<div class="cat-crumb" id="esCrumb" role="status" aria-live="polite"></div><div id="esList"></div>' +
      '<div class="actions"><span class="hint" style="margin:0;flex:1">Spoiler mode hides finished scores (? – ?). Click one to reveal it.</span><button type="button" id="esClose" class="primary">Close</button></div>', 'ms-modal esports-modal');
    bd.querySelector('#esGame').value = ES.game;
    esScrollKeys(bd.querySelector('#esList'));
    bd.querySelector('#esSpoiler').checked = esSpoiler();
    bd.querySelector('#esGame').addEventListener('change', (e) => { ES.game = e.target.value; ES.items=ES.all[ES.game]||[]; esPut('deck_esport_game', ES.game); ES.revealed.clear(); esLoad(); });
    bd.querySelector('#esSpoiler').addEventListener('change', (e) => { esPut('deck_esport_spoiler', e.target.checked ? '1' : '0'); esPaint(); });
    bd.querySelector('#esRefresh').addEventListener('click', () => esLoad());
    bd.querySelector('#esClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#esList').addEventListener('click', (e) => {
      const rv = e.target.closest('[data-reveal]');
      if (rv) { ES.revealed.add(rv.dataset.reveal); esPaint(); return; }
      const hz = e.target.closest('[data-h2h]');
      if (hz) { esH2HOpen(hz.dataset.h2h); return; }
      const b = e.target.closest('[data-a="event"]');
      if (b) {
        const m = ES.items.find(x => x.id === b.closest('[data-id]').dataset.id);
        if (m && m.url && window.deck && window.deck.openExternal) window.deck.openExternal(m.url).catch(() => {});
        else if (m && m.url) { try { window.open(m.url, '_blank'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('119-esports:169', err); } }
      }
    });
    esLoad(mock);
    return bd;
  }
  function esSpoilerSet(v) {
    const on = v === undefined ? !esSpoiler() : !!v;
    esPut('deck_esport_spoiler', on ? '1' : '0');
    try { esPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:178', e); }
    errorLine.textContent = 'Esports spoiler mode ' + (on ? 'on — finished scores stay hidden.' : 'off — scores shown.');
    return on;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#esBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'esBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Esports results…'; b.addEventListener('click', () => esOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push(
        { label: 'Esports results (spoiler-safe)…', run: () => esOpen(), hay: 'esport cs2 lol dota valorant score match result' },
        { label: 'Esports spoiler mode: on / off', run: () => esSpoilerSet(), hay: 'esport spoiler hide score reveal' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:193', e); }
  })();
  (function() {
    try {
      const syncEs = () => { try { const el = document.getElementById('setEsportSpoiler'); if (el) el.checked = esSpoiler(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:197', e); } };
      const saveEs = () => { try { const el = document.getElementById('setEsportSpoiler'); if (el) esPut('deck_esport_spoiler', el.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:198', e); } };
      const b = document.getElementById('settingsBtn'); if (b) b.addEventListener('click', () => setTimeout(syncEs, 80));
      const s = document.getElementById('settingsSave'); if (s) deckSettingsOnCommit(s, saveEs);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:201', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      esportOpen: (mock) => { esOpen(mock); return true; },
      esportSpoiler: (v) => (v === undefined ? esSpoiler() : esSpoilerSet(v)),
      esportGame: (v) => { if (v !== undefined) { ES.game = v; esPut('deck_esport_game', v); } return ES.game; },
      esportFetch: (g, mock) => esFetch(g, mock),
      esportForm: (team, game) => esForm(team,game),
      esportH2H: (mid) => { esH2HOpen(mid); return true; },
      esportState: () => ({ game: ES.game, spoiler: esSpoiler(), n: ES.items.length, revealed: ES.revealed.size })
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('119-esports:213', e); }

  });
