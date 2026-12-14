'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {launch}=require('./lib/audit-app'),{layoutSnapshot}=require('./lib/layout-snapshot');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/layout-polish'),profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile');
const panelsOnly=process.argv.includes('--panels-only');
const menus=['historySearchBtn','historyBtn','playlistsBtn','memoryBtn','resMeterBtn','shortcutsBtn','setxHistoryBtn','hdrCustomizeBtn','vfeedBtn','latPanelBtn','grpPanelBtn','smartFillBlockBtn','msBtn','podBtn','evBtn','wdBtn','adHistBtn','mnBtn','lgBtn','hlBtn','tgBtn','catBtn','lfContBtn','lfOffBtn','duDiagnosticsBtn','pfTqBtn','hlHiBtn','cbBtn','prfBtn','obsBtn','comBtn','tnBtn','esBtn','kcBtn','trSearchBtn','storeBtn','netHealthBtn','chanHealthBtn','liveSchedBtn','websiteOpenBtn','localTranscriptsBtn','aiUsageBtn','vodBrowserBtn'];
const panels=[['queue',340,420],['library',420,440],['history',480,420],['playlists',440,400],['vod',560,480],['related',340,420],['aiusage',480,420],['transcript',380,420],['airecap',380,420],['mem',440,480],['xfeed',320,420]];
const artifacts=()=>['dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe','dist/standard-arm64/win-arm64-unpacked/resources/app.asar','dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe','dist/arm64/win-arm64-unpacked/resources/app.asar'].map(file=>({file,size:fs.statSync(file).size,mtime:fs.statSync(file).mtimeMs,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});const placesFile=path.join(profile,'deck-window-places.json');if(fs.existsSync(placesFile)){const places=JSON.parse(fs.readFileSync(placesFile,'utf8'));for(const value of Object.values(places.wins||{}))if(value.kind!=='main')value.open=false;fs.writeFileSync(placesFile,JSON.stringify(places));}
  const real=[process.env.DECK_TV_FIXTURE,path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'),path.join(process.env.APPDATA||'','Deck','playable','350f5c72e3467e16645c.mkv')].find(p=>p&&fs.existsSync(p));
  if(real){
    const trSrc=path.resolve('test/output/current/real-transcription'),trDest=path.join(profile,'transcripts');
    if(fs.existsSync(trSrc)&&!fs.existsSync(trDest))fs.cpSync(trSrc,trDest,{recursive:true});
    const jp=path.join(trDest,'jobs.json');
    if(fs.existsSync(jp)){
      const st=fs.statSync(real),fd=fs.openSync(real,'r'),dg=crypto.createHash('sha256');dg.update(String(st.size));
      try{for(const pos of new Set([0,Math.max(0,Math.floor(st.size/2)-32768),Math.max(0,st.size-65536)])){const buf=Buffer.alloc(Math.min(65536,st.size-pos));const n=fs.readSync(fd,buf,0,buf.length,pos);dg.update(buf.subarray(0,n));}}finally{fs.closeSync(fd);}
      const fp=dg.digest('hex'),mt=Math.round(st.mtimeMs),sk=crypto.createHash('sha256').update(fp+'|'+mt).digest('hex');
      const data=JSON.parse(fs.readFileSync(jp,'utf8'));
      for(const j of (data.jobs||[])){j.file=real;j.name=path.basename(real);j.size=st.size;j.mtime=mt;j.fingerprint=fp;j.sourceKey=sk;}
      fs.writeFileSync(jp,JSON.stringify(data));
    }
  }
  const before=artifacts(),checks=[],measurements=[],limits=[],failures=[];const {app,page,errors}=await launch({profile});let child;
  const close=async()=>page.evaluate(()=>{for(const dialog of [...document.querySelectorAll('.modal-backdrop.open,.palette-backdrop.open')].reverse())window.__deck25.uaClose(dialog.id);document.querySelector('#vodBrowser .vb-close')?.click();window.__deck25.xfClose?.();});
  const shot=async(name,target=page)=>{await target.mouse.move(1,1);await target.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await target.screenshot({path:path.join(OUT,name+'.png'),animations:'disabled'});};
  const fail=(name,reason,detail)=>{failures.push({name,reason,detail});console.warn('FAIL '+name+': '+reason+(detail?' '+JSON.stringify(detail).slice(0,220):''));};
  const record=async(name,target=page,options)=>{
    let opened=true;
    try{await target.waitForFunction(selector=>[...document.querySelectorAll(selector)].some(element=>element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})),options?.roots||'.modal-backdrop.open > .modal, .modal-backdrop.open > .set-shell, #vodBrowser',{timeout:8000});}
    catch(_){opened=false;}
    const state=await target.evaluate(layoutSnapshot,options);measurements.push({name,...state});
    let ok=true;
    if(!opened||!state.roots.length){fail(name,'surface did not open');ok=false;}
    if(state.overflow.length){fail(name,'overflowing content',state.overflow);ok=false;}
    for(const host of state.roots){
      if(!(host.box.left>=-2&&host.box.right<=state.viewport.width+2)){fail(name,'surface outside viewport',host.box);ok=false;}
      if(!(host.scroll<=host.client+4)){fail(name,'horizontal scroll',{scroll:host.scroll,client:host.client});ok=false;}
      if(!options?.panel&&!(host.box.top>=-2&&host.box.bottom<=state.viewport.height+2)){fail(name,'vertical viewport overflow',host.box);ok=false;}
    }
    if(ok)checks.push(name);
  };
  try{
    await page.evaluate(()=>{window.DeckStartup.all();for(const [url,label]of [['https://www.twitch.tv/zackrawrr','zackrawrr'],['https://kick.com/xqc','xQc']])if(!window.__deck25.favUrls().includes(url))window.__deck25.favAdd(url,label);});
    for(const variant of panelsOnly?[]:[{width:1400,height:950,scale:1},{width:1400,height:650,scale:1},{width:900,height:600,scale:1.5},{width:520,height:640,scale:1.5}]){
      await page.setViewportSize({width:variant.width,height:variant.height});await page.evaluate(scale=>document.documentElement.style.setProperty('--font-scale',scale),String(variant.scale));
      for(const id of menus){await close();await page.evaluate(id=>document.getElementById(id).click(),id);await page.waitForTimeout(160);await record(id+' '+variant.width+'x'+variant.height+' scale '+variant.scale);}
      console.log('PASS '+menus.length+' dialog layouts at '+variant.width+'x'+variant.height+' scale '+variant.scale);
    }
    await close();
    for(const [width,scale]of panelsOnly?[]:[[1400,1],[600,1],[520,1.5]]){
      await page.setViewportSize({width,height:740});await page.evaluate(scale=>{document.documentElement.style.setProperty('--font-scale',scale);document.getElementById('settingsBtn').click();},String(scale));await page.waitForTimeout(250);
      const names=await page.locator('.set-nav-item').allTextContents();assert.equal(names.length,22);
      for(const name of names){await page.evaluate(name=>window.__deck25.setxOpenAt(name),name);await page.waitForTimeout(50);await record('Settings '+name+' '+width+' scale '+scale);}
      const controls=await page.evaluate(()=>{const bounds=e=>e.getBoundingClientRect();return [...document.querySelectorAll('#settingsModal .row')].filter(e=>e.checkVisibility()).flatMap(row=>[...row.children].filter(c=>c.checkVisibility({checkOpacity:true})&&getComputedStyle(c).position!=='absolute'&&(bounds(c).left<bounds(row).left-2||bounds(c).right>bounds(row).right+2)).map(c=>c.id||c.className));});assert.deepEqual(controls,[]);
      await page.evaluate(()=>{document.getElementById('settingsSearch').value='';document.getElementById('settingsSearch').dispatchEvent(new Event('input'));document.querySelector('#settingsModal .modal').scrollTop=0;});await shot('verified-settings-'+width);await close();
    }
    for(const [name,width,height]of panels){
      [child]=await Promise.all([app.waitForEvent('window'),page.evaluate(name=>window.__deck25.openPanel(name),name)]);child.on('pageerror',error=>errors.push(error.stack||error.message));await child.waitForFunction(()=>window.__deckReady===true);
      for(const [w,h,scale]of [[Math.max(width,900),740,1],[width,height,1],[width,height,1.5]]){
        await child.setViewportSize({width:w,height:h});await child.evaluate(scale=>document.documentElement.style.setProperty('--font-scale',scale),String(scale));await child.waitForTimeout(150);
        const bar=await child.locator('#panelBar').evaluate(element=>{const r=element.getBoundingClientRect();return {overflow:element.scrollWidth-element.clientWidth,height:r.height,padding:parseFloat(getComputedStyle(document.body).paddingBottom),outside:[...element.querySelectorAll('button')].filter(e=>e.checkVisibility({checkOpacity:true})).filter(e=>{const b=e.getBoundingClientRect();return b.left<r.left||b.right>r.right+1||b.bottom>r.bottom+1;}).map(e=>e.id||e.textContent)};});
        let pOk=true;
        if(bar.overflow!==0){fail('Detached '+name+' '+w+'x'+h+' scale '+scale,'toolbar overflow',bar.overflow);pOk=false;}
        if(bar.outside.length){fail('Detached '+name+' '+w+'x'+h+' scale '+scale,'clipped toolbar button',bar.outside);pOk=false;}
        if(!(bar.padding>=bar.height+10)){fail('Detached '+name+' '+w+'x'+h+' scale '+scale,'footer clearance',{padding:bar.padding,height:bar.height});pOk=false;}
        const region={queue:'#queuePanel',library:'#library',history:'#fxModal.history-stats-dialog > .modal',aiusage:'#fxModal .modal',xfeed:'#stage'}[name];if(region){const fits=await child.evaluate(selector=>document.querySelector(selector).getBoundingClientRect().bottom<=document.getElementById('panelBar').getBoundingClientRect().top,region);if(!fits){fail('Detached '+name+' '+w+'x'+h+' scale '+scale,'content covered by toolbar');pOk=false;}}
        if(pOk)checks.push('Detached '+name+' '+w+'x'+h+' scale '+scale);
        if(w===width&&scale===1)await shot('verified-panel-'+name,child);
      }
      // Settings remains reachable from the original toolbar button.
      await child.locator('#panelBar > .pb-btn').filter({hasText:'Settings'}).click();await child.waitForSelector('#settingsModal.open');assert.equal(await child.locator('#settingsSearch').isVisible(),true);await child.evaluate(()=>window.__deck25.uaClose('settingsModal'));checks.push('Detached '+name+' settings action');
      await child.close();child=null;
    }
    console.log('PASS every detached panel at normal and minimum sizes with 150% text');
    await page.setViewportSize({width:520,height:640});await page.evaluate(()=>document.documentElement.style.setProperty('--font-scale','1.5'));
    for(let i=0;i<5;i++){await page.evaluate(()=>document.getElementById('settingsBtn').click());await page.waitForTimeout(60);await close();await page.evaluate(()=>document.getElementById('memoryBtn').click());await page.waitForTimeout(60);await close();}
    assert.equal(await page.locator('#deckNavTrail,#searchResultReturn,.deck-navigation-dock').count(),0);checks.push('Repeated dialog changes create no return controls');
    await page.evaluate(()=>document.getElementById('memoryBtn').click());await page.waitForTimeout(200);await shot('verified-memory-narrow');await close();
    await page.evaluate(()=>window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=rfscVS0vtbw',0));await page.evaluate(()=>{window.__deck25.dkSlotPlay(0,false);window.__deck25.chapterBrowserOpen(0);});await page.waitForFunction(()=>window.__deck25.chapterBrowserInfo()?.rows===35);await record('Real description chapter browser at 150% text',page,{scope:'#chaptersModal',roots:'#chaptersModal .cp-modal'});await shot('verified-inline-chapters');await close();
    assert.ok(real,'Nocturne fixture missing');await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),real);await page.waitForSelector('#ltLines .lt-cue');await record('Populated transcript at narrow enlarged size');await shot('verified-transcript-narrow');await close();
    await page.setViewportSize({width:1400,height:950});await page.evaluate(()=>{document.documentElement.style.setProperty('--font-scale','1');window.__deck25.setTheme('light');document.getElementById('settingsBtn').click();});await page.waitForTimeout(150);await record('Light theme settings');await shot('verified-settings-light');await close();await page.evaluate(()=>window.__deck25.setTheme('nocturne'));
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);await page.evaluate(()=>window.DeckStartup.all());await page.setViewportSize({width:600,height:740});await page.evaluate(()=>document.getElementById('settingsBtn').click());await page.waitForTimeout(150);await record('Hard reload restores layout fixes');await page.locator('#settingsSearch').focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.getElementById('settingsModal').contains(document.activeElement)),true);checks.push('Keyboard focus stays in Settings');await close();await shot('verified-main-narrow');
    limits.push('X guest-page content and signed-in third-party pages depend on account/provider state; Deck X shell and controls were verified.','No installer or EXE rebuilt.');
    assert.deepEqual(errors,[]);assert.deepEqual(artifacts(),before);
    fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({at:new Date().toLocaleString('sv-SE',{timeZone:'Asia/Kolkata'}).replace(' ','T')+'+05:30',passed:checks.length,failed:failures.length,failures,checks,errors,limits,artifactsUnchanged:true,artifacts:before},null,2));fs.writeFileSync(path.join(OUT,'measurements.json'),JSON.stringify(measurements,null,2));
    assert.equal(failures.length,0,failures.length+' layout surface failure(s): '+failures.map(f=>f.name+' ('+f.reason+')').join('; '));
    console.log('PASS '+checks.length+' layout checks; no renderer errors or installed artifact changes.');
  }catch(error){await shot('failure').catch(()=>{});if(child&&!child.isClosed())await shot('failure-panel',child).catch(()=>{});fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));throw error;}
  finally{if(child&&!child.isClosed())await child.close().catch(()=>{});await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
