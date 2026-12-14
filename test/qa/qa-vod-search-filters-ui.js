'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/youtube-retry-release/vod-filters'),fixture=require('../fixtures/live-preview/channels.json');
(async()=>{fs.mkdirSync(OUT,{recursive:true});const {app,page,errors}=await launch({profile:path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile')}),checks=[],failures=[];
const check=async(name,run)=>{try{await run();checks.push(name);console.log('PASS '+name);}catch(error){failures.push({name,error:error.stack});console.log('FAIL '+name+': '+error.message);}};
try{
 await page.setViewportSize({width:1400,height:950});await page.evaluate(()=>{window.DeckStartup.all();document.getElementById('vodBrowserBtn').click();});await page.waitForSelector('#vodBrowser.open');
 const visible=()=>page.locator('.vb-video-result:visible').count();
 for(const platform of ['twitch','kick']){
  const videos=fixture[platform].latest.map(v=>({...v,plat:platform,chName:fixture[platform].name,chId:(platform==='kick'?'xqc':'ravshann'),searchResult:true}));
  await page.evaluate(({platform,videos})=>{window.__deck25.vbDeckSet({range:'all',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,q:''});window.__deck25.qaVbSearchResults({q:'recorded public VODs',platform,kind:'videos',videos,channels:[],next:{},errors:[],loading:false});}, {platform,videos});
  if(!await page.locator('#deckVodFilters').evaluate(el=>el.open))await page.locator('#deckVodFilters > summary').click();
  await check(platform+' search views filter changes visible video results',async()=>{await page.locator('.vb-views-min').selectOption('1000000');assert.equal(await visible(),0);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' search length filter excludes long VODs',async()=>{await page.locator('.vb-len').selectOption('short');assert.equal(await visible(),0);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' search upload date excludes historical VODs',async()=>{await page.locator('.vb-range').selectOption('today');assert.equal(await visible(),0);});
  await page.screenshot({path:path.join(OUT,platform+'.png'),animations:'disabled'});
 }
 const youtube=require('../fixtures/youtube-playlists/videos.json');
 const channelInfo=require('../fixtures/youtube-playlists/channel.json').channel;
 for(const platform of ['youtube','twitch','kick']){
  const channel={platform,channel:platform==='youtube'?channelInfo.id:platform==='kick'?'xqc':'ravshann',label:platform==='youtube'?channelInfo.title:fixture[platform].name,url:platform==='youtube'?channelInfo.url:platform==='kick'?'https://kick.com/xqc':fixture.twitch.url};
  const videos=(platform==='youtube'?youtube.items:fixture[platform].latest).map(video=>({...video,plat:platform,chName:channel.label,chId:channel.channel,searchResult:true}));
  await page.evaluate(({channel,videos})=>{const dk=window.__deck25;dk.vbDeckSet({range:'all',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,q:''});dk.qaVbSearchResults({q:channel.label,platform:channel.platform,kind:'all',videos,channels:[channel],next:{},errors:[],loading:false});}, {channel,videos});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' view thresholds filter videos but keep channel results',async()=>{await page.locator('.vb-views-min').selectOption('1000000');assert.equal(await visible(),videos.filter(video=>video.views>=1000000).length);assert.equal(await page.locator('.vb-channel-result:visible').count(),1);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' undated videos cannot pass active upload filters',async()=>{await page.evaluate(()=>{document.querySelectorAll('.vb-video-result').forEach(card=>card.dataset.vbTs='');});await page.locator('.vb-range').selectOption('today');assert.equal(await visible(),0);assert.equal(await page.locator('.vb-channel-result:visible').count(),1);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' watched state refreshes videos but never hides channel results',async()=>{await page.evaluate(videos=>{for(const video of videos)window.__deck25.watchMarkDone(video.url);},videos);await page.locator('.vb-hidew').check();assert.equal(await visible(),0);assert.equal(await page.locator('.vb-channel-result:visible').count(),1);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' favorites filter applies to videos and channels',async()=>{await page.evaluate(()=>window.__deck25.qaFavClear());await page.locator('.vb-favonly').check();assert.equal(await visible(),0);assert.equal(await page.locator('.vb-channel-result:visible').count(),0);});
  await page.locator('.vb-unified-reset').click();
  await check(platform+' channel results keep their real subtitle under video filters',async()=>{await page.locator('.vb-range').selectOption('today');const sub=await page.locator('.vb-channel-result em').first().textContent();assert.ok(!/matching videos|Checking channel/i.test(sub),sub);await page.locator('.vb-unified-reset').click();});
  await check(platform+' opening a channel retains the chosen shared filters',async()=>{await page.locator('.vb-len').selectOption('long');await page.locator('.vb-channel-result').click();assert.equal(await page.locator('.vb-len').inputValue(),'long');assert.equal((await page.evaluate(()=>window.__deck25.vbDeckGet())).channel.toLowerCase(),channel.channel.toLowerCase());});
 }
 const videos=fixture.twitch.latest.map(v=>({...v,plat:'twitch',chName:fixture.twitch.name,chId:'ravshann',searchResult:true}));
 await page.evaluate(videos=>{window.__deck25.queueClear();window.__deck25.vbDeckSet({range:'all',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,onlyNew:false,q:'',items:[{url:'https://www.youtube.com/watch?v=rfscVS0vtbw',title:'Learn Python',dur:16012}]});window.__deck25.qaVbSearchResults({q:'real Twitch VODs',platform:'twitch',kind:'videos',videos,channels:[],next:{},errors:[],loading:false});},videos);
 await page.locator('.vb-unified-reset').click();
 await check('Queue page adds the visible search results instead of the hidden channel feed',async()=>{await page.locator('.vb-queuepage').click();const urls=await page.evaluate(()=>window.__deck25.queueUrls());assert.equal(urls.length,videos.length);assert.ok(urls.every(url=>url.includes('twitch.tv/videos/')));});
 await check('Unwatched under 20 minutes also filters search results',async()=>{await page.locator('.vb3-quick').check();assert.equal(await visible(),0);await page.locator('.vb3-quick').uncheck();assert.equal(await visible(),videos.length);});
 await check('Custom upload dates filter search results with both boundaries',async()=>{await page.locator('.vb-range').selectOption('custom');await page.locator('.vb-from').fill('2020-01-01');await page.locator('.vb-to').fill('2020-12-31');await page.locator('.vb-to').dispatchEvent('change');assert.equal(await visible(),0);await page.locator('.vb-unified-reset').click();assert.equal(await visible(),videos.length);});
 await check('Real YouTube search results keep their relative upload date under a 3-day range',async()=>{
  await page.evaluate(()=>{window.__deck25.vbDeckSet({range:'3d',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,q:''});window.__deck25.vbFilterRefresh();});
  assert.equal(await page.locator('.vb-range').inputValue(),'3d');
  await page.locator('.vb-plat').selectOption('youtube');
  await page.locator('.vb-search-type').selectOption('videos');
  await page.locator('.vb-q').fill('election');
  await page.locator('.vb-go').click();
  await page.waitForFunction(()=>document.querySelectorAll('.vb-video-result').length>0,null,{timeout:30000});
  await page.waitForFunction(()=>[...document.querySelectorAll('.vb-video-result')].some(card=>card.style.display!=='none'),null,{timeout:30000});
  assert.ok(await visible()>0);
  await page.screenshot({path:path.join(OUT,'youtube-election-3d.png'),animations:'disabled'});
 });
 await check('Range Today keeps real YouTube channel search results (piers → Piers Morgan Uncensored)',async()=>{
  await page.evaluate(()=>{window.__deck25.vbDeckSet({range:'today',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,q:'',onlyNew:false});window.__deck25.vbFilterRefresh();});
  await page.locator('.vb-plat').selectOption('youtube');
  await page.locator('.vb-search-type').selectOption('channels');
  await page.locator('.vb-q').fill('piers');
  await page.locator('.vb-go').click();
  await page.waitForFunction(()=>document.querySelectorAll('.vb-channel-result').length>0,null,{timeout:60000});
  const labels=await page.evaluate(()=>[...document.querySelectorAll('.vb-channel-result')].filter(node=>node.style.display!=='none').map(node=>node.querySelector('b').textContent));
  const total=await page.locator('.vb-channel-result').count();
  assert.equal(labels.length,total,'hidden: '+total+' visible: '+labels.join(' | '));
  assert.ok(labels.includes('Piers Morgan Uncensored'),labels.join(' | '));
  await page.screenshot({path:path.join(OUT,'youtube-piers-channels-today.png'),animations:'disabled'});
 });
 await check('Text filter still narrows channel results',async()=>{
  await page.locator('.vb-filter').fill('morgan');
  await page.waitForTimeout(600);
  const labels=await page.evaluate(()=>[...document.querySelectorAll('.vb-channel-result')].filter(node=>node.style.display!=='none').map(node=>node.querySelector('b').textContent));
  assert.ok(labels.length>0&&labels.every(label=>/morgan/i.test(label)),labels.join(' | '));
  await page.locator('.vb-filter').fill('');
  await page.waitForTimeout(600);
  assert.ok(await page.locator('.vb-channel-result:visible').count()>=labels.length);
 });
 await page.setViewportSize({width:600,height:740});await page.screenshot({path:path.join(OUT,'unified-narrow.png'),animations:'disabled'});
 await check('Unified toolbar fits a narrow screen',async()=>assert.ok(await page.locator('#vodBrowser').evaluate(el=>el.scrollWidth<=el.clientWidth+1)));
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,failures,errors},null,2));assert.deepEqual(failures,[]);
}finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
