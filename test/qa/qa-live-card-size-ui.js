'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/live-card-size');
const live=require('../fixtures/live-preview/channels.json').twitch.live;
const items=[
  {url:'https://www.twitch.tv/ravshann',title:live.title,viewers:live.viewers,game:live.game,since:Date.now()-3600e3,thumb:live.thumb},
  {url:'https://www.youtube.com/watch?v=jfKfPfyJRdk',title:'Necros — Deadlock is live',viewers:1100,game:'Deadlock',since:Date.now()-7200e3,thumb:'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg'},
  {url:'https://www.youtube.com/watch?v=21X5lGlDOfg',title:'A much longer live stream title used to check wrapping inside the compact card',viewers:54321,game:'Just Chatting',since:Date.now()-1800e3,thumb:'https://i.ytimg.com/vi/21X5lGlDOfg/hqdefault.jpg'}
];
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const {app,page,errors}=await launch({profile:path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile')}),checks=[];
  const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
  const shot=async name=>{await page.mouse.move(1,1);await page.evaluate(()=>{document.dispatchEvent(new Event('deck-hide-tooltip'));for(const toast of document.querySelectorAll('.deck-toast,.toast,.deck-toasts > *'))toast.remove();});await page.locator('.vb-live').screenshot({path:path.join(OUT,name+'.png'),animations:'disabled'});};
  try{
    await page.setViewportSize({width:1400,height:950});
    await page.evaluate(()=>{window.DeckStartup.all();window.deck.twitchPublic=()=>new Promise(()=>{});window.deck.fetchJson=()=>new Promise(()=>{});document.getElementById('vodBrowserBtn').click();});
    await page.waitForSelector('#vodBrowser.open');
    await page.evaluate(()=>window.__deck25.vodOpen({platform:'twitch',channel:'ravshann'}));
    await page.waitForTimeout(1200);
    const render=async list=>{await page.evaluate(list=>window.__deck25.vbLiveSet(list),list);await page.waitForFunction(count=>document.querySelectorAll('.vb-live-card').length===count,list.length);};
    const measure=()=>page.evaluate(()=>{
      const box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
      const contains=(outer,inner)=>inner.x>=outer.x-1&&inner.y>=outer.y-1&&inner.x+inner.w<=outer.x+outer.w+1&&inner.y+inner.h<=outer.y+outer.h+1;
      return [...document.querySelectorAll('.vb-live-card')].map(card=>{const rect=box(card),thumb=box(card.querySelector('.vb-live-thumb')),add=box(card.querySelector('.vb-add')),title=box(card.querySelector('.vb-live-meta b')),game=box(card.querySelector('.vb-live-meta em')),tag=box(card.querySelector('.vb-live-tag')),watching=card.querySelector('.vb-live-watching');
        return {rect,thumb,add,title,game,tag,inside:[contains(rect,thumb),contains(rect,add),contains(rect,title),contains(rect,tag)],addInThumb:contains(thumb,add),addVisible:getComputedStyle(card.querySelector('.vb-add')).position==='absolute',tagOverflow:card.querySelector('.vb-live-tag').scrollWidth>card.querySelector('.vb-live-tag').clientWidth+1,watchingShown:watching?getComputedStyle(watching).display!=='none':null,titleLines:Math.round(title.h/parseFloat(getComputedStyle(card.querySelector('.vb-live-meta b')).lineHeight))};
      });
    });
    await render(items);
    await check('live cards are half the previous 360px width',async()=>{const cards=await measure();assert.equal(cards.length,3);for(const card of cards){assert.ok(card.rect.w<=190,'card width '+card.rect.w);assert.ok(card.rect.w>=170,'card width '+card.rect.w);assert.ok(card.rect.h<=100,'card height '+card.rect.h);}});
    await check('thumbnail, title, game and viewer pill stay inside every card',async()=>{const cards=await measure();for(const card of cards){assert.deepEqual(card.inside,[true,true,true,true],JSON.stringify(card));assert.equal(card.addInThumb,true);assert.equal(card.tagOverflow,false);assert.ok(card.titleLines<=2);}});
    await check('queue button sits on the artwork instead of taking a text column',async()=>{const cards=await measure();for(const card of cards)assert.equal(card.addVisible,true);assert.ok(cards[0].thumb.w>=70&&cards[0].thumb.h>=38);assert.equal(cards[0].watchingShown,false);});
    await shot('verified-live-cards');
    await check('short titles stay on one line and the viewer count keeps its labels',async()=>{const text=(await page.locator('.vb-live-card').first().innerText()).replace(/\s+/g,' ');assert.ok(/LIVE\s*·\s*[\d.,]+\s*[KM]?\b/.test(text),text);assert.ok(!/watching/i.test(text),text);});
    await check('queueing a live card does not start playback',async()=>{await page.evaluate(()=>window.__deck25.queueClear());const before=await page.evaluate(()=>window.__deck25.queueUrls().length);await page.locator('.vb-live-card .vb-add').first().click();await page.waitForFunction(count=>window.__deck25.queueUrls().length===count+1,before);assert.equal(await page.evaluate(()=>window.__deck25.slotInfo(0)?.url||''),'');});
    await check('a single live stream keeps the wider compact card and full viewer label',async()=>{await render(items.slice(0,1));const card=(await measure())[0];assert.equal(Math.round(card.rect.w),280);assert.equal(card.watchingShown,true);assert.deepEqual(card.inside,[true,true,true,true]);});
    await shot('verified-live-single');
    await check('compact live cards survive narrow width and 150% text',async()=>{await render(items);await page.setViewportSize({width:520,height:640});await page.evaluate(()=>document.documentElement.style.setProperty('--font-scale','1.5'));await page.waitForTimeout(180);const cards=await measure();for(const card of cards){assert.ok(card.rect.w<=190);assert.deepEqual(card.inside,[true,true,true,true],JSON.stringify(card));assert.equal(card.addInThumb,true);}await shot('verified-live-narrow');});
    await check('compact live cards survive 150% text on a wide window',async()=>{await page.setViewportSize({width:1400,height:950});await page.waitForTimeout(180);const cards=await measure();for(const card of cards){assert.ok(card.rect.w<=190);assert.deepEqual(card.inside,[true,true,true,true],JSON.stringify(card));assert.equal(card.addInThumb,true);}await shot('verified-live-large-text');});
    await check('compact live cards survive a hard reload',async()=>{await page.setViewportSize({width:1400,height:950});await page.evaluate(()=>document.documentElement.style.setProperty('--font-scale','1'));await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);await page.evaluate(()=>{window.DeckStartup.all();document.getElementById('vodBrowserBtn').click();});await page.waitForSelector('#vodBrowser.open');await page.evaluate(()=>window.__deck25.vodOpen({platform:'twitch',channel:'ravshann'}));await page.waitForTimeout(1200);await render(items);const card=(await measure())[0];assert.ok(card.rect.w<=190);assert.equal(card.addInThumb,true);});
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,errors,fixtureBasis:'Captured Twitch live metadata with real thumbnails plus two YouTube artwork URLs; synthetic snapshot so live status cannot change the layout.'},null,2));
    console.log('PASS '+checks.length+' compact live card checks');
  }catch(error){await page.screenshot({path:path.join(OUT,'failure.png')}).catch(()=>{});fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));throw error;}finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
