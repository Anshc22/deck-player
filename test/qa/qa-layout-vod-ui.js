'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch}=require('./lib/audit-app'),{layoutSnapshot}=require('./lib/layout-snapshot');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/layout-polish/vod');
(async()=>{fs.mkdirSync(OUT,{recursive:true});const {app,page,errors}=await launch({profile:path.resolve('test/output/media-workflows/profile')}),checks=[];
try{
await page.setViewportSize({width:1300,height:900});await page.evaluate(()=>{window.DeckStartup.all();document.getElementById('vodBrowserBtn').click();});await page.waitForSelector('#vodBrowser.open');
// Use the captured public provider fixture for deterministic long-title layout.
// This is a cached-data layout check, not a claim about current live status.
const fixture=require('../fixtures/live-preview/channels.json').twitch;
await page.evaluate(fixture=>{window.__deck25.vbDeckSet({platform:'all',channel:'all'});window.__deck25.vbLiveSet([{url:fixture.url,title:fixture.live.title,viewers:fixture.live.viewers,game:fixture.live.game,thumb:fixture.live.thumb}]);},fixture);await page.waitForSelector('.vb-live-card',{timeout:8000});
for(const [width,height,scale]of [[1300,900,1],[900,600,1.5],[520,640,1.5],[800,400,1]]){
await page.setViewportSize({width,height});await page.evaluate(scale=>document.documentElement.style.setProperty('--font-scale',scale),String(scale));await page.waitForTimeout(180);
const state=await page.evaluate(layoutSnapshot,{scope:'#vodBrowser',roots:'#vodBrowser'});assert.deepEqual(state.overflow,[]);assert.equal(await page.locator('#deckNavTrail,#searchResultReturn,.deck-navigation-dock').count(),0);checks.push('Live VOD cards without global return controls '+width+'x'+height+' scale '+scale);
if(width===1300){await page.mouse.move(1,1);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.locator('.vb-live').screenshot({path:path.join(OUT,'verified-live-cards.png')});await page.screenshot({path:path.join(OUT,'verified-browser.png')});}
}
for(let i=0;i<4;i++){await page.locator('.vb-close').click();await page.evaluate(()=>document.getElementById('vodBrowserBtn').click());await page.waitForTimeout(100);assert.equal(await page.locator('#deckNavTrail,#searchResultReturn,.deck-navigation-dock').count(),0);}checks.push('Repeated VOD close/open creates no return controls');
assert.deepEqual(errors,[]);fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,errors,fixture:'test/fixtures/live-preview/channels.json',fixtureBasis:'Recorded public Twitch metadata for layout; not current live status.'},null,2));console.log('PASS '+checks.length+' live VOD layout checks');
}catch(error){await page.screenshot({path:path.join(OUT,'failure.png')});fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));throw error;}finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
