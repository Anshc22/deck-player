  // Presentation only. Stored timestamps, date inputs and calendar keys stay ISO.
  function deckDatePrefs(){try{const stored=(typeof deckJsonCacheGet==='function')?deckJsonCacheGet('deck_date_time_v1',raw=>{try{return JSON.parse(raw||'{}')||{};}catch(e){return{};}}):{};const merged={...(stored||{}),...(typeof appSettings==='object'?appSettings:{})};return DeckDateTime.options(Object.fromEntries(Object.entries(DeckDateTime.defaults).map(([key,value])=>[key,merged[key]??value])));}catch(_){return DeckDateTime.defaults;}}
  function deckDate(value){return DeckDateTime.date(value,deckDatePrefs());}
  function deckTime(value){return DeckDateTime.time(value,deckDatePrefs());}
  function deckDateTime(value){return DeckDateTime.dateTime(value,deckDatePrefs());}
  function deckDateAuto(value,opts){return opts&&(opts.year||opts.month||opts.day||opts.weekday)?deckDateTime(value):deckTime(value);}
