(function(root){
  'use strict';
  // Installed while this shared script loads, before the app's modal capture
  // handler. An open table flyout owns Escape while focus is in its table.
  if(root.document){
    const doc=root.document;
    doc.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
      const options=[...doc.querySelectorAll('.dt-options[open]')].reverse().find(el=>{
        const scope=el.closest('.deck-data-table')||el.closest('.dt-native-tools')?.parentElement;
        return scope?.contains(event.target);
      });
      if(!options)return;
      event.preventDefault();event.stopImmediatePropagation();options.open=false;
      options.querySelector('summary')?.focus({preventScroll:true});
    },true);
    doc.addEventListener('click',event=>{
      for(const options of doc.querySelectorAll('.dt-options[open]'))if(!options.contains(event.target))options.open=false;
    },true);
  }
  const mounted=new WeakMap(), collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
  const compare=(a,b)=>a==null?b==null?0:1:b==null?-1:typeof a==='number'&&typeof b==='number'?a-b:collator.compare(String(a),String(b));
  const csvCell=value=>{let s=String(value??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function selectRows(rows,columns,state,filters=[]){
    const words=String(state.q||'').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const found=rows.map((row,index)=>({row,index})).filter(({row})=>{
      const text=words.length?columns.map(c=>c.search===false?'':c.text?c.text(row):c.value?.(row)).join(' ').toLocaleLowerCase():'';
      return words.every(w=>text.includes(w))&&filters.every(f=>!state.filters?.[f.id]||f.test(row,state.filters[f.id]));
    });
    const column=columns.find(c=>c.id===state.sort&&c.sort!==false);
    if(column)found.sort((a,b)=>{const x=(column.value||column.text)(a.row),y=(column.value||column.text)(b.row);return x==null||y==null?compare(x,y):compare(x,y)*(state.dir===-1?-1:1)||a.index-b.index;});
    return found;
  }
  function mount(host,config){
    let api=mounted.get(host);if(api){api.update(config);return api;}
    const doc=host.ownerDocument, key='deck_table_'+config.id+'_v1';let saved={};
    try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch(_){}
    const defaults=()=>({q:'',filters:{},sort:config.defaultSort||config.columns.find(c=>c.sort!==false)?.id||'',dir:config.defaultDir===-1?-1:1,size:25,page:1,hidden:[],dense:false});
    const state={...defaults(),...saved,page:1,filters:typeof saved.filters==='object'&&saved.filters?saved.filters:{},hidden:Array.isArray(saved.hidden)?saved.hidden:[]};
    state.size=[10,25,50,100].includes(+state.size)?+state.size:25;state.dir=state.dir===-1?-1:1;
    state.q=typeof state.q==='string'?state.q.slice(0,500):'';
    if(!config.columns.some(c=>c.id===state.sort))state.sort=defaults().sort;
    const node=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;};
    const button=(text,run)=>{const b=node('button','',text);b.type='button';b.onclick=run;return b;};
    host.classList.add('deck-data-table');host.replaceChildren();
    const toolbar=node('div','dt-toolbar');
    const search=node('input','dt-search');search.type='search';search.placeholder='Search '+config.label.toLowerCase()+'…';search.setAttribute('aria-label','Search '+config.label);search.autocomplete='off';search.value=state.q;toolbar.append(search);
    const filterBox=node('div','dt-filters');toolbar.append(filterBox);
    const options=node('details','dt-options'),summary=node('summary','', 'Table options');options.append(summary);
    const optionBox=node('div','dt-option-panel');options.append(optionBox);toolbar.append(options);
    const dense=node('input');dense.type='checkbox';dense.checked=!!state.dense;const denseLabel=node('label');denseLabel.append(dense,doc.createTextNode('Compact rows'));optionBox.append(denseLabel);
    const columnBox=node('div','dt-column-options');optionBox.append(columnBox);
    const reset=button('Reset table',()=>{Object.assign(state,defaults());search.value='';dense.checked=false;buildFilters();buildColumns();paint();});toolbar.append(reset);
    const exportButton=button('Export CSV',()=>{
      const rows=selectRows(config.rows,config.columns,state,config.filters),cols=visibleColumns().filter(c=>c.export!==false);
      const textValue=(c,row)=>{if(c.exportText)return c.exportText(row);if(c.text)return c.text(row);const temp=node('div');temp.innerHTML=c.render?c.render(row):escape(c.value?.(row));return temp.textContent.trim();};
      const csv='\ufeff'+[cols.map(c=>csvCell(c.label)).join(','),...rows.map(({row})=>cols.map(c=>csvCell(textValue(c,row))).join(','))].join('\r\n');
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=node('a');a.href=url;a.download=config.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });toolbar.append(exportButton);host.append(toolbar);
    const region=node('div','dt-scroll');region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label',config.label+'. Scroll for more columns.');
    const table=node('table','dt-table '+(config.tableClass||''));const caption=node('caption','dt-sr',config.label),head=node('thead'),body=node('tbody');table.append(caption,head,body);region.append(table);host.append(region);
    const footer=node('div','dt-footer'),status=node('span','dt-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const previous=button('Previous',()=>{state.page--;paint();region.scrollTop=0;}),next=button('Next',()=>{state.page++;paint();region.scrollTop=0;});
    const size=node('select');size.setAttribute('aria-label','Rows per page');[10,25,50,100].forEach(n=>{const o=node('option','',n+' rows');o.value=n;size.append(o);});size.value=state.size;
    footer.append(status,size,previous,next);host.append(footer);
    function save(){try{localStorage.setItem(key,JSON.stringify(state));}catch(_) {}}
    function visibleColumns(){const visible=config.columns.filter(c=>!state.hidden.includes(c.id)||c.hideable===false);return visible.length?visible:[config.columns[0]];}
    function buildFilters(){
      filterBox.replaceChildren();
      for(const f of config.filters||[]){const select=node('select');select.dataset.filter=f.id;select.setAttribute('aria-label',f.label);const values=typeof f.options==='function'?f.options(config.rows):f.options;
        const all=node('option','',f.allLabel||'All '+f.label.toLowerCase());all.value='';select.append(all);
        for(const value of values){const [id,label]=Array.isArray(value)?value:[value,value];const o=node('option','',label);o.value=id;select.append(o);}
        select.value=state.filters[f.id]||'';if(select.selectedIndex<0){const unavailable=node('option','',state.filters[f.id]+' (no current rows)');unavailable.value=state.filters[f.id];select.append(unavailable);select.value=state.filters[f.id];}
        select.onchange=()=>{state.filters[f.id]=select.value;state.page=1;paint();};filterBox.append(select);
      }
    }
    function buildColumns(){
      columnBox.replaceChildren();
      for(const c of config.columns.filter(c=>c.hideable!==false)){const lab=node('label'),input=node('input');input.type='checkbox';input.checked=!state.hidden.includes(c.id);input.dataset.column=c.id;lab.append(input,doc.createTextNode(c.label));columnBox.append(lab);
        input.onchange=()=>{if(!input.checked&&c.export!==false&&visibleColumns().filter(x=>x.export!==false).length<=1){input.checked=true;return;}state.hidden=state.hidden.filter(id=>id!==c.id);if(!input.checked)state.hidden.push(c.id);paint();};}
    }
    function paint(){
      const selected=selectRows(config.rows,config.columns,state,config.filters),pages=Math.max(1,Math.ceil(selected.length/state.size));state.page=Math.max(1,Math.min(pages,state.page));
      const cols=visibleColumns();host.classList.toggle('dt-dense',!!state.dense);
      // Keep focus on a sorted header or row action when live data/reveal rerenders.
      const active=doc.activeElement,sortFocus=head.contains(active)?active.dataset.sortColumn:null;
      const activeRow=body.contains(active)?active.closest('tr'):null,activeKey=activeRow?.dataset.rowKey,actionIndex=activeRow?[...activeRow.querySelectorAll('button,a,input')].indexOf(active):-1;
      const tr=node('tr');head.replaceChildren(tr);
      for(const c of cols){const th=node('th',c.className||'');th.scope='col';if(c.sort!==false){const on=state.sort===c.id;th.setAttribute('aria-sort',on?(state.dir===1?'ascending':'descending'):'none');const b=button(c.label+(on?(state.dir===1?' ↑':' ↓'):''),()=>{state.dir=state.sort===c.id?-state.dir:1;state.sort=c.id;state.page=1;paint();});b.dataset.sortColumn=c.id;b.setAttribute('aria-label','Sort by '+c.label+(on?(state.dir===1?', descending next':', ascending next'):''));th.append(b);}else th.textContent=c.label;tr.append(th);}
      const start=(state.page-1)*state.size,rows=selected.slice(start,start+state.size);
      body.innerHTML=rows.map(({row,index})=>'<tr '+(config.rowAttributes?config.rowAttributes(row,index):'')+' data-row-key="'+escape(config.rowKey?config.rowKey(row):index)+'">'+cols.map(c=>'<td class="'+escape(c.className||'')+'">'+(c.render?c.render(row,index):escape((c.text||c.value)?.(row)))+'</td>').join('')+'</tr>').join('');
      if(!rows.length){const empty=node('tr'),td=node('td','dt-empty',config.busy?'Loading…':config.error||(!config.rows.length?(config.empty||'No items yet.'):'No rows match these filters. Clear the search or reset the table.'));td.colSpan=cols.length;empty.append(td);body.append(empty);}
      const filtered=state.q.trim()||Object.values(state.filters).some(Boolean);
      status.textContent=selected.length?(start+1)+'–'+(start+rows.length)+' of '+selected.length+(filtered?' matching':'')+' · Page '+state.page+' of '+pages:(config.busy?'Loading…':filtered?'0 matching rows':config.rows.length+' rows');
      previous.disabled=state.page===1;next.disabled=state.page===pages;exportButton.disabled=!selected.length;region.setAttribute('aria-busy',String(!!config.busy));
      if(sortFocus)head.querySelector('[data-sort-column="'+CSS.escape(sortFocus)+'"]')?.focus({preventScroll:true});
      else if(activeKey&&actionIndex>=0&&doc.activeElement===doc.body)body.querySelector('[data-row-key="'+CSS.escape(activeKey)+'"]')?.querySelectorAll('button,a,input')[actionIndex]?.focus({preventScroll:true});
      config.afterPaint?.(body);save();
    }
    search.oninput=()=>{state.q=search.value;state.page=1;paint();region.scrollTop=0;};size.onchange=()=>{state.size=+size.value;state.page=1;paint();region.scrollTop=0;};dense.onchange=()=>{state.dense=dense.checked;paint();};
    region.addEventListener('keydown',e=>{if(e.target===region&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))e.stopPropagation();});
    api={update(next){config={...config,...next};const filterFocus=filterBox.contains(doc.activeElement)?doc.activeElement.dataset.filter:null;buildFilters();if(filterFocus)filterBox.querySelector('[data-filter="'+CSS.escape(filterFocus)+'"]')?.focus({preventScroll:true});paint();},state,paint,get rows(){return selectRows(config.rows,config.columns,state,config.filters).map(x=>x.row);}};
    mounted.set(host,api);buildFilters();buildColumns();paint();return api;
  }
  // Existing torrent tables retain their server updates, selection, resizing,
  // and pagination. This adapter shares column tools and full-data sorting.
  function enhance(table,config){
    const doc=table.ownerDocument,key='deck_table_native_'+config.id;let saved={};
    try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch(_){}
    const state={sort:config.defaultSort||'',dir:config.defaultDir||1,hidden:[],dense:false,...saved};
    if(!config.columns.some(c=>c.id===state.sort&&c.sort!==false&&typeof c.value==='function'))state.sort=config.defaultSort||'';
    state.hidden=Array.isArray(state.hidden)?state.hidden:[];state.dir=state.dir===-1?-1:1;
    const tools=doc.createElement('div');tools.className='dt-toolbar dt-native-tools';
    const options=doc.createElement('details');options.className='dt-options';const summary=doc.createElement('summary');summary.textContent='Table options';const panel=doc.createElement('div');panel.className='dt-option-panel';options.append(summary,panel);tools.append(options);
    const check=(text,checked,change)=>{const label=doc.createElement('label'),box=doc.createElement('input');box.type='checkbox';box.checked=checked;box.onchange=()=>change(box);label.append(box,doc.createTextNode(text));panel.append(label);return box;};
    check('Compact rows',state.dense,box=>{state.dense=box.checked;apply();});
    const checks=[];
    config.columns.forEach((c,i)=>{if(c.hideable===false)return;checks.push([i,check(c.label,!state.hidden.includes(c.id),box=>{if(!box.checked&&c.export!==false&&config.columns.filter(x=>x.export!==false&&!state.hidden.includes(x.id)).length<=1){box.checked=true;return;}state.hidden=state.hidden.filter(id=>id!==c.id);if(!box.checked)state.hidden.push(c.id);apply();})]);});
    const reset=doc.createElement('button');reset.type='button';reset.textContent='Reset table';reset.onclick=()=>{state.sort=config.defaultSort||'';state.dir=config.defaultDir||1;state.hidden=[];state.dense=false;panel.querySelectorAll('input').forEach((box,i)=>box.checked=i>0);apply();config.onSort();};tools.append(reset);
    const output=doc.createElement('button');output.type='button';output.textContent='Export CSV';output.disabled=true;output.onclick=()=>{const cols=config.columns.filter(c=>c.export!==false&&!state.hidden.includes(c.id));const rows=ordered(config.exportRows());const csv='\ufeff'+[cols.map(c=>csvCell(c.label)).join(','),...rows.map(row=>cols.map(c=>csvCell((c.text||c.value)(row))).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=doc.createElement('a');a.href=url;a.download=config.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};tools.append(output);
    const wrap=table.closest('.table-wrap')||table;wrap.before(tools);table.classList.add('dt-native-table');table.dataset.dtId=config.id;
    const heads=[...table.tHead.rows[0].cells];
    heads.forEach((th,i)=>{const c=config.columns[i];if(!c||c.sort===false)return;const b=doc.createElement('button');b.type='button';b.className='dt-native-sort';b.textContent=c.label;b.dataset.sortColumn=c.id;b.onclick=()=>{state.dir=state.sort===c.id?-state.dir:1;state.sort=c.id;apply();config.onSort();};th.replaceChildren(b);});
    function apply(){
      table.classList.toggle('dt-native-dense',!!state.dense);
      table.dataset.dtHidden=config.columns.map((c,i)=>state.hidden.includes(c.id)?'c'+i:'').filter(Boolean).join(' ');
      heads.forEach((th,i)=>{const c=config.columns[i];if(!c||c.sort===false)return;th.setAttribute('aria-sort',state.sort===c.id?(state.dir===1?'ascending':'descending'):'none');th.querySelector('button').textContent=c.label+(state.sort===c.id?(state.dir===1?' ↑':' ↓'):'');});
      try{localStorage.setItem(key,JSON.stringify(state));}catch(_){}
    }
    apply();
    function ordered(rows){const c=config.columns.find(c=>c.id===state.sort&&c.sort!==false&&typeof c.value==='function');return c?rows.slice().sort((a,b)=>{const x=c.value(a),y=c.value(b);return x==null||y==null?compare(x,y):compare(x,y)*state.dir;}):rows;}
    return {state,sortRows(rows){output.disabled=!rows.length;return ordered(rows);},clearSort(){state.sort='';apply();}};
  }
  const api={mount,enhance,compare,selectRows,csvCell};root.DeckTables=api;if(typeof module==='object')module.exports=api;
})(typeof window==='object'?window:globalThis);
