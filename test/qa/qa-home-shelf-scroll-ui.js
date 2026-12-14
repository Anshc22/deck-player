'use strict';
// Regression: the empty-slot home shelf must never move the page or steal
// focus when its arrows page a row (or a card is chosen). The empty-slot click
// handler that focuses the link box runs in the capture phase, so a shelf click
// used to focus #urlInput and scroll the page down to the link bar.
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/home-shelf-scroll');
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const {app,page,errors}=await launch({profile:path.join(OUT,'profile')}),checks=[];
  const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
  const shot=async name=>{await page.mouse.move(3,3);await page.screenshot({path:path.join(OUT,name+'.png')});};
  const state=()=>page.evaluate(()=>{
    const pop=document.querySelector('[data-home-sec=pop]');
    return {
      scrollY:Math.round(window.scrollY),docMax:document.scrollingElement.scrollHeight-document.scrollingElement.clientHeight,
      at:pop?.getAttribute('data-home-at'),
      active:document.activeElement?.id||document.activeElement?.className||document.activeElement?.tagName,
      inputValue:document.getElementById('urlInput').value
    };
  });
  try{
    await page.setViewportSize({width:1200,height:640});
    await page.evaluate(()=>{
      window.DeckStartup.all();
      for(let i=0;i<16;i++)window.__deck25.closeSlot(i);
      window.__deck25.qaLayout(1);
      localStorage.setItem('deck_empty_home','1');
      // The reported window puts the stage below a tall page: the link bar is
      // outside the viewport, which is what turned the stray focus into a jump.
      document.getElementById('players').style.minHeight='1100px';
      window.__deck25.homeSeedPopular(Array.from({length:12},(_,i)=>({url:'https://www.twitch.tv/homeshelf'+i,name:'channel'+i,title:'Live title '+i,sub:'12 watching',live:true})));
      window.__deck25.homePaint();
    });
    await page.waitForSelector('.dk-home-card');
    await page.waitForTimeout(500);
    const before=await state();
    assert.ok(before.docMax>0,'page must be scrollable for this scenario');
    await shot('before');

    await check('an arrow click pages the shelf without moving the page',async()=>{
      const arrow=page.locator('[data-home-sec=pop] .dk-home-arrow.next');
      const box=await arrow.boundingBox();assert.ok(box,'next arrow must be visible');
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.waitForTimeout(350);
      const after=await state();
      assert.equal(after.scrollY,before.scrollY,'clicking a shelf arrow must not scroll the page');
      assert.equal(after.active.includes('dk-home-arrow'),true,'the clicked arrow keeps focus, not the link box');
      assert.notEqual(after.at,before.at,'the row actually advanced a page');
      await shot('after-next');
    });
    await check('the previous arrow also leaves the page position alone',async()=>{
      const arrow=page.locator('[data-home-sec=pop] .dk-home-arrow.prev');
      const box=await arrow.boundingBox();assert.ok(box,'previous arrow must be visible');
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.waitForTimeout(350);
      const after=await state();
      assert.equal(after.scrollY,before.scrollY,'paging back must not scroll the page');
      assert.notEqual(after.active,'urlInput','focus never moves to the link box');
      assert.equal(after.at,before.at,'the row returned to its first page');
    });
    await check('the empty background still focuses the link box',async()=>{
      const empty=page.locator('.dk-empty.has-home > p').first();
      const box=await empty.boundingBox();assert.ok(box,'empty-slot heading must be visible');
      await page.mouse.click(box.x+8,box.y+8);
      await page.waitForTimeout(200);
      const after=await state();
      assert.equal(after.active,'urlInput','clicking the slot background still readies the link box');
      await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
      await page.waitForTimeout(200);
    });
    await check('choosing a card loads it without focusing the link box',async()=>{
      const card=page.locator('[data-home-sec=pop] .dk-home-card:not(.dk-home-off)').first();
      const url=await card.getAttribute('data-url');
      const box=await card.boundingBox();assert.ok(box,'card must be visible');
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.waitForTimeout(350);
      const after=await state();
      assert.equal(after.scrollY,0,'choosing a card must not scroll the page');
      assert.equal(after.inputValue,url,'the chosen link still fills the address box');
      assert.notEqual(after.active,'urlInput','the card chooses media, not the empty-slot focus');
    });
    fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,errors},null,2));
    console.log('PASS '+checks.length+' home-shelf scroll checks');
  }catch(error){
    fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));
    await shot('failure');
    throw error;
  }finally{await app.close();}
})().catch(error=>{console.error(error);process.exit(1);});
