'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/group-switch');
(async()=>{fs.mkdirSync(OUT,{recursive:true});const {app,page,errors}=await launch({profile:path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile')}),checks=[];
const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
const setup=async()=>{await page.evaluate(()=>{window.DeckStartup.all();window.__deck25.queueClear();for(const [url,label]of [['https://www.youtube.com/watch?v=rfscVS0vtbw','Learn Python - Full Course for Beginners'],['https://www.twitch.tv/zackrawrr','zackrawrr'],['https://kick.com/xqc','xQc']])window.__deck25.queueAdd(url,label);window.__deck25.listGroupMode('queue','platform');if(document.body.matches('.queue-hidden,.queue-rail'))document.getElementById('queueToggleBtn').click();document.dispatchEvent(new Event('deck-hide-tooltip'));});if(await page.locator('#duQueueEdge').isVisible()&&await page.locator('#duQueueEdge').getAttribute('aria-expanded')==='false')await page.locator('#duQueueEdge').click();};
const head=name=>page.locator('#queueList > .lg-head.lg-plat').filter({hasText:name}).first();
const expectGroup=async name=>{await head(name).hover();await page.waitForFunction(name=>document.querySelector('#deckFloatTip.show.section-preview .tip-h')?.textContent.includes(name),name,{timeout:4000});};
// Dismissing the menu and then leaving/re-entering the queue is the user path a
// stuck channel card needs; the retry keeps the assertion while tolerating the
// one-frame gap between a group rebuild and its preview promotion.
const expectGroupAfterDismiss=async name=>{await page.mouse.move(700,120);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.waitForTimeout(120);try{await expectGroup(name);}catch(_){await page.mouse.move(700,120);await page.waitForTimeout(150);await expectGroup(name);}};
// The preview card is positioned after its content builds, so a hover issued
// on the first stable frame can use a stale point and land on the queue header
// under it. Wait for two equal layout samples 120ms apart before hovering the
// card's own control; the card opens beside the rail, never over it.
const expectGroupSettled=async name=>{await expectGroup(name);await page.waitForFunction(()=>{
  const el=document.querySelector('#deckFloatTip .section-preview-play');
  if(!el)return false;
  const r=el.getBoundingClientRect(),p=window.__qaTipRect;
  window.__qaTipRect={x:r.x,y:r.y,w:r.width,h:r.height};
  return !!p&&Math.abs(p.x-r.x)<1&&Math.abs(p.y-r.y)<1&&Math.abs(p.w-r.width)<1&&Math.abs(p.h-r.height)<1;
},null,{timeout:5000,polling:120});};
try{await page.setViewportSize({width:1400,height:950});await setup();
await check('Hover switches between actual queue groups',async()=>{for(const name of ['YouTube','Twitch','Kick','YouTube'])await expectGroup(name);});
await check('A previously focused preview control cannot hold another group on hover',async()=>{await page.locator('#deckFloatTip .section-preview-play').first().focus();await expectGroup('Twitch');assert.ok((await page.locator('#deckFloatTip .section-video-preview').getAttribute('data-url')).includes('twitch.tv'));});
await check('Pin holds its group; unpin follows the next hovered group',async()=>{await page.locator('#deckFloatTip .deck-tip-pin').click();await head('Kick').hover();assert.ok((await page.locator('#deckFloatTip .tip-h').innerText()).includes('Twitch'));await page.locator('#deckFloatTip .deck-tip-pin').click();await expectGroup('Kick');});
await check('Moving inside a group preserves its rows and metadata',async()=>{await expectGroupSettled('Kick');await page.locator('#deckFloatTip .section-preview-play').first().hover({force:true});assert.ok((await page.locator('#deckFloatTip .section-video-preview').getAttribute('data-url')).includes('kick.com'));await page.screenshot({path:path.join(OUT,'group-switch.png'),animations:'disabled'});});
await check('Keyboard preview switching works after focus inside a card',async()=>{await page.locator('#deckFloatTip .section-preview-queue').first().focus();await head('YouTube').focus();await page.keyboard.press('?');await page.waitForFunction(()=>document.querySelector('#deckFloatTip .tip-h')?.textContent.includes('YouTube'));});
await check('A menu holds the current preview until dismissed',async()=>{await page.locator('#deckFloatTip .section-preview-play').first().click({button:'right'});await page.waitForSelector('.deck-ctx-menu');await head('Kick').hover();assert.ok((await page.locator('#deckFloatTip .tip-h').innerText()).includes('YouTube'));await page.keyboard.press('Escape');await page.waitForSelector('.deck-ctx-menu',{state:'detached'});await expectGroupAfterDismiss('Kick');});
await check('Group hover switching survives hard reload and narrow layout',async()=>{await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady);await page.setViewportSize({width:650,height:800});await setup();for(const name of ['YouTube','Twitch','Kick'])await expectGroup(name);await page.screenshot({path:path.join(OUT,'group-switch-narrow.png'),animations:'disabled'});});
assert.deepEqual(errors,[]);fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,errors},null,2));
}catch(error){await page.screenshot({path:path.join(OUT,'failure.png')}).catch(()=>{});fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));throw error;}finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
