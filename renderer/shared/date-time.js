(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDateTime=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const defaults={dateFormat:'dd-MM-yy',timeFormat:'h:mm A',dateLocale:'',dateTimeZone:''};
  const formatters=new Map();function intl(locale,opts){const key=JSON.stringify([locale||'',opts]);let f=formatters.get(key);if(!f){f=new Intl.DateTimeFormat(locale,opts);formatters.set(key,f);if(formatters.size>128)formatters.delete(formatters.keys().next().value);}return f;}
  const validLocaleTz=new Map();
  function isValidLocaleTz(locale,tz){const key=(locale||'')+'|'+(tz||'');const cached=validLocaleTz.get(key);if(cached!==undefined)return cached;let ok=true;try{new Intl.DateTimeFormat(locale||undefined,{timeZone:tz||undefined});}catch(_){ok=false;}validLocaleTz.set(key,ok);if(validLocaleTz.size>64)validLocaleTz.delete(validLocaleTz.keys().next().value);return ok;}
  const datePresets=['dd-MM-yy','dd-MM-yyyy','dd/MM/yy','dd/MM/yyyy','dd.MM.yyyy','d/M/yyyy','yyyy-MM-dd','yyyy/MM/dd','yyyy.MM.dd','yyyyMMdd','MM/dd/yy','MM/dd/yyyy','M/d/yyyy','MM-dd-yyyy','dd MMM yy','dd MMM yyyy','d MMMM yyyy','MMMM d, yyyy','MMM d, yyyy','yyyy MMM dd','EEE, dd MMM yyyy','EEEE, d MMMM yyyy','dd MMMM yyyy','dd-MMM-yyyy','yy-MM-dd','yyyy-DDD','GGGG-[W]WW-E','[Q]Q yyyy','locale-short','locale-medium','locale-long','locale-full'];
  const timePresets=['h:mm A','HH:mm','HH:mm:ss','HH:mm:ss.SSS','H:mm','hh:mm a','h:mm a','hh:mm:ss a','h:mm:ss A','HH.mm','HHmm','HH:mm Z','HH:mm z','h:mm a z','locale-short','locale-medium','locale-long'];
  const tokens=/\[[^\]]*\]|yyyy|YYYY|GGGG|MMMM|MMM|MM|M|dddd|ddd|EEEE|EEE|DDD|Do|dd|DD|d|D|yy|YY|HH|H|hh|h|mm|m|ss|s|SSS|SS|S|ZZ|Z|zzzz|zzz|zz|z|WW|W|E|Q|a|A|X|x/g;
  function options(raw){const o={...defaults,...raw};o.dateFormat=String(o.dateFormat||defaults.dateFormat).slice(0,120);o.timeFormat=String(o.timeFormat||defaults.timeFormat).slice(0,120);if((o.dateLocale||o.dateTimeZone)&&!isValidLocaleTz(o.dateLocale,o.dateTimeZone)){o.dateLocale='';o.dateTimeZone='';}return o;}
  function date(value){if(value==null||value==='')return null;const d=value instanceof Date?new Date(value.getTime()):new Date(value);return Number.isFinite(d.getTime())?d:null;}
  function calendar(value){const m=typeof value==='string'&&value.match(/^(\d{4})-(\d\d)-(\d\d)$/);if(!m)return null;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?d:null;}
  function format(value,pattern,raw,kind){
    const o=options(raw),floating=kind==='date'&&calendar(value);if(kind==='date'&&typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&!floating)return '—';const d=floating||date(value);if(!d)return '—';const zone=floating?'UTC':o.dateTimeZone||undefined,locale=o.dateLocale||undefined;
    if(/^locale-(short|medium|long|full)$/.test(pattern)){const style=pattern.slice(7);return new Intl.DateTimeFormat(locale,{timeZone:zone,[kind==='time'?'timeStyle':'dateStyle']:style}).format(d);}
    const p={};intl('en-GB-u-nu-latn',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).forEach(x=>p[x.type]=x.value);
    const y=+p.year,mo=+p.month,day=+p.day,h=+p.hour,dayDate=new Date(Date.UTC(y,mo-1,day)),weekday=dayDate.getUTCDay(),ordinal=Math.round((dayDate-Date.UTC(y,0,1))/86400000)+1,thursday=new Date(dayDate);thursday.setUTCDate(day+4-(weekday||7));const wy=thursday.getUTCFullYear(),week=Math.ceil((((thursday-Date.UTC(wy,0,1))/86400000)+1)/7);
    const label=(field,length)=>()=>intl(locale,{timeZone:zone,[field]:length}).format(d),pad=(v,n=2)=>String(v).padStart(n,'0'),localStamp=Date.UTC(y,mo-1,day,h,+p.minute,+p.second),offset=Math.round((localStamp-Math.floor(d.getTime()/1000)*1000)/60000),sign=offset<0?'-':'+',off=Math.abs(offset),tz=sign+pad(Math.floor(off/60))+':'+pad(off%60),ms=pad(d.getUTCMilliseconds(),3),suffix=day%100>=11&&day%100<=13?'th':({1:'st',2:'nd',3:'rd'}[day%10]||'th');
    const tzName=length=>()=>intl(locale,{timeZone:zone,timeZoneName:length}).formatToParts(d).find(x=>x.type==='timeZoneName')?.value||'';
    const v={yyyy:pad(y,4),YYYY:pad(y,4),yy:pad(y%100),YY:pad(y%100),MMMM:label('month','long'),MMM:label('month','short'),MM:pad(mo),M:mo,dddd:label('weekday','long'),ddd:label('weekday','short'),EEEE:label('weekday','long'),EEE:label('weekday','short'),dd:pad(day),DD:pad(day),d:day,D:day,Do:day+suffix,DDD:pad(ordinal,3),HH:pad(h),H:h,hh:pad(h%12||12),h:h%12||12,mm:p.minute,m:+p.minute,ss:p.second,s:+p.second,SSS:ms,SS:ms.slice(0,2),S:ms[0],a:h<12?'am':'pm',A:h<12?'AM':'PM',Z:tz,ZZ:tz.replace(':',''),z:tzName('short'),zz:tzName('short'),zzz:tzName('short'),zzzz:tzName('long'),GGGG:wy,WW:pad(week),W:week,E:weekday||7,Q:Math.ceil(mo/3),X:Math.floor(d.getTime()/1000),x:d.getTime()};
    // Lowercase mm is a familiar month notation in a date-only custom pattern.
    if(kind==='date'&&!/[HhsSaA]/.test(pattern.replace(/\[[^\]]*\]/g,'')))v.mm=pad(mo);
    return String(pattern).replace(tokens,t=>t[0]==='['?t.slice(1,-1):String(typeof v[t]==='function'?v[t]():v[t]));
  }
  function dateText(value,raw){const o=options(raw);return format(value,o.dateFormat,o,'date');}
  function timeText(value,raw){const o=options(raw);return format(value,o.timeFormat,o,'time');}
  function dateTime(value,raw){return date(value)?dateText(value,raw)+' '+timeText(value,raw):'—';}
  function validPattern(pattern,kind){const s=String(pattern||'');if(!s.trim()||s.length>120||/[<>\r\n]/.test(s))return false;if(/^locale-(short|medium|long|full)$/.test(s))return true;return (kind==='date'?/[dDMYy]/:/[hHmsXx]/).test(s.replace(/\[[^\]]*\]/g,''));}
  return {defaults,datePresets,timePresets,options,format,date:dateText,time:timeText,dateTime,validPattern};
});
