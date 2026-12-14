(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckAiUsage=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const definitions=[
  ['topic-organization','Topic organization','Library & discovery','Sort library and history items into topics.',['hsAiClassify']],
  ['upload-filter','Upload filtering','Library & discovery','Choose which channel uploads match your interests.',['deckAiUploadFilter']],
  ['queue-picks','Smart library picks','Library & discovery','Select recommendations for the Media library.',['deckAiPickQueue']],
  ['library-search','Smart library search','Library & discovery','Find relevant saved videos.',['aiSmartSearch','aiSearchFollow']],
  ['search-query','Search query assistance','Library & discovery','Turn natural language into library search filters.',['deckAiSearchTranslate']],
  ['recommendations','Recommendations','Library & discovery','Rank videos and explain recommendations.',['homeAiApply','aiRankWhy']],
  ['curator','Curated watch lists','Library & discovery','Build a watch list around a request.',['curRun']],
  ['playlist-details','Playlist names and descriptions','Library & discovery','Name and describe saved playlists.',['aiPlaylistMeta']],
  ['auto-tags','Video tags','Library & discovery','Suggest useful tags for videos.',['aiAutotag']],
  ['auto-titles','Video titles','Library & discovery','Suggest descriptive titles for recordings.',['deckTitleViaAI','deckAutoTitles']],
  ['chapters','Chapter generation','Videos & transcripts','Generate timestamped chapters from transcripts.',['AI chapters','aiTopicChapters','aiChaptersGen','aiChapters','aiAutoChaptersMaybe','deckSpikeChaptersOpen']],
  ['recap','Video recap','Videos & transcripts','Summarize a video or recording.',['aiRecap','deckAiRecapPanel','aiTldr','Recap','summary']],
  ['ask-video','Ask a video','Videos & transcripts','Answer questions using a video transcript.',['aiAskOpen']],
  ['glossary','Transcript glossary','Videos & transcripts','Explain terms mentioned in a video.',['aiGlossary']],
  ['chapter-sentiment','Chapter sentiment','Videos & transcripts','Analyze sentiment across video chapters.',['aiChapterSentiment']],
  ['quotes','Quotes and highlights','Videos & transcripts','Extract notable quotes and moments.',['aiQuotes']],
  ['title-check','Title and content comparison','Videos & transcripts','Compare a title with the video content.',['aiClickbait']],
  ['stance','Viewpoint analysis','Videos & transcripts','Describe viewpoints expressed in a video.',['aiStance']],
  ['factcheck','Claim review','Videos & transcripts','Identify factual claims for review.',['aiFactcheck']],
  ['research','Research references','Videos & transcripts','Find and explain research mentioned in a video.',['aiPaper']],
  ['reframe','Video reframing','Videos & transcripts','Reframe a video explanation for a different audience.',['aiReframe']],
  ['quiz','Video quiz','Videos & transcripts','Create questions from a video.',['aiQuiz']],
  ['dubbing','Transcript translation and dubbing','Videos & transcripts','Translate transcript text for dubbing.',['aiDub']],
  ['transcript-tools','Transcript cleanup and analysis','Videos & transcripts','Clean, translate, or analyze recording transcripts.',['ltAiRun','ltAiTask','ltAiTransform','ltAiNotes','ltAi','ltNotesRun']],
  ['live-schedule','Live schedule predictions','Live streams & chat','Estimate when a channel may stream next.',['ltAiPredictBatch']],
  ['live-alert','Live stream alerts','Live streams & chat','Summarize live alerts for followed channels.',['deckAiAlertFlush']],
  ['chat-sentiment','Chat sentiment','Live streams & chat','Summarize the tone of a stream chat.',['aiSentiment']],
  ['chat-translation','Chat translation','Live streams & chat','Translate chat messages.',['chatTranslate','deckChatTranslate','translateChatText','deckTranslateViaAI']],
  ['dj','AI DJ','Live streams & chat','Choose a queue for a mood.',['aiDJ']],
  ['weekly-digest','Weekly viewing digest','History & insights','Summarize viewing patterns and recent activity.',['deckAiDigestWrite']],
  ['resource-triage','Resource suggestions','History & insights','Suggest ways to reduce resource use.',['aiResTriage']],
  ['finish-drop','Continue or stop suggestions','History & insights','Review unfinished videos using viewing history.',['aiFinishDrop']],
  ['duplicates','Similar video detection','History & insights','Find videos covering the same material.',['aiMeaningDupes']],
  ['transcript-search','Transcript search assistance','History & insights','Expand and rank transcript search results.',['semantic']],
  ['model-discovery','Model list refresh','Setup & other','Fetch available models; this is not text generation.',['Model discovery','Model catalog']],
  ['general','Other AI requests','Setup & other','Requests without a more specific feature label.',['AI request','AI tool','general']]
 ];
 const normalize=value=>String(value||'').replace(/[^a-z0-9]/gi,'').toLowerCase(),aliases=new Map();
 const entries=definitions.map(([id,label,group,description,names])=>{const entry={id,label,group,description};for(const name of [id,label,...names])aliases.set(normalize(name),entry);return entry;});
 function feature(raw,kind){if(kind==='catalog')return aliases.get('modeldiscovery');const key=normalize(raw);if(aliases.has(key))return aliases.get(key);if(!key||/^(html|object|eval|anonymous)/i.test(key))return aliases.get('general');const label=String(raw).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\bai\b/gi,'AI').trim().slice(0,160);return {id:'other:'+key,label:label.charAt(0).toUpperCase()+label.slice(1),group:'Setup & other',description:'Other recorded AI activity.'};}
 function day(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return null;const [y,m,d]=value.split('-').map(Number),date=new Date(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d?date:null;}
 function localDate(at=Date.now()){const d=new Date(at);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
 function range(period,start='',end='',now=Date.now()){
  if(period!=='custom')return {from:[1,7,30].includes(Number(period))?now-Number(period)*86400000:0,to:Infinity,error:''};
  if(!start&&!end)return {error:'Choose a start date or an end date.'};const a=start?day(start):null,b=end?day(end):null;
  if(start&&!a||end&&!b)return {error:'Enter a valid date.'};if(a&&b&&a>b)return {error:'The end date must be on or after the start date.'};
  const next=b?new Date(b.getFullYear(),b.getMonth(),b.getDate()+1):null;return {from:a?a.getTime():0,to:next?next.getTime()-1:Infinity,error:''};
 }
 return {feature,entries,range,localDate};
});
