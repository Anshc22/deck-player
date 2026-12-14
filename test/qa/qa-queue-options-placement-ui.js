'use strict';
// The queue options popup is anchored to the queue's own ⋯ button. It used to
// open on top of the queue panel, so picking a grouping mode regrouped rows the
// popup was covering and read as "the option did nothing". The popup must open
// beside the panel, and the regrouped headers must stay on screen while it is up.
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/queue-options-placement');
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const profile=path.resolve(process.env.DECK_TEST_PROFILE||path.join(OUT,'profile'));
  const {app,page,errors}=await launch({profile}),checks=[];
  const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
  const geom=()=>page.evaluate(()=>{
    const q=document.getElementById('queuePanel')?.getBoundingClientRect();
    const p=document.querySelector('.queue-tools-pop')?.getBoundingClientRect();
    if(!q||!p)return null;
    const ix=Math.max(0,Math.min(q.right,p.right)-Math.max(q.left,p.left));
    const iy=Math.max(0,Math.min(q.bottom,p.bottom)-Math.max(q.top,p.top));
    return {queue:{x:q.x,y:q.y,w:q.width,h:q.height},popup:{x:p.x,y:p.y,w:p.width,h:p.height,right:p.right,bottom:p.bottom},
      overlap:Math.round(ix*iy),coveredPct:Math.round(ix*iy/(q.width*q.height)*100),
      vw:document.documentElement.clientWidth,vh:innerHeight};
  });
  const heads=()=>page.evaluate(()=>({
    on:document.getElementById('queueList')?.classList.contains('lg-on'),
    plat:document.querySelectorAll('#queueList > .lg-head.lg-plat').length,
    all:document.querySelectorAll('#queueList > .lg-head').length,
    mode:window.__deck25.listGroupMode('queue'),
    value:document.querySelector('.queue-tools-pop .lg-ctl[data-lg-list="queue"] select')?.value,
    popupOpen:document.querySelector('.queue-tools-pop')?.style.display!=='none'
  }));
  // At least one group header must be rendered on screen and clear of the popup.
  const visibleHead=()=>page.evaluate(()=>{
    const p=document.querySelector('.queue-tools-pop')?.getBoundingClientRect();
    return [...document.querySelectorAll('#queueList > .lg-head')].some(h=>{
      const r=h.getBoundingClientRect();
      if(!r.width||!r.height||r.bottom<0||r.top>innerHeight)return false;
      if(!p)return true;
      const overlap=Math.max(0,Math.min(r.right,p.right)-Math.max(r.left,p.left))*Math.max(0,Math.min(r.bottom,p.bottom)-Math.max(r.top,p.top));
      return overlap===0;
    });
  });
  const openTools=async()=>{if(!(await page.evaluate(()=>document.querySelector('.queue-tools-pop')?.style.display!=='none'))){await page.locator('#queueToolsBtn').click();await page.waitForFunction(()=>document.querySelector('.queue-tools-pop')?.style.display!=='none');}};
  const setup=async()=>{await page.evaluate(()=>{
    window.DeckStartup.all();
    window.__deck25.queueClear();
    for(const [url,label]of [
      ['https://www.youtube.com/watch?v=rfscVS0vtbw','Learn Python - Full Course for Beginners'],
      ['https://www.youtube.com/watch?v=aircAruvnKk','But what is a neural network?'],
      ['https://www.twitch.tv/zackrawrr','zackrawrr'],
      ['https://www.twitch.tv/xqc','xQc'],
      ['https://kick.com/xqc','xqc on Kick'],
      ['https://kick.com/destiny','Destiny']
    ])window.__deck25.queueAdd(url,label);
    window.__deck25.listGroupMode('queue','platform');
    if(document.body.matches('.queue-hidden,.queue-rail'))document.getElementById('queueToggleBtn').click();
    document.dispatchEvent(new Event('deck-hide-tooltip'));
  });await page.waitForTimeout(900);};
  try{
    await page.setViewportSize({width:1400,height:950});
    await setup();
    await openTools();
    await page.waitForTimeout(300);
    await check('Queue options opens beside the queue, never on top of it',async()=>{
      const g=await geom();
      assert.ok(g,'popup and queue both rendered');
      assert.equal(g.coveredPct,0,'popup covers '+g.coveredPct+'% of the queue panel');
      assert.ok(g.popup.x>=8&&g.popup.right<=g.vw-8&&g.popup.y>=8&&g.popup.bottom<=g.vh-8,'popup stays inside the viewport');
    });
    await check('A regrouped header is on screen while the popup is open',async()=>{
      assert.ok(await visibleHead(),'no group header visible beside the popup');
      await page.screenshot({path:path.join(OUT,'popup-beside-queue.png'),animations:'disabled'});
    });
    await check('Every offered mode regroups the queue without the popup hiding it',async()=>{
      const modes=await page.evaluate(()=>[...document.querySelectorAll('.queue-tools-pop .lg-ctl[data-lg-list="queue"] select option')].map(o=>o.value));
      assert.ok(modes.includes('platform')&&modes.includes('off'),'platform and off are always offered: '+modes.join(','));
      for(const mode of modes){
        await page.selectOption('.queue-tools-pop .lg-ctl[data-lg-list="queue"] select',mode);
        await page.waitForTimeout(1100);
        const s=await heads(),g=await geom();
        assert.equal(s.mode,mode,'mode '+mode+' was not applied');
        assert.ok(s.popupOpen,'popup closed itself on '+mode);
        assert.equal(g.coveredPct,0,'popup covered the queue after picking '+mode);
        if(mode==='off')assert.equal(s.all,0,'off left '+s.all+' headers');
        else{assert.ok(s.on,'grouping did not turn on for '+mode);assert.ok(s.all>0,'no headers for '+mode);assert.ok(await visibleHead(),'headers for '+mode+' are not visible');}
      }
    });
    await check('The chosen mode survives close and reopen',async()=>{
      await page.selectOption('.queue-tools-pop .lg-ctl[data-lg-list="queue"] select','platform');
      await page.waitForTimeout(900);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      assert.equal((await heads()).popupOpen,false,'Escape left the popup open');
      await openTools();
      await page.waitForTimeout(300);
      const s=await heads();
      assert.equal(s.value,'platform','reopened select shows '+s.value);
      assert.equal(s.mode,'platform');
      assert.ok(s.plat>=3,'expected three platform heads, saw '+s.plat);
    });
    await check('A native select pick keeps the popup open and applies its mode',async()=>{
      const sel='.queue-tools-pop .lg-ctl[data-lg-list="queue"] select';
      await page.evaluate(()=>window.__deck25.listGroupMode('queue','off'));
      await page.waitForTimeout(300);
      await openTools();
      await page.locator(sel).focus();
      // Pressing the select opens the native list and arms the picker grace.
      await page.evaluate(s=>{
        const el=document.querySelector(s);
        el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
        el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
      },sel);
      // Chromium reports the option press at the element underneath the OS list,
      // in the picker window's own coordinates: top-left of the page here.
      await app.evaluate(({BrowserWindow})=>{
        const w=BrowserWindow.getAllWindows().find(x=>x.isVisible())||BrowserWindow.getAllWindows()[0];
        w.webContents.send('deck-menu-pointer',{x:157,y:12,guestId:null,at:Date.now()});
      });
      await page.waitForTimeout(300);
      let s=await heads();
      assert.ok(s.popupOpen,'the native picker press closed the queue options popup');
      await page.selectOption(sel,'platform');
      await page.waitForTimeout(1000);
      s=await heads();
      assert.equal(s.mode,'platform','native pick did not keep its mode');
      assert.ok(s.popupOpen,'popup closed while the pick committed');
      assert.ok(s.all>0,'native pick left no group headers');
      await page.screenshot({path:path.join(OUT,'native-pick.png'),animations:'disabled'});
    });
    await check('Narrow window keeps the popup on screen and the queue readable',async()=>{
      await page.setViewportSize({width:900,height:700});
      await page.waitForTimeout(500);
      await openTools();
      await page.waitForTimeout(400);
      const g=await geom();
      // This width turns the queue into a bottom strip; a 684px popup cannot fit
      // above a 240px strip, so it overlaps part of it. What matters is that it
      // stays on screen, leaves the queue's headers readable and still applies.
      assert.ok(g.coveredPct<50,'narrow layout: popup covers '+g.coveredPct+'% of the queue');
      assert.ok(g.popup.x>=8&&g.popup.right<=g.vw-8&&g.popup.y>=8&&g.popup.bottom<=g.vh-8,'narrow popup escapes the viewport');
      assert.ok((await heads()).all>0,'narrow layout lost its group headers');
      await page.selectOption('.queue-tools-pop .lg-ctl[data-lg-list="queue"] select','platform');
      await page.waitForTimeout(1100);
      const s=await heads();
      assert.equal(s.mode,'platform');
      assert.ok(s.plat>=3,'narrow layout lost the platform heads');
      await page.screenshot({path:path.join(OUT,'popup-narrow.png'),animations:'disabled'});
    });
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,errors},null,2));
    console.log('PASS '+checks.length+' checks');
  }catch(error){
    await page.screenshot({path:path.join(OUT,'failure.png')}).catch(()=>{});
    fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));
    throw error;
  }finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
