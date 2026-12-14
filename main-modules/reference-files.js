'use strict';
const fs = require('node:fs/promises'), path = require('node:path'), {fileURLToPath} = require('node:url');
const Zip = require('adm-zip'), cheerio = require('cheerio');
const IMAGE = new Set(['.jpg','.jpeg','.png','.gif','.webp','.bmp','.avif','.ico']);
const TEXT = new Set(['.txt','.md','.markdown','.csv','.tsv','.json','.xml','.log','.srt','.vtt','.yaml','.yml','.ini','.cfg','.html','.htm','.css','.js','.ts','.py','.c','.cpp','.h','.sql','.tex']);
const OFFICE = new Set(['.docx','.docm','.xlsx','.xlsm','.pptx','.pptm','.odt','.ods','.odp','.epub']);
const RUNNABLE = /\.(?:exe|com|bat|cmd|ps1|psm1|psd1|ps1xml|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|ws|msi|msp|msix|msixbundle|appx|appxbundle|scr|pif|lnk|url|hta|reg|jar|jnlp|cpl|appref-ms|application|gadget|scf|inf|chm|msc|iso|img|vhd|vhdx|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|ppsm|sldm|xll|wll|py|pyw|pyc|pyo|rb|sh|bash|zsh|pl|perl|php|vb|library-ms|search-ms|diagcab|settingcontent-ms|website|mht|mhtml|svg|dll|ocx|sys|xbap)$/i;
function isUncOrNetworkPath(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/^file:\/\/(?!(?:localhost|127\.0\.0\.1)(?:\/|$))[^/]/i.test(s)) return true;
  if (/^(?:\\\\|\/\/)[?.][/\\]UNC(?:[/\\]|$)/i.test(s)) return true;
  if (/^(?:\\\\|\/\/)[?.][/\\][A-Za-z]:[/\\]/.test(s)) return false;
  return /^(?:\\\\|\/\/)/.test(s);
}
function hasUnsafePathSuffix(raw, resolved) {
  const r = String(raw || ''), f = String(resolved || '');
  if (/[. ]+$/.test(r) || /[. ]+$/.test(f)) return true;
  const afterDrive = /^[A-Za-z]:/.test(f) ? f.slice(2) : f;
  return afterDrive.includes(':');
}
function isRunnablePath(raw, resolved) {
  if (isUncOrNetworkPath(raw) || isUncOrNetworkPath(resolved) || hasUnsafePathSuffix(raw, resolved)) return true;
  const clean = String(resolved || raw || '').replace(/[. ]+$/, '');
  return RUNNABLE.test(clean);
}
function resolveFile(value) {
  if (isUncOrNetworkPath(value)) throw Error('Network and UNC paths cannot be opened from a reference slot.');
  const rawStr = /^file:/i.test(String(value)) ? fileURLToPath(String(value)) : String(value);
  if (isUncOrNetworkPath(rawStr) || /[. ]+$/.test(String(value || '')) || /[. ]+$/.test(rawStr)) throw Error('Invalid or network file path.');
  const resolved = path.resolve(rawStr);
  if (isUncOrNetworkPath(resolved) || hasUnsafePathSuffix(rawStr, resolved)) throw Error('Network and UNC paths cannot be opened from a reference slot.');
  return resolved;
}
const xml = text => cheerio.load(text.replace(/(<\/?)[\w-]+:/g,'$1'), {xmlMode:true});
function readZip(buffer) {
  const zip = new Zip(buffer), entries = zip.getEntries();
  if (entries.length > 20000 || entries.reduce((n,e)=>n+e.header.size,0)>128*1024*1024 || entries.some(e=>e.header.size>20*1024*1024)) throw Error('This document is too large to preview. Open the original in its default app.');
  return { entries, text(name) { const entry=zip.getEntry(name); return entry ? entry.getData().toString('utf8') : ''; }, image(name) { const entry=zip.getEntry(name),ext=path.extname(name).toLowerCase();if(!entry||entry.header.size>10*1024*1024||!IMAGE.has(ext)||ext==='.svg')return null;return 'data:image/'+({'.jpg':'jpeg','.jpeg':'jpeg','.png':'png','.gif':'gif','.webp':'webp'}[ext]||'png')+';base64,'+entry.getData().toString('base64'); } };
}
function openXml(buffer, extension) {
  const zip=readZip(buffer), pages=[];
  if (/^\.doc[mx]$/.test(extension)) {
    const $=xml(zip.text('word/document.xml'));$('body > p, body > tbl').each((_,el)=>{const text=$(el).find('t').map((_,t)=>$(t).text()).get().join('');if(text)pages.push({title:'Paragraph '+(pages.length+1),text});});
    return {kind:'pages',pages:pages.length?[{title:'Document',text:pages.map(p=>p.text).join('\n\n')}]:[],note:'Reading view. Complex layout, embedded objects and macros are not rendered. Open original for full formatting.'};
  }
  if (/^\.ppt[mx]$/.test(extension)) {
    const slides=zip.entries.filter(e=>/^ppt\/slides\/slide\d+\.xml$/.test(e.entryName)).sort((a,b)=>a.entryName.localeCompare(b.entryName,undefined,{numeric:true}));
    for(const slide of slides){const $=xml(zip.text(slide.entryName)),text=$('p').map((_,p)=>$(p).find('t').map((_,t)=>$(t).text()).get().join('')).get().join('\n');const rel=xml(zip.text(path.posix.join(path.posix.dirname(slide.entryName),'_rels',path.posix.basename(slide.entryName)+'.rels'))),images=[];rel('Relationship').each((_,r)=>{const type=rel(r).attr('Type'),target=rel(r).attr('Target');if(type?.endsWith('/image')&&target){const image=zip.image(path.posix.normalize(path.posix.join('ppt/slides',target)));if(image)images.push(image);}});pages.push({title:'Slide '+(pages.length+1),text,images});}
    return {kind:'pages',pages,note:'Slide reading view includes text and supported images. Animations, charts and exact positioning require the original app.'};
  }
  if (/^\.xls[mx]$/.test(extension)) {
    const strings=xml(zip.text('xl/sharedStrings.xml')),shared=strings('si').map((_,si)=>strings(si).find('t').map((_,t)=>strings(t).text()).get().join('')).get(),wb=xml(zip.text('xl/workbook.xml')),rels=xml(zip.text('xl/_rels/workbook.xml.rels'));
    wb('sheet').each((_,sheet)=>{const id=wb(sheet).attr('r:id'),target=rels('Relationship').filter((_,r)=>rels(r).attr('Id')===id).attr('Target');if(!target)return;const $=xml(zip.text(target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join('xl',target)))),rows=[];let truncated=false;
      $('sheetData > row').each((_,row)=>{if(rows.length>=2000){truncated=true;return;}const cells=[];$(row).children('c').each((_,c)=>{const ref=$(c).attr('r')||'',letters=ref.match(/^[A-Z]+/)?.[0]||'A';let col=0;for(const ch of letters)col=col*26+ch.charCodeAt(0)-64;if(col>256){truncated=true;return;}const t=$(c).attr('t'),v=$(c).find('v').text();cells[col-1]=t==='s'?shared[+v]||'':t==='inlineStr'?$(c).find('t').text():v;});rows.push(Array.from({length:Math.min(256,cells.length)},(_,i)=>cells[i]||''));});pages.push({title:wb(sheet).attr('name')||'Sheet',rows,truncated});});
    return {kind:'sheets',pages,note:'Values and cached formula results; formulas and macros are never run. Preview is limited to 2,000 rows and 256 columns per sheet.'};
  }
  if (extension==='.epub') {
    for(const entry of zip.entries.filter(e=>/\.(xhtml|html|htm)$/i.test(e.entryName)).slice(0,500)){const $=cheerio.load(zip.text(entry.entryName));$('script,style,iframe,object').remove();pages.push({title:$('title').text()||path.basename(entry.entryName),text:$('body').text()});}
  } else {
    const $=xml(zip.text('content.xml'));
    if(extension==='.ods')$('table').each((_,table)=>{const rows=[];$(table).find('table-row').slice(0,2000).each((_,r)=>rows.push($(r).children('table-cell').slice(0,256).map((_,c)=>$(c).text()).get()));pages.push({title:$(table).attr('table:name')||'Sheet',rows});});
    else if(extension==='.odp')$('page').each((_,p)=>pages.push({title:$(p).attr('draw:name')||'Slide '+(pages.length+1),text:$(p).find('p').map((_,p)=>$(p).text()).get().join('\n')}));
    else pages.push({title:'Document',text:$('p,h').map((_,p)=>$(p).text()).get().join('\n\n')});
  }
  return {kind:extension==='.ods'?'sheets':'pages',pages,note:'Reading view. Open the original for full layout and editing.'};
}
async function inspect(value,serve) {
  const file=resolveFile(value),stat=await fs.stat(file);if(!stat.isFile())throw Error('Choose a file.');const ext=path.extname(file).toLowerCase(),base={ok:true,file,name:path.basename(file),size:stat.size,extension:ext};
  if(IMAGE.has(ext)||ext==='.pdf')return {...base,kind:ext==='.pdf'?'pdf':'image',url:serve(file),pages:[]};
  if(stat.size>64*1024*1024)return {...base,kind:'external',note:'This file is too large for an inline preview. Open it in its default app.'};
  if(OFFICE.has(ext)){try{return {...base,...openXml(await fs.readFile(file),ext)};}catch(e){return {...base,kind:'external',note:e.message};}}
  if(TEXT.has(ext)){let text=await fs.readFile(file,'utf8');if(text.includes('\u0000'))return {...base,kind:'external',note:'This file uses a binary or unsupported text encoding.'};if(text.length>2000000)text=text.slice(0,2000000)+'\n[Preview truncated]';if(/\.html?$/.test(ext)){const $=cheerio.load(text);$('script,style,iframe,object').remove();text=$('body').text();}return {...base,kind:'pages',pages:[{title:'Document',text}],note:'Read-only text view.'};}
  const runnable = isRunnablePath(value, file);
  return {...base,kind:'external',note:runnable?'Executable files cannot be opened from a reference slot.':'Inline preview is unavailable for this format. Open it in its installed default app.',canOpen:!runnable};
}
function register({ipcMain,app,BrowserWindow,dialog,shell,mediaSources,getPort,isUIURL}) {
  const trusted=e=>e.senderFrame===e.sender.mainFrame&&isUIURL(e.senderFrame.url);
  ipcMain.handle('reference-file',async(e,p={})=>{try{if(!trusted(e))throw Error('Deck window required.');if(p.action==='pick'){const r=await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender),{title:'Open reference file',properties:['openFile'],filters:[{name:'All files',extensions:['*']}]});return {ok:true,canceled:r.canceled,file:r.filePaths[0]||null};}const file=resolveFile(p.file);if(p.action==='open'){if(isRunnablePath(p.file,file))throw Error('Executable files cannot be opened from a reference slot.');const error=await shell.openPath(file);return error?{ok:false,error}:{ok:true};}if(p.action==='reveal'){shell.showItemInFolder(file);return {ok:true};}return await inspect(file,f=>mediaSources.serveAs(f,f,getPort()));}catch(error){return {ok:false,error:error.message};}});
}
module.exports={register,inspect,openXml,resolveFile,isUncOrNetworkPath,isRunnablePath};
