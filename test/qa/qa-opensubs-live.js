'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch,OUT}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
(async()=>{const {app,page,errors}=await launch();
  try{
    const configured=await page.evaluate(()=>!!JSON.parse(localStorage.getItem('deck_subs_v1')||'{}').key);assert.ok(configured,'The disposable profile has no OpenSubtitles key');
    const file=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'));
    await page.evaluate(async file=>{await window.__deck25.loadUrlSlot('file:///'+file.replace(/\\/g,'/'),0);},file);
    await page.waitForFunction(()=>document.querySelector('video.nv-main')?.videoWidth>0,null,{timeout:90000});
    await page.evaluate(()=>{document.querySelector('video.nv-main').pause();window.__deck25.subOpen();});
    await page.locator('#deckSubtitleSearchOptions>summary').click();await page.locator('#subQ').fill('Nocturne 2026');await page.locator('#subSe').fill('1');await page.locator('#subEp').fill('2');await page.locator('#subSave').uncheck();
    for(let attempt=0;attempt<3;attempt++){await page.locator('#subSearch').click();await page.waitForFunction(()=>document.querySelector('#subResults .sub-dl')||/failed|No .* subtitles found|rejected/i.test(document.querySelector('#subResults')?.textContent||''),null,{timeout:60000});assert.ok(await page.locator('#subResults .sub-dl').count(),await page.locator('#subResults').innerText());}
    await page.locator('#subResults .sub-dl').first().click();await page.waitForFunction(()=>/Subtitles on:|Download failed|expired|rejected/i.test(document.querySelector('#subStatus')?.textContent||''),null,{timeout:60000});
    const status=await page.locator('#subStatus').innerText();await page.screenshot({path:path.join(OUT,'opensubtitles.png')});assert.match(status,/Subtitles on:/);assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(OUT,'opensubtitles.json'),JSON.stringify({status,errors},null,2));console.log('PASS real Nocturne E02 OpenSubtitles search and download');
  }catch(error){await page.screenshot({path:path.join(OUT,'opensubtitles-failure.png')});console.log('Subtitle UI status: '+await page.locator('#subResults').innerText());throw error;}finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
