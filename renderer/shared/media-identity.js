(function(root){
  'use strict';
  let aliases=new Map();
  const url=file=>{if(/^file:/i.test(file))return new URL(file).href;const normalized=String(file).replace(/\\/g,'/'),href=normalized.startsWith('//')?'file:'+normalized:'file://'+(normalized.startsWith('/')?'':'/')+normalized;return new URL(encodeURI(href).replace(/#/g,'%23').replace(/\?/g,'%3F')).href;};
  const key=value=>/Win/i.test(root.navigator.platform)?value.toLowerCase():value;
  function canonical(value){if(!/^file:/i.test(String(value)))return value;let result=value;const seen=new Set();try{while(aliases.has(key(url(result)))&&!seen.has(key(url(result)))){seen.add(key(url(result)));result=aliases.get(key(url(result)));}}catch(_){}return result;}
  function sameFile(a,b){if(!a||!b)return false;try{return key(url(canonical(url(a))))===key(url(canonical(url(b))));}catch(_){return a===b;}}
  async function refresh(){const response=await root.deck.mediaRelinks({action:'links'});if(!response.ok)throw Error(response.error);const next=new Map();for(const link of response.links)next.set(key(url(link.target)),url(link.file));aliases=next;return response.links;}
  root.DeckMediaIdentity={canonical,sameFile,refresh,ready:refresh().catch(error=>{console.warn('Media relinks could not load:',error.message);})};
})(window);
