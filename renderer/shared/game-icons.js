/* Local publisher artwork. See assets/games/sources.json for original URLs. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckGameIcons=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const games={cs2:{name:'Counter-Strike 2',file:'cs2.ico'},lol:{name:'League of Legends',file:'lol.svg'},dota2:{name:'Dota 2',file:'dota2.ico'},valorant:{name:'Valorant',file:'valorant.png'},rocketleague:{name:'Rocket League',file:'rocketleague.jpg'},overwatch:{name:'Overwatch',file:'overwatch.ico'}};
  const aliases=[['valorant',/\bvalorant\b/i],['cs2',/^(?:cs|cs2|csgo)$|\bcounter[ -]?strike(?:\s*2|\s*:\s*global offensive)?\b|\bcs:\s*go\b/i],['lol',/^lol$|\bleague of legends\b/i],['dota2',/^dota2$|\bdota\s*2?\b/i],['rocketleague',/^rl$|\brocket\s*league\b/i],['overwatch',/^ow$|\boverwatch\s*2?\b/i]];
  function find(value){for(const text of (Array.isArray(value)?value.slice().reverse():[value])){const name=String(text||'').trim();if(Object.hasOwn(games,name))return name;const match=aliases.find(([,re])=>re.test(name));if(match)return match[0];}return '';}
  function get(value){const id=find(value);return id?{id,...games[id],src:'assets/games/'+games[id].file,symbolSrc:'assets/games/mono/'+id+'.svg'}:null;}
  function html(value){const g=get(value);return g?'<span class="game-icon" data-game-icon="'+g.id+'" aria-hidden="true"><img src="'+g.src+'" alt="" onerror="this.hidden=true"></span>':'';}
  return {games,find,get,html};
});
