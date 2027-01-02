// === shared/startup.js ===
(function(root){
  'use strict';
  const jobs=new Map(),phases=[{name:'document',at:performance.now()}],secondary=new URLSearchParams(location.search).get('deckwindow')==='panel';
  let idle=0,ready=false,closed=false;
  function mark(name){phases.push({name,at:performance.now()});}
  function ensure(id){const job=jobs.get(id);if(!job||job.state!=='waiting')return;job.state='running';const start=performance.now();try{root.DeckStartup.beforeEnsure?.();job.run();job.state='ready';}catch(error){job.state='failed';console.warn('[Deck startup] '+id,error);}finally{root.DeckStartup.afterEnsure?.();}job.ms=performance.now()-start;}
  function drain(){idle=0;if(closed)return;const next=[...jobs.values()].find(job=>job.state==='waiting'&&(!secondary||job.panels.includes(new URLSearchParams(location.search).get('panel'))));if(next)ensure(next.id);if([...jobs.values()].some(job=>job.state==='waiting'&&(!secondary||job.panels.includes(new URLSearchParams(location.search).get('panel')))))schedule();}
  function schedule(){if(idle||closed)return;idle=setTimeout(()=>{idle=0;if(root.requestIdleCallback)idle=root.requestIdleCallback(drain,{timeout:1000});else drain();},0);}
  function register(id,run,panels=[]){jobs.set(id,{id,run,panels,state:'waiting',ms:0});if(ready)schedule();}
  function all(){for(const id of jobs.keys())ensure(id);}
  // Capture runs before application actions, so deferred menu/settings hooks
  // are installed before the original action reads them.
  const action=event=>{if(event.target.closest?.('#settingsBtn,#settingsModal,#moreMenu,#moreBtn,#palette,#paletteModal,#paletteBtn'))all();};
  document.addEventListener('pointerdown',action,true);document.addEventListener('click',action,true);
  document.addEventListener('pointerover',event=>{if(event.target.closest?.('.lg-head,.fav-group-label,#favChips,.section-preview'))ensure('preview-tools');},{capture:true,passive:true});
  document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||/^F\d+$/.test(event.key)||event.key.length===1&&!event.target.matches?.('input,textarea,[contenteditable="true"]'))all();},true);
  function expose(id,target,names){for(const name of names)if(!target[name]){const proxy=function(){ensure(id);if(target[name]===proxy)throw Error('Tool could not load: '+id);return target[name].apply(this,arguments);};target[name]=proxy;}}
  root.DeckStartup={register,ensure,all,expose,mark,ready(){if(ready)return;ready=true;mark('first-usable-frame');schedule();},stats:()=>({secondary,ready,phases:phases.slice(),features:[...jobs.values()].map(({id,state,ms})=>({id,state,ms}))})};
  root.addEventListener('pagehide',()=>{closed=true;clearTimeout(idle);root.cancelIdleCallback?.(idle);jobs.clear();},{once:true});
})(window);

;
// === shared/lazy-loader.js ===
'use strict';
// On-demand script loader for heavy, rarely-opened renderer modules.
// Modules live in renderer/src/lazy/<name>.js, are validated & copied by
// scripts/build-renderer.js into renderer/shared/lazy/<name>.js, and are
// minified alongside deck.min.js during packaging.
(function (root) {
  const factories = Object.create(null);
  const instances = Object.create(null);
  const inflight = Object.create(null);

  function register(name, factory) {
    if (!name || typeof factory !== 'function') return;
    factories[String(name)] = factory;
  }

  const baseUrl = (() => {
    try {
      const cur = document.currentScript && document.currentScript.src;
      if (cur) return new URL('./lazy/', cur).href;
    } catch (_) {}
    return '/shared/lazy/';
  })();

  function loadScript(name) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = baseUrl + encodeURIComponent(name) + '.js';
      s.async = true;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { s.remove(); } catch (_) {}
        reject(new Error('Timed out loading lazy module: ' + name));
      }, 15000);
      s.onload = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      s.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { s.remove(); } catch (_) {}
        reject(new Error('Failed to load lazy module: ' + name));
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  async function load(name, ctx) {
    const key = String(name || '');
    if (!key) throw new Error('Lazy module name required');
    if (instances[key]) return instances[key];
    if (!inflight[key]) {
      inflight[key] = (async () => {
        if (!factories[key]) await loadScript(key);
        const fn = factories[key];
        if (typeof fn !== 'function') throw new Error('Lazy module did not register: ' + key);
        const api = fn(ctx || {});
        instances[key] = api || {};
        return instances[key];
      })().catch((err) => {
        delete inflight[key];
        throw err;
      });
    }
    return inflight[key];
  }

  function isLoaded(name) { return !!instances[String(name || '')]; }
  function loaded() { return Object.keys(instances); }

  const DeckLazy = { register, load, isLoaded, loaded };
  root.DeckLazy = DeckLazy;
  try {
    root.__deck25 = Object.assign(root.__deck25 || {}, {
      lazyLoaded: () => loaded(),
      lazyIsLoaded: (n) => isLoaded(n),
    });
  } catch (_) {}
})(typeof window !== 'undefined' ? window : globalThis);

;
// === shared/state-machine.js ===
// Deck state-machine kernel.
//
// One tiny, dependency-free authority for state that used to be spread across
// booleans, timers, CSS classes and ad-hoc deletes. It is intentionally
// boring: declarative states, guarded transitions, state-owned timers, an
// introspection registry and a DOM mirror. No framework, no build step.
//
// Loaded by the renderer (window.DeckStateMachines) and required by the main
// process (module.exports) so both sides describe state the same way.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckStateMachines = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const VERSION = 1;
  const MAX_EVENTS = 500;
  const MAX_HISTORY = 40;
  const MAX_CONTEXT_ARRAY = 12;
  const scope = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {});
  const registry = new Map();
  const subscribers = new Set();
  const events = [];
  let eventSeq = 0;

  const isFn = value => typeof value === 'function';
  const asList = value => Array.isArray(value) ? value : value == null ? [] : [value];

  function safeValue(value, depth = 0) {
    if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
    if (typeof value === 'string') return value.length > 240 ? value.slice(0, 237) + '…' : value;
    if (typeof value === 'function') return '[function]';
    if (depth >= 2) return '[object]';
    if (value && typeof value === 'object' && typeof value.nodeType === 'number') return '[element]';
    if (Array.isArray(value)) return value.slice(0, MAX_CONTEXT_ARRAY).map(item => safeValue(item, depth + 1));
    try {
      const out = {};
      for (const key of Object.keys(value).slice(0, 24)) out[key] = safeValue(value[key], depth + 1);
      return out;
    } catch (_) { return '[unreadable]'; }
  }

  function normalizeTransition(value, stateNames, machineId, stateName, eventName) {
    const rows = asList(value).map(row => {
      const raw = typeof row === 'string' ? { to: row } : row;
      if (!raw || typeof raw !== 'object' || !raw.to) throw Error(machineId + ': ' + stateName + '.' + eventName + ' needs a target state');
      if (!stateNames.has(raw.to)) throw Error(machineId + ': ' + stateName + '.' + eventName + ' targets unknown state "' + raw.to + '"');
      if (raw.guard != null && !isFn(raw.guard)) throw Error(machineId + ': ' + stateName + '.' + eventName + ' guard must be a function');
      if (raw.assign != null && !isFn(raw.assign)) throw Error(machineId + ': ' + stateName + '.' + eventName + ' assign must be a function');
      if (raw.run != null && !isFn(raw.run)) throw Error(machineId + ': ' + stateName + '.' + eventName + ' run must be a function');
      return { to: raw.to, guard: raw.guard || null, assign: raw.assign || null, run: raw.run || null, label: String(raw.label || '') };
    });
    if (!rows.length) throw Error(machineId + ': ' + stateName + '.' + eventName + ' has no transitions');
    return rows;
  }

  function normalize(config) {
    if (!config || typeof config !== 'object') throw Error('State machine config is required');
    const id = String(config.id || '').trim();
    if (!id) throw Error('State machine needs an id');
    const states = config.states;
    if (!states || typeof states !== 'object' || Array.isArray(states)) throw Error(id + ': states must be an object');
    const stateNames = new Set(Object.keys(states));
    if (!stateNames.size) throw Error(id + ': at least one state is required');
    const initial = String(config.initial || Object.keys(states)[0]);
    if (!stateNames.has(initial)) throw Error(id + ': initial state "' + initial + '" is not declared');
    const start = config.state == null ? initial : String(config.state);
    if (!stateNames.has(start)) throw Error(id + ': starting state "' + start + '" is not declared');
    const normalized = new Map();
    for (const [name, raw] of Object.entries(states)) {
      const def = raw && typeof raw === 'object' ? raw : {};
      const on = new Map();
      for (const [event, value] of Object.entries(def.on || {})) on.set(String(event), normalizeTransition(value, stateNames, id, name, event));
      let after = null;
      if (def.after) {
        const delay = def.after.delay;
        if (!isFn(delay) && !Number.isFinite(Number(delay))) throw Error(id + ': ' + name + '.after.delay must be a number or function');
        if (def.after.to && !stateNames.has(def.after.to)) throw Error(id + ': ' + name + '.after targets unknown state "' + def.after.to + '"');
        if (def.after.run != null && !isFn(def.after.run)) throw Error(id + ': ' + name + '.after.run must be a function');
        after = { delay, to: def.after.to || null, run: def.after.run || null };
      }
      normalized.set(name, {
        label: String(def.label || name),
        description: String(def.description || ''),
        final: !!def.final,
        on,
        after,
        onEnter: isFn(def.onEnter) ? def.onEnter : null,
        onExit: isFn(def.onExit) ? def.onExit : null
      });
    }
    const final = new Set(asList(config.final).map(String));
    for (const [name, def] of normalized) if (def.final) final.add(name);
    for (const name of final) if (!stateNames.has(name)) throw Error(id + ': final state "' + name + '" is not declared');
    const context = isFn(config.context) ? config.context : () => ({ ...(config.context || {}) });
    return {
      id,
      label: String(config.label || id),
      owner: String(config.owner || ''),
      docs: String(config.docs || ''),
      initial,
      start,
      states: normalized,
      final,
      context,
      clock: config.clock || null,
      onTransition: isFn(config.onTransition) ? config.onTransition : null,
      onIllegal: isFn(config.onIllegal) ? config.onIllegal : null
    };
  }

  function defaultClock() {
    return {
      now: () => Date.now(),
      setTimeout: (fn, ms) => scope.setTimeout(fn, ms),
      clearTimeout: id => scope.clearTimeout(id)
    };
  }

  function describeState(def) {
    const events = [...def.on.keys()];
    return { label: def.label, description: def.description, final: def.final, events };
  }

  function create(config) {
    const def = normalize(config);
    const clock = { ...defaultClock(), ...(def.clock || {}) };
    if (def.clock && def.clock.now) clock.now = def.clock.now;
    let state = def.start;
    let previous = null;
    let since = clock.now();
    let context = isFn(def.context) ? { ...(def.context() || {}) } : { ...(def.context || {}) };
    let timer = null;
    let destroyed = false;
    let transitions = 0;
    const history = [];
    const watchers = new Set();

    function record(row) {
      const entry = { seq: ++eventSeq, at: clock.now(), machine: def.id, ...row };
      events.push(entry);
      if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
      return entry;
    }

    function snapshot() {
      return {
        id: def.id,
        label: def.label,
        owner: def.owner,
        docs: def.docs,
        state,
        previous,
        since,
        ageMs: Math.max(0, clock.now() - since),
        final: def.final.has(state),
        transitions,
        context: safeValue(context, 0),
        history: history.slice(-12)
      };
    }

    function notify(entry) {
      const snap = snapshot();
      if (entry.type === 'transition' || entry.type === 'illegal') {
        for (const fn of watchers) {
          try { fn(snap, entry); } catch (_) { /* a viewer must never break a transition */ }
        }
        for (const fn of subscribers) {
          try { fn(snap, entry); } catch (_) { /* global viewers are isolated too */ }
        }
        try { def.onTransition?.(snap, entry); } catch (_) {}
        try {
          if (scope.dispatchEvent && typeof scope.CustomEvent === 'function') {
            scope.dispatchEvent(new scope.CustomEvent('deck-machines', { detail: { snapshot: snap, event: entry } }));
          }
        } catch (_) {}
      }
    }

    function illegal(eventName, payload, reason) {
      const entry = record({ type: 'illegal', event: String(eventName), state, reason });
      try { def.onIllegal?.(snapshot(), eventName, reason); } catch (_) {}
      notify(entry);
      return { ok: false, changed: false, illegal: true, state, previous, reason, event: String(eventName) };
    }

    function clearTimer() {
      if (timer == null) return;
      try { clock.clearTimeout(timer); } catch (_) {}
      timer = null;
    }

    function resolve(eventName) {
      const current = def.states.get(state);
      if (!current) return null;
      return current.on.get(eventName) || current.on.get('*') || null;
    }

    function choose(rows, payload) {
      for (const row of rows) {
        if (!row.guard) return row;
        try { if (row.guard(context, payload) !== false) return row; } catch (_) { /* a broken guard blocks the row */ }
      }
      return null;
    }

    function applyAssign(row, payload, eventName) {
      if (!row?.assign) return;
      let next;
      try { next = row.assign(context, payload, eventName); } catch (_) { return; }
      if (next && typeof next === 'object' && !Array.isArray(next)) context = { ...context, ...next };
    }

    function enter(nextState, entry, payload, eventName, changed) {
      const from = state;
      const fromDef = def.states.get(from);
      try { fromDef?.onExit?.(context, payload, eventName); } catch (_) {}
      clearTimer();
      previous = from;
      state = nextState;
      since = clock.now();
      transitions++;
      history.push({ from, to: nextState, event: eventName, at: since });
      if (history.length > MAX_HISTORY) history.shift();
      const nextDef = def.states.get(nextState);
      try { nextDef?.onEnter?.(context, payload, eventName, from); } catch (_) {}
      armTimer(nextState, nextDef);
      entry.from = from;
      entry.to = nextState;
      entry.changed = changed;
      entry.state = nextState;
      notify(entry);
      return { ok: true, changed, state: nextState, previous: from, context: safeValue(context), event: eventName };
    }

    function armTimer(stateName, stateDef) {
      const after = stateDef?.after;
      if (!after || destroyed) return;
      let delay;
      try { delay = isFn(after.delay) ? Number(after.delay(context)) : Number(after.delay); } catch (_) { delay = NaN; }
      if (!Number.isFinite(delay) || delay < 0) return;
      timer = clock.setTimeout(() => {
        timer = null;
        if (destroyed || state !== stateName) return;
        record({ type: 'timer', event: 'AFTER', state });
        let proceed = true;
        try { if (after.run) proceed = after.run(context, api) !== false; } catch (error) {
          record({ type: 'error', event: 'AFTER', state, reason: String(error?.message || error) });
          proceed = false;
        }
        if (destroyed || !proceed || !after.to) return;
        // The timer's own transition is indistinguishable from a user event
        // unless the payload says so; the payload keeps that distinction.
        const entry = record({ type: 'transition', event: 'AFTER' });
        enter(after.to, entry, { after: true, at: clock.now() }, 'AFTER', after.to !== state);
      }, delay);
      timer?.unref?.();
    }

    function send(eventName, payload) {
      const name = String(eventName || '');
      if (destroyed) return { ok: false, changed: false, illegal: true, state, previous, reason: 'destroyed', event: name };
      const rows = resolve(name);
      if (!rows) return illegal(name, payload, 'no transition from ' + state + ' for ' + name);
      const row = choose(rows, payload);
      if (!row) return illegal(name, payload, 'guard rejected ' + name + ' from ' + state);
      const from = state;
      applyAssign(row, payload, name);
      const entry = record({ type: 'transition', event: name });
      return enter(row.to, entry, payload, name, row.to !== from);
    }

    function can(eventName, payload) {
      if (destroyed) return false;
      const rows = resolve(String(eventName || ''));
      return !!rows && !!choose(rows, payload);
    }

    const api = {
      id: def.id,
      label: def.label,
      owner: def.owner,
      docs: def.docs,
      get state() { return state; },
      get previous() { return previous; },
      get since() { return since; },
      get context() { return context; },
      get final() { return def.final.has(state); },
      get destroyed() { return destroyed; },
      get transitions() { return transitions; },
      states: () => [...def.states.keys()],
      describe: () => Object.fromEntries([...def.states].map(([name, value]) => [name, describeState(value)])),
      can,
      send,
      matches: (...names) => names.flat().includes(state),
      on(fn) {
        if (!isFn(fn)) return () => {};
        watchers.add(fn);
        return () => watchers.delete(fn);
      },
      snapshot,
      setContext(patch) {
        if (!destroyed && patch && typeof patch === 'object' && !Array.isArray(patch)) context = { ...context, ...patch };
        return snapshot();
      },
      reset() {
        clearTimer();
        const from = state;
        const fromDef = def.states.get(from);
        const resetPayload = { event: 'RESET', at: clock.now() };
        try { fromDef?.onExit?.(context, resetPayload, 'RESET'); } catch (_) {}
        previous = from;
        state = def.initial;
        since = clock.now();
        context = isFn(def.context) ? { ...(def.context() || {}) } : { ...(def.context || {}) };
        history.push({ from, to: state, event: 'RESET', at: since });
        if (history.length > MAX_HISTORY) history.shift();
        try { def.states.get(state)?.onEnter?.(context, resetPayload, 'RESET', from); } catch (_) {}
        armTimer(state, def.states.get(state));
        const entry = record({ type: 'transition', event: 'RESET', from, to: state, changed: from !== state, state });
        notify(entry);
        return snapshot();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearTimer();
        watchers.clear();
        if (registry.get(def.id) === api) registry.delete(def.id);
        record({ type: 'destroy', state });
      }
    };

    if (registry.has(def.id)) {
      // Dynamic machines must derive ids from their owner (slot, job, window).
      // A duplicate is a programming error, but never take over the old one.
      let suffix = 2;
      while (registry.has(def.id + '#' + suffix)) suffix++;
      def.id = def.id + '#' + suffix;
      api.id = def.id;
    }
    registry.set(def.id, api);
    record({ type: 'create', state, initial: def.initial });
    armTimer(state, def.states.get(state));
    return api;
  }

  function get(id) { return registry.get(String(id)) || null; }
  function list() { return [...registry.values()].map(machine => machine.snapshot()).sort((a, b) => a.id.localeCompare(b.id)); }
  function drop(id) { const machine = get(id); if (machine) machine.destroy(); return !!machine; }
  function subscribe(fn) {
    if (!isFn(fn)) return () => {};
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  }
  function log(limit = 80) { return events.slice(-Math.max(1, Math.min(MAX_EVENTS, Number(limit) || 80))); }
  function report() {
    return { version: VERSION, at: Date.now(), machines: list(), events: log(120) };
  }
  function mirror(machine, element, options = {}) {
    if (!machine || !element || typeof element.setAttribute !== 'function') return () => {};
    const attribute = String(options.attribute || 'data-state');
    const busy = new Set(asList(options.busy).map(String));
    const paint = snap => {
      if (options.connected && !options.connected(element)) return;
      try {
        element.setAttribute(attribute, snap.state);
        if (snap.final) element.setAttribute('data-final', 'true');
        else if (element.removeAttribute) element.removeAttribute('data-final');
        if (options.busy) element.setAttribute('aria-busy', busy.has(snap.state) ? 'true' : 'false');
        if (options.title) element.setAttribute('title', String(options.title(snap)));
        if (options.text) element.textContent = String(options.text(snap));
        if (options.className) element.className = String(options.className(snap));
      } catch (_) {}
    };
    paint(machine.snapshot());
    const off = machine.on(paint);
    return () => { off(); try { if (element.removeAttribute) element.removeAttribute(attribute); } catch (_) {} };
  }

  return { VERSION, create, get, list, drop, subscribe, log, report, mirror, safeValue };
});

;
// === shared/state-machine-catalog.js ===
// Canonical machine definitions + the inventory of every implicit state
// machine found in Deck. Definitions are pure data: no DOM, no Electron, no
// side effects, so the renderer and the main process can share them and tests
// can validate them without launching the app.
//
// `machines` holds the machines that are now explicit and authoritative.
// `inventory` records the rest so an agent can find, prioritise and migrate
// them without re-reading 300 files. Keep `status` honest: only machines whose
// transitions actually go through DeckStateMachines are `explicit`.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckStateMachineCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const RESET_YT = () => ({ attempts: 0, code: null, reason: '', frame: null, slot: -1, id: '' });

  // A YouTube slot moves through embed -> bounded retry -> page player or a
  // stable recovery card. `attempts` lives in context, never in a timer field.
  const youtubeEmbed = {
    id: 'youtube.embed',
    label: 'YouTube embed recovery',
    owner: 'renderer/src/js/34-youtube-page-fallback.js',
    docs: 'One machine per slot owner. ERROR is classified once into a numeric code; strings from the watchdog are accepted too. RETRY is bounded to two attempts; owner-blocked failures continue in the page player; BLOCK keeps the recovery card until an explicit reset.',
    initial: 'embed',
    context: RESET_YT,
    final: ['blocked'],
    states: {
      embed: {
        label: 'Embedded player',
        description: 'The YouTube iframe is the current player.',
        on: {
          RETRY: {
            to: 'retrying',
            assign: (ctx, payload) => ({ ...ctx, attempts: ctx.attempts + 1, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, frame: payload?.frame ?? ctx.frame, slot: payload?.slot ?? ctx.slot, id: payload?.id || ctx.id })
          },
          BLOCK: {
            to: 'blocked',
            assign: (ctx, payload) => ({ ...ctx, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, frame: payload?.frame ?? ctx.frame, attempts: Number.isFinite(payload?.attempts) ? payload.attempts : ctx.attempts })
          },
          RESET: { to: 'embed', assign: RESET_YT }
        }
      },
      retrying: {
        label: 'Retrying embedded player',
        description: 'A bounded retry timer owns the next rebuild; leaving the state clears it.',
        on: {
          RETRIED: { to: 'embed' },
          BLOCK: {
            to: 'blocked',
            assign: (ctx, payload) => ({ ...ctx, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, attempts: Number.isFinite(payload?.attempts) ? payload.attempts : ctx.attempts })
          },
          RESET: { to: 'embed', assign: RESET_YT }
        },
        // 800 ms after the first failure, 2 s after the second. The renderer
        // attaches `run` to rebuild the iframe; the definition stays pure.
        after: { delay: ctx => ctx.attempts <= 1 ? 800 : 2000, to: 'embed' }
      },
      blocked: {
        label: 'Recovery exhausted',
        description: 'Two retries failed, or the owner refuses embeds and the page player was unavailable.',
        final: true,
        on: { RESET: { to: 'embed', assign: RESET_YT } }
      }
    }
  };

  // The persisted state string stays the job's public state (renderers and
  // jobs.json depend on it). The machine adds legal transitions and one
  // authority for every write.
  const transcriptionJob = {
    id: 'transcription.job',
    label: 'Transcription job',
    owner: 'main-modules/transcription.js',
    docs: 'queued -> preparing -> transcribing -> complete. Pause, cancel and failure are recoverable; complete is terminal. Every job.state write in TranscriptionService goes through this machine.',
    initial: 'queued',
    context: () => ({ engine: '', phase: '' }),
    final: ['complete'],
    states: {
      queued: {
        label: 'Queued',
        on: {
          BEGIN: { to: 'preparing', assign: (ctx, p) => ({ ...ctx, phase: p?.phase || 'Preparing audio' }) },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      preparing: {
        label: 'Preparing',
        on: {
          PREPARE: { to: 'preparing' },
          TRANSCRIBE: { to: 'transcribing' },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      transcribing: {
        label: 'Transcribing',
        on: {
          PREPARE: { to: 'preparing' },
          TRANSCRIBE: { to: 'transcribing' },
          COMPLETE: { to: 'complete' },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      paused: {
        label: 'Paused',
        on: { RESUME: { to: 'queued' }, RECOVER: { to: 'queued' }, CANCEL: { to: 'canceled' }, INTERRUPT: { to: 'paused' } }
      },
      canceled: {
        label: 'Canceled',
        description: 'In Deck, Cancel is a labelled pause: completed sections stay resumable.',
        on: { RESUME: { to: 'queued' }, RECOVER: { to: 'queued' } }
      },
      failed: {
        label: 'Needs attention',
        on: { RESUME: { to: 'queued' } }
      },
      complete: {
        label: 'Transcript ready',
        final: true,
        on: {}
      }
    }
  };

  const legacyTranscription = { done: 'complete', complete: 'complete', error: 'failed', failed: 'failed', cancelled: 'canceled', canceled: 'canceled', queued: 'queued', preparing: 'preparing', transcribing: 'transcribing', paused: 'paused' };
  function normalizeTranscriptionState(value) {
    return legacyTranscription[String(value || '')] || 'paused';
  }

  // Every machine found by the state audit. `risk` is user-visible damage x
  // likelihood, not code size. `status` flips to `explicit` only when all of
  // its writes go through DeckStateMachines.
  const inventory = [
    { id: 'player.transport', label: 'Slot transport / play-pause', area: 'playback', risk: 'critical', status: 'implicit', owner: 'renderer/src/js/17-shortcuts-changelog-logs.js:162', note: 'pausedGlobal + per-slot userPaused + bwPaused + DOM aria + Space handlers; a load during a global pause autoplays.' },
    { id: 'queue.advance', label: 'Queue advance / autoplay offer', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/06-slot-quality-bandwidth-popup.js:443', note: 'ytQueueIndex written in 50 places; no re-entrancy token; a background ended can hijack the active slot.' },
    { id: 'youtube.embed', label: 'YouTube embed error -> retry -> page player', area: 'playback', risk: 'high', status: 'explicit', owner: 'renderer/src/js/34-youtube-page-fallback.js', note: 'Adopted. Also fixes watchdog string reasons being read as numeric error codes.' },
    { id: 'sleep.timer', label: 'Sleep timers (minute, at-end, idle, fade, per-slot)', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/82-sleep-fade.js:36', note: 'An unhooked timeout can fire after cancel/re-arm; fade leaves volume at 0; atEnd can be entered on a closed slot.' },
    { id: 'health.watchdog', label: 'Slot health watchdog', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/16-health-watchdog.js:2', note: 'Dismiss now exits to dismissed and suppresses reprobes; five badge writers and the shared attempts budget remain.' },
    { id: 'youtube.clock', label: 'YouTube playback clock', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/54-playback-pack.js:16', note: 'PB.yt and slot.ytTime are written by two message handlers; reading position mutates state.' },
    { id: 'resume.point', label: 'Resume / continue-watching', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/10-resume-oauth-local-files.js:56', note: 'Many writers, last-write-wins; a 3 s poll can overwrite a newer seek.' },
    { id: 'ad.mute', label: 'Ad mute / background mute', area: 'playback', risk: 'medium', status: 'implicit', owner: 'main-modules/player-ads.js:49', note: 'Renderer _bgMuted and main userMute can outlive the slot.' },
    { id: 'native.session', label: 'Native (mpv) session', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/254-native-playback.js:1', note: 'Start/return spans awaits; a late start overwrites play intent; failed starts leave requests behind.' },
    { id: 'quality.ladder', label: 'Quality ladder / recovery', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/264-quality-recovery.js:1', note: 'Readers mutate the recovery clock; _qCap is shared by the ladder and pool cap.' },
    { id: 'seek.gesture', label: 'Seek gesture / undo history', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/222-playback-tools.js:16', note: '1.5 s suppression window vs 2 s arm; a slow seek loses its undo entry.' },
    { id: 'continuity.grid', label: 'Grid shrink / stream continuity', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/238-stream-continuity.js:2', note: 'One module boolean + one owner pointer valid only during a synchronous build.' },
    { id: 'connectivity.net', label: 'Connectivity / online grace', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/01-core-state-settings.js:244', note: 'Three different grace windows for the same "online" claim.' },
    { id: 'player.version', label: 'Player update check', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/126-player-update.js:6', note: 'A single busy boolean returns a stale result.' },
    { id: 'player.chrome', label: 'Slot popup / menu chrome', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/111-player-chrome.js:346', note: 'Popup identity spread over DOM nodes and a 700 ms swallow timestamp.' },
    { id: 'player.cursor', label: 'Fullscreen cursor idle', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/110-player-extras.js:12', note: 'Timer + body class with re-arm logic duplicated in three listeners.' },

    { id: 'transcription.job', label: 'Transcription job lifecycle', area: 'jobs', risk: 'high', status: 'explicit', owner: 'main-modules/transcription.js', note: 'Adopted. Persisted state strings are unchanged; transitions and terminality are now enforced.' },
    { id: 'download.job', label: 'Offline download job', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/offline-dl.js:22', note: 'Cancel is a flag, not an abort; stalled fetch stays downloading; no concurrency cap; memory-only jobs.' },
    { id: 'torrent.automation', label: 'Torrent finish/pause automation', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/torrent-automation.js:12', note: 'Persisted pause list is cleared before qBittorrent acknowledges resume; errors are swallowed.' },
    { id: 'notification.lifecycle', label: 'Notification popup lifecycle', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/notification-windows.js:36', note: 'ready/presented/interacting/remaining tuple; a missed resume can freeze a notice forever.' },
    { id: 'torrent.search', label: 'Torrent search / add pipeline', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/torrent-browser.js:352', note: 'Trimming can delete the newest running job; cancel never clears running.' },
    { id: 'torrent.stream', label: 'Torrent stream tokens', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/torrent-stream.js:64', note: 'One-shot lease, server restart invalidates URLs, stop is advisory while owners exist.' },
    { id: 'engine.install', label: 'Offline engine install lock', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/transcription-engine.js:69', note: 'Wait loop has no timeout; lock is cross-process but progress is not shared.' },
    { id: 'ai.protocol', label: 'AI protocol / vision / allowance', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/90-ai-suite.js:220', note: 'Format incumbent is never invalidated; vision-off is session-global; serial image fetch has no failure cache.' },
    { id: 'ai.usage', label: 'AI request ledger', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/ai-usage.js:21', note: 'A missed finish leaves an active request forever.' },
    { id: 'transcription.ui', label: 'Transcription dialog mirror', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/212-local-transcription.js:5', note: 'Web job flags live on a module singleton and survive a dialog close.' },
    { id: 'live.chat', label: 'Live chat reader connection', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/47-live-chat-merged.js:13', note: 'Old sockets schedule a second open; error state is shown while retrying.' },
    { id: 'history.ai', label: 'AI classification batch', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/186-history-stats.js:3', note: 'resolving has no finally; one throw disables enrichment for the session.' },
    { id: 'chat.worker', label: 'Chat-log worker', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/chat-logs.js:8', note: '30 s timeout rejects all pending; quit can miss a flush.' },
    { id: 'shared.work', label: 'Shared work worker', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/shared-work.js:10', note: 'A timeout drops the worker and every job with it.' },
    { id: 'async.writes', label: 'Async file write tails', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/async-writes.js:4', note: 'A hung fs write blocks quit forever.' },
    { id: 'session.snapshot', label: 'Session snapshot write', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/session-state.js:6', note: 'A kill mid-write leaves a .tmp with no startup sweep.' },
    { id: 'torrent.health', label: 'Torrent health sampling', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/torrent-health.js:6', note: '1.5 s debounce has no quit flush.' },
    { id: 'torrent.client', label: 'qBittorrent session', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/torrent-client.js:6', note: 'Only 403 triggers re-login; an HTML 200 ban page looks like success.' },
    { id: 'helper.install', label: 'Helper install lock', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/web-resolve.js:88', note: 'One shared promise for every op; Remove during Install resolves the install.' },
    { id: 'ai.usage.ui', label: 'AI usage dialog refresh', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/239-ai-usage.js:17', note: 'A busy that never clears stops the ticker.' },
    { id: 'allowance.panel', label: 'Provider allowance panel', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/244-provider-allowance.js:10', note: 'Updates are dropped while busy; failures are cached for 60 s.' },
    { id: 'download.continuity', label: 'Download handoff', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/253-download-continuity.js:2', note: 'Two binds can half-persist.' },

    { id: 'vod.browser', label: 'VOD browser', area: 'ui', risk: 'critical', status: 'implicit', owner: 'renderer/src/js/39-vod-browser.js:20', note: 'Open is only a CSS class; loading and pressId can stay true forever; filters have two sources of truth.' },
    { id: 'chapters.inline', label: 'Inline chapter panel', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/255-chapter-browser.js:46', note: 'state.stale is never set true but gates Retry; pool.running can go negative; the panel rebinds to the active slot.' },
    { id: 'chapters.window', label: 'Chapter pop-out bridge', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/270-chapter-window.js:2', note: 'Un-guarded status can re-detach after docking; one close reason slot; old window survives a replacement.' },
    { id: 'vod.history', label: 'VOD back/forward history', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/274-vod-navigation.js:2', note: 'searchPlatform is not captured; rapid presses are dropped; Back can reopen a closed panel.' },
    { id: 'settings.save', label: 'Settings save / commit / review', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/01e-settings-save.js:4', note: 'Any deckWarn during the save window fails an unrelated save; Undo can report success against an already-running save.' },
    { id: 'multiview', label: 'Multiview latency / shield / groups / audio', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/163-multiview-sync.js:110', note: 'AF.pending deadlock; one global group lock; stale group last-state after a media change.' },
    { id: 'panels.detached', label: 'Detached panel windows', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/52-panel-windows.js:117', note: 'saveQueue is a no-op in panels; slot mirror ignores mute/label; debounce can starve a repaint.' },
    { id: 'website.slot', label: 'Website slot', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/187-website-slot.js:143', note: 'Late guest events can rewrite the wrong slot; three notice flags; restoreSent is one-shot.' },
    { id: 'menu.exclusive', label: 'Menu exclusivity', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/172-menu-exclusive.js:85', note: 'A native select carve-out can suppress the next outside press.' },
    { id: 'watch.room', label: 'Watch-together room', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/148-social-watch.js:8', note: 'A failed connection leaves WT.room set; closing the dialog does not leave the room.' },
    { id: 'settings.shell', label: 'Settings shell / collapse', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/102-settings-shell.js:82', note: 'Collapse is dead by design collision; pinned selection can jump to the first section.' },
    { id: 'tooltip.preview', label: 'Tooltip + hover preview', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/shared/tooltips.js:125', note: 'A teardown throw orphans a preview; body-wide observer hides tips on unrelated class changes.' },
    { id: 'pin.mini', label: 'Pin / mini / live status', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/05-pin-mini-live-refresh.js:3', note: 'Out-of-order async paint can invert the icon; live check lock has no timeout.' },
    { id: 'onboarding', label: 'Onboarding + import wizard', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/190-pack-new2.js:1040', note: 'Backdrop dismissal does not mark the tour done; step is a closure.' },
    { id: 'workspace.switch', label: 'Workspace switch / expand', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/224-workspaces-references.js:2', note: 'A busy switch reports success; fire-and-forget seek intervals race the new workspace.' },
    { id: 'palette.mirror', label: 'Palette <-> More-menu mirror', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/146-menu-palette-parity.js:133', note: 'Append-only membership; index-based restore can permute.' }
  ];

  const byId = new Map(inventory.map(row => [row.id, row]));
  function find(id) { return byId.get(String(id)) || null; }
  function explicitIds() { return inventory.filter(row => row.status === 'explicit').map(row => row.id); }
  function gaps(risk) { return inventory.filter(row => row.status !== 'explicit' && (!risk || row.risk === risk)); }

  return { machines: { youtubeEmbed, transcriptionJob }, inventory, find, explicitIds, gaps, normalizeTranscriptionState };
});

;
// === shared/history-core.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckHistoryCore=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
// Pure aggregation kernel shared by the background worker and deterministic QA.
function model(input,options){
 const HS_DAY=86400000;let hsIdentityMemo=null;
 const hsMs=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):0;
 const hsDay=at=>{const d=new Date(at);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const hsOrdinal=day=>{const a=String(day).split('-').map(Number);return Date.UTC(a[0],a[1]-1,a[2])/HS_DAY;};
 const hsDate=day=>{const a=String(day).split('-').map(Number);return new Date(a[0],a[1]-1,a[2]);};
 const deckHist={days:input.days},hsEntries=day=>input.entries[day]||[];
 const hsAiMode=()=>input.ai,hsAiEntryKey=e=>e?.aiKey||e?.mediaKey||'';
 const hsAiPath=key=>input.paths[key]||[],hsAiGroupName=key=>hsAiPath(key).join(' \u203a ');
 const localStorage={getItem:()=>input.aiLevel},deckVinfoGet=url=>input.uploads[url]?{pubMs:input.uploads[url]}:null;
 const deckWatchSnapshot=()=>input.finished,deckWatchInfo=url=>({done:!!input.finished[url]}),deckWarn=()=>{};
  function calculate(options) {
    const priorMemo=hsIdentityMemo;hsIdentityMemo=new Map();try{
    const o=options||{},today=hsDay(o.now||Date.now()),allDays=Object.keys(deckHist.days||{}).filter(k=>/^\d{4}-\d\d-\d\d$/.test(k)).sort();
    const selected=o.days&&o.days.length?new Set(o.days):null,selection=selected?Array.from(selected).sort():[];
    const from=selection[0]||o.from||allDays[0]||today,to=selection.at(-1)||o.to||today;
    const keys=allDays.filter(k=>k>=from&&k<=to&&(!selected||selected.has(k))),q=String(o.q||'').trim().toLowerCase();
    let entries=[];keys.forEach(k=>entries.push(...hsEntries(k)));
    entries=entries.filter(e=>(!o.plat||o.plat==='all'||e.plat===o.plat)&&(!q||(e._searchText||(e.name+' '+e.title+' '+e.url).toLowerCase()).includes(q)));
    const mode=['active','audible'].includes(o.mode)?o.mode:'all',attention={allMs:0,activeMs:0,audibleMs:0,classifiedMs:0,unclassifiedMs:0};
    entries.forEach(e=>{attention.allMs+=e.ms;attention.activeMs+=Math.min(e.ms,hsMs(e.attention?.active?.ms));attention.audibleMs+=Math.min(e.ms,hsMs(e.attention?.audible?.ms));attention.classifiedMs+=Math.min(e.ms,hsMs(e.attention?.coveredMs));});
    attention.unclassifiedMs=attention.allMs-attention.classifiedMs;
    if(mode!=='all')entries=entries.map(e=>Object.assign({},e,{ms:0,hours:{},categories:{},sessions:{},typeMs:{},estimatedMs:0},e.attention?.[mode]||{})).filter(e=>e.ms>0);
    const groups=new Map(),streams=new Map(),days={},byPlat={},byType={},hours=Array(24).fill(0),categories={},sessions=new Map();
    const aiOn=o.ai!=null?!!o.ai:hsAiMode(),aiWaiting=new Set();
    let total=0,legacyMs=0,estimatedMs=0,wallMs=0;const wallDays={};
    entries.forEach(e=>{
      total+=e.ms;days[e.day]=hsMs(days[e.day])+e.ms;byPlat[e.plat]=hsMs(byPlat[e.plat])+e.ms;
      Object.entries(e.typeMs||{[e.type]:e.ms}).forEach(([type,ms])=>{byType[type]=hsMs(byType[type])+hsMs(ms);});
      if(e.legacy)legacyMs+=e.ms;estimatedMs+=hsMs(e.estimatedMs);
      // AI categories regroup every item; until an item is classified it stays
      // in its channel group.
      const aiLevel=o.aiLevel||localStorage.getItem('deck_hist_ai_level')||'subtopic';
      const aiKey=hsAiEntryKey(e),cat=aiOn&&aiKey?hsAiGroupName(aiKey,aiLevel):'';
      if(aiOn&&!cat&&aiKey)aiWaiting.add(aiKey);
      const gk=cat?'cat:'+cat.toLowerCase():e.key;
      let g=groups.get(gk);if(!g){g=cat?{key:gk,name:cat,url:'',known:true,ai:true,plat:e.plat,plats:new Set(),folderPath:'',ms:0,days:new Set(),streams:new Map(),first:e.day,last:e.day}:{key:e.key,name:e.name,url:e.channelUrl,known:e.known,plat:e.plat,plats:new Set(),folderPath:e.folderPath||'',ms:0,days:new Set(),streams:new Map(),first:e.day,last:e.day};groups.set(gk,g);}
      g.plats.add(e.plat);if(g.plats.size>1)g.plat='mixed';
      if(cat)g.path=hsAiPath(aiKey,aiLevel);
      g.ms+=e.ms;g.days.add(e.day);g.first=g.first<e.day?g.first:e.day;g.last=g.last>e.day?g.last:e.day;
      const sk=e.recordKey||e.mediaKey;
      let s=g.streams.get(sk);if(!s){s={key:sk,aiKey,url:e.url,title:e.title,type:e.type,plat:e.plat,channel:e.known?e.name:'',ms:0,days:new Set(),first:e.day,last:e.day,legacyMs:0,channelOnly:!!e.channelOnly,broadcastAt:e.broadcastAt||0,historicalLive:e.historicalLive,recordedTitle:e.recordedTitle,day:e.day,categories:{}};g.streams.set(sk,s);}
      Object.entries(e.categories||{}).forEach(([name,ms])=>{s.categories[name]=hsMs(s.categories[name])+hsMs(ms);});
      const viewedAt=Number(e.last)||Date.parse(e.day)||0;
      let uploadedAt=0;try{if(!e.channelOnly)uploadedAt=Number(deckVinfoGet(e.url)?.pubMs)||0;}catch(_){}
      s.viewedAt=Math.max(s.viewedAt||0,viewedAt);s.uploadedAt=Math.max(s.uploadedAt||0,uploadedAt);
      g.viewedAt=Math.max(g.viewedAt||0,viewedAt);g.uploadedAt=Math.max(g.uploadedAt||0,uploadedAt);
      s.ms+=e.ms;s.days.add(e.day);s.first=s.first<e.day?s.first:e.day;s.last=s.last>e.day?s.last:e.day;if(e.legacy)s.legacyMs+=e.ms;
      streams.set(sk,e);
      Object.entries(e.hours||{}).forEach(([h,v])=>{if(+h>=0&&+h<24)hours[+h]+=hsMs(v);});
      Object.entries(e.categories||{}).forEach(([k,v])=>{categories[k]=hsMs(categories[k])+hsMs(v);});
      Object.entries(e.sessions||{}).forEach(([id,r])=>{const prev=sessions.get(id)||{ms:0,first:r.first,last:r.last};prev.ms+=hsMs(r.ms);prev.first=Math.min(prev.first,r.first);prev.last=Math.max(prev.last,r.last);sessions.set(id,prev);});
    });
    if(mode==='all'&&!q&&(!o.plat||o.plat==='all')) {
      // Original platform totals are still trustworthy when older labels lack
      // a channel/platform identity. Never assign those labels speculatively.
      const original={};keys.forEach(k=>{const d=deckHist.days[k];Object.entries(d.byPlat||{}).forEach(([p,n])=>{original[p]=hsMs(original[p])+hsMs(n);});wallMs+=hsMs(d.wallMs);if(hsMs(d.wallMs))wallDays[k]=hsMs(d.wallMs);});
      const pt=Object.values(original).reduce((n,x)=>n+x,0);
      if(pt<=total+1&&pt>0){Object.keys(byPlat).forEach(k=>delete byPlat[k]);Object.assign(byPlat,original);if(total>pt)byPlat.other=hsMs(byPlat.other)+total-pt;}
    }
    const active=Object.keys(days).sort(),calendarDays=selected?selected.size:Math.max(1,hsOrdinal(to)-hsOrdinal(from)+1),weekday=Array(7).fill(0);
    active.forEach(k=>weekday[hsDate(k).getDay()]+=days[k]);
    let longestStreak=0,run=0,prev=null;active.forEach(k=>{const n=hsOrdinal(k);run=prev!=null&&n===prev+1?run+1:1;longestStreak=Math.max(longestStreak,run);prev=n;});
    let currentStreak=0,cursor=hsOrdinal(today);const activeSet=new Set(active.map(hsOrdinal));if(!activeSet.has(cursor))cursor--;while(activeSet.has(cursor)){currentStreak++;cursor--;}
    const orderedDays=active.slice().sort((a,b)=>days[b]-days[a]),orderedGroups=Array.from(groups.values()).sort((a,b)=>b.ms-a.ms),sessionList=Array.from(sessions.values());
    const measuredSessions=sessionList.reduce((n,s)=>n+s.ms,0),knownStreams=Array.from(streams.values()).filter(e=>e.url&&!e.channelOnly);
    const watchSnapshot=deckWatchSnapshot();
    let finished=0;knownStreams.forEach(e=>{if(e.type==='live')return;try{if(deckWatchInfo(e.url,watchSnapshot)?.done)finished++;}catch(err){ if (typeof deckWarn === 'function') deckWarn('185-history-model:246', err); }});
    let previousMs=null;
    if(!selected||selected.size===hsOrdinal(to)-hsOrdinal(from)+1){previousMs=0;const lo=hsOrdinal(from)-calendarDays,hi=hsOrdinal(from)-1;allDays.filter(k=>hsOrdinal(k)>=lo&&hsOrdinal(k)<=hi).forEach(k=>hsEntries(k).forEach(e=>{if((!o.plat||o.plat==='all'||e.plat===o.plat)&&(!q||(e.name+' '+e.title+' '+e.url).toLowerCase().includes(q)))previousMs+=mode==='all'?e.ms:hsMs(e.attention?.[mode]?.ms);}));}
    const model={total,mode,attention,groups:orderedGroups,streams:Array.from(streams.values()),entries,days,byPlat,byType,hours,categories,weekday,from,to,calendarDays,activeDays:active.length,
      avgActive:active.length?total/active.length:0,avgDay:total/calendarDays,avgStream:streams.size?total/streams.size:0,
      knownChannels:orderedGroups.filter(g=>g.known).length,unidentified:orderedGroups.filter(g=>!g.known).length,distinctStreams:knownStreams.length,
      ai:aiOn,aiCategories:orderedGroups.filter(g=>g.ai).length,aiWaiting:aiWaiting.size,
      longestStreak,currentStreak,busiestDay:orderedDays[0]||null,busiestMs:orderedDays.length?days[orderedDays[0]]:0,
      first:active[0]||null,last:active.at(-1)||null,legacyMs,estimatedMs,wallMs,wallDays,sessionCount:sessions.size,avgSession:sessions.size?measuredSessions/sessions.size:0,
      longestSession:sessionList.reduce((n,s)=>Math.max(n,s.ms),0),trackedMs:hours.reduce((n,x)=>n+x,0),finished,previousMs};
    Object.defineProperty(model,'watchSnapshot',{value:watchSnapshot});return model;
    }finally{hsIdentityMemo=priorMemo;}
  }
return calculate(options);
}
return {model};
});

;
// === shared/group-rules.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckGroupRules=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const fold=value=>String(value).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  function label(value){if(typeof value!=='string')throw Error('Enter a category name.');const text=value.normalize('NFKC').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();if(!text||text.length>90||text.includes('>'))throw Error('Use category names of 1–90 characters; > separates path levels.');return text;}
  function path(value){if(!Array.isArray(value)||!value.length||value.length>5)throw Error('Choose a category path with 1–5 levels.');return value.map(label);}
  const key=value=>JSON.stringify(value.map(fold));
  const starts=(value,prefix)=>value.length>=prefix.length&&prefix.every((part,index)=>fold(part)===fold(value[index]));
  const record=()=>Object.create(null);
  function normalize(raw){
    if(raw==null)return {version:1,revision:0,assignments:record(),aliases:record(),redirects:[],groups:[]};
    if(!raw||raw.version!==1||!Number.isSafeInteger(raw.revision)||raw.revision<0)throw Error('Saved categories need a compatible Deck version.');
    const state={version:1,revision:raw.revision,assignments:record(),aliases:record(),redirects:[],groups:[]};
    for(const [id,item]of Object.entries(raw.assignments||{})){if(!id||id.length>2000||!item||!Number.isSafeInteger(item.revision)||item.revision<0)throw Error('Saved category assignments are invalid.');state.assignments[id]={path:path(item.path),locked:item.locked!==false,revision:item.revision};if(typeof item.url==='string'&&/^(https?:|file:|blob:)/i.test(item.url))state.assignments[id].url=item.url.slice(0,4096);if(typeof item.title==='string')state.assignments[id].title=item.title.replace(/[\u0000-\u001f]/g,' ').slice(0,240);}
    for(const [alias,target]of Object.entries(raw.aliases||{}))state.aliases[fold(label(alias))]=label(target);
    state.redirects=(raw.redirects||[]).map(rule=>({from:path(rule.from),to:path(rule.to)}));
    const seen=new Set();for(const entry of raw.groups||[]){const p=path(entry),id=key(p);if(!seen.has(id)){seen.add(id);state.groups.push(p);}}
    if(Object.keys(state.assignments).length>50000||Object.keys(state.aliases).length>1000||state.redirects.length>1000||state.groups.length>2000)throw Error('Category storage limit reached. Remove unused rules before adding more.');
    return state;
  }
  function aliasLabel(state,value){let current=label(value);const seen=new Set();for(let i=0;i<=1000;i++){const id=fold(current),next=state.aliases[id];if(!next)return current;if(seen.has(id))throw Error('These aliases form a cycle.');seen.add(id);if(fold(next)===id)return next;current=next;}throw Error('Too many linked aliases.');}
  const prepared=new WeakMap();
  function rulesFor(state){let cached=prepared.get(state);if(!cached||cached.source!==state.redirects){cached={source:state.redirects,rules:state.redirects.map(rule=>({from:rule.from.map(part=>aliasLabel(state,part)),to:rule.to.map(part=>aliasLabel(state,part))})).sort((a,b)=>b.from.length-a.from.length)};prepared.set(state,cached);}return cached.rules;}
  function resolve(state,value){
    if(!value?.length)return [];let current=path(value).map(part=>aliasLabel(state,part));const seen=new Set();
    for(let i=0;i<=1000;i++){
      const id=key(current);if(seen.has(id))throw Error('These category merges form a cycle.');seen.add(id);
      const rule=rulesFor(state).find(rule=>starts(current,rule.from));
      if(!rule)return current;
      const next=[...rule.to,...current.slice(rule.from.length)].map(part=>aliasLabel(state,part));
      if(next.length>5)throw Error('This change would exceed five category levels.');
      if(key(next)===id)return next;current=next;
    }throw Error('Too many linked category merges.');
  }
  function manual(state,id,profileRevision=0){const item=state.assignments[id];return item&&(item.locked||item.revision>Number(profileRevision||0))?item:null;}
  function effective(state,id,automatic=[],profileRevision=0){const item=manual(state,id,profileRevision);return resolve(state,item?.path||automatic);}
  function register(state,value){const p=resolve(state,path(value));if(!state.groups.some(group=>key(resolve(state,group))===key(p)))state.groups.push(p);return p;}
  function apply(raw,command){
    const state=normalize(raw),before=JSON.stringify(state),revision=state.revision+1;
    if(command.expectedRevision!=null&&command.expectedRevision!==state.revision)throw Error('Categories changed in another window. Refresh this review and try again.');
    const ids=()=>{const values=[...new Set(command.keys||[])];if(!values.length||values.some(id=>typeof id!=='string'||!id||id.length>2000))throw Error('Select at least one media item.');return values;};
    switch(command.type){
      case 'create':register(state,command.path);break;
      case 'assign':case 'split':{
        const destination=register(state,command.path);
        if(command.type==='split'&&command.from&&key(resolve(state,command.from))===key(destination))throw Error('Choose a different destination for the split.');
        for(const id of ids()){const old=state.assignments[id];if(!old||key(old.path)!==key(destination)||old.locked!==(command.locked!==false))state.assignments[id]={...old,...(command.items?.[id]||{}),path:destination.slice(),locked:command.locked!==false,revision};}break;
      }
      case 'lock':{
        for(const id of ids()){const old=state.assignments[id],p=command.paths?.[id]||old?.path;if(!p?.length)throw Error('Assign a category before locking it.');state.assignments[id]={...old,path:register(state,p),locked:command.locked!==false,revision};}break;
      }
      case 'automatic':for(const id of ids())delete state.assignments[id];break;
      case 'alias':{
        const from=label(command.alias),to=label(command.target);state.aliases[fold(from)]=to;
        for(const entry of Object.keys(state.aliases))aliasLabel(state,entry);
        for(const rule of state.redirects)resolve(state,rule.from);break;
      }
      case 'unalias':delete state.aliases[fold(label(command.alias))];break;
      case 'merge':{
        const from=resolve(state,path(command.from)),to=resolve(state,path(command.to));
        if(key(from)===key(to))throw Error('Choose two different categories.');
        if(starts(to,from))throw Error('A category cannot merge into one of its own subcategories.');
        // Existing locks follow this explicit edit, keeping their lock state.
        for(const [id,item]of Object.entries(state.assignments)){const p=resolve(state,item.path);if(starts(p,from)){const moved=[...to,...p.slice(from.length)];path(moved);state.assignments[id]={...item,path:moved};}}
        const oldGroups=state.groups.map(group=>resolve(state,group));
        state.redirects=state.redirects.filter(rule=>key(rule.from)!==key(from));state.redirects.push({from,to});
        register(state,to);for(const p of [...oldGroups,from,...Object.values(state.assignments).map(item=>item.path)])resolve(state,p);break;
      }
      case 'restore':{
        const restored=normalize(command.snapshot);
        Object.assign(state,restored);break;
      }
      default:throw Error('Unknown category action.');
    }
    if(JSON.stringify({...state,revision:raw?.revision||0})===before)return {state,changed:false};
    state.revision=revision;const validated=normalize(state);
    // Validate every saved destination after alias/merge changes, including
    // branches not represented by the currently filtered list.
    for(const p of [...validated.groups,...Object.values(validated.assignments).map(item=>item.path)])resolve(validated,p);
    return {state:validated,changed:true};
  }
  const STORAGE_KEY='deck_group_rules_v1';
  function createStore({storage,locks,notify=()=>{}}){
    let cached=null;
    const fresh=()=>normalize(JSON.parse(storage.getItem(STORAGE_KEY)||'null'));
    return {read(){return cached||(cached=fresh());},refresh(){return cached=fresh();},async commit(command){
      if(!locks?.request)throw Error('Category editing needs the desktop runtime. Restart Deck and try again.');
      return locks.request(STORAGE_KEY,()=>{const previous=fresh(),result=apply(previous,command);if(result.changed){const text=JSON.stringify(result.state);if(new TextEncoder().encode(text).byteLength>4*1024*1024)throw Error('Category storage is full. Remove unused rules and try again.');storage.setItem(STORAGE_KEY,text);cached=result.state;try{notify(result.state);}catch(_){}}else cached=result.state;return {...result,previous};});
    }};
  }
  return {STORAGE_KEY,createStore,fold,label,path,key,starts,normalize,aliasLabel,resolve,manual,effective,apply};
});

;
// === shared/inspection.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckInspection=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function history({limit=40,key=entry=>entry.id,weight=()=>1,budget=Infinity}={}){
    const entries=[];let index=-1;
    function trim(){let size=entries.reduce((sum,entry)=>sum+weight(entry),0);while(entries.length>1&&(entries.length>limit||size>budget)){const at=index>0?0:entries.length-1;size-=weight(entries.splice(at,1)[0]);if(at<index)index--;}}
    return {
      push(entry){if(!entry||key(entry)==null)throw Error('Choose an item to inspect.');if(index>=0&&key(entries[index])===key(entry)){entries[index]=entry;trim();return entry;}entries.splice(index+1);entries.push(entry);index=entries.length-1;trim();return entry;},
      replace(entry){if(index>=0){entries[index]=entry;trim();}return entry;},
      truncate(){entries.splice(index+1);},
      go(delta){const next=index+delta;if(next<0||next>=entries.length)return null;index=next;return entries[index];},
      current:()=>entries[index]||null,
      state:()=>({index,length:entries.length,back:index>0,forward:index>=0&&index<entries.length-1}),
      clear(){entries.length=0;index=-1;}
    };
  }
  function remove(items,keys,{key=item=>item.url,index=0}={}){
    const selected=new Set(keys),kept=[],removed=[];let before=0;
    items.forEach((item,at)=>{if(selected.has(key(item))){removed.push({at,item});if(at<index)before++;}else kept.push(item);});
    return {items:kept,index:Math.max(0,Math.min(kept.length-1,index-before)),removed,changed:removed.length>0};
  }
  function selection(items,selected,key=item=>item.key||item.url){const present=new Set(items.map(key));return new Set([...selected].filter(id=>present.has(id)));}
  return {history,remove,selection};
});

;
// === shared/windowed-list.js ===
(function(root){
  'use strict';
  const lists=new Map(),owners=new WeakMap();let scanning=false;
  const children=host=>lists.get(host)?.nodes||Array.from(host.children);
  function owner(node){for(let current=node;current;current=current.parentElement){const record=owners.get(current);if(record&&record.host.isConnected&&lists.get(record.host)===record.state)return record.host;}return null;}
  function query(host,selector){const found=[];const visit=node=>{if(node.matches?.(selector))found.push(node);for(const child of children(node))visit(child);};for(const child of children(host))visit(child);return found;}
  function restore(host){const state=lists.get(host);if(!state)return;const active=document.activeElement,focus=host.contains(active),selection=getSelection(),range=selection&&!selection.isCollapsed&&host.contains(selection.anchorNode)?{anchor:selection.anchorNode,anchorOffset:selection.anchorOffset,focus:selection.focusNode,focusOffset:selection.focusOffset}:null;state.dispose();lists.delete(host);const fragment=host.ownerDocument.createDocumentFragment();for(const node of state.nodes)fragment.append(node);host.replaceChildren(fragment);delete host.dataset.windowed;if(focus&&active.isConnected)active.focus({preventScroll:true});if(range&&range.anchor.isConnected&&range.focus.isConnected)selection.setBaseAndExtent(range.anchor,range.anchorOffset,range.focus,range.focusOffset);}
  function scrollRoot(host){for(let p=host;p&&p!==document.body;p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+1)return p;return document.scrollingElement;}
  function mount(host,{threshold=120}={}){
    if(lists.has(host)||!host.isConnected||host.classList?.contains('q-search-active'))return;const nodes=Array.from(host.children);if(nodes.length<60)return;
    const hostRect=host.getBoundingClientRect();if(!hostRect.width||!hostRect.height)return;
    // Keep the original nodes and their listeners/selection. Geometry is read
    // in one batch, then only visible bands remain in the live document.
    const placed=[];
    for(let index=0;index<nodes.length;index++){
      const node=nodes[index];
      if(node.hidden||node.classList.contains('lg-hidden'))continue;
      const rect=node.getBoundingClientRect();
      if(rect.height&&rect.width)placed.push({node,index,rect});
    }
    const hiddenCount=nodes.length-placed.length;
    const collapsedOnly=placed.length>0&&hiddenCount>=30&&(placed.length<threshold||placed.length<12);
    if(!collapsedOnly&&placed.length<threshold)return;
    placed.sort((a,b)=>a.rect.top-b.rect.top||a.rect.left-b.rect.left);
    const bands=[];for(const item of placed){let band=bands.at(-1);if(!band||Math.abs(item.rect.top-band.top)>2){band={top:item.rect.top,bottom:item.rect.bottom,items:[]};bands.push(band);}band.bottom=Math.max(band.bottom,item.rect.bottom);band.items.push(item);}
    const useCollapsedOnly=collapsedOnly||bands.length<12;
    if(!useCollapsedOnly&&bands.length<12)return; // Single-row carousels keep their native geometry.
    if(useCollapsedOnly){
      if(hiddenCount<30)return;
      const keep=new Set(placed.map(x=>x.node));
      const state={nodes,collapsedOnly:true,scrollTo(){},dispose(){},stats:()=>({total:nodes.length,mounted:host.children.length,bands:bands.length,start:0,end:bands.length,collapsedOnly:true})};
      lists.set(host,state);for(const node of nodes)owners.set(node,{host,state});host.dataset.windowed='true';
      for(const node of Array.from(host.children))if(!keep.has(node))node.remove();
      return;
    }
    const first=bands[0].top,total=bands.at(-1).bottom-first,rootEl=scrollRoot(host),gap=Number.parseFloat(getComputedStyle(host).rowGap)||0;
    const spacer=()=>{const n=document.createElement('div');n.className='deck-window-spacer';n.setAttribute('aria-hidden','true');n.style.cssText='flex:0 0 auto;width:100%;grid-column:1 / -1;pointer-events:none;margin:0;padding:0;border:0;';return n;};
    const spacers=new Map();
    let frame=0,start=-1,end=-1,frozen=false,disposed=false,rangeKey='',menuOwner=null;
    function paint(){frame=0;if(disposed||!host.isConnected||frozen||document.hidden)return;
      const rect=host.getBoundingClientRect(),view=rootEl===document.scrollingElement?{top:0,bottom:innerHeight}:rootEl.getBoundingClientRect(),offset=rootEl===host?host.scrollTop:view.top-rect.top,low=offset-700,high=offset+(view.bottom-view.top)+700;
      let lo=0,hi=bands.length;while(lo<hi){const mid=(lo+hi)>>1;if(bands[mid].bottom-first<low)lo=mid+1;else hi=mid;}let a=Math.min(lo,bands.length-1),b=a;while(b<bands.length&&bands[b].top-first<high)b++;b=Math.min(bands.length,Math.max(a+1,b));
      // Keep focused/menu-owned bands attached even when scrolled offscreen.
      const active=document.activeElement,selection=getSelection(),ranges=[[a,b]],bandOf=node=>node?bands.findIndex(band=>band.items.some(item=>item.node===node||item.node.contains(node))):-1;
      for(const owner of [active,menuOwner]){const pinned=bandOf(owner);if(pinned>=0)ranges.push([pinned,pinned+1]);}
      if(selection&&!selection.isCollapsed){const left=bandOf(selection.anchorNode),right=bandOf(selection.focusNode);if(left>=0&&right>=0)ranges.push([Math.min(left,right),Math.max(left,right)+1]);}
      ranges.sort((x,y)=>x[0]-y[0]);const merged=[];for(const range of ranges){const last=merged.at(-1);if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push(range);}
      const nextKey=JSON.stringify(merged);if(nextKey===rangeKey)return;rangeKey=nextKey;start=a;end=b;
      const desired=[],used=new Set();let previousEnd=0,previousItem=null;
      const gapNode=(from,to,height)=>{const key=from+':'+to;let node=spacers.get(key);if(!node){node=spacer();spacers.set(key,node);}node.style.height=Math.max(0,height)+'px';node.style.order=previousItem?(previousItem.style.order||'0'):'-2147483647';used.add(key);desired.push(node);};
      for(const [from,to]of merged){if(from>previousEnd){const prior=previousEnd?bands[previousEnd-1].bottom-first:0;gapNode(previousEnd,from,bands[from].top-first-prior-(previousEnd?2*gap:gap));}for(const band of bands.slice(from,to))for(const item of band.items){desired.push(item.node);previousItem=item.node;}previousEnd=to;}
      if(previousEnd<bands.length)gapNode(previousEnd,bands.length,total-(bands[previousEnd-1].bottom-first)-gap);
      const keep=new Set(desired);for(const node of Array.from(host.children))if(!keep.has(node))node.remove();
      const mounted=[];let cursor=host.firstChild;for(const node of desired){if(!node.isConnected&&!node.classList.contains('deck-window-spacer'))mounted.push(node);if(cursor!==node)host.insertBefore(node,cursor);cursor=node.nextSibling;}
      for(const [key,node]of spacers)if(!used.has(key)){node.remove();spacers.delete(key);}
      if(active&&host.contains(active)&&document.activeElement!==active)active.focus({preventScroll:true});
      if(mounted.length)document.dispatchEvent(new CustomEvent('deck-windowed-mounted',{detail:{host,nodes:mounted}}));
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(paint);};
    const pointer=()=>{frozen=true;},release=()=>{frozen=false;schedule();};
    const menu=event=>{if(host.contains(event.target))menuOwner=event.target;},clearMenu=event=>{if(event.type==='keydown'&&event.key!=='Escape')return;menuOwner=null;schedule();};
    const key=event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||event.ctrlKey||event.metaKey||event.altKey)return;const active=document.activeElement;if(active?.matches('input,textarea,select')||active?.isContentEditable)return;const index=placed.findIndex(x=>x.node===active||x.node.contains(active));if(index<0||active!==placed[index].node)return;let next=event.key==='Home'?0:event.key==='End'?placed.length-1:index+(event.key==='ArrowDown'?1:-1);next=Math.max(0,Math.min(placed.length-1,next));const target=placed[next].node;if(target.tabIndex<0)target.tabIndex=0;event.preventDefault();event.stopImmediatePropagation();if(!target.isConnected){restore(host);target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});requestAnimationFrame(()=>mount(host));}else{target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}};
    const resize=new ResizeObserver(()=>{if(disposed)return;if(Math.abs(host.getBoundingClientRect().width-hostRect.width)>1){restore(host);requestAnimationFrame(()=>mount(host));}else schedule();});resize.observe(host);
    const eventRoot=rootEl===document.scrollingElement?root:rootEl;eventRoot.addEventListener('scroll',schedule,{passive:true});host.addEventListener('pointerdown',pointer,{passive:true});root.addEventListener('pointerup',release,{passive:true});root.addEventListener('pointercancel',release,{passive:true});host.addEventListener('keydown',key,true);
    document.addEventListener('contextmenu',menu,true);document.addEventListener('pointerdown',clearMenu,true);document.addEventListener('keydown',clearMenu,true);
    const state={nodes,scrollTo(index){const band=bands.find(b=>b.items.some(item=>item.index===index));if(!band)return;const delta=band.top-first;if(rootEl===host)host.scrollTop=delta;else if(rootEl===document.scrollingElement)root.scrollBy(0,host.getBoundingClientRect().top+delta);else rootEl.scrollTop+=host.getBoundingClientRect().top-rootEl.getBoundingClientRect().top+delta;schedule();},dispose(){disposed=true;cancelAnimationFrame(frame);resize.disconnect();eventRoot.removeEventListener('scroll',schedule);host.removeEventListener('pointerdown',pointer);root.removeEventListener('pointerup',release);root.removeEventListener('pointercancel',release);host.removeEventListener('keydown',key,true);document.removeEventListener('contextmenu',menu,true);document.removeEventListener('pointerdown',clearMenu,true);document.removeEventListener('keydown',clearMenu,true);for(const node of spacers.values())node.remove();spacers.clear();},stats:()=>({total:nodes.length,mounted:host.children.length,bands:bands.length,start,end})};
    lists.set(host,state);for(const node of nodes)owners.set(node,{host,state});host.dataset.windowed='true';paint();
  }
  function sync(host){
    const state=lists.get(host);if(!state)return;
    if(state.collapsedOnly){
      const nodes=state.nodes;
      for(let i=0;i<nodes.length;i++){
        const node=nodes[i],want=!node.hidden&&!node.classList.contains('lg-hidden');
        if(!want&&node.parentElement===host)node.remove();
      }
      let nextConnected=null;
      for(let i=nodes.length-1;i>=0;i--){
        const node=nodes[i],want=!node.hidden&&!node.classList.contains('lg-hidden');
        if(!want)continue;
        if(node.parentElement!==host)host.insertBefore(node,nextConnected);
        nextConnected=node;
      }
      return;
    }
    restore(host);mount(host);
  }
  function scan(scope=document){if(scanning)return;scanning=true;try{for(const host of [...lists.keys()])if(!host.isConnected&&!owner(host))restore(host);scope.querySelectorAll('#queueList,#relatedList,#favChips .fav-group > .chips,.hs-channel-detail,.hs-channel-section,.hs-ai-children,.section-preview-items,.deck-virtual-preview').forEach(host=>mount(host));}finally{scanning=false;}}
  function restoreWithin(scope){for(const host of [...lists.keys()])if(host===scope||scope?.contains(host))restore(host);}
  root.DeckWindowedList={mount,sync,scan,restore,restoreWithin,children,owner,query,contains:node=>!!node&&(node.isConnected||!!owner(node)),scrollTo:(host,index)=>lists.get(host)?.scrollTo(index),stats:()=>[...lists].map(([host,state])=>({id:host.id||host.className,...state.stats()}))};
  document.addEventListener('dragstart',()=>{for(const host of [...lists.keys()])restore(host);},true);
  document.addEventListener('dragend',()=>requestAnimationFrame(()=>scan()),true);
  root.addEventListener('pagehide',()=>{for(const state of lists.values())state.dispose();lists.clear();},{once:true});
})(window);

;
// === shared/tooltips.js ===
(function(root){
  'use strict';
  const selector='button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="checkbox"],[role="switch"],[role="slider"],[role="separator"]';
  const skip='[data-no-tooltip],[role="tooltip"],#deckFloatTip,.deck-simple-tooltip,.website-menu,.website-menu *';
  const glyphs={'×':'Close','✕':'Close','✖':'Close','+':'Add','＋':'Add','−':'Decrease','-':'Decrease','…':'More actions','⋯':'More actions','↑':'Move up','↓':'Move down','←':'Previous','→':'Next','‹':'Previous','›':'Next','▶':'Play','⏵':'Play','⏸':'Pause','✓':'Selected','✔':'Selected','↻':'Refresh','⧉':'Copy','⚙':'Settings','★':'Favorite','☆':'Favorite','⠿':'Drag to reorder'};
  const ids={
    settingsSearch:'Search settings by name or description.',settingsSave:'Save the changes made in Settings.',settingsCancel:'Discard unsaved settings changes and close Settings.',
    hdrPick:'Choose a More-menu action to pin in the header.',hdrPinBtn:'Pin the selected action in the header.',hdrSepBtn:'Add a movable separator to the pinned actions.',hdrReset:'Remove every pinned action and separator from the header.',hdrDone:'Close the header editor. Changes to pins are saved immediately.',
    queueAutoplay:'Play the next queued item when the current video finishes.',queueAddBtn:'Add the link in the address field to the Media library.',queueClearBtn:'Remove all items from the Media library.',
    librarySearch:'Filter your library by title, channel or search operators.',moreSearch:'Find an action in the More menu.',
    setHideWatched:'Hide fully watched videos from Up Next recommendations.',setHideWatchedVod:'Hide fully watched videos from the VOD browser.',setQueueAutoRm:'Remove fully watched videos from the Media library after playback moves on.',setPlayQueueAutoRm:'Remove fully watched videos from the manual Media queue after playback moves on.',setTooltipAutoHide:'Automatically hide plain hover tooltips after this duration (rich preview panes stay open while hovered).',
    paletteSearch:'Search commands, videos and saved content.',setManualQueue:'Allow only manual additions to the Media library; blocks automatic upload, Binge and Smart fill additions.',
    setAutoQueueUploads:'Automatically add new uploads from favorite YouTube channels to the Media library. Manual library only must be off.',
    setAiQueueMem:'Remember videos you remove from the Media library before finishing them, so AI keeps them and similar new uploads out of auto-add.',
    setAiVision:'Attach video thumbnails and channel art to AI requests so the model can see what it is judging. Uses more tokens; models without image input fall back to text automatically.',
    setHeaderUsageSort:'Choose recent frequency, lifetime total uses, or manual pinned-action order. Dragging or reorder arrows returns to manual order.',
    setHeaderPinLimit:'Choose the maximum number of pinned actions shown in the header. Extra pins stay in More; 0 keeps every pin in More.',
    connectionShortcut:'Open torrent connection settings.',paletteBtn:'Find torrent actions with the command palette.',
    dismiss:'Dismiss this notification.',notice:'Open this notification in Deck.',
    duLibraryGroupsToggle:'Expand or collapse all library sections.',queueToggleBtn:'Show or hide the Media library.',playQueueOpenBtn:'Open or close the manual Media queue popup.',syncToggle:'Link playback so play and pause apply to the synchronized slots.',syncSeekBtn:'Apply the active slot’s seek position to synchronized recordings when supported.',
    dvrBtn:'Pause or resume the active live stream using its available DVR buffer.',shareTsBtn:'Copy a link to the active video at its current playback position.',switchDisplayBtn:'Move Deck to another connected display.',recordSlotBtn:'Start or stop recording the active slot.',mtRecBtn:'Record separate tracks for the loaded slots.',
    fullscreenSlotBtn:'Show the active slot in fullscreen.',slotTheaterBtn:'Expand the active slot into theater mode.',miniToggle:'Show or hide the compact player.',pipBtn:'Open the active slot in a picture-in-picture window.',pipCloseBtn:'Close all picture-in-picture windows.',
    itemMemClear:'Forget saved playback preferences for individual items.',chanMemClear:'Forget playback preferences learned for channels.',pbChanSpeedClear:'Forget saved channel playback speeds.',setCaptionStyle:'Open subtitle font, size, color and background settings.',
    xFeedOpenBtn:'Open the X feed using your current sign-in.',xFeedSignOutBtn:'Sign out of X in Deck.',dirHeaderTest:'Test custom request headers against a media URL.',ytdlpInstallBtn:'Install the yt-dlp helper used for media downloads.',ytdlpUpdateBtn:'Update the installed yt-dlp helper.',ytdlpRemoveBtn:'Remove the installed yt-dlp helper.',
    unReset:'Forget the preferences learned from Up Next selections.',setForgetChannels:'Forget remembered channel identities and preferences.',setSnapLeft:'Move Deck to the left half of the display.',setSnapRight:'Move Deck to the right half of the display.',setSnapCenter:'Center Deck at 80% of the available display area.',setSnapRemember:'Restore the saved window size and position.',setSnapSave:'Remember the current window size and position.',setAccentReset:'Restore the theme’s default accent color.',
    notifMutedBtn:'Review channels whose notifications are muted.',deck190RestToken:'Copy the local automation API token to the clipboard.',setAiTopicRestore:'Restore AI groupings that you previously removed.',mediaDirBtn:'Choose where screenshots, recordings and clips are saved.',ruleAddBtn:'Create an automation rule from the selected conditions and action.',rulesRunBtn:'Evaluate enabled automation rules now.',
    aiKeyShow:'Show or hide the API key field.',aiKeyClear:'Remove the saved API key for this provider.',
    pfDiagBtn:'Copy a diagnostics bundle for troubleshooting.',pfDiagDlBtn:'Save a diagnostics bundle to a file.',safeBtn:'Restart Deck with optional features disabled for troubleshooting.',deckErrorsBtn:'Review recently recorded application errors.',
    subPick:'Load a subtitle file from this computer.',subKeySave:'Save the OpenSubtitles API key.',subSearch:'Search for subtitles matching the selected language and media.',hlScan:'Check saved library links for missing or unavailable media.',hlAll:'Select all listed library issues.',
    catAccounts:'Open account settings for followed and subscribed channels.',catClear:'Clear the selected live streams.',catQueue:'Add the selected streams to the Media library.',catOpenGrid:'Open the selected streams together in a grid.',
    prfNetName:'Give the current network a recognizable name.',prfAddTime:'Create a profile that changes the video wall at a scheduled time.',prfAddNet:'Create a video-wall profile for the current network.',engAdd:'Add a search engine and its URL template.',obsTest:'Switch to the selected OBS scene now to test the connection.',
    comPerm:'Request permission to access the selected microphone.',comTest:'Check microphone signal level.',lfOffDl:'Download the entered media URL for offline playback.',lfOffSlot:'Download the active slot for offline playback.',lfOffReveal:'Open the offline media folder.',
    inboxReadAll:'Mark every mention in the inbox as read.',inboxExport:'Export the mention inbox as JSON.',inboxClear:'Remove all entries from the mention inbox.',ltBulkApply:'Apply these transcription settings to the selected files.',ltUseSelected:'Load the selected files into the transcription workflow.',ltExportSelected:'Export transcripts for the selected files.',ltFromHere:'Start transcription at the current playback position.',ltCaptions:'Show the generated transcript as subtitles.',ltCopy:'Copy the transcript text to the clipboard.',ltExport:'Export the transcript to a file.',
    intelIndex:'Index available captions from watched videos for searching.',intelCancel:'Stop the current indexing or search job.',intelChapters:'Generate chapters for the active video from its transcript.',qhSnap:'Save a snapshot of the current Media library.',
    'tab-search':'Search torrent sources.','tab-downloads':'View and manage torrent downloads.','tab-library':'Browse downloaded media.','tab-storage':'Review downloaded files and disk usage.','tab-sources':'Choose and configure torrent search sources.','tab-connections':'Configure and check the download client and search helper.',
    resetFilters:'Restore the torrent search filters to their defaults.',showAllResultSources:'Include every listed source in the search results.',hideAllResultSources:'Exclude all listed sources from the search results.',pasteMagnets:'Paste magnet links to add downloads.',selectResults:'Select all currently visible search results.',addSelectedResults:'Start downloads for the selected torrent results.',clearResultSelection:'Clear the selected search results.',
    addMagnet:'Add torrent downloads from magnet links.',addFile:'Choose a torrent file to add to the download client.',refreshDownloads:'Refresh download status from the client.',startDownloadClient:'Open the qBittorrent download client.',reconnectDownloads:'Reconnect to the configured download client.',refreshLibrary:'Refresh the downloaded-media library.',refreshStorage:'Refresh file sizes and disk-usage information.',deleteStorageSelected:'Delete the selected downloaded files after confirmation.',
    enableSources:'Enable all currently visible search sources.',disableSources:'Disable all currently visible search sources.',refreshHealth:'Refresh connection and source health results.',clearHealth:'Clear recorded connection-health history.',forgetQbit:'Forget the saved qBittorrent login.',resetColumns:'Restore default widths for the download table columns.',chooseDefaultFolder:'Choose the default folder for new downloads.',clearDefaultFolder:'Use the download client’s default save folder.'
  };
  const clean=value=>String(value||'').replace(/\s+/g,' ').trim();
  const words=value=>clean(String(value||'').replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/^(set|btn)\s+/i,'').replace(/\s+(btn|button|input|select|toggle)$/i,''));
  function text(el){
    if(!el)return '';
    const parts=[],stack=Array.from(el.childNodes).reverse();
    while(stack.length){const node=stack.pop();if(node.nodeType===3){parts.push(node.nodeValue||'');continue;}if(node.nodeType!==1||node.matches('svg,img,.dk-icon-glyph,.menu-pin,[aria-hidden="true"],input,select,textarea,.set-hint'))continue;for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);}
    return clean(parts.join(''));
  }
  function named(el, includeLabels){
    const doc=el.ownerDocument;
    const rawIds=el.getAttribute('aria-labelledby');
    const labelled=rawIds?clean(rawIds.split(/\s+/).map(id=>id?text(doc.getElementById(id)):'').join(' ')):'';
    const label=(includeLabels?el.labels?.[0]:null)||el.closest('label');
    return {name:labelled||text(label),hint:label?clean(label.querySelector('.set-hint')?.textContent):''};
  }
  function contextName(el){
    const row=el.closest('.slot-popup-row,.row,.fx-row,.sub-row,.hdr-row,.pl-row,.queue-item,.nch-row,tr');
    const label=row?.querySelector('label,.slot-popup-label,.hdr-name,.pl-r-main b,.q-title,.lp-m b');
    return text(label);
  }
  function infer(el){
    if(el.id&&ids[el.id])return ids[el.id];
    const tag=el.tagName.toLowerCase(),type=el.type||el.getAttribute('role');
    const aria=clean(el.getAttribute('aria-label'));
    const isField=tag==='input'||tag==='textarea'||tag==='select';
    if(isField||type==='checkbox'||type==='radio'||type==='switch'||type==='slider'||type==='separator'){
      const label=named(el,isField);
      const name=aria||label.name||el.getAttribute('placeholder')||words(el.name||el.id);
      const field=clean(name||contextName(el));if(!field)return '';
      const description=label.hint?field+'. '+label.hint:field;
      if(type==='password')return description+'. Enter the secret value; it stays hidden.';
      if(type==='checkbox'||type==='switch')return 'Toggle '+description;
      if(type==='radio')return 'Choose '+description;
      if(type==='range'||type==='slider')return description+'. Adjust with the arrow keys.';
      if(type==='color')return description+'. Choose a color.';
      if(type==='file')return description+'. Choose a file.';
      if(tag==='select')return description+'. Choose an option.';
      return description;
    }
    const own=text(el);
    if(tag==='summary')return 'Expand or collapse '+(own||aria||'these options')+'.';
    if(tag==='a')return own||aria?'Open link: '+(own||aria):'Open linked content.';
    if(el.matches('[data-rm],[data-del],.pl-r-x,.remove')){const row=contextName(el);return 'Remove'+(row?' '+row:' this item')+'.';}
    const glyph=glyphs[own];
    if(glyph){const row=contextName(el);return glyph+(row?' — '+row:'');}
    if(aria&&aria!=='Options')return aria;
    if(own&&/[\p{L}\p{N}]/u.test(own))return own;
    const label=named(el,false);
    const name=aria||label.name||el.getAttribute('placeholder')||words(el.name||el.id);
    if(name)return clean(name);
    const image=el.querySelector(':scope > [data-action-icon]'),icon=words(image?.getAttribute('data-action-icon'));
    return clean(icon);
  }
  function install(doc,options={}){
    const win=doc.defaultView,managed=new WeakMap();let disposed=false;
    function decorate(el){
      if(disposed||!el?.isConnected||!el.matches?.(selector))return;
      const previous=managed.get(el),title=el.getAttribute('title');
      // Authored tooltips, media cards and suppressed native titles belong
      // to their feature. Never replace one with generic generated help.
      if(el.hasAttribute('data-orig-title')||el.hasAttribute('data-deck-tip-title')||el.getAttribute('data-tip')||el.getAttribute('data-tip-url')||el.getAttribute('data-tip-img'))return;
      if(title&&(!previous||title!==previous)){managed.delete(el);return;}
      if(el.closest(skip))return;
      const tip=infer(el).slice(0,800);
      if(!tip)return;
      managed.set(el,tip);
      if(title!==tip)el.setAttribute('title',tip);
    }
    function scan(node){if(node?.nodeType!==1||node.closest(skip))return;decorate(node);node.querySelectorAll(selector).forEach(decorate);}
    // Decorate controls on demand when hovered or focused instead of walking
    // the entire DOM at boot and on every mutation. Callers that inspect
    // static DOM titles (e.g. audits) can still invoke refresh().
    const prepare=event=>{const el=event.target.closest?.(selector);if(el)decorate(el);};
    doc.addEventListener('pointerover',prepare,true);doc.addEventListener('focusin',prepare,true);
    // The main renderer owns rich media previews; helper windows use the
    // same descriptions with a small text-only hover/keyboard tooltip.
    const renderer=options.render===false||doc.getElementById('deckFloatTip')?null:render(doc);
    return {refresh:()=>scan(doc.body),infer,dispose(){disposed=true;doc.removeEventListener('pointerover',prepare,true);doc.removeEventListener('focusin',prepare,true);renderer?.dispose();}};
  }
  function render(doc){
    const win=doc.defaultView,bubble=doc.createElement('div');bubble.id='deckSimpleTooltip';bubble.className='deck-simple-tooltip';bubble.setAttribute('role','tooltip');bubble.hidden=true;doc.body.append(bubble);
    let current=null,timer=0,autoHide=0,ownedDescription=false;
    const hide=()=>{win.clearTimeout(timer);win.clearTimeout(autoHide);autoHide=0;if(current){if(current.hasAttribute('data-deck-tip-title')){if(!current.title)current.title=current.getAttribute('data-deck-tip-title');current.removeAttribute('data-deck-tip-title');}if(ownedDescription){const ids=(current.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==bubble.id);if(ids.length)current.setAttribute('aria-describedby',ids.join(' '));else current.removeAttribute('aria-describedby');}}current=null;ownedDescription=false;bubble.hidden=true;};
    const place=()=>{if(!current)return;const r=current.getBoundingClientRect(),b=bubble.getBoundingClientRect();bubble.style.left=Math.max(6,Math.min(win.innerWidth-b.width-6,r.left+(r.width-b.width)/2))+'px';bubble.style.top=Math.max(6,r.top-b.height-7>=6?r.top-b.height-7:Math.min(win.innerHeight-b.height-6,r.bottom+7))+'px';};
    const show=event=>{
      const el=event.target.closest?.('[title],[data-tip]');if(!el||el.closest(skip)||el===current)return;
      if(event.type==='focusin'&&!el.matches(':focus-visible'))return;
      hide();const tip=el.getAttribute('data-tip')||el.title;if(!tip)return;current=el;
      // Native dialogs live in the browser's top layer. Keep their help in
      // that same layer so it cannot disappear behind the modal backdrop.
      const host=el.closest('dialog[open]')||doc.body;if(bubble.parentElement!==host)host.append(bubble);
      if(el.title){el.setAttribute('data-deck-tip-title',el.title);el.removeAttribute('title');}
      let delay=0,autoHideMs=1500,size='normal';
      try{delay=Math.max(0,Math.min(2000,Number(win.localStorage.getItem('deck_tooltip_delay'))||0));const rawAh=win.localStorage.getItem('deck_tooltip_autohide');autoHideMs=rawAh==null||rawAh===''?1500:Math.max(0,Math.min(30000,Number(rawAh)||0));size=win.localStorage.getItem('deck_tooltip_size')||'normal';}catch(_){}
      bubble.style.fontSize=size==='large'?'14px':size==='compact'?'11px':'12px';
      bubble.style.maxWidth='min('+(size==='large'?460:size==='compact'?280:360)+'px,calc(100vw - 12px))';
      timer=win.setTimeout(()=>{if(current!==el||!el.isConnected||!el.getClientRects().length)return hide();bubble.textContent=tip;bubble.hidden=false;const ids=(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);ownedDescription=!ids.includes(bubble.id);if(ownedDescription)el.setAttribute('aria-describedby',[...ids,bubble.id].join(' '));place();if(autoHideMs>0)autoHide=win.setTimeout(()=>{if(current===el&&!el.matches?.(':focus-visible'))hide();},autoHideMs);},event.type==='focusin'?0:delay);
    };
    const leave=event=>{if(!current||current.contains(event.relatedTarget)||(current.contains(doc.activeElement)&&doc.activeElement?.matches?.(':focus-visible')))return;hide();};
    const key=event=>{if(event.key==='Escape')hide();};
    const removed=new win.MutationObserver(()=>{if(current&&(!current.isConnected||!current.checkVisibility()||current.closest('[inert],[aria-hidden="true"]')))hide();});removed.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class','style','open','inert','aria-hidden']});
    const bindings=[[doc,'mouseover',show],[doc,'focusin',show],[doc,'mouseout',leave],[doc,'focusout',leave],[doc,'mouseleave',hide],[doc,'pointerdown',hide,true],[doc,'input',hide,true],[doc,'keydown',key],[doc,'scroll',hide,true],[win,'resize',hide],[win,'blur',hide]];
    bindings.forEach(([target,event,fn,capture])=>target.addEventListener(event,fn,!!capture));
    return{dispose(){hide();removed.disconnect();bindings.forEach(([target,event,fn,capture])=>target.removeEventListener(event,fn,!!capture));bubble.remove();}};
  }
  const api={install,infer,selector};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckTooltips=api;
})(typeof window==='object'?window:globalThis);

;
// === shared/data-table.js ===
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

;
// === shared/range-selection.js ===
(function (root) {
  'use strict';
  function create() {
    let anchor = null;
    return {
      reset() { anchor = null; },
      apply(keys, selected, key, checked, shift, max = Infinity) {
        const ordered = [...new Set(keys)], end = ordered.indexOf(key), start = ordered.indexOf(anchor);
        const next = new Set(selected), changed = []; let limited = false;
        if (end < 0) return { selected: next, changed, limited };
        const range = shift && start >= 0 ? ordered.slice(Math.min(start, end), Math.max(start, end) + 1) : [key];
        if (!shift || start < 0) anchor = key;
        for (const id of range) {
          if (checked && !next.has(id)) { if (next.size >= max) { limited = true; continue; } next.add(id); changed.push(id); }
          else if (!checked && next.delete(id)) changed.push(id);
        }
        return { selected: next, changed, limited };
      }
    };
  }
  const ranges = new WeakMap();
  const visible = node => {const owner=root.DeckWindowedList?.owner(node);return !node.disabled&&!node.closest('[hidden], [inert], .lg-hidden')&&(owner?owner.getClientRects().length>0:node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden');};
  function rangeFor(owner) { if (!ranges.has(owner)) ranges.set(owner, create()); return ranges.get(owner); }
  function toggleMap(owner, selector, map, event, node, itemOf, keyOf = n => n.dataset.u) {
    const nodes = (root.DeckWindowedList?.query(owner,selector)||[...owner.querySelectorAll(selector)]).filter(visible), key = keyOf(node);
    const next = rangeFor(owner).apply(nodes.map(keyOf), new Set(map.keys()), key, !map.has(key), event.shiftKey).selected;
    for (const id of [...map.keys()]) if (!next.has(id)) map.delete(id);
    // Accepts a Map (key → item) or a Set of keys.
    for (const id of next) if (!map.has(id)) { if (map instanceof Map) map.set(id, itemOf(id) || { url: id }); else map.add(id); }
    for (const row of nodes) { const checked = map.has(keyOf(row)); row.classList.toggle('on', checked); row.setAttribute('aria-selected', String(checked)); }
    return next;
  }
  function bindCheckboxes(owner, { selector, key, get, set, paint }) {
    const range = create();
    let lastOrder = '';
    owner.addEventListener('click', event => {
      const box = event.target.closest(selector); if (!box || !visible(box)) return;
      const nodes = (root.DeckWindowedList?.query(owner,selector)||[...owner.querySelectorAll(selector)]).filter(visible), checked = box.checked;
      const keys = nodes.map(key);
      const orderSig = keys.join('\x00');
      if (lastOrder && orderSig !== lastOrder) range.reset();
      lastOrder = orderSig;
      const next = range.apply(keys, get(), key(box), checked, event.shiftKey).selected;
      set(next); for (const node of nodes) node.checked = next.has(key(node));
      if (paint) paint(box); box.checked = next.has(key(box));
    }, true);
    return range;
  }
  const api = { create, visible, toggleMap, bindCheckboxes, reset: owner => ranges.get(owner)?.reset() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DeckRangeSelection = api;
})(typeof window === 'undefined' ? globalThis : window);

;
// === shared/library-data.js ===
(function(root) {
  'use strict';
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const validItem = value => record(value) && typeof value.url === 'string' && !!value.url.trim();
  function item(value) {
    const result = { ...value, url: value.url.trim() };
    if (result.label != null && typeof result.label !== 'string') result.label = result.url;
    return result;
  }
  function items(value) { return Array.isArray(value) ? value.filter(validItem).map(item) : []; }
  function playlists(value) {
    const result = Object.create(null);
    if (record(value)) for (const [name, list] of Object.entries(value)) {
      if (Array.isArray(list)) result[name] = items(list);
    }
    return result;
  }
  function queue(value) {
    const source = Array.isArray(value) ? value : (record(value) && Array.isArray(value.items) ? value.items : []);
    const selected = Array.isArray(value) ? 0 : (Number.isInteger(value?.index) ? value.index : 0);
    const list = [], positions = [];
    source.forEach((entry, index) => { if (validItem(entry)) { list.push(item(entry)); positions.push(index); } });
    // Keep the selected item when invalid preceding entries are discarded.
    let index = positions.indexOf(selected);
    if (index < 0) index = selected < 0 ? -1 : Math.min(positions.filter(pos => pos < selected).length, Math.max(0, list.length - 1));
    return { items: list, index };
  }
  const api = { items, playlists, queue };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckLibraryData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

;
// === shared/playlist-formats.js ===
(function(root) {
  'use strict';
  function csvRows(text) {
    const rows = []; let row = [], field = '', quoted = false;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else if (c == null) throw Error('Unclosed CSV quote'); else field += c; }
      else if (c === '"' && !field) quoted = true;
      else if (c === ',' ) { row.push(field); field = ''; }
      else if (c === '\n' || c == null) { row.push(field.replace(/\r$/, '')); if (row.some(x => x.trim())) rows.push(row); row = []; field = ''; }
      else field += c;
    }
    return rows;
  }
  function parse(text, format) {
    const out = []; text = String(text || '').replace(/^\uFEFF/, '');
    if (format === 'csv' || /^\s*(?:"?url"?|"?title"?|"?name"?),/i.test(text)) {
      const rows = csvRows(text), head = (rows[0] || []).map(x => x.trim().toLowerCase());
      const u = head.findIndex(x => /^(url|link|location)$/.test(x)), t = head.findIndex(x => /^(title|label|name)$/.test(x));
      for (const r of rows.slice(u < 0 ? 0 : 1)) out.push({ url: (r[u < 0 ? 0 : u] || '').trim(), label: r[t < 0 ? 1 : t] || '' });
    } else {
      let label = '';
      for (const line of text.split(/\r?\n/)) {
        if (/^#EXTINF:/i.test(line)) { label = line.slice(line.indexOf(',') + 1).trim(); continue; }
        if (!line.trim() || line.trim().startsWith('#')) continue;
        out.push({ url: line.trim(), label }); label = '';
      }
    }
    return out.filter(x => /^(https?:\/\/|file:\/\/\/|[A-Za-z]:[\\/])/i.test(x.url));
  }
  function stringify(items, format) {
    const line = value => String(value || '').replace(/[\r\n]+/g, ' ');
    if (format === 'm3u') return '#EXTM3U\n' + items.map(x => '#EXTINF:-1,' + line(x.label || x.title || x.url) + '\n' + line(x.url)).join('\n') + '\n';
    const cell = value => { let s = String(value || ''); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    return '\uFEFFurl,title\r\n' + items.map(x => [x.url, x.label || x.title || ''].map(cell).join(',')).join('\r\n') + '\r\n';
  }
  const api = { csvRows, parse, stringify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DeckPlaylistFormats = api;
})(typeof window === 'undefined' ? globalThis : window);

;
// === shared/transcript-search.js ===
(function(root) {
  'use strict';
  const stop=new Set('a an and are as at be by for from had has have how i in is it of on or that the this to was were what when where which who with you video watched about'.split(' '));
  function tokens(s){return [...new Set(String(s||'').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu)||[])].filter(w=>!stop.has(w));}
  function chunks(doc) {
    const out=[];let lines=[],size=0,start=-1;
    const flush=()=>{if(lines.length)out.push({url:doc.url,label:doc.label,t:start,text:lines.join(' ')});lines=[];size=0;start=-1;};
    for(const s of doc.segments||[]){const text=String(s.text||'').trim();if(!text)continue;if(lines.length&&(size+text.length>900||(s.t>=0&&start>=0&&s.t-start>90)))flush();if(!lines.length)start=Number.isFinite(s.t)?s.t:-1;lines.push(text);size+=text.length;}
    flush();return out;
  }
  function search(docs,query,extra=[]){
    const original=tokens(query),expanded=tokens(extra.join(' ')).filter(t=>!original.includes(t)),rows=docs.flatMap(chunks),terms=[...original,...expanded];
    if(!terms.length)return [];
    const sets=rows.map(r=>new Set(tokens(r.text+' '+r.label))),df=new Map(terms.map(t=>[t,sets.reduce((n,set)=>n+Number(set.has(t)),0)]));
    const ranked=rows.map((row,i)=>{const ts=sets[i];let score=0;for(const t of terms)if(ts.has(t))score+=(original.includes(t)?2:1)*Math.log(1+(rows.length+1)/((df.get(t)||0)+1));if(String(row.text).toLowerCase().includes(String(query).toLowerCase()))score+=6;return {...row,id:'c'+i,score};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.t-b.t);
    const counts=new Map();return ranked.filter(x=>{const n=counts.get(x.url)||0;counts.set(x.url,n+1);return n<5;});
  }
  function validMoments(raw,segments){const max=Math.max(0,...segments.map(s=>Number(s.t)||0));return (Array.isArray(raw)?raw:[]).filter(x=>Number.isFinite(x.t)&&x.t>=0&&x.t<=max+1&&typeof x.text==='string').map(x=>({t:x.t,text:x.text.slice(0,600)})).sort((a,b)=>a.t-b.t).slice(0,12);}
  const api={tokens,chunks,search,validMoments};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeckTranscriptSearch=api;
})(typeof window==='undefined'?globalThis:window);

;
// === shared/chat-replay-import.js ===
(function(root){
  'use strict';
  function seconds(v){
    if(typeof v==='number')return v;
    if(typeof v!=='string')return NaN;
    const p=v.trim().split(':');
    if(!p.length||p.length>3||p.some((part,i)=>!(i===p.length-1?/^\d+(?:\.\d+)?$/:/^\d+$/).test(part))||p.slice(1).some(part=>+part>=60))return NaN;
    return p.reduce((n,x)=>n*60+Number(x),0);
  }
  function normalize(x,i){
    if(!x||typeof x!=='object'||Array.isArray(x))return null;
    const fragments=Array.isArray(x.message?.fragments)?x.message.fragments:[];
    const t=seconds(x.t??x.offset??x.content_offset_seconds??x.timestamp),user=String(x.user||x.author||x.commenter?.display_name||x.commenter?.name||'?'),text=String(x.text||x.message?.body||fragments.map(f=>f?.text||'').join('')||'');
    return Number.isFinite(t)&&t>=0&&text.trim()?{id:'import:'+i,t,user,text:text.slice(0,4000),color:x.color||'',plat:x.plat||''}:null;
  }
  function parse(raw){let source;try{const o=JSON.parse(raw);source=Array.isArray(o)?o:o.comments||o.messages||o.msgs;}catch(_){}
    if(!Array.isArray(source)){source=[];for(const line of String(raw||'').split(/\r?\n/)){const m=line.match(/^\[?(\d+(?::\d{2}){1,2}(?:\.\d+)?)\]?\s+([^:]+):\s*(.+)$/);if(m)source.push({t:seconds(m[1]),user:m[2],text:m[3]});}}
    return source.map(normalize).filter(Boolean).sort((a,b)=>a.t-b.t);
  }
  const api={parse,seconds};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeckChatReplayImport=api;
})(typeof window==='undefined'?globalThis:window);

;
// === shared/live-follows.js ===
(function(root) {
  'use strict';
  function identity(item) {
    if (!item) return null;
    let url;
    try { url=new URL(item.url); } catch (_) { return null; }
    const host=url.hostname.toLowerCase().replace(/^www\./,''),path=url.pathname.split('/').filter(Boolean);
    if(host==='twitch.tv'||host==='kick.com') {
      const platform=host==='twitch.tv'?'twitch':'kick';
      const channel=String(item.login||(['videos','clips'].includes(path[0])?item.channelId:path[0])||'').toLowerCase();
      return /^[\w-]+$/.test(channel)?{platform,channel,key:platform+':'+channel}:null;
    }
    if(host==='youtube.com'||host==='youtu.be') {
      let channel=item.channelId||item.chId||(path[0]==='channel'?path[1]:'');
      if(!channel) { const video=url.searchParams.get('v')||(host==='youtu.be'?path[0]:'');if(video)channel='video:'+video; }
      return channel?{platform:'youtube',channel:String(channel),key:'youtube:'+channel}:null;
    }
    return null;
  }
  function create(deck,notify=()=>{},options={}) {
    const entries=new Map(),bulk=new Map();let queue=[],running=0,epoch=0,disposed=false,oauth=null;
    const partitionFor=platform=>options.partitionFor?.(platform)||null;
    const entryKey=id=>id.key+'|'+(partitionFor(id.platform)||'main');
    const account=()=>oauth||(oauth=Promise.resolve().then(()=>deck.getOAuthStatus?.()).catch(()=>null));
    function imported(platform) {
      if(!bulk.has(platform))bulk.set(platform,(async()=>{
        const status=await account();
        const method=platform==='twitch'?'importTwitchFollows':'importYouTubeSubs';
        if(!status?.[platform]||!deck[method])return null;
        const reply=await deck[method]({all:true});
        if(!reply?.ok)return null;
        const keys=new Set((reply.follows||reply.channels||[]).map(identity).filter(Boolean).map(x=>x.key));
        return {keys,complete:reply.complete!==false};
      })().catch(()=>null));
      return bulk.get(platform);
    }
    async function read(id) {
      let data=null;
      if(id.platform!=='kick') {
        data=await imported(id.platform);
        if(data&&id.platform==='youtube'&&id.channel.startsWith('video:')) {
          try {
            const video=id.channel.slice(6);
            const info=options.resolveChannel?await options.resolveChannel(video):await deck.ytInfo?.(video);
            const channel=typeof info==='string'?info:info?.channelId;
            if(/^UC[\w-]{22}$/.test(channel||''))id={...id,channel,key:'youtube:'+channel};
          } catch (_) {}
        }
        if(data?.keys.has(id.key))return {state:'yes'};
      }
      // OAuth and the signed-in player can belong to different accounts.
      // A negative OAuth list must not hide the browser account's follows.
      const reply=await deck.webFollow?.({platform:id.platform,channel:id.channel,partition:id.partition,action:'status',fast:true});
      if(reply?.ok&&typeof reply.following==='boolean')return {state:reply.following||reply.subscribed===true?'yes':'no'};
      if(data?.complete&&!id.channel.startsWith('video:')&&(!reply||reply.needLogin))return {state:'no'};
      return {state:reply?.needLogin?'login':'unknown'};
    }
    function pump() {
      while(!disposed&&running<4&&queue.length) {
        const job=queue.shift();running++;
        Promise.resolve().then(()=>read(job.id)).catch(()=>({state:'unknown'})).then(result=>{
          if(!disposed&&job.epoch===epoch){entries.set(job.key,{...result,platform:job.id.platform});notify();}
        }).finally(()=>{running--;pump();});
      }
    }
    return {
      ensure(items) {
        for(const item of items||[]) {
          const id=identity(item);if(!id)continue;const key=entryKey(id);if(entries.has(key))continue;
          entries.set(key,{state:'pending',platform:id.platform});queue.push({id:{...id,partition:partitionFor(id.platform)},key,epoch});
        }
        pump();
      },
      allows(item) { const id=identity(item);return !!id&&entries.get(entryKey(id))?.state==='yes'; },
      summary(items) {
        const counts={yes:0,no:0,pending:0,unknown:0,login:new Set()};
        for(const item of items||[]) {
          const id=identity(item),entry=id&&entries.get(entryKey(id)),state=entry?.state||(!id?'unknown':'pending');
          if(state==='login')counts.login.add(id.platform);else counts[state]++;
        }
        return {...counts,login:[...counts.login]};
      },
      reset() {epoch++;entries.clear();bulk.clear();queue=[];oauth=null;},
      dispose() {disposed=true;epoch++;queue=[];}
    };
  }
  const api={identity,create};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DeckLiveFollows=api;
})(typeof window==='object'?window:globalThis);

;
// === shared/theme-palette.js ===
(function(root) {
  'use strict';
  const fields = { bg: '--bg', bgRaised: '--bg-raised', bgInset: '--bg-inset', line: '--line', text: '--text',
    textDim: '--text-dim', textFaint: '--text-faint', tally: '--tally', focus: '--focus', focusInk: '--focus-ink',
    tallyInk: '--tally-ink', good: '--good', info: '--info', danger: '--danger', warning: '--warning', onAccent: '--on-accent', onTally: '--on-tally' };
  const adjusted = ['text', 'textDim', 'textFaint', 'focusInk', 'tallyInk', 'good', 'info', 'danger', 'warning', 'onAccent', 'onTally'];
  const fallback = { good: '#7fd1a6', info: '#70bdff', danger: '#ff7b72', warning: '#e3b341', onAccent: '#1a0d08', onTally: '#1a0d08' };
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('span'); probe.style.setProperty('display', 'none', 'important');
  const colorCache = new Map();
  function channels(value) {
    const raw = String(value || '').trim();
    if (!raw) return [0, 0, 0];
    const cached = colorCache.get(raw);
    if (cached) return cached;
    let rgb = null;
    if (raw[0] === '#') {
      if (raw.length === 7 || raw.length === 9) {
        const r = parseInt(raw.slice(1, 3), 16), g = parseInt(raw.slice(3, 5), 16), b = parseInt(raw.slice(5, 7), 16);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) rgb = [r, g, b];
      } else if (raw.length === 4 || raw.length === 5) {
        const r = parseInt(raw[1] + raw[1], 16), g = parseInt(raw[2] + raw[2], 16), b = parseInt(raw[3] + raw[3], 16);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) rgb = [r, g, b];
      }
    } else if (/^rgba?\(/i.test(raw)) {
      const m = raw.match(/[\d.]+/g);
      if (m && m.length >= 3) rgb = [Math.round(+m[0]), Math.round(+m[1]), Math.round(+m[2])];
    }
    if (!rgb) {
      // Canvas 2D resolves CSS colors (hsl, named, color-mix) without touching DOM or forcing style recalc.
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = '#000000';
      context.fillStyle = raw;
      context.fillRect(0, 0, 1, 1);
      const d = context.getImageData(0, 0, 1, 1).data;
      rgb = [d[0], d[1], d[2]];
      // Fallback to probe only if value used var(...) that canvas couldn't parse.
      if (raw.includes('var(') && rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0) {
        probe.style.setProperty('color', raw, 'important');
        document.documentElement.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
        rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      }
    }
    if (colorCache.size < 512) colorCache.set(raw, rgb);
    return rgb;
  }
  const hex = color => '#' + color.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
  const luminance = color => color.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  function readable(color, surfaces, minimum) {
    const pass = value => surfaces.every(bg => contrast(value, bg) >= minimum);
    if (pass(color)) return color;
    const end = surfaces.reduce((n, bg) => n + luminance(bg), 0) / surfaces.length > .3 ? 0 : 255;
    for (let step = 1; step <= 100; step++) {
      const value = color.map(v => Math.round(v + (end - v) * step / 100));
      if (pass(value)) return value;
    }
    return [end, end, end];
  }
  function read() {
    const style = getComputedStyle(document.documentElement), palette = {};
    for (const [name, field] of Object.entries(fields)) {
      const value = style.getPropertyValue(field).trim() || fallback[name];
      if (value) palette[name] = hex(channels(value));
    }
    return palette;
  }
  function reset() { for (const field of Object.values(fields)) document.documentElement.style.removeProperty(field); }
  function ensureReadable() {
    for (const name of adjusted) document.documentElement.style.removeProperty(fields[name]);
    const palette = read();
    const surfaces = [palette.bg, palette.bgRaised, palette.bgInset].map(channels);
    const tint = (color, bg) => color.map((v, i) => v * .15 + bg[i] * .85);
    const focus = channels(palette.focus), tally = channels(palette.tally);
    const textSurfaces = surfaces.concat(surfaces.map(bg => tint(focus, bg)));
    for (const name of ['text', 'textDim', 'textFaint']) palette[name] = hex(readable(channels(palette[name]), textSurfaces, 4.6));
    palette.focusInk = hex(readable(focus, textSurfaces, 4.6));
    palette.tallyInk = hex(readable(tally, surfaces.concat(surfaces.map(bg => tint(tally, bg))), 4.6));
    for (const name of ['good', 'info', 'danger', 'warning']) {
      const color = channels(palette[name]);
      palette[name] = hex(readable(color, surfaces.concat(surfaces.map(bg => tint(color, bg))), 4.6));
    }
    const ink = fill => contrast([0, 0, 0], fill) >= contrast([255, 255, 255], fill) ? '#000000' : '#ffffff';
    palette.onAccent = ink(focus); palette.onTally = ink(tally);
    for (const name of adjusted) document.documentElement.style.setProperty(fields[name], palette[name]);
    return palette;
  }
  function apply(palette, aliases) {
    if (!palette || typeof palette !== 'object') return;
    for (const [name, value] of Object.entries(palette)) {
      const field = aliases && aliases[name] || fields[name];
      if (field && /^#[0-9a-f]{6}$/i.test(value)) document.documentElement.style.setProperty(field, value);
    }
  }
  root.DeckThemePalette = { read, reset, ensureReadable, apply, fields };
})(window);

;
// === shared/theme-boot.js ===
(function () {
  try {
    var cl = document.documentElement.classList;
    var t = localStorage.getItem('deck_theme') || 'default';
    if (t && t !== 'default' && /^[a-z0-9-]+$/i.test(t) && !/^my-/i.test(t)) cl.add('theme-' + t);
    if (localStorage.getItem('deck_theme_light') === '1') cl.add('theme-light');
    var raw = localStorage.getItem('deck_theme_palette_v1');
    if (raw && window.DeckThemePalette) {
      var pal = JSON.parse(raw);
      if (pal && typeof pal === 'object') {
        cl.add('theme-palette');
        window.DeckThemePalette.apply(pal);
      }
    }
    var acc = localStorage.getItem('deck_accent') || '';
    if (/^#[0-9a-f]{6}$/i.test(acc)) document.documentElement.style.setProperty('--focus', acc);
  } catch (_) {}
})();

;
// === shared/date-time.js ===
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

;
// === shared/chat-link-previews.js ===
// Shared by the main renderer and detached Deck panels. Remote HTML is never inserted.
(function (root) {
  'use strict';
  function install({ load, open }) {
    let card, anchor, url, timer, hideTimer, ticket = 0;
    const inflight = new Map();
    const observer = new MutationObserver(() => { if (url && !anchor?.isConnected) refresh(); });
    const safe = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch (_) { return null; } };
    function node(tag, cls, value) { const e = document.createElement(tag); if (cls) e.className = cls; if (value) e.textContent = String(value); return e; }
    function stopMedia() { card?.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); }
    function hide() {
      clearTimeout(timer); clearTimeout(hideTimer); ticket++;
      observer.disconnect();
      if (anchor) anchor.removeAttribute('aria-describedby');
      stopMedia(); if (card) card.style.display = 'none'; anchor = null; url = null;
    }
    function scheduleHide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { if (!card?.matches(':hover') && !card?.contains(document.activeElement) && !anchor?.matches(':hover') && anchor !== document.activeElement) hide(); }, 220);
    }
    function position() {
      if (!card || card.style.display === 'none' || !anchor?.isConnected) return;
      const r = anchor.getBoundingClientRect();
      card.style.maxHeight = Math.max(80, Math.min(600, innerHeight - 16)) + 'px';
      const box = card.getBoundingClientRect();
      let left = r.left, top = r.bottom + 6;
      // Put the card beside a chat sidebar when space permits, keeping nearby links reachable.
      if (r.left - box.width >= 18) { left = r.left - box.width - 10; top = r.top; }
      else if (r.right + box.width <= innerWidth - 18) { left = r.right + 10; top = r.top; }
      else if (top + box.height > innerHeight - 8) top = r.top - box.height - 6;
      card.style.left = Math.max(8, Math.min(innerWidth - box.width - 8, left)) + 'px';
      card.style.top = Math.max(8, Math.min(innerHeight - box.height - 8, top)) + 'px';
    }
    function element() {
      if (card) return card;
      card = node('section', 'link-preview'); card.id = 'linkPreview'; card.style.display = 'none';
      card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Linked post preview');
      document.body.appendChild(card);
      card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
      card.addEventListener('mouseleave', scheduleHide);
      card.addEventListener('focusin', () => clearTimeout(hideTimer));
      card.addEventListener('focusout', scheduleHide);
      card.addEventListener('click', e => {
        const a = e.target.closest('.lp-open'); if (!a) return;
        e.preventDefault(); const link = safe(a.href); if (link) open(link);
      });
      return card;
    }
    function header(preview, link) {
      let host = ''; try { host = new URL(link).hostname; } catch (_) {}
      const row = node('div', 'lp-host');
      row.appendChild(node('span', '', preview?.site || host));
      const close = node('button', 'lp-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close preview'); close.addEventListener('click', hide); row.appendChild(close);
      return row;
    }
    function render(preview, link) {
      stopMedia(); card.replaceChildren(header(preview, link));
      if (preview?.ok) {
        if (preview.author) {
          const author = node('div', 'lp-author');
          if (safe(preview.avatar)) { const img = node('img', 'lp-avatar'); img.src = preview.avatar; img.alt = ''; img.referrerPolicy = 'no-referrer'; img.addEventListener('error', () => img.remove()); author.appendChild(img); }
          author.appendChild(node('span', '', preview.author)); card.appendChild(author);
        }
        if (preview.title) card.appendChild(node('div', 'lp-title', preview.title));
        if (preview.desc) { const desc = node('div', 'lp-desc', preview.desc); desc.dir = 'auto'; card.appendChild(desc); }
        if (preview.quote?.text) { const quote = node('blockquote', 'lp-quote'); if (preview.quote.author) quote.appendChild(node('b', '', preview.quote.author)); quote.appendChild(node('div', '', preview.quote.text)); card.appendChild(quote); }
        const media = Array.isArray(preview.media) ? preview.media.slice(0, 8) : preview.img ? [{ type: 'image', url: preview.img }] : [];
        if (media.length) {
          const gallery = node('div', 'lp-media');
          for (const item of media) {
            if (!safe(item.url)) continue;
            const video = item.type === 'video';
            const el = node(video ? 'video' : 'img', video ? 'lp-video' : 'lp-img');
            el.referrerPolicy = 'no-referrer';
            if (video) {
              el.controls = true; el.preload = 'none'; el.playsInline = true; el.setAttribute('aria-label', item.alt || 'Post video');
              if (safe(item.poster)) el.poster = item.poster;
            } else { el.alt = item.alt || 'Image from linked post'; el.loading = 'lazy'; }
            el.addEventListener(video ? 'loadedmetadata' : 'load', position);
            el.addEventListener('error', () => {
              const label = node('div', 'lp-media-error', video ? 'Video unavailable here. Open the post to watch.' : 'Image unavailable. Open the post to view.'); el.replaceWith(label); position();
            }, { once: true });
            el.src = item.url; gallery.appendChild(el);
          }
          card.appendChild(gallery);
        }
      } else card.appendChild(node('div', 'lp-error', preview?.error || 'This site did not provide a public preview. Open the post to view it.'));
      const action = node('a', 'lp-open', 'Open original post ↗'); action.href = link; action.rel = 'noopener noreferrer'; action.target = '_blank'; card.appendChild(action);
      card.setAttribute('aria-busy', 'false'); position();
    }
    async function show(a, link, id) {
      if (id !== ticket || !anchor?.isConnected) return;
      a = anchor; // A chat redraw can replace the row during the debounce.
      element(); stopMedia(); card.replaceChildren(header(null, link), node('div', 'lp-loading', 'Loading post…'));
      card.style.display = 'block'; card.setAttribute('aria-busy', 'true'); a.setAttribute('aria-describedby', card.id); position();
      try {
        let work = inflight.get(link);
        if (!work) { work = Promise.resolve().then(() => load(link)); inflight.set(link, work); work.finally(() => { if (inflight.get(link) === work) inflight.delete(link); }).catch(() => {}); }
        const preview = await work;
        if (id === ticket && url === link && anchor?.isConnected) render(preview, link);
      } catch (_) { if (id === ticket && url === link) render(null, link); }
    }
    function start(a) {
      const link = safe(a.getAttribute('data-url') || a.getAttribute('href')); if (!link) return;
      clearTimeout(hideTimer); clearTimeout(timer);
      if (a === anchor && link === url && card && card.style.display !== 'none') { position(); return; }
      if (anchor) anchor.removeAttribute('aria-describedby');
      stopMedia(); if (card) card.style.display = 'none';
      anchor = a; url = link; const id = ++ticket;
      observer.observe(document.body, { childList: true, subtree: true });
      timer = setTimeout(() => show(a, link, id), 300);
    }
    document.addEventListener('mouseover', e => { const a = e.target.closest?.('a.chat-link'); if (a && !a.contains(e.relatedTarget)) start(a); });
    document.addEventListener('mouseout', e => { const a = e.target.closest?.('a.chat-link'); if (a && !a.contains(e.relatedTarget)) scheduleHide(); });
    document.addEventListener('focusin', e => { const a = e.target.closest?.('a.chat-link'); if (a) start(a); });
    document.addEventListener('focusout', e => { if (e.target.closest?.('a.chat-link')) scheduleHide(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && card?.style.display !== 'none') hide(); });
    window.addEventListener('blur', hide);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', e => { if (!card?.contains(e.target)) position(); }, true);
    function refresh() {
      if (!url || anchor?.isConnected) return;
      const next = Array.from(document.querySelectorAll('a.chat-link')).find(a => safe(a.getAttribute('data-url') || a.getAttribute('href')) === url);
      if (next) { anchor = next; anchor.setAttribute('aria-describedby', 'linkPreview'); position(); } else hide();
    }
    return { refresh, hide };
  }
  root.DeckChatLinkPreviews = { install };
})(window);

;
// === shared/playback-tools.js ===
(function(root) {
  'use strict';
  const finite = n => typeof n === 'number' && Number.isFinite(n);
  function clampTime(t, duration) {
    if (!finite(+t)) return null;
    return Math.max(0, finite(duration) && duration > 0 ? Math.min(Math.max(0, duration - 0.001), +t) : +t);
  }
  class SeekTrail {
    constructor(limit = 100) { this.limit = limit; this.entries = []; this.cursor = 0; }
    record(from, to, label = 'Seek') {
      if (!finite(from) || !finite(to) || from < 0 || to < 0 || Math.abs(from - to) < 0.0005) return false;
      this.entries.splice(this.cursor);
      this.entries.push({ from, to, label });
      if (this.entries.length > this.limit) this.entries.shift();
      this.cursor = this.entries.length;
      return true;
    }
    target(dir, current) {
      const entry = this.entries[dir < 0 ? this.cursor - 1 : this.cursor];
      if (!entry) return null;
      return { entry, value: dir < 0 ? entry.from : entry.to, current, dir };
    }
    commit(move) {
      if (!move || move.entry !== this.entries[move.dir < 0 ? this.cursor - 1 : this.cursor]) return false;
      if (move.dir < 0) { if (finite(move.current)) move.entry.to = move.current; this.cursor--; }
      else this.cursor++;
      return true;
    }
    get canUndo() { return this.cursor > 0; }
    get canRedo() { return this.cursor < this.entries.length; }
  }
  function fpsInfo(video) {
    const probed = +(video && video._deckInfo && video._deckInfo.video && video._deckInfo.video.fps);
    const measured = +(video && video._pbFps);
    if (probed >= 1 && probed <= 240) return { fps: probed, source: video?._deckInfo?.video?.variableRate ? 'variable-rate file average' : 'file metadata', estimated: !!video?._deckInfo?.video?.variableRate };
    if (measured >= 1 && measured <= 240) return { fps: measured, source: 'measured', estimated: true };
    return { fps: 30, source: 'assumed', estimated: true };
  }
  function frameAt(t, fps) { return Math.max(0, Math.floor(Math.max(0, +t || 0) * fps + 0.0001)); }
  function frameTarget(t, dir, count, fps, duration) {
    if (!(finite(fps) && fps > 0)) return null;
    return clampTime((frameAt(t, fps) + (dir < 0 ? -1 : 1) * Math.max(1, Math.floor(count || 1))) / fps + 0.00001, duration);
  }
  function timecode(t, format = 'clock', fps = 30) {
    t = Math.max(0, finite(t) ? t : 0);
    if (format === 'seconds') return t.toFixed(3) + ' s';
    const pad = (v, n = 2) => String(v).padStart(n, '0');
    if (format === 'frames') {
      const n = frameAt(t, fps), base = Math.max(1, Math.round(fps));
      return pad(Math.floor(n / (base * 3600))) + ':' + pad(Math.floor(n / (base * 60)) % 60) + ':' + pad(Math.floor(n / base) % 60) + ':' + pad(n % base);
    }
    const ms = Math.floor(t * 1000 + 0.0001), seconds = Math.floor(ms / 1000);
    return pad(Math.floor(seconds / 3600)) + ':' + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60) + '.' + pad(ms % 1000, 3);
  }
  function fineWindow(center, duration, span = 10) {
    const end = finite(duration) && duration > 0 ? Math.max(0, duration - 0.001) : Math.max(0, center + span / 2);
    const width = Math.min(span, end);
    const lo = Math.max(0, Math.min(end - width, center - width / 2));
    return { lo, hi: lo + width };
  }
  const fields = ['speed', 'volume', 'muted', 'quality', 'cc', 'zoom', 'autoNext'];
  function clean(values) {
    const out = {};
    if (!values || typeof values !== 'object') return out;
    if (finite(values.speed) && values.speed >= 0.0625 && values.speed <= 4) out.speed = values.speed;
    if (finite(values.volume) && values.volume >= 0 && values.volume <= 200) out.volume = values.volume;
    for (const k of ['muted', 'cc', 'autoNext']) if (typeof values[k] === 'boolean') out[k] = values[k];
    if (typeof values.quality === 'string' && /^(auto|ladder|audio|\d{3,4})$/.test(values.quality)) out.quality = values.quality;
    if (values.zoom && typeof values.zoom === 'object') {
      const z = values.zoom, num = (value, fallback) => finite(value) ? value : fallback;
      out.zoom = { mode: typeof z.mode === 'string' ? z.mode : 'fit', z: Math.max(0.1, Math.min(10, num(z.z, 1))), x: num(z.x, 0), y: num(z.y, 0), rot: num(z.rot, 0), fh: z.fh === true, fv: z.fv === true };
    }
    return out;
  }
  function resolve(layers) {
    const result = {};
    for (const layer of layers) for (const [key, value] of Object.entries(clean(layer.values))) {
      const chain = result[key] ? result[key].chain : [];
      result[key] = { value, source: layer.source, key: layer.key, chain: [...chain, { source: layer.source, value, key: layer.key }] };
    }
    return result;
  }
  function compatible(info) { return !!(info && info.ok && info.plan && !info.plan.need && (!info.video || info.video.ok !== false)); }
  function transitionSeconds(mode, seconds, currentAudio, nextAudio) {
    return mode === 'crossfade' && currentAudio && nextAudio ? Math.max(0, Math.min(12, +seconds || 0)) : 0;
  }
  const api = { SeekTrail, clampTime, fpsInfo, frameAt, frameTarget, timecode, fineWindow, fields, clean, resolve, compatible, transitionSeconds };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckPlaybackTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

;
// === shared/media-identity.js ===
(function(root){
  'use strict';
  let aliases=new Map();
  const url=file=>{if(/^file:/i.test(file))return new URL(file).href;const normalized=String(file).replace(/\\/g,'/'),href=normalized.startsWith('//')?'file:'+normalized:'file://'+(normalized.startsWith('/')?'':'/')+normalized;return new URL(encodeURI(href).replace(/#/g,'%23').replace(/\?/g,'%3F')).href;};
  const key=value=>/Win/i.test(root.navigator.platform)?value.toLowerCase():value;
  function canonical(value){if(!/^file:/i.test(String(value)))return value;let result=value;const seen=new Set();try{while(aliases.has(key(url(result)))&&!seen.has(key(url(result)))){seen.add(key(url(result)));result=aliases.get(key(url(result)));}}catch(_){}return result;}
  function sameFile(a,b){if(!a||!b)return false;try{return key(url(canonical(url(a))))===key(url(canonical(url(b))));}catch(_){return a===b;}}
  async function refresh(){const response=await root.deck.mediaRelinks({action:'links'});if(!response.ok)throw Error(response.error);const next=new Map();for(const link of response.links)next.set(key(url(link.target)),url(link.file));aliases=next;return response.links;}
  root.DeckMediaIdentity={canonical,sameFile,refresh,ready:refresh().catch(error=>{console.warn('Media relinks could not load:',error.message);})};
})(window);

;
// === shared/transcript-quality.js ===
(function(root){
  'use strict';
  function review(segments, range={}) {
    const issues=[];let previous=null;
    const add=(index,type,message,t,end)=>issues.push({index,type,message,t:Number.isFinite(t)?Math.max(0,t):0,end:Number.isFinite(end)?end:null});
    const normalized=text=>String(text||'').toLocaleLowerCase().replace(/[\s\p{P}]+/gu,' ').trim();
    for(const [index,cue] of (segments||[]).entries()){
      const {t,d}=cue,text=String(cue.text||'').trim(),end=t+d,valid=Number.isFinite(t)&&Number.isFinite(d)&&t>=0&&d>0;
      if(!valid)add(index,'timing','Invalid start or duration. Check against the recording.',t,end);
      if(!text)add(index,'empty','This subtitle has no text.',t,end);
      if(valid&&Number.isFinite(range.to)&&end>range.to+0.1)add(index,'timing','This subtitle extends beyond the transcribed range.',t,end);
      if(valid&&text.length/d>35&&text.length>45)add(index,'density','Unusually dense text for this duration. Check the timing or wording.',t,end);
      if(valid&&d>20&&text.length<20)add(index,'duration','A short phrase spans a long interval. Check its end time.',t,end);
      if(/\b(.{3,45}?)\s+\1\s+\1\s+\1\b/iu.test(text))add(index,'repetition','A phrase repeats several times. It may be speech or a recognition loop.',t,end);
      if(previous&&valid){
        const gap=t-previous.end;
        if(gap < -0.25)add(index,'overlap','Subtitle overlaps the previous line. Speakers may be talking together.',t,end);
        if(gap>=20)add(index,'gap','No transcript for '+Math.round(gap)+' seconds. This may be silence; replay to check.',previous.end,t);
        if(normalized(text)&&normalized(text)===normalized(previous.text)&&text.length>=8&&gap<3)add(index,'repetition','Same text as the previous line. Check whether it was repeated aloud.',t,end);
      }else if(!previous&&valid&&Number.isFinite(range.from)&&t-range.from>=20)add(index,'gap','No transcript at the start of this range. This may be silence.',range.from,t);
      if(valid)previous={end,text};
    }
    if(previous&&Number.isFinite(range.to)&&range.to-previous.end>=20)add(segments.length-1,'gap','No transcript at the end of this range. This may be silence.',previous.end,range.to);
    return issues;
  }
  const api={review};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckTranscriptQuality=api;
})(typeof globalThis!=='undefined'?globalThis:this);

;
// === shared/workspace-history.js ===
(function(root){
  'use strict';
  const clone=value=>JSON.parse(JSON.stringify(value));
  function signature(snapshot){return JSON.stringify({layoutCount:snapshot.layoutCount,autoFit:snapshot.autoFit,slots:snapshot.slots,ws:snapshot.ws});}
  function difference(before,after){const a=(before?.slots||[]).filter(Boolean),b=(after?.slots||[]).filter(Boolean),left=new Set(a.map(s=>s.url)),right=new Set(b.map(s=>s.url));return {added:b.filter(s=>!left.has(s.url)).map(s=>s.label||s.url),removed:a.filter(s=>!right.has(s.url)).map(s=>s.label||s.url),layout:before?.layoutCount!==after?.layoutCount||JSON.stringify(before?.ws)!==JSON.stringify(after?.ws),controls:JSON.stringify(a)!==JSON.stringify(b)};}
  function append(entries,snapshot,label,now=Date.now()){
    if(!snapshot||!Array.isArray(snapshot.slots))throw Error('A workspace snapshot is required.');const next=entries.filter(e=>e&&e.snapshot&&Array.isArray(e.snapshot.slots));
    if(!label&&next.length&&signature(next.at(-1).snapshot)===signature(snapshot))return next;
    next.push({id:String(now)+'-'+Math.random().toString(36).slice(2,9),at:now,label:String(label||'Automatic checkpoint').slice(0,100),snapshot:clone(snapshot)});let kept=next.slice(-20);while(JSON.stringify(kept).length>1500000&&kept.length>1)kept.shift();return kept;
  }
  const api={signature,difference,append};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckWorkspaceRevisions=api;
})(typeof globalThis!=='undefined'?globalThis:this);

;
// === shared/quality-recovery.js ===
(function(root){
  'use strict';
  function ceiling(value,manual){const configured=Number(value),chosen=Number(manual);return Math.min([configured,chosen].filter(n=>Number.isFinite(n)&&n>=144).reduce((a,b)=>Math.min(a,b),1080),4320);}
  function advance(state,{now,healthy,problem=false,stableSeconds=45}){
    const next={...state};if(problem||!healthy){next.since=null;next.reason=problem?'Recent stall or bandwidth pressure':'Waiting for healthy playback';return {...next,ready:false};}
    if(!Number.isFinite(next.since))next.since=now;const remaining=Math.max(0,Math.ceil(Math.max(10,Math.min(300,stableSeconds))*1000-(now-next.since)));
    return {...next,ready:remaining===0,remaining:Math.ceil(remaining/1000),reason:remaining?'Stable playback required for '+Math.ceil(remaining/1000)+' more seconds':'Stable playback; next quality step is ready'};
  }
  const api={ceiling,advance};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckQualityRecovery=api;
})(typeof globalThis!=='undefined'?globalThis:this);

;
// === shared/duplicate-aliases.js ===
(function(root){
  'use strict';
  function mapTime(time,sourceOffset=0,targetOffset=0,duration=0){if(![time,sourceOffset,targetOffset].every(Number.isFinite))return null;const target=time-sourceOffset+targetOffset;return target<0||duration>0&&target>=duration?null:target;}
  function offsets(keys,values={}){if(keys.length<2)throw Error('Choose at least two copies.');const out={};for(const [index,key]of keys.entries()){const n=index===0?0:Number(values[key]??0);if(!Number.isFinite(n)||Math.abs(n)>86400)throw Error('Offsets must be within 24 hours.');out[key]=n;}return out;}
  const rejection=urls=>JSON.stringify([...new Set(urls)].sort());
  const api={mapTime,offsets,rejection};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDuplicateAliases=api;
})(typeof globalThis!=='undefined'?globalThis:this);

;
// === shared/level-matching.js ===
(function(root){
  'use strict';
  function targetGain({loudness,target=-16,seconds=0,current=0,elapsed=.1,initial=false}){
    if(!Number.isFinite(loudness)||loudness < -65)return {gain:initial?0:current,ready:false};
    const desired=Math.max(-18,Math.min(seconds>=10?3:0,target-loudness));
    if(initial)return {gain:Math.min(0,desired),ready:false};
    const step=Math.max(-1*Math.min(1,elapsed),Math.min(.25*Math.min(1,elapsed),desired-current));
    return {gain:current+step,ready:seconds>=10,target:desired};
  }
  function routeDecision(wanted,available,policy='pause'){const missing=!!wanted&&wanted!=='default'&&!available.includes(wanted);return {missing,pause:missing&&policy!=='default',fallback:missing?'default':wanted||'default',wanted:wanted||'default'};}
  const api={targetGain,routeDecision};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckLevelMatching=api;
})(typeof globalThis!=='undefined'?globalThis:this);

;
// === shared/reference-input.js ===
(function(root){
  'use strict';
  const keys=new Set(['+','=','-','0','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  // Reserve image navigation before Deck's global media shortcut handlers.
  root.addEventListener('keydown',event=>{const viewport=event.target.closest?.('.ri-viewport');if(!viewport||!keys.has(event.key)||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;event.preventDefault();event.stopImmediatePropagation();viewport.dispatchEvent(new CustomEvent('deck-reference-key',{detail:{key:event.key}}));},{capture:true});
})(window);

;
// === shared/live-speed.js ===
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckLiveSpeed = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  // Self-contained so the same measurement runs in cross-origin player frames.
  function inspect(video, live, target) {
    if (!live || !video || video.paused || video.ended || video.seeking || !Number.isFinite(video.currentTime) || !(video.playbackRate > 1.01)) return null;
    try {
      const ranges = video.seekable;
      if (!ranges || !ranges.length) return null;
      const end = ranges.end(ranges.length - 1), start = ranges.start(ranges.length - 1), t = video.currentTime;
      if (!Number.isFinite(end) || !Number.isFinite(start) || end <= start || t < start - .25 || t > end + 1) return null;
      const gap = Math.max(0, end - t);
      // Leave room for the next live segment and a delayed telemetry response.
      const margin = Math.min(8, Math.max(4, 2 + (video.playbackRate - 1) * 2));
      const atTarget = Number.isFinite(target) && target >= start && target <= end && end - target <= 30 && target - t <= 1.5;
      return gap <= margin || atTarget ? { gap, margin } : null;
    } catch (_) { return null; }
  }
  return { inspect };
});

;
// === shared/feature-workflows.js ===
(function(root) {
  'use strict';
  const num = v => typeof v === 'number' && Number.isFinite(v);
  function queueEstimate(items) {
    let seconds = 0, unknown = 0, live = 0;
    for (const item of items) {
      if (item.live) { live++; continue; }
      if (!num(item.duration) || item.duration <= 0) { unknown++; continue; }
      seconds += Math.max(0, item.duration - (num(item.position) ? Math.max(0,item.position) : 0)) / (num(item.speed) && item.speed > 0 ? item.speed : 1);
    }
    return { seconds, unknown, live, complete: !unknown && !live };
  }
  function fairOrder(items, maxRun = 2, keyOf = x => x.channel, prefix = []) {
    const out = prefix.slice(), rest = items.slice(); let constrained = 0;
    maxRun = Math.max(1, Math.floor(+maxRun || 1));
    const allowed = (item, past=out) => { const key = keyOf(item); return !key || !past.slice(-maxRun).every(x => keyOf(x) === key) || past.length < maxRun; };
    for (let i = 0; i < items.length; i++) {
      const pinned = items[i]?.pinned || items[i]?.pin;
      const fits = item => {if(!allowed(item))return false;const past=[...out,item];for(let n=i+1;n<items.length&&(items[n]?.pinned||items[n]?.pin);n++){if(!allowed(items[n],past))return false;past.push(items[n]);}return true;};
      let k = pinned ? rest.indexOf(items[i]) : rest.findIndex(x => !(x.pinned || x.pin) && fits(x));
      if(pinned&&!allowed(items[i]))constrained++;
      if (k < 0) { k = rest.findIndex(x => !(x.pinned || x.pin)); if (k < 0) k = 0; constrained++; }
      out.push(rest.splice(k, 1)[0]);
    }
    return { items: out.slice(prefix.length), constrained };
  }
  function anchors(raw) {
    const seen = new Map();
    for (const a of raw || []) if (num(+a.media) && +a.media >= 0 && num(+a.source) && +a.source >= 0) seen.set(+a.media, { media: +a.media, source: +a.source });
    return Array.from(seen.values()).sort((a,b) => a.media - b.media);
  }
  function replayClock(media, list, offset = 0) {
    let chosen = null; for (const a of anchors(list)) { if (a.media > media) break; chosen = a; }
    return Math.max(0, media + (chosen ? chosen.source - chosen.media : +offset || 0));
  }
  function clockSeconds(text) {
    const parts = String(text).trim().split(':'); if (!parts.length || parts.length > 3 || parts.some(x => !/^\d+(?:\.\d+)?$/.test(x))) return null;
    if (parts.slice(1).some(x => +x >= 60)) return null;
    return parts.reduce((a,x) => a * 60 + +x, 0);
  }
  function jump(text, context = {}) {
    text = String(text || '').trim(); let value, label;
    let m = /^end\s*([+-])?\s*([\d:.]+)?$/i.exec(text);
    if (m) { if (!(Number.isFinite(context.duration) && context.duration > 0)) return { error: 'Duration is unavailable.' }; const delta = m[2] ? clockSeconds(m[2]) : 0; if (delta == null || !!m[2] !== !!m[1]) return { error: 'Use end-1:30 or end.' }; value = context.duration + (m[1] === '-' ? -delta : delta); label = 'End relative'; }
    else if ((m = /^chapter\s+(.+?)(?:\s*([+-])\s*([\d:.]+))?$/i.exec(text))) {
      const chapters = context.chapters || [], q = m[1].trim().toLowerCase();
      const matches = /^\d+$/.test(q) ? [chapters[+q - 1]].filter(Boolean) : chapters.filter(c => String(c.title).toLowerCase().includes(q));
      if (matches.length !== 1) return { error: matches.length ? 'Several chapters match. Use its number or full name.' : 'No chapter matches.' };
      const delta = m[3] ? clockSeconds(m[3]) : 0; if (delta == null) return { error: 'Invalid chapter offset.' };
      value = Number(matches[0].t) + (m[2] === '-' ? -delta : delta); label = matches[0].title;
    } else if ((m = /^event\s+([\d:.]+)$/i.exec(text))) {
      const t = clockSeconds(m[1]); if (t == null || !num(context.eventOffset)) return { error: 'Set an event-clock anchor first.' }; value = t - context.eventOffset; label = 'Event clock';
    } else { const relative = /^[+-]/.test(text); const t = clockSeconds(text.replace(/^[+-]/,'')); if (t == null) return { error: 'Use 1:23, +10, end-1:30, chapter 2+5 or event 12:34.' }; value = relative ? (+context.position || 0) + (text[0] === '-' ? -t : t) : t; label = relative ? 'Relative jump' : 'Media time'; }
    if (!Number.isFinite(value) || value < 0 || context.duration > 0 && value > context.duration) return { error: 'The target is outside this recording.' };
    return { target: context.duration > 0 ? Math.min(value, Math.max(0, context.duration - .001)) : value, label };
  }
  function runway({ buffered = 0, downloadRate, bitrate, peers, samples = 0 }) {
    if (!(num(bitrate) && bitrate > 0) || !num(downloadRate)) return { available: false, reason: 'Throughput or consumption rate is unavailable.' };
    const consumption = bitrate / 8, ratio = downloadRate / consumption;
    return { available: true, buffered, ratio, seconds: ratio >= 1 ? null : Math.max(0, buffered / Math.max(.001,1-ratio)), confidence: samples >= 3 && peers > 0 ? 'medium' : 'low', low: Math.max(0,buffered/(Math.max(.05,1-ratio*.7))), high: ratio*1.3 >= 1 ? null : buffered/(1-ratio*1.3) };
  }
  function queueFinish(items,{index=0,running=false,automatic=false,boundary=false,parallel=false,now=Date.now()}={}){
    const remaining=queueEstimate(items.slice(Math.max(0,index))),paused=items.slice(Math.max(0,index)).some(item=>item.paused);
    const reason=!remaining.complete?'Live or unknown-length items':boundary?'Queue repeat or segment boundary':parallel?'Multiple queued players':paused?'Paused':!running?'Not currently playing':!automatic&&items.length-index>1?'Autoplay is off':null;
    return {...remaining,reason,finish:reason?null:now+remaining.seconds*1000};
  }
  const api = { queueEstimate, queueFinish, fairOrder, anchors, replayClock, clockSeconds, jump, runway };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.DeckFeatureWorkflows = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

;
// === shared/workflow-review.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckWorkflowReview=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function selectiveRevert(current,changes){
    const patches=[],skipped=[];
    for(const change of changes){
      if(change.secret||change.undone||current[change.id]!==change.to){skipped.push(change.id);continue;}
      patches.push({id:change.id,value:change.from});
    }
    return {patches,skipped};
  }
  function hitKey(hit){return JSON.stringify([hit.kind,hit.url||'',hit.t??-1,hit.sourceId||'',hit.title||'',hit.text||'']);}
  function trailPush(trail,entry){
    const clean={...entry,hits:(entry.hits||[]).slice(0,300)};
    const rows=[...trail.filter(row=>row&&row.id!==clean.id),clean].slice(-12);
    while(JSON.stringify(rows).length>1500000&&rows.length>1)rows.shift();
    return rows;
  }
  function collect(rows,notes,query,scope='all',timeNotes={}){
    const hits=[],seen=new Set(),text=String(query).trim().toLowerCase();
    const add=hit=>{if(!String(hit.title+' '+hit.text).toLowerCase().includes(text))return;const key=hitKey(hit);if(!seen.has(key)){seen.add(key);hits.push(hit);}};
    for(const row of rows){
      if(scope==='all'||scope==='metadata')add({kind:'metadata',url:row.url,title:row.label,text:[row.channel,row.url].filter(Boolean).join(' '),t:-1});
      if(scope==='all'||scope==='notes')for(const [label,note]of Object.entries(row.notes||{}))add({kind:'notes',url:row.url,title:row.label+' · '+label,text:String(note?.text??note),t:-1});
      if(scope==='all'||scope==='transcript')for(const segment of row.segments||[])add({kind:'transcript',url:row.url,title:row.label,text:segment.text,t:segment.t});
    }
    if(scope==='all'||scope==='notes')for(const [key,note]of Object.entries(notes||{}))add({kind:'notes',url:note.url||key,title:note.label||'Saved note',text:[note.note,note.tags].filter(Boolean).join(' '),t:-1});
    if(scope==='all'||scope==='notes')for(const [key,entries]of Object.entries(timeNotes||{})){const row=rows.find(row=>row.url===key||row.key===key);for(const note of Array.isArray(entries)?entries:[])add({kind:'notes',url:note.url||row?.url||key,title:note.label||row?.label||'Timestamp note',text:note.text||'',t:Number.isFinite(note.t)?note.t:-1});}
    return hits;
  }
  function transcriptJobs(jobs,key){
    const score=job=>Math.max(0,(Number(job.to)||0)-(Number(job.from)||0));
    const chosen=[],ranges=new Map();for(const job of jobs.filter(job=>job.state==='complete'&&!job.live).slice().sort((a,b)=>score(b)-score(a)||(Number(b.segments)||0)-(Number(a.segments)||0)||(b.updatedAt||0)-(a.updatedAt||0))){const id=key(job),prior=ranges.get(id)||[],from=Number(job.from)||0,to=Number(job.to)||0;if(prior.some(range=>range[0]<=from&&range[1]>=to))continue;chosen.push(job);ranges.set(id,[...prior,[from,to]]);}return chosen;
  }
  function mergeSegments(...lists){const seen=new Set();return lists.flat().filter(segment=>{const key=JSON.stringify([segment.t,segment.d,segment.text]);if(seen.has(key))return false;seen.add(key);return true;}).sort((a,b)=>a.t-b.t);}
  return {selectiveRevert,hitKey,trailPush,collect,transcriptJobs,mergeSegments};
});

;
// === shared/resource-telemetry.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckResourceTelemetry=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const processMemory=proc=>proc.memory?proc.memory.mb:proc.mb;
  function memory(info={}){
    if(finite(info.privateBytes))return {mb:info.privateBytes/1024,kind:'private',source:'Electron privateBytes'};
    if(finite(info.workingSetSize))return {mb:info.workingSetSize/1024,kind:'working-set',source:'Electron workingSetSize'};
    return {mb:null,kind:'unavailable',source:'OS measurement unavailable'};
  }
  function summary(procs=[],helpers=[]){
    const measurements=[...procs.map(proc=>proc.memory||{mb:proc.mb,kind:'legacy',source:'Legacy process reading'}),...helpers.map(helper=>helper.memory||{mb:helper.mb,kind:'working-set',source:'OS helper working set'})];
    const available=measurements.filter(row=>finite(row.mb)),kinds=[...new Set(available.map(row=>row.kind))],gpu=procs.filter(proc=>proc.type==='GPU');
    return {memoryMB:available.length?available.reduce((sum,row)=>sum+row.mb,0):null,memoryKind:kinds.length===1?kinds[0]:kinds.length?'mixed':'unavailable',missingMemory:measurements.length-available.length,measuredProcesses:available.length,processes:procs.length+helpers.length,cpu:procs.length&&procs.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu))?procs.reduce((sum,proc)=>sum+proc.cpu,0):null,gpu:{processCPU:gpu.length&&gpu.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu))?gpu.reduce((sum,proc)=>sum+proc.cpu,0):null,processMemoryMB:gpu.length&&gpu.every(proc=>finite(processMemory(proc)))?gpu.reduce((sum,proc)=>sum+processMemory(proc),0):null,utilization:null,vramMB:null}};
  }
  function rows(sample){
    if(!sample)return [];const shares=new Map();for(const row of sample.rows||[])for(const pid of new Set(row.procs||[]))shares.set(pid,(shares.get(pid)||0)+1);
    const procs=new Map((sample.snapshot?.procs||[]).map(proc=>[proc.pid,proc]));
    return (sample.rows||[]).map(row=>{
      const pids=[...new Set(row.procs||[])],shared=pids.some(pid=>shares.get(pid)>1),found=pids.map(pid=>procs.get(pid)),missing=!pids.length||found.some(proc=>!proc),cpuAvailable=!missing&&found.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu)),memoryAvailable=!missing&&found.every(proc=>finite(processMemory(proc))),main=(sample.snapshot?.procs||[]).find(proc=>proc.owners?.some(owner=>owner.kind==='main'));
      const cpuKind=row.asleep?'suspended':row.inMain?(main&&main.cpuAvailable!==false&&finite(main.cpu)?'estimated':'unavailable'):!cpuAvailable?'unavailable':shared?'shared':'measured';
      const memoryKind=row.asleep?'suspended':row.inMain?'shared':!memoryAvailable?'unavailable':shared?'shared':'measured';
      return {...row,cpuKind,memoryKind,cpuLabel:cpuKind==='estimated'?'Estimated share of Deck window CPU':cpuKind==='shared'?'Allocated share of shared process CPU':cpuKind==='measured'?'Measured associated process CPU':cpuKind==='suspended'?'Suspended':'CPU attribution unavailable',memoryLabel:row.inMain?'Included in Deck window; per-player memory unavailable':memoryKind==='shared'?'Allocated share of shared process memory':memoryKind==='measured'?'Measured associated process memory':memoryKind==='suspended'?'Player released; caches may remain':'Memory attribution unavailable',gpuKind:'unavailable',gpuLabel:'Per-slot GPU utilization and VRAM unavailable. GPU-process CPU is CPU work, not GPU utilization.',memorySources:[...new Set(found.filter(Boolean).map(proc=>proc.memory?.kind||'legacy'))],sharedWith:shared?[...new Set(pids.flatMap(pid=>(sample.rows||[]).filter(other=>other.slot!==row.slot&&(other.procs||[]).includes(pid)).map(other=>other.slot)))]:[]};
    });
  }
  function topologyChanges(before,after){
    if(!before)return ['Recording started'];const events=[];
    const previous=new Map(before.players.map(row=>[row.slot,row])),next=new Map(after.players.map(row=>[row.slot,row]));
    for(const [slot,row]of next){const old=previous.get(slot),name='Slot '+(slot+1);if(!old)events.push(name+' player opened');else if(old.token!==row.token)events.push(name+' player replaced');else if(old.asleep!==row.asleep)events.push(name+(row.asleep?' suspended':' resumed'));else if(old.paused!==row.paused)events.push(name+(row.paused?' paused':' playing'));}
    for(const slot of previous.keys())if(!next.has(slot))events.push('Slot '+(slot+1)+' player closed');
    const oldSurfaces=new Map(before.surfaces.map(row=>[row.id,row.label])),newSurfaces=new Map(after.surfaces.map(row=>[row.id,row.label]));
    for(const [id,label]of newSurfaces)if(!oldSurfaces.has(id))events.push(label+' opened');for(const [id,label]of oldSurfaces)if(!newSurfaces.has(id))events.push(label+' closed');return events;
  }
  function normalizeTrend(input,now=Date.now()){
    if(!Array.isArray(input))return [];
    return input.filter(row=>row&&finite(row.at)&&row.at<=now+1000&&now-row.at<=86400000&&finite(row.memoryMB??row.privateMB)).map(row=>({at:row.at,memoryMB:row.memoryMB??row.privateMB,memoryKind:String(row.memoryKind||'legacy').slice(0,40),partial:Math.max(0,Number(row.partial)||0),heapMB:finite(row.heapMB??row.rendererHeapMB)?row.heapMB??row.rendererHeapMB:null,players:Math.max(0,Math.floor(Number(row.players)||0)),loaded:Math.max(0,Math.floor(Number(row.loaded??row.slots)||0)),paused:Math.max(0,Math.floor(Number(row.paused)||0)),asleep:Math.max(0,Math.floor(Number(row.asleep)||0)),surfaces:Math.max(0,Math.floor(Number(row.surfaces)||0)),processes:Math.max(0,Math.floor(Number(row.processes)||0)),session:String(row.session||'legacy').slice(0,80),event:String(row.event||'').slice(0,800),closed:Math.max(0,Number(row.closed)||0),beforeMemoryMB:finite(row.beforeMemoryMB)?row.beforeMemoryMB:null})).sort((a,b)=>a.at-b.at).slice(-2880);
  }
  function appendTrend(input,entry){const rows=normalizeTrend([...input,entry],entry.at),sizes=rows.map(row=>JSON.stringify(row).length+1);let bytes=1+sizes.reduce((sum,size)=>sum+size,0),start=0;while(bytes>1200000&&start<rows.length-1)bytes-=sizes[start++];return rows.slice(start);}
  function retained(rows){
    const latest=rows.at(-1);if(!latest||latest.partial)return null;
    const close=rows.slice().reverse().find(row=>row.closed&&row.session===latest.session&&row.memoryKind===latest.memoryKind&&finite(row.beforeMemoryMB));if(!close)return null;
    const interval=rows.filter(row=>row.at>=close.at&&row.session===latest.session);if(interval.some(row=>row.partial||row.memoryKind!==latest.memoryKind))return null;
    return {elapsed:Math.max(0,(latest.at-close.at)/1000),deltaMB:latest.memoryMB-close.beforeMemoryMB,afterMB:latest.memoryMB,stable:interval.every(row=>row.players<=close.players&&row.surfaces<=close.surfaces),at:close.at};
  }
  return {memory,summary,rows,topologyChanges,normalizeTrend,appendTrend,retained};
});

;
// === shared/workflow-upgrades.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckWorkflowUpgrades=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const finite=value=>typeof value==='number'&&Number.isFinite(value);
  function timeline(items,rules={},now=Date.now(),startIndex=0){
    let elapsed=0,exact=true,stopped=false,segment='';
    return items.map((item,index)=>{
      const rule=rules[item.segment]||{},live=!!item.live,known=!live&&finite(item.duration)&&item.duration>0;
      const seconds=known?Math.max(0,item.duration-Math.max(0,item.position||0))/(finite(item.speed)&&item.speed>0?item.speed:1):null;
      const past=index<startIndex,start=exact&&!stopped&&!past?now+elapsed*1000:null;
      const row={...item,index,seconds,start,finish:start!==null&&seconds!==null&&!item.paused?start+seconds*1000:null,offset:elapsed,lowerBound:!exact,past,stopped,segmentStart:segment!==item.segment};
      if(!past){if(seconds!==null)elapsed+=seconds;else exact=false;if(item.paused)exact=false;}
      const last=index===items.length-1||items[index+1].segment!==item.segment;
      if(!past&&last&&item.segment&&(rule.repeat||rule.stop||rule.maxMinutes>0))stopped=true;
      segment=item.segment;return row;
    });
  }
  function account(value){
    let url;try{url=new URL(String(value||'').trim());}catch(_){return null;}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return null;
    const host=url.hostname.toLowerCase().replace(/^www\./,''),parts=url.pathname.split('/').filter(Boolean);
    let platform='',id='';
    if(host==='twitch.tv'||host==='kick.com'){
      if(parts.length!==1||!/^[\w-]{1,100}$/.test(parts[0])||['videos','directory','search','clips','login','settings'].includes(parts[0].toLowerCase()))return null;
      platform=host==='kick.com'?'kick':'twitch';id=parts[0].toLowerCase();
    }else if(host==='youtube.com'){
      let handle='';try{handle=decodeURIComponent(parts[0]||'');}catch(_){return null;}
      platform='youtube';if(parts.length===2&&parts[0]==='channel'&&/^UC[\w-]{22}$/.test(parts[1]))id=parts[1];
      else if(parts.length===1&&/^@[\w.\-\u0080-\uffff]{1,100}$/.test(handle))id=handle.toLowerCase();else return null;
    }else return null;
    return {platform,id,key:platform+':'+id,url:platform==='youtube'?'https://www.youtube.com/'+(id.startsWith('@')?id:'channel/'+id):'https://'+(platform==='twitch'?'www.twitch.tv':'kick.com')+'/'+id};
  }
  function creators(raw){
    const result={version:1,revision:Number.isSafeInteger(raw?.revision)&&raw.revision>=0?raw.revision:0,people:[]},used=new Set();
    for(const person of Array.isArray(raw?.people)?raw.people:[]){
      if(!person||!String(person.id||'').trim()||!String(person.name||'').trim())continue;
      const accounts=[];for(const value of Array.isArray(person.accounts)?person.accounts:[]){const a=account(value?.url||value);if(a&&!used.has(a.key)){used.add(a.key);accounts.push(a);}}
      result.people.push({id:String(person.id).slice(0,100),name:String(person.name).trim().slice(0,100),accounts});
    }return result;
  }
  function linkCreator(raw,{id,name,urls}){
    const state=creators(raw),accounts=urls.map(account);if(!name.trim())throw Error('Enter a creator name.');
    if(!accounts.length||accounts.some(a=>!a))throw Error('Use Twitch/Kick channel URLs or YouTube channel IDs/handles. Video links are not creator accounts.');
    if(new Set(accounts.map(a=>a.key)).size!==accounts.length)throw Error('Remove the repeated account.');
    for(const a of accounts){const owner=state.people.find(p=>p.id!==id&&p.accounts.some(b=>b.key===a.key));if(owner)throw Error(a.url+' already belongs to '+owner.name+'. Unlink it there first.');}
    const entry={id:id||'creator-'+Date.now()+'-'+Math.random().toString(36).slice(2),name:name.trim().slice(0,100),accounts};
    state.people=state.people.filter(p=>p.id!==entry.id);state.people.push(entry);state.revision++;return state;
  }
  function capabilities({route='none',live=false,dvr=false,seekable=false,dsp=false,adaptive=false,captions=false,capture=false}={}){
    const mpv=route==='mpv',native=route==='native',yt=route==='youtube',tw=route==='twitch',page=route==='page',control=native||yt||tw||page||mpv;
    const out=(id,label,state,reason)=>({id,label,state,reason});
    return [out('transport','Play / pause',control?'available':'unavailable',control?'Controlled by the current player.':'This source has no controllable player.'),
      out('seek','Seek',control&&(!live||dvr||seekable)?'available':live?'conditional':'unavailable',live?'Live seeking needs a DVR window supplied by the stream.':'Available after duration and player position are known.'),
      out('speed','Playback speed',native||yt||page||mpv?'available':'unavailable',tw?'The Twitch embed does not expose speed control.':'Rate support depends on this media/player.'),
      out('audio','Volume / mute',control?'available':'unavailable','Uses the current player audio controls.'),
      out('dsp','Audio effects and meters',native&&dsp?'available':'unavailable',native?'Requires an attached audio processing graph.':'Embedded page audio is outside Deck’s native audio graph.'),
      out('capture','Frame capture',native?'conditional':page?'conditional':'unavailable',native?'Requires a decoded frame and capture permission for this source.':page?'Page capture depends on the site and player.':'Cross-origin embeds do not expose decoded frames.'),
      out('quality','Quality selection',native&&adaptive?'available':yt||tw||page||mpv?'conditional':'unavailable','Only variants exposed by the current source can be selected.'),
      out('captions','Captions',(native||mpv)&&captions?'available':yt||page||mpv?'conditional':'unavailable','Requires caption tracks supplied by the video or site.'),
      out('record','Recording',native&&capture?'conditional':'unavailable','Requires a capturable media stream and recording permission. Protected media may refuse capture.')];
  }
  const buckets=['grouping','summaries','translation','research'];
  function bucket(feature){const f=String(feature||'').toLowerCase();if(/translat|dubb|transcript-tools/.test(f))return 'translation';if(/research|factcheck|claim review|ask-video|ask a video|glossary|quiz/.test(f))return 'research';if(/topic|group|queue|upload|recommend|curat|playlist|tags|titles|search|duplicate|dj/.test(f))return 'grouping';return 'summaries';}
  function routing(raw){
    const clean=row=>({provider:String(row?.provider||''),model:String(row?.model||'').trim().slice(0,200),policy:['balanced','economy','quality'].includes(row?.policy)?row.policy:'balanced',fallback:row?.fallback===true});
    return {version:1,mode:raw?.mode==='features'?'features':'all',all:clean(raw?.all),features:Object.fromEntries(buckets.map(key=>[key,clean(raw?.features?.[key])]))};
  }
  function route(raw,feature){const config=routing(raw);return {...(config.mode==='all'?config.all:config.features[bucket(feature)]),bucket:bucket(feature)};}
  function retryable(error){return error?.name!=='AbortError'&&!/cancel|abort|401|403|key rejected|forbidden|no-key/i.test(String(error?.message||error))&&(/429|50[0234]|network|offline|timeout|empty reply|output room/i.test(String(error?.message||error)));}
  function recoveryReady({type,readyState=0,positionAt=0,startedAt=0}={}){return type==='media'?readyState>=2:type==='yt'||type==='page'?positionAt>=startedAt&&positionAt>0:type==='tw'||type==='emb';}
  function recoveryPosition(snapshot,ranges=[]){if(!finite(snapshot.position)||snapshot.position<0)return null;if(!snapshot.live)return snapshot.position;return snapshot.dvr&&ranges.some(([start,end])=>snapshot.position>=start&&snapshot.position<=end)?snapshot.position:null;}
  return {timeline,account,creators,linkCreator,capabilities,buckets,bucket,routing,route,retryable,recoveryReady,recoveryPosition};
});

;
// === shared/chapter-browser.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckChapterBrowserModel=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const text=(value,limit=500)=>typeof value==='string'?value.trim().slice(0,limit):'';
  function seconds(value){if(typeof value!=='number'&&!(typeof value==='string'&&value.trim()))return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;}
  function stamp(t){const n=Math.floor(t),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=String(n%60).padStart(2,'0');return h?h+':'+String(m).padStart(2,'0')+':'+s:m+':'+s;}
  function normalize(input,duration){
    const length=seconds(duration),rows=[];
    for(const item of Array.isArray(input)?input:[]){if(!item||typeof item!=='object')continue;const t=seconds(item.t??item.start);if(t===null||length>0&&t>=length)continue;
      rows.push({t,title:text(item.title||item.name),description:text(item.description||item.summary,1200),tags:(Array.isArray(item.tags)?item.tags:[]).map(tag=>text(tag,80)).filter(Boolean).slice(0,8),providedEnd:seconds(item.end??item.endTime)});
    }
    rows.sort((a,b)=>a.t-b.t);
    const unique=[];for(const row of rows){const previous=unique.at(-1);if(previous?.t===row.t){if(!previous.title&&row.title)previous.title=row.title;if(!previous.description&&row.description)previous.description=row.description;continue;}unique.push(row);}
    return unique.map((row,index)=>{const candidates=[unique[index+1]?.t,length>0?length:null,row.providedEnd].filter(n=>Number.isFinite(n)&&n>row.t),end=candidates.length?Math.min(...candidates):null,title=row.title||'Chapter '+(index+1);return {...row,index,title,end,duration:end===null?null:end-row.t,search:[title,row.description,...row.tags,stamp(row.t),end===null?'':stamp(end)].join(' ').toLocaleLowerCase()};});
  }
  function active(rows,position){if(!Number.isFinite(position)||position<0)return -1;let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid].t<=position)lo=mid+1;else hi=mid;}const index=lo-1;return index>=0&&(rows[index].end===null||position<rows[index].end)?index:-1;}
  function matches(row,query){return row.search.includes(String(query||'').trim().toLocaleLowerCase());}
  function storyboardURL(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&(url.hostname==='ytimg.com'||url.hostname.endsWith('.ytimg.com'))?url.href:null;}catch(_){return null;}}
  return {normalize,active,matches,stamp,storyboardURL};
});

;
// === shared/chapter-position.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckChapterPosition=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function clamp(position,width,height,viewport){return {x:Math.max(0,Math.min(Math.max(0,viewport.width-width),Number(position?.x)||0)),y:Math.max(0,Math.min(Math.max(0,viewport.height-height),Number(position?.y)||0))};}
  return {clamp};
});

;
// === shared/content-relevance.js ===
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckContentRelevance=factory();})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const stop=new Set('the and for with from this that your have what when which about video channel subscribe official trailer watch youtube http https www com like share more into their they them were been will would could should'.split(' '));
  function words(text){return String(text||'').toLowerCase().replace(/https?:\S+/g,' ').match(/[\p{L}\p{N}]{3,}/gu)?.filter(word=>!stop.has(word)&&!/^\d+$/.test(word)).slice(0,1500)||[];}
  function vector(context={}){const out=new Map(),add=(text,weight)=>{const seen=new Map();for(const word of words(text))seen.set(word,Math.min(3,(seen.get(word)||0)+1));for(const [word,n]of seen)out.set(word,(out.get(word)||0)+weight*Math.sqrt(n));};add(context.description||context.desc,2);add([...(context.topics||context.tags||[]),context.game,context.category].join(' '),4);add((context.chapters||[]).map(c=>c.title||c.name||'').join(' '),3);add(context.transcriptSample||context.transcript||'',1);add(context.savedNotes,1);return out;}
  function similarity(a,b){const x=vector(a),y=vector(b);let dot=0,aa=0,bb=0;for(const [key,n]of x){aa+=n*n;dot+=n*(y.get(key)||0);}for(const n of y.values())bb+=n*n;return aa&&bb?dot/Math.sqrt(aa*bb):null;}
  function queries(context){return [...vector(context)].sort((a,b)=>b[1]-a[1]).slice(0,10).reduce((out,[word],i)=>{const k=i<5?0:1;(out[k]||=([])).push(word);return out;},[]).map(v=>v.join(' ')).filter(q=>words(q).length>=2);}
  function score(seed,candidate,{rank=0,affinity=0,continueWatching=0,freshness=0,popularity=0,ai=null}={}){const content=similarity(seed,candidate),semantic=Number.isFinite(ai)?Math.max(0,Math.min(1,ai)):content;return {content,score:semantic===null?.52*rank+.24*affinity+.12*continueWatching+.08*freshness+.04*popularity:.62*semantic+.13*rank+.10*affinity+.09*continueWatching+.04*freshness+.02*popularity};}
  return {words,vector,similarity,queries,score};
});

;
// === shared/audio-tools.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckAudioTools=api;})(globalThis,function(){
  'use strict';
  const presets={reference:{name:'Reference',eq:[0,0,0,0,0],threshold:0,ratio:1},speech:{name:'Speech',eq:[-5,-2,3,3,-2],threshold:-22,ratio:3},music:{name:'Music',eq:[2,0,-1,1,2],threshold:0,ratio:1},night:{name:'Night',eq:[-4,-1,2,0,-4],threshold:-30,ratio:6}};
  function variant(value){const p=presets[value?.preset]||presets.reference;return {preset:Object.hasOwn(presets,value?.preset)?value.preset:'reference',eq:p.eq.map((v,k)=>Number.isFinite(+value?.eq?.[k])?Math.max(-12,Math.min(12,+value.eq[k])):v),threshold:p.threshold,ratio:p.ratio,match:value?.match!==false};}
  // The same source is sampled before and after the candidate effects. Never
  // boost beyond modest headroom or try to normalize silence.
  function matchDb(input,output){if(!Number.isFinite(input)||!Number.isFinite(output)||input<-65||output<-65)return null;return Math.max(-12,Math.min(6,input-output,-1-output));}
  class Resampler {
    constructor(from,to,emit){this.step=from/to;this.emit=emit;this.index=-1;this.next=0;this.last=0;}
    push(x){const i=++this.index;if(i===0){this.emit(x);this.next=this.step;}else while(this.next<=i){this.emit(this.last+(x-this.last)*(this.next-i+1));this.next+=this.step;}this.last=x;}
  }
  class NoiseFrames {
    constructor(rate,process){this.frame=new Float32Array(480);this.count=0;this.queue=new Float32Array(16384);this.read=0;this.write=0;this.available=0;this.frames=0;
      this.up=new Resampler(48000,rate,x=>{if(this.available===this.queue.length){this.read=(this.read+1)%this.queue.length;this.available--;}this.queue[this.write]=Number.isFinite(x)?x:0;this.write=(this.write+1)%this.queue.length;this.available++;});
      this.down=new Resampler(rate,48000,x=>{this.frame[this.count++]=x*32768;if(this.count===480){process(this.frame);this.frames++;for(let j=0;j<480;j++)this.up.push(this.frame[j]/32768);this.count=0;}});
    }
    input(x){this.down.push(Number.isFinite(x)?x:0);}
    output(){if(!this.available)return 0;const x=this.queue[this.read];this.read=(this.read+1)%this.queue.length;this.available--;return x;}
  }
  return {presets,variant,matchDb,Resampler,NoiseFrames};
});

;
// === shared/action-icons.js ===
(function(root) {
  'use strict';
  const paths = {
    code:'M8 5l-6 7 6 7M16 5l6 7-6 7M14 3l-4 18',
    home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
    crop:'M6 3v15h15M3 6h15v15',
    zoomIn:'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14M15 15l6 6M7 10h6M10 7v6',
    zoomOut:'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14M15 15l6 6M7 10h6',
    twitter: 'M4 4h4l12 16h-4zM20 4l-7 8M4 20l7-8',
    windowMin: 'M5 12h14',
    windowMax: 'M5 5h14v14H5z',
    windowRestore: 'M8 5h11v11M5 8h11v11H5z',
    play: 'M7 4.5v15l12-7.5z',
    list: 'M4 6h16M4 12h16M4 18h16',
    queue: 'M3 6h13M3 12h13M3 18h8M18 15v6M15 18h6',
    playlist: 'M3 6h12M3 12h12M3 18h7M17 18.5a2 2 0 1 1-1-1.7V9l5-1.5',
    film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
    filter: 'M4 5h16l-6.5 8v6l-3 2v-8z',
    search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4',
    star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
    clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2',
    follow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM19 8v6M16 11h6',
    unfollow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM16 11h6',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    record: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    scissors: 'M6 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 15.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 8l12 10M8 16L20 6',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    calendar: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4',
    sparkles: 'M12 3l1.8 4.6L18 9.5l-4.2 1.9L12 16l-1.8-4.6L6 9.5l4.2-1.9zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
    chat: 'M4 5h16v11H9l-5 4z',
    window: 'M3 5h18v14H3zM3 9h18',
    live: 'M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM8 8a5.5 5.5 0 0 0 0 8M16 8a5.5 5.5 0 0 1 0 8M5 5a9.5 9.5 0 0 0 0 14M19 5a9.5 9.5 0 0 1 0 14',
    zap: 'M13 2L4 14h7l-1 8 9-12h-7z',
    pip: 'M3 5h18v14H3zM12 12h7v5h-7z',
    maximize: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    music: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v13M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
    login: 'M14 4h5v16h-5M10 8l4 4-4 4M14 12H3',
    logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
    minimize: 'M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6',
    monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    undo: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5',
    check: 'M5 12.5l4.2 4.2L19 7',
    sync: 'M4 10a8 8 0 0 1 14-4l2 2M20 14a8 8 0 0 1-14 4l-2-2M20 4v4h-4M4 20v-4h4',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    brush: 'M18 3l3 3-9 9-3-3zM9 12l3 3-2 2a3 3 0 0 1-4 0l-.5-.5a3 3 0 0 0-2.5-1c2-1.5 3-2.5 4-4.5z',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    keyboard: 'M3 6h18v12H3zM7 10h1M11 10h1M15 10h1M7 14h10',
    save: 'M5 3h12l3 3v15H5zM8 3v5h8M8 21v-7h8v7',
    download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
    upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    share: 'M18 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
    shuffle: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3',
    layout: 'M3 4h18v16H3zM12 4v16M3 12h9',
    mixer: 'M6 3v18M12 3v18M18 3v18M4 8h4M10 15h4M16 10h4',
    focus: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    pin: 'M12 17v5M8 3h8l-1 5 3 4H6l3-4z',
    chevDown: 'M6 9l6 6 6-6',
    chevRight: 'M9 6l6 6-6 6',
    ban: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8',
    smile: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.2v.8M15 9.2v.8',
    globe: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3z',
    more: 'M4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M16.8 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0',
    volume: 'M4 9h4l5-4v14l-5-4H4zM17 8a5 5 0 0 1 0 8',
    volumeMute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
    info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5h.01',
    text: 'M4 6h16M4 12h10M4 18h14',
    wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    headphones: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z',
    captions: 'M3 5.5h18v13H3zM10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6',
    x: 'M6 6l12 12M18 6L6 18',
    thumb: 'M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 5h5.5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.2 20H7',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    touch: 'M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v2M17 11a2 2 0 0 1 4 0v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L5 15a2 2 0 0 1 3.3-2.3L9 14',
    database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
  };
  Object.assign(paths, {
    folder: 'M3 6h7l2 2h9v12H3zM3 6V4h7l2 2',
    pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
    stop: 'M5 5h14v14H5z',
    back: 'M14 5l-7 7 7 7M7 12h14',
    forward: 'M10 5l7 7-7 7M3 12h14',
    redo: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    sort: 'M4 6h16M4 12h11M4 18h6M19 11v9M16 17l3 3 3-3',
    user: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21v-2a8 8 0 0 1 16 0v2',
    help: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2M12 17h.01',
    speed: 'M4 19a9 9 0 1 1 16 0M12 14l5-6M7 17h10',
    image: 'M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M16 7h.01',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M9 12h6',
    skipBack: 'M5 5v14M19 5L8 12l11 7z',
    skipForward: 'M19 5v14M5 5l11 7-11 7z',
    playPause: 'M4 5v14l10-7zM17 5v14M21 5v14',
    gift: 'M3 8h18v5H3zM5 13v8h14v-8M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3h4a3 3 0 1 0-3-3z',
    heart: 'M12 20L4.5 12.5a5 5 0 0 1 7.5-6.6 5 5 0 0 1 7.5 6.6z',
    // Distinct per-action glyphs so no two menu/toolbar actions share an icon.
    chatTabs: 'M3 5h11v8H7l-4 3zM14 9h7v9l-3-2h-7v-3',
    dockLibrary: 'M3 4h18v16H3zM9 4v16M5.5 8h1.5M5.5 12h1.5M5.5 16h1.5',
    dockRelated: 'M3 4h18v16H3zM15 4v16M17.5 9l2 3-2 3',
    dockChat: 'M3 4h18v16H3zM14 4v16M16.5 9h2.5v4h-1.5l-1 1z',
    dockFeed: 'M3 4h18v16H3zM14 4v16M16.5 9l3 6M19.5 9l-3 6',
    dockSwap: 'M3 4h18v16H3zM12 4v16M6 12h4M8.5 10l1.5 2-1.5 2M18 12h-4M15.5 10L14 12l1.5 2',
    homeShelf: 'M3 4h18v16H3zM8 13l4-3.5 4 3.5M9.5 12v4.5h5V12',
    dragHandles: 'M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01M12 4v16',
    verticalFeed: 'M7 3h10v18H7zM10.5 9.5l4.5 2.5-4.5 2.5zM10 18h4',
    liveSchedule: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M12 13.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
    butterfly: 'M12 12C9 6 3 5 4 10c.5 2.5 3 3.5 4 4-2 1-3 3.5-1 5 2 1.5 4-1 5-4 1 3 3 5.5 5 4 2-1.5 1-4-1-5 1-.5 3.5-1.5 4-4 1-5-5-4-8 2z',
    reddit: 'M12 9c4.5 0 8 2.5 8 5.5S16.5 20 12 20s-8-2.5-8-5.5S7.5 9 12 9zM12 9l1.5-5 4 1M9.5 14.5h.01M14.5 14.5h.01M9.5 17.5c1.5 1 3.5 1 5 0',
    spikeWave: 'M2 15h4l2.5-9 3 13 3-10 2.5 6H22',
    magnet: 'M6 4v7a6 6 0 0 0 12 0V4M6 4h3v7a3 3 0 0 0 6 0V4h3M6 8h3M15 8h3',
    browserTab: 'M3 5h18v14H3zM3 9h18M6.5 7h.01M9.5 7h.01M12 12v4M10 14h4',
    trophy: 'M7 4h10v6a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 15v4M8 19h8',
    chapters: 'M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h8M19 16l2 2-2 2',
    recap: 'M4 5h11a3 3 0 0 1 3 3v12H7a3 3 0 0 0-3 3V5zM18 4l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z',
    upNext: 'M4 6l6 4-6 4V6zM13 7h7M13 12h7M4 18h16',
    emoteWall: 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8zM6 8.5c.8.8 1.6.8 2.4 0M16 17.5c.8.8 1.6.8 2.4 0',
    homeFeed: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM15.5 8.5l-2 5-5 2 2-5z',
    wand: 'M4 20L15 9M15 4v3M15 11v2M19 8h2M11 8h2M18 5l1.5-1.5M18 11l1.5 1.5',
    bookmarkPlus: 'M6 3h12v18l-6-4-6 4zM12 7v6M9 10h6',
    tag: 'M3 11V4h7l10 10-7 7L3 11zM7.5 8.5h.01',
    flagPlus: 'M5 3v18M5 4h10l-2 4 2 4H5M18 14v6M15 17h6',
    flag: 'M5 3v18M5 4h12l-2.5 4.5L17 13H5',
    clockImport: 'M12 3a9 9 0 1 0 7.8 13.5M12 7v5l3 1.5M19 13v7M16.5 17.5L19 20l2.5-2.5',
    rewindLive: 'M11 7l-6 5 6 5V7zM19 7l-6 5 6 5V7zM4 4h.01',
    mapPin: 'M12 21s-6-5.5-6-10.5a6 6 0 1 1 12 0C18 15.5 12 21 12 21zM12 8.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    replayBuffer: 'M4 12a8 8 0 1 1 2.3 5.7M4 4v5h5M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    docSearch: 'M5 3h9l5 5v4M5 3v18h8M17.5 14a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM20.2 20.2L22 22',
    chatLog: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5M3 8h2M3 12h2M3 16h2',
    subDoc: 'M5 3h10l4 4v14H5zM8 12h8M8 16h5M8 8h4',
    terminal: 'M3 5h18v14H3zM7 10l3 2.5L7 15M12 15h5',
    gridReset: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14a3 3 0 1 0 3 3M20 13v3h-3',
    category: 'M12 3l4 4-4 4-4-4zM5 10l4 4-4 4-4-4zM19 10l4 4-4 4-4-4zM12 13l4 4-4 4-4-4z',
    bigscreen: 'M2 5h20v11H2zM6 20v-1a2 2 0 0 1 4 0v1M14 20v-1a2 2 0 0 1 4 0v1',
    liveWall: 'M3 5h5v6H3zM9.5 5h5v6h-5zM16 5h5v6h-5zM3 13h5v6H3zM9.5 13h5v6h-5zM16 13h5v6h-5z',
    theater: 'M2 6h20v12H2zM2 9h20M2 15h20',
    displaySwap: 'M2 5h12v9H2zM10 10h12v9H10zM6 17h4M14 22h4',
    multiWindow: 'M3 7h13v12H3zM3 10h13M8 4h13v12h-3',
    syncSeek: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4M12 6v12',
    latencyGauge: 'M3 17a9 9 0 0 1 18 0M12 17l4-6M12 17a1.5 1.5 0 1 1 0 .01M6 17h12',
    pipFollow: 'M3 5h18v14H3zM12 12h7v5h-7zM6 8l4 4M10 8v4H6',
    aiGauge: 'M12 3a9 9 0 1 0 9 9h-9V3zM16 4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
    heartbeat: 'M2 12h4l2.5-6 3.5 12 2.5-8 2 2H22',
    meter: 'M10 4a2 2 0 0 1 4 0v9.2a3.5 3.5 0 1 1-4 0V4zM12 15v-5',
    noteTime: 'M4 4h12v16H4zM7 8h6M7 12h4M17 13a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM17 15v2l1.5 1',
    slidersHdr: 'M3 4h18v5H3zM6 14h12M6 19h12M9 12v4M15 17v4',
    audioFocus: 'M4 9h4l4-3.5v13L8 15H4zM16 12a3 3 0 1 1 6 0 3 3 0 0 1-6 0zM19 12h.01',
    podcast: 'M12 11a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8.5 15.5a5 5 0 1 1 7 0M5.5 18a8.5 8.5 0 1 1 13 0M12 15v6',
    settingsHistory: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    adHistory: 'M4 10v4h3l5 4V6l-5 4H4zM16 9l5 6M21 9l-5 6',
    chatRoom: 'M3 5h12v9H8l-5 4zM15 9h6v9l-4-3h-5',
    pipChat: 'M3 5h18v14H3zM12 11h7v6h-4l-3 2z',
    kickClip: 'M4 6h16v14H4zM4 10h16M8 6l2 4M14 6l2 4',
    topClips: 'M4 17l2-9 6 4 6-4 2 9H4zM4 20h16',
    podMemory: 'M3 6h18v12H3zM8 12a2 2 0 1 1 0 .01M16 12a2 2 0 1 1 0 .01M8 14h8',
    bundleSave: 'M4 7l8-4 8 4v10l-8 4-8-4V7zM12 11v6M9.5 14.5L12 17l2.5-2.5',
    headsetMic: 'M4 13v-1a8 8 0 0 1 16 0v1M4 13h3v5H4zM17 13h3v5h-3zM20 18v1a3 3 0 0 1-3 3h-4',
    multiTrack: 'M3 7h18M3 12h18M3 17h18M7 5v4M14 10v4M10 15v4',
    containerBox: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM12 12l8-4.5M12 12v9M12 12L4 7.5',
    quarantine: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16h.01',
    slotExpand: 'M3 6h18v12H3zM8 12h8M10 9.5L7.5 12 10 14.5M14 9.5l2.5 2.5L14 14.5',
    suspendSlot: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM10 9v6M14 9v6',
    playlistImport: 'M3 6h12M3 11h12M3 16h7M17 11v9M14 17l3 3 3-3',
    libraryHealth: 'M6 4v5a4 4 0 0 0 8 0V4M10 13v3a4 4 0 0 0 8 0v-2M18 11a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    queueLive: 'M3 6h13M3 12h13M3 18h8M18 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
    mediaSources: 'M4 5h6v5H4zM14 5h6v5h-6zM9 15h6v5H9zM7 10v2.5h10V10M12 12.5V15',
    netBandwidth: 'M4 18h2v-4H4v4zM9 18h2v-7H9v7zM14 18h2v-10h-2v10zM19 18h2V5h-2v13z',
    tvSeries: 'M3 7h18v12H3zM8 3l4 4 4-4M7 11h10M7 15h6',
    nowPlaying: 'M3 16h18v4H3zM6 8l5 3-5 3V8zM14 10h4M14 13h3',
    offlineTray: 'M4 13v6h16v-6M4 13l3-7h10l3 7M9.5 13.5l2 2 3.5-3.5',
    diagnostics: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3z',
    errorLog: 'M12 4L3 19h18L12 4zM12 10v4M12 17h.01',
    upcomingEvent: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M12 11.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z',
    windowAnchor: 'M12 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12 8v12M7 12h10M5 15a7 7 0 0 0 14 0',
    lyrics: 'M4 6h10M4 11h10M4 16h6M16 17a2 2 0 1 1-2-2 2 2 0 0 1 2 2zM16 17V7l4-1',
    obsAperture: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM14.3 8l3.5 6M9.7 8h7M7.4 12l3.5-6M9.7 16l-3.5-6M14.3 16h-7M16.6 12l-3.5 6',
    pipClose: 'M3 5h18v14H3zM12 11h7v6h-7zM14 13l3 2M17 13l-3 2',
    scrobble: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM8.5 12.5l2.5 2.5 5-5.5',
    pipAll: 'M3 5h18v14H3zM5.5 12h5.5v4.5H5.5zM13 12h5.5v4.5H13z',
    factoryReset: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5M12 11.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
    aiKey: 'M8 15a4 4 0 1 1 3.7-5.5H21v3h-2v2h-3v-2h-4.3A4 4 0 0 1 8 15zM7.5 11h.01',
    wrench: 'M15 4a5 5 0 0 0-4.9 6.1L4 16.2 7.8 20l6.1-6.1A5 5 0 0 0 20 9l-3 3-2.5-2.5L17.5 6.5A5 5 0 0 0 15 4z',
    queueTools: 'M4 7h10M18 7h2M14 5v4M4 12h4M12 12h8M8 10v4M4 17h12M20 17h0M16 15v4',
    azSort: 'M4 16l3-9 3 9M5 13.5h4M14 7h6l-6 9h6',
    aiSearch: 'M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM14.5 14.5L19 19M18 4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
    songId: 'M9 17.5a2.5 2.5 0 1 1-2.5-2.5 2.5 2.5 0 0 1 2.5 2.5zM9 17.5V6l9-2v10.5M18 14.5a2.5 2.5 0 1 1-2.5-2.5 2.5 2.5 0 0 1 2.5 2.5zM3 9v6M21 8v5'
  });
  const rules = [
    [/^(?:edit )?categor(?:y|ies)\b/i, 'folder'],
    [/^(?:open|choose|pick|select) (?:a |an |the )?(?:file|folder|directory)\b|^file$|^folder$/i, 'folder'],
    [/^(?:workspaces?|dock|snap|center)\b/i, 'window'],
    [/^(?:sync)\b/i, 'sync'],
    [/^(?:scrubber|playback tools)\b/i, 'play'],
    [/^(?:choose sources|set up more sources|source$)\b/i, 'wifi'],
    [/^(?:disable visible)\b/i, 'ban'],
    [/^(?:success)$/i, 'check'],
    [/^(?:avg time|last ok)$/i, 'clock'],
    [/^(?:chat)\b/i, 'chat'],
    [/^(?:slot \d+)$/i, 'grid'],
    [/^(?:tabs|stack|grid|merged)$/i, 'layout'],
    [/^(?:theme|appearance|color)\b/i, 'brush'],
    [/^(?:set key|hotkey|shortcut)\b/i, 'keyboard'],
    [/^(?:muted?|unmute)\b/i, 'volume'],
    [/^(?:obs|start (?:logging|recording))\b/i, 'record'],
    [/^(?:time (?:\/|wall)|sleep)\b/i, 'clock'],
    [/^(?:network wall|connections?)\b/i, 'wifi'],
    [/^(?:run|generate|summarize|ask ai|analyze|detect)\b/i, 'sparkles'],
    [/^(?:transcribe|chapters|clean punctuation)\b/i, 'text'],
    [/^(?:translate|language)\b/i, 'globe'],
    [/^(?:rules?|quarantine|quarantined)\b/i, 'shield'],
    [/^(?:ad history|changelog)\b/i, 'history'],
    [/^(?:display)\b/i, 'monitor'],
    [/^(?:top)\b/i, 'pin'],
    [/^(?:label it)\b/i, 'edit'],
    [/^(?:load more)\b/i, 'plus'],
    [/^(?:use|remember)\b/i, 'check'],
    [/^(?:go)\b/i, 'forward'],
    [/^(?:clean)\b/i, 'trash'],
    [/^[AB]\s*·\s*(?:reference|speech|music|night)\b/i, 'headphones'],
    [/^(?:cancel|close|dismiss|quit|exit|disconnect|sign out|log out)\b/i, 'x'],
    [/^(?:done|apply|confirm|accept|allow|select|check all|mark|enable)\b/i, 'check'],
    [/^(?:save|export|backup|back up)\b/i, 'save'],
    [/^(?:import|upload|restore from)\b/i, 'upload'],
    [/^(?:delete|remove|clear|forget|prune|uninstall)\b/i, 'trash'],
    [/^(?:unfollow|unsubscribe)\b/i, 'unfollow'],
    [/^(?:follow|subscribe)\b/i, 'follow'],
    [/^(?:queue|enqueue|add to (?:the )?(?:media )?queue)\b/i, 'queue'],
    [/^(?:play|resume|watch|listen|preview|start)\b/i, 'play'],
    [/^(?:pause)\b/i, 'pause'],
    [/^(?:stop|abort)\b/i, 'stop'],
    [/^(?:refresh|reload|retry|reconnect|restart|reset|rescan|update|check for updates)\b/i, 'refresh'],
    [/^(?:search|find|scan|lookup|inspect|identify|resolve|browse)\b/i, 'search'],
    [/^(?:copy|duplicate|clone)\b/i, 'copy'],
    [/^(?:paste)\b/i, 'copy'],
    [/^(?:add|new|create|insert|include)\b/i, 'plus'],
    [/^(?:edit|rename|change name)\b/i, 'edit'],
    [/^(?:download|fetch|install)\b/i, 'download'],
    [/^(?:open|choose|pick|select) (?:a |an |the )?(?:file|folder|directory)\b|^file$|^folder$/i, 'folder'],
    [/^(?:open|launch|detach|pop out)\b/i, 'window'],
    [/^(?:connect|sign in|log in|authorize)\b/i, 'login'],
    [/^(?:accounts?|profiles?|identity)\b/i, 'user'],
    [/^(?:settings?|configure|setup|preferences?|options?|defaults?)\b/i, 'gear'],
    [/^(?:next|forward)\b/i, 'forward'],
    [/^(?:back|previous)\b/i, 'back'],
    [/^(?:undo|restore)\b/i, 'undo'],
    [/^(?:redo)\b/i, 'redo'],
    [/^(?:pin|unpin|favorite|unfavorite)\b/i, 'pin'],
    [/^(?:share|publish)\b/i, 'share'],
    [/^(?:sort|order)\b/i, 'sort'],
    [/^(?:filter)\b/i, 'filter'],
    [/^(?:shuffle|random)\b/i, 'shuffle'],
    [/^(?:show|hide|reveal|view|expand|collapse)\b/i, 'eye'],
    [/^(?:help|about|details|info|diagnostics|report|logs?)\b/i, 'info'],
    [/^(?:test|check|validate|verify)\b/i, 'check']
  ];
  const sections = [
    [/^(?:dgg bigscreen|live grid|layout|grid|stack|merged|tabs)\b/i, 'grid'],
    [/^(?:media )?(?:queue|playlists?|library)\b/i, 'playlist'],
    [/^(?:history|continue watching|recent)\b/i, 'history'],
    [/^(?:favorites?|watch later|markers?|bookmarks?)\b/i, 'star'],
    [/^(?:audio|mixer|volume|output|loudness|equalizer)\b/i, 'mixer'],
    [/^(?:video|picture|appearance|theme|color|display)\b/i, 'brush'],
    [/^(?:playback|speed|seek|scrub|replay)\b/i, 'play'],
    [/^(?:chat|messages?|mentions?|emotes?)\b/i, 'chat'],
    [/^(?:captions?|subtitles?|transcripts?)\b/i, 'captions'],
    [/^(?:chapters?|notes?|text)\b/i, 'text'],
    [/^(?:streams?|live|broadcast)\b/i, 'live'],
    [/^(?:calendar|schedule|events?|date|time)\b/i, 'calendar'],
    [/^(?:search|discovery|browse)\b/i, 'search'],
    [/^(?:downloads?|torrents?)\b/i, 'download'],
    [/^(?:sources?)\b/i, 'globe'],
    [/^(?:network|connections?)\b/i, 'wifi'],
    [/^(?:storage|files?|folders?|backups?)\b/i, 'folder'],
    [/^(?:workspace|windows?|panels?|desktop)\b/i, 'window'],
    [/^(?:accounts?|profiles?)\b/i, 'user'],
    [/^(?:keyboard|shortcuts?|hotkeys)\b/i, 'keyboard'],
    [/^(?:notifications?|alerts?)\b/i, 'bell'],
    [/^(?:security|privacy|private|containers?)\b/i, 'shield'],
    [/^(?:ai|smart|automation|workflow)\b/i, 'sparkles'],
    [/^(?:settings?|general|preferences?|advanced|tools?)\b/i, 'gear'],
    [/^(?:help|about|diagnostics|health|statistics|performance)\b/i, 'chart']
  ];
  function infer(label, heading = false) {
    const text = String(label || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    if (!text || !/[a-z]/i.test(text)) return '';
    return ((heading ? sections : rules).find(([pattern]) => pattern.test(text)) || [])[1] || '';
  }
  function svg(name, cls = '') {
    if (typeof paths[name] !== 'string') return '';
    return '<svg class="dk-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + paths[name] + '"/></svg>';
  }
  // Convert coloured brand artwork to a silhouette with real cut-outs.
  // The coloured outer rect inherits the active document's icon colour.
  function monochrome(markup,id){
    if(typeof markup!=='string'||!/^[-\w]+$/.test(id))return '';
    const primary=markup.match(/\bfill="(?!none)([^"]+)"/i)?.[1]?.toLowerCase();
    const shape=markup.replace(/\b(fill|stroke)="([^"]+)"/gi,(all,key,value)=>/^(none|transparent)$/i.test(value)?all:key+'="'+(value.toLowerCase()===primary?'#fff':'#000')+'"');
    return '<defs><mask id="'+id+'" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24" mask-type="luminance">'+shape+'</mask></defs><rect width="24" height="24" fill="currentColor" mask="url(#'+id+')"/>';
  }
  const GLYPHS=[['🔇','volumeMute'],['🔊','volume'],['🔉','volume'],['🔈','volume'],['🎧','headphones'],['🔔','bell'],['🎤','mic'],['📌','pin'],['⚙','gear'],['⛶','maximize'],['↻','refresh'],['⟳','refresh'],['⟲','refresh'],['▶','play'],['►','play'],['⏵','play'],['⏸','pause'],['❚❚','pause'],['⏹','stop'],['■','stop'],['⇄','shuffle'],['⇆','shuffle'],['⇔','shuffle'],['⧉','copy'],['▣','monitor'],['★','star'],['☆','star'],['✓','check'],['✔','check'],['×','x'],['✕','x'],['✖','x'],['＋','plus'],['+','plus'],['…','more'],['⋯','more'],['←','back'],['→','forward'],['‹','back'],['›','forward'],['▼','chevDown'],['▾','chevDown'],['?','help'],['\u{1f4c1}','folder'],['\u{1f4c2}','folder'],['\u{1f4be}','save'],['\u{1f5d1}','trash'],['\u{1f4cb}','copy'],['\u{1f517}','link'],['\u{1f50d}','search'],['\u{1f4f7}','camera'],['\u{1f3b5}','music'],['\u{1f4c5}','calendar'],['\u{1f4ca}','chart'],['\u{1f4e5}','download'],['\u2b07','download'],['\u2b06','upload'],['\u26a0','info']];
  GLYPHS.push(
    ['\u23ee','skipBack'],['\u23ed','skipForward'],['\u23e9','skipForward'],['\u23ea','skipBack'],['\u23ef','playPause'],
    ['\u{1f399}','mic'],['\u{1f381}','gift'],['\u23f1','clock'],['\u266a','music'],['\u{1f441}','eye'],
    ['\u2637','queue'],['\u2630','text'],['\u2197','window'],['\u2b50','star'],['\u2665','heart'],['\u2195','sort'],
    ['\u{1f600}','smile'],['\u23fa','record'],['\u{1f4ef}','bell'],['\u2705','check'],['\u274c','x'],
    ['\u2728','sparkles'],['\u270e','edit'],['\u26d4','ban'],['\u25c0','back'],['\u{1f3a8}','brush'],['\u21a9','undo'],
    ['\u{1f4e3}','bell'],['\u{1f4e1}','live'],['\u{1f5a7}','wifi'],['\u2194','shuffle'],['\u{1f422}','speed'],
    ['\u{1f465}','user'],['\u{1f916}','sparkles'],['\u{1f4ac}','chat'],['\u{1f4dd}','edit'],['\u229e','grid'],
    ['\u2922','maximize'],['\u25ad','minimize'],['\u{1f512}','shield'],['\u{1f153}','headphones']
  );
  const GLYPH_MAP=new Map(GLYPHS);
  const GLYPH_LABELS={volume:'Volume',volumeMute:'Muted',gear:'Settings',maximize:'Fullscreen',refresh:'Refresh',play:'Play',pause:'Pause',stop:'Stop',shuffle:'Swap',copy:'Copy',monitor:'Player',star:'Favorite',check:'Selected',x:'Close',plus:'Add',more:'More options',back:'Back',forward:'Forward',chevDown:'Expand',help:'Help',headphones:'Audio',bell:'Notifications',mic:'Microphone',pin:'Pin',skipBack:'Previous',skipForward:'Next',playPause:'Play or pause'};
  function glyphIcon(value){
    const text=String(value||'').trim();if(!text)return null;
    const plain=text.indexOf('\ufe0f')>=0?text.replace(/\ufe0f/g,''):text;
    const exact=GLYPH_MAP.get(plain);
    if(exact)return {mark:plain,icon:exact,only:true};
    const sp=plain.indexOf(' ');
    if(sp>0&&sp<=4){const mark=plain.slice(0,sp);if(mark!=='?'){const ic=GLYPH_MAP.get(mark);if(ic)return {mark,icon:ic,only:false};}}
    return null;
  }
  const compactScopes = '.header-actions,#loadForm,.dk-empty-acts,.q-head,.chat-header,.library-head,.reel-label,.du-library-actions,.deck-bulk-acts,.modal .actions,.ms-foot,.hs-stream-actions,.hs-stats-footer,.hs-tools-actions,.vb-actions,.vb-head,.vb-search,.vb-filters,.vb-res-acts,.vb-res-filters,.vb-batch,.sub-search,.sub-tools,.sub-actions,.lt-result-actions,.lt-job-actions,.lt-bulk,.di-item-actions,.di-nav,.di-origin,.di-selection,.di-bulk,.di-preview-actions,.set-actions,.toolbar,.panel-heading .actions,.selection-bar .actions,.dialog-actions,[role="toolbar"]';
  const compactExclusions = '[data-keep-action-label],[data-no-action-icon],[role="tab"],[role="menuitem"],[role="combobox"],[aria-haspopup="listbox"],.set-nav-item,.danger,.dk-home-card,.cp-row,.chip,.lg-head,.gm-category,[data-dl-state],[data-value],[data-theme],[data-preset],#ltStart,#connectionShortcut,#hdrReset,#settingsResetAll,#settingsCancel,#memDone,#addMagnet,#addFile';
  const compactMenus = '#moreMenu,.more-menu,.du-menu,.deck-ctx,.queue-tools-pop,.slot-popup,.pl-menu,[role="menu"],[role="alertdialog"]';
  function actionText(el){
    const walker=el.ownerDocument.createTreeWalker(el,4),parts=[];let node;
    while((node=walker.nextNode()))if(!node.parentElement.closest('svg,[aria-hidden="true"],.more-ovf-n,.hdr-count,.badge,.du-badge'))parts.push(node.textContent);
    return parts.join(' ').replace(/\s+/g,' ').trim();
  }
  function compactEligible(el){
    if(!el.matches('button')||el.matches(compactExclusions)||el.closest(compactMenus)||el.querySelector('input,select,textarea,img'))return false;
    if(!el.hasAttribute('data-compact-action')&&!el.closest(compactScopes))return false;
    const label=actionText(el);
    // Formats, numeric values and mode choices convey information the icon cannot.
    if(/\d|\b(?:csv|json|srt|vtt|txt|xml|pdf)\b|\b(?:on|off|auto|default|tabs|stack|merged|enabled|disabled)\s*$/i.test(label))return false;
    if(el.matches('.primary,.tp-primary')&&!/^(?:play|pause|resume|search|close)$/i.test(label))return false;
    if(el.hasAttribute('data-compact-action'))return true;
    return !!el.closest(compactScopes);
  }
  function install(document, options = {}) {
    const selector = 'button,[role="button"],[role="tab"],h1,h2,h3,.set-nav-item,.du-empty-mark';
    const icon = options.icon || svg;
    const svgNodeCache = new Map();
    const queue = new Set(), autoLabels = new WeakMap(), compactLabels = new WeakMap(), decoratedSig = new WeakMap(); let scheduled = false, stopped = false;
    const elemSig = el => (el.textContent || '') + '\0' + (el.getAttribute('data-action-icon') || '') + '\0' + (el.getAttribute('data-dl-state') || '') + '\0' + (el.getAttribute('aria-label') || '') + '\0' + (el.getAttribute('data-compact-action') || '') + '\0' + (el.getAttribute('data-keep-action-label') || '') + '\0' + el.childElementCount;
    const decorateIcon = el => {
      if (!el.isConnected || options.shouldDecorate?.(el)===false || el.closest('[data-no-action-icon],.deck-chapters,.chat-msg,.chat-line,.lc-msg,.dm-chap-list')) return false;
      const sig = elemSig(el);
      if (decoratedSig.get(el) === sig) return false;
      const own = el.querySelector(':scope > .dk-action-icon');
      // Existing site marks, custom icons, thumbnails and icon glyphs keep their layout.
      const text = el.textContent.trim(), heading = el.matches('h1,h2,h3,[role="tab"],.set-nav-item');
      const glyph=glyphIcon(text);
      // Compact actions need centering rather than the leading-icon layout
      // used by labeled buttons. Recompute on every label/state change.
      const control = el.matches('button,[role="button"]');
      const wantIconOnly = control && (!!glyph?.only || (!text && !!el.querySelector(':scope > svg, :scope > .dk-ic, :scope > .dk-plat')));
      if (el.classList.contains('dk-icon-only') !== wantIconOnly) el.classList.toggle('dk-icon-only', wantIconOnly);
      const autoLabel=autoLabels.get(el);
      if(!glyph?.only&&autoLabel){if(el.getAttribute('aria-label')===autoLabel)el.removeAttribute('aria-label');autoLabels.delete(el);}
      const existing=[...el.children].some(child => child !== own && (child.matches('svg,img,.dk-ic,.dk-plat,.menu-pin,.avatar') || child.querySelector('svg,img')));
      if(existing&&(!glyph||!el.querySelector(':scope > svg'))){if(own){own.remove();el.classList.remove('has-action-icon');}decoratedSig.set(el, elemSig(el));return true;}
      if(glyph&&!el.querySelector('.dk-icon-glyph')){
        const walker=document.createTreeWalker(el,document.defaultView.NodeFilter.SHOW_TEXT);let node;
        while((node=walker.nextNode())){if(!node.textContent.trim())continue;const start=node.textContent.indexOf(glyph.mark);if(start<0)break;let end=start+glyph.mark.length;if(node.textContent[end]==='\ufe0f')end++;const hidden=document.createElement('span');hidden.className='dk-icon-glyph';hidden.setAttribute('aria-hidden','true');hidden.textContent=node.textContent.slice(0,end);node.replaceWith(hidden,document.createTextNode(node.textContent.slice(end)));break;}
      }
      if(glyph?.only&&(!el.hasAttribute('aria-label')||el.getAttribute('aria-label')===autoLabel)){
        const label=el.title||el.getAttribute('data-tip')||GLYPH_LABELS[glyph.icon]||glyph.icon;
        if(el.getAttribute('aria-label')!==label)el.setAttribute('aria-label',label);autoLabels.set(el,label);
      }
      if(existing){decoratedSig.set(el, elemSig(el));return true;}
      if(!glyph&&/^[+＋▶►⏵★☆↻⟳⧉○●⌖⚙]/u.test(text)){if(own)own.remove();decoratedSig.set(el, elemSig(el));return true;}
      const explicit = el.getAttribute('data-action-icon');
      const stateIcon=({all:'filter',downloading:'download',complete:'check',stopped:'pause',queued:'queue',metadata:'info',stalled:'clock',problem:'info'})[el.getAttribute('data-dl-state')];
      const name = typeof paths[explicit] === 'string' ? explicit : stateIcon || glyph?.icon || infer(text, heading) || (!heading && !text ? infer(el.getAttribute('aria-label') || el.title) : '');
      if (!name || (!glyph&&/^(?:[\d\s.,:%+−–\-×x/]+|[▶►⏵⏸⏹×✕✓✔★☆↻⟳…⋯]+)$/u.test(text))) {
        if (own) { own.remove(); el.classList.remove('has-action-icon'); }
        decoratedSig.set(el, elemSig(el));
        return true;
      }
      if (own?.dataset.actionIcon === name) { decoratedSig.set(el, elemSig(el)); return true; }
      own?.remove();
      let tpl = svgNodeCache.get(name);
      if (tpl === undefined) {
        const html = icon(name, 'dk-action-icon');
        if (html) {
          const holder = document.createElement('span');
          holder.innerHTML = html;
          tpl = holder.firstElementChild || null;
          if (tpl) {
            tpl.classList.add('dk-action-icon');
            tpl.dataset.actionIcon = name;
            tpl.setAttribute('aria-hidden', 'true');
            tpl.setAttribute('focusable', 'false');
          }
        } else {
          tpl = null;
        }
        svgNodeCache.set(name, tpl);
      }
      const image = tpl ? tpl.cloneNode(true) : null;
      if(!image){decoratedSig.set(el, elemSig(el));return true;}
      el.prepend(image);
      if (!el.classList.contains('has-action-icon')) el.classList.add('has-action-icon');
      if (control && !text && !el.classList.contains('dk-icon-only')) el.classList.add('dk-icon-only');
      decoratedSig.set(el, elemSig(el));
      return true;
    };
    const compact = el => {
      if(!el.isConnected||options.shouldDecorate?.(el)===false)return false;
      const wanted=compactEligible(el)&&!!el.querySelector(':scope > svg, :scope > .dk-ic');
      const changed=el.classList.contains('dk-compact-action')!==wanted;
      if(changed)el.classList.toggle('dk-compact-action',wanted);
      if(!wanted)return changed;
      const label=actionText(el).replace(/^[^\p{L}\p{N}]+/u,'')||el.getAttribute('aria-label')||el.title||el.getAttribute('data-tip')||'';
      const previous=compactLabels.get(el)||{},aria=el.getAttribute('aria-label');
      if(label&&(!aria||aria===previous.aria)){
        if(aria!==label)el.setAttribute('aria-label',label);
        previous.aria=label;
      }
      // The tooltip owner temporarily removes title while its bubble is open.
      const authoredTip=el.getAttribute('data-tip')||el.getAttribute('data-orig-title')||el.getAttribute('data-deck-tip-title');
      if(label&&!authoredTip&&(!el.title||el.title===previous.title)){
        if(el.title!==label)el.title=label;
        previous.title=label;
      }
      compactLabels.set(el,previous);
      return changed;
    };
    let rafId = 0;
    const scheduleFlush = () => {
      if (scheduled || stopped) return;
      scheduled = true;
      const win = document.defaultView;
      if (win && typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(flush);
      else queueMicrotask(flush);
    };
    const flush = () => {
      scheduled=false;rafId=0;if(stopped)return;let changed=false;
      const budgetStart = typeof performance === 'object' && performance.now ? performance.now() : Date.now();
      const nowFn = typeof performance === 'object' && performance.now ? () => performance.now() : () => Date.now();
      let processed = 0;
      for(const el of queue){
        queue.delete(el);
        const ran = decorateIcon(el);
        if (ran !== false) {
          changed = compact(el) || changed;
          decoratedSig.set(el, elemSig(el));
        }
        processed++;
        if (queue.size && (processed & 7) === 0 && nowFn() - budgetStart >= 4.5) {
          scheduleFlush();
          break;
        }
      }
      if(changed)options.onCompactChange?.();
    };
    const enqueue = root => {
      if (!root || root.nodeType !== 1) return;
      if (root.hasAttribute?.('data-no-action-icon')) return;
      if (root.matches(selector)) queue.add(root);
      root.querySelectorAll(selector).forEach(el => { if (!el.hasAttribute('data-no-action-icon')) queue.add(el); });
      if (queue.size) scheduleFlush();
    };
    const observer = new document.defaultView.MutationObserver(records => {
      for (const record of records) {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const owner = target?.closest(selector);if(owner && !owner.hasAttribute('data-no-action-icon'))queue.add(owner);
        for (const node of record.addedNodes || []) {
          if(node.nodeType===1&&!node.hasAttribute('data-no-action-icon')&&!node.matches('svg,path,.dk-action-icon,.menu-pin'))enqueue(node);
        }
      }
      if (queue.size) scheduleFlush();
    });
    observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-action-icon','aria-label','data-compact-action','data-keep-action-label']});
    enqueue(document.body);
    return { refresh: (root=document.body) => enqueue(root), dispose: () => {stopped=true;if(rafId)document.defaultView?.cancelAnimationFrame?.(rafId);observer.disconnect();queue.clear();} };
  }
  const api = {paths,svg,infer,monochrome,glyphIcon,compactEligible,install};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckActionIcons=api;
})(typeof window === 'object' ? window : globalThis);

;
// === shared/list-motion.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckListMotion=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const EASE='cubic-bezier(.2,.75,.25,1)',LIMIT=24,GHOST_LIMIT=6;
  // A transient picture needs its painted layout, not every CSS property
  // supported by Chromium (hundreds per descendant, including SVG masks).
  const PICTURE_STYLE=('display position box-sizing width height min-width min-height max-width max-height inset z-index flex flex-direction flex-wrap flex-basis flex-grow flex-shrink align-items align-self justify-content justify-self gap grid-template-columns grid-template-rows grid-auto-flow grid-auto-rows grid-column grid-row padding margin border-top border-right border-bottom border-left border-radius box-shadow color background background-size background-position background-repeat font-family font-size font-weight font-style font-variant line-height letter-spacing text-align text-decoration text-transform text-overflow white-space word-break overflow opacity visibility object-fit object-position aspect-ratio vertical-align fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity filter clip-path').split(' ');
  // Object identity handles duplicate URLs and reorder. URL reconciliation also
  // preserves identities when another window reloads the saved collection.
  function identities(){
    const known=new WeakMap();let previous=[],serial=0;
    return {update(items){
      const occurrences=new WeakMap(),remembered=items.map(item=>{const at=occurrences.get(item)||0;occurrences.set(item,at+1);return known.get(item)?.[at];});
      const reserved=new Set(remembered.filter(Boolean)),used=new Set(),assigned=new WeakMap();
      const next=items.map((item,i)=>{
        let id=remembered[i];
        if(!id||used.has(id)){
          const matches=previous.filter(p=>p.url===item.url&&!reserved.has(p.id)&&!used.has(p.id));
          const match=matches.find(p=>p.label===item.label)||matches[0];id=match?.id||'item-'+(++serial);
        }
        const ids=assigned.get(item)||[];ids.push(id);assigned.set(item,ids);used.add(id);return {id,url:item.url,label:item.label};
      });for(const item of items)known.set(item,assigned.get(item));previous=next;return next.map(p=>p.id);
    }};
  }
  function changes(before,after){return {added:new Set([...after].filter(k=>!before.has(k))),removed:new Set([...before].filter(k=>!after.has(k)))};}
  function createList({container,selector,key,keys,name='list',isActive=()=>true}){
    const doc=container.ownerDocument,win=doc.defaultView,reduce=win.matchMedia('(prefers-reduced-motion: reduce)');
    const motion=()=>win.__deckMotion||null,style=()=>motion()?motion().style():'slide';
    const allowed=()=>active()&&typeof container.animate==='function'&&(motion()?!motion().off():!reduce.matches);
    let before=null,frame=0,disposed=false,layer=null,dragging=false,failed=false,model=new Set(keys());
    let layerTimer=0;
    const running=new Set(),ghosts=new Set(),primedEls=new Set(),stats={entered:0,removed:0,moved:0,current:0};
    // Electron keeps document.hidden false for media windows that disable
    // renderer throttling. The host still knows when its window is hidden.
    const active=()=>!disposed&&!doc.hidden&&isActive();
    const isGrouped=()=>container.classList.contains('lg-on')||!!container.querySelector(':scope > .lg-head, :scope > .fav-group');
    function clip(){
      let r={left:0,top:0,right:win.innerWidth,bottom:win.innerHeight};
      for(let el=container;el&&el!==doc.body;el=el.parentElement){
        const s=win.getComputedStyle(el),b=el.getBoundingClientRect();
        if(el===container||/(auto|scroll|hidden|clip)/.test(s.overflowX)){r.left=Math.max(r.left,b.left);r.right=Math.min(r.right,b.right);}
        if(el===container||/(auto|scroll|hidden|clip)/.test(s.overflowY)){r.top=Math.max(r.top,b.top);r.bottom=Math.min(r.bottom,b.bottom);}
      }return r;
    }
    function snapshot(){
      const bounds=clip(),rows=new Map(),all=[...container.querySelectorAll(selector)];
      for(const el of all){
        const id=key(el);if(!id)continue;const r=el.getBoundingClientRect();
        if(!r.width||!r.height||r.bottom<=bounds.top||r.top>=bounds.bottom||r.right<=bounds.left||r.left>=bounds.right)continue;
        rows.set(id,{el,id,rect:{left:r.left,top:r.top,width:r.width,height:r.height},current:el.classList.contains('current'),index:all.indexOf(el)});
      }
      const active=doc.activeElement,row=all.find(el=>el===active||el.contains(active));
      const focus=row?{id:key(row),index:all.indexOf(row),control:active===row?-1:[...row.querySelectorAll('button,input,a,[tabindex]')].indexOf(active),role:['du-row-remove','du-row-play','du-grip','q-sel','cc-x','wl-check','remove','star'].find(c=>active.classList.contains(c))}:null;
      return {rows,keys:new Set(keys()),bounds,focus};
    }
    // Ghosts live in an inert shadow tree: no queue selectors, observers, drag
    // handlers, media previews, or keyboard actions can mistake them for rows.
    function picture(el){
      const clone=el.cloneNode(true),original=[el,...el.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
      for(let i=0;i<original.length;i++){
        const source=original[i],copy=copies[i],s=win.getComputedStyle(source);
        for(const prop of PICTURE_STYLE){const value=s.getPropertyValue(prop);if(value)copy.style.setProperty(prop,value);}
        for(const attr of [...copy.attributes])if(/^on/i.test(attr.name))copy.removeAttribute(attr.name);
        copy.removeAttribute('autofocus');copy.setAttribute('tabindex','-1');
        copy.style.setProperty('animation','none','important');copy.style.setProperty('transition','none','important');
      }
      clone.querySelectorAll('iframe,webview,video,audio,script,canvas').forEach(el=>el.remove());
      clone.style.position='absolute';clone.style.margin='0';clone.style.transform='none';clone.style.translate='none';
      return clone;
    }
    function collectPictures(){
      if(!before||!allowed())return;
      const live=new Map([...container.querySelectorAll(selector)].map(el=>[key(el),el])),current=new Set(keys());
      for(const [id,row]of before.rows){
        if(before.pictures.size>=GHOST_LIMIT)break;
        if(current.has(id)||before.pictures.has(id)||!live.get(id)?.isConnected)continue;
        before.pictures.set(id,picture(live.get(id)));
      }
    }
    function run(el,frames,duration,type,done,clearTransform){
      const a=el.animate(frames,{duration:motion()?motion().ms(duration):duration,easing:EASE,fill:'both'});a.id='deck-list-'+type;running.add(a);
      let ended=false;const finish=()=>{if(ended)return;ended=true;running.delete(a);if(clearTransform){try{el.style.removeProperty('transform');}catch(_){}}done?.();};
      a.onfinish=finish;a.oncancel=finish;return a;
    }
    function exit(row,picture,bounds){
      if(!layer){layer=doc.createElement('div');layer.dataset.deckMotionLayer=name;layer.setAttribute('aria-hidden','true');layer.inert=true;layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:45;contain:strict;';(doc.fullscreenElement||doc.body).append(layer);layer.attachShadow({mode:'open'});const style=doc.createElement('style');style.textContent='*{pointer-events:none!important}';layer.shadowRoot.append(style);}
      const crop=doc.createElement('div');crop.style.cssText='position:absolute;pointer-events:none;overflow:hidden;';
      Object.assign(crop.style,{left:bounds.left+'px',top:bounds.top+'px',width:Math.max(0,bounds.right-bounds.left)+'px',height:Math.max(0,bounds.bottom-bounds.top)+'px'});
      Object.assign(picture.style,{left:row.rect.left-bounds.left+'px',top:row.rect.top-bounds.top+'px',width:row.rect.width+'px',height:row.rect.height+'px',pointerEvents:'none'});
      crop.append(picture);layer.shadowRoot.append(crop);ghosts.add(crop);stats.removed++;
      const st=style();
      const frames=st==='fade'?[{opacity:1},{opacity:0}]:st==='scale'?[{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.97)'}]:[{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX(-14px)'}];
      run(picture,frames,180,'exit',()=>{crop.remove();ghosts.delete(crop);if(!ghosts.size){clearTimeout(layerTimer);layerTimer=win.setTimeout(()=>{if(!ghosts.size){layer?.remove();layer=null;}},150);}});
    }
    function restoreFocus(old,after){
      const f=old.focus;if(!f)return;
      // A re-render detaches the focused row before this runs; only skip when
      // focus has genuinely moved somewhere else in the app.
      const ae=doc.activeElement;
      if(ae&&ae!==doc.body&&ae.isConnected&&container.contains(ae))return;
      const visible=[...after.rows.values()],row=after.rows.get(f.id)||visible.reduce((best,r)=>!best||Math.abs(r.index-f.index)<Math.abs(best.index-f.index)?r:best,null);
      if(!row)return;
      const controls=[...row.el.querySelectorAll('button,input,a,[tabindex]')];
      const target=(f.role&&row.el.querySelector('.'+f.role))||(f.control>=0&&controls[f.control])||row.el;
      if(!target.disabled&&target.getClientRects().length)target.focus({preventScroll:true});
    }
    function clearPrimed(){
      for(const el of primedEls){try{el.style.removeProperty('transform');}catch(_){}}
      primedEls.clear();
    }
    // Pin rows at their old positions in the same task as the render. Without
    // this, the collapsed layout paints once, then the move transform jumps
    // them back and animates — a visible double movement.
    function primeMoves(){
      if(!before||!allowed()||style()==='fade'||isGrouped())return;
      const after=snapshot();
      for(const [id,row]of after.rows){
        const prior=before.rows.get(id);if(!prior)continue;
        const x=prior.rect.left-row.rect.left,y=prior.rect.top-row.rect.top;
        if(Math.abs(x)>.75||Math.abs(y)>.75){
          row.el.style.transform='translate('+x+'px,'+y+'px)';
          primedEls.add(row.el);
        }
      }
    }
    function paint(){
      if(!active()){cancel();return;}
      frame=0;const old=before;before=null;if(!old){clearPrimed();return;}
      // Measure the real final layout, then animate from the old positions.
      clearPrimed();
      const after=snapshot();model=after.keys;restoreFocus(old,after);
      if(!allowed()||dragging)return;
      const diff=changes(old.keys,after.keys),grouped=isGrouped();let count=0;
      if(!grouped)for(const [id,row]of old.rows)if(diff.removed.has(id)&&old.pictures.has(id))exit(row,old.pictures.get(id),old.bounds);
      for(const [id,row]of after.rows){
        if(count>=LIMIT)break;
        const prior=old.rows.get(id);
        if(diff.added.has(id)&&!grouped){
          const st=style();
          const frames=st==='fade'?[{opacity:0},{opacity:1}]:st==='scale'?[{opacity:0,transform:'scale(.97)'},{opacity:1,transform:'scale(1)'}]:[{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}];
          run(row.el,frames,210,'enter');stats.entered++;count++;
        }else if(prior){
          const x=prior.rect.left-row.rect.left,y=prior.rect.top-row.rect.top;
          if(!grouped&&style()!=='fade'&&(Math.abs(x)>.75||Math.abs(y)>.75)){
            // Put the row at its old position before the next paint; WAAPI's
            // first frame alone is not guaranteed to apply that soon.
            row.el.style.transform='translate('+x+'px,'+y+'px)';
            primedEls.add(row.el);
            run(row.el,[{transform:'translate('+x+'px,'+y+'px)'},{transform:'translate(0,0)'}],210,'move',null,true);stats.moved++;count++;
          }
          if(row.current&&!prior.current){run(row.el,[{boxShadow:'inset 3px 0 var(--focus)'},{boxShadow:'inset 0 0 transparent'}],260,'current');stats.current++;}
        }
      }
    }
    function cancel(){
      const pending=!!before;
      if(frame)win.cancelAnimationFrame(frame);frame=0;before=null;
      // Scroll fires each frame. The model already describes the settled
      // list; only an interrupted render needs to reconcile it again.
      if(pending)try{model=new Set(keys());}catch(_){model=new Set();}
      for(const a of [...running]){try{if(a.id==='deck-list-move'&&a.effect?.target)a.effect.target.style.removeProperty('transform');}catch(_){}a.cancel();}running.clear();ghosts.clear();clearPrimed();clearTimeout(layerTimer);layer?.remove();layer=null;
    }
    function prepare({layout=false}={}){
      if(disposed)return;
      if(!active()){cancel();return;}
      if(!before&&!layout){
        const next=[...keys()],prior=[...model];
        if(next.length===prior.length&&next.every((id,i)=>id===prior[i]))return;
      }
      // Any transform left by an un-painted previous render would skew this
      // snapshot; clear it before measuring.
      clearPrimed();
      if(!before){const next=snapshot();for(const a of [...running])a.cancel();before={...next,keys:model,pictures:new Map()};}
      collectPictures();
    }
    function safe(fn){if(failed)return;try{return fn();}catch(error){failed=true;cancel();win.console.warn('[Deck list motion] '+name,error);}}
    function finish(){
      if(disposed)return;
      if(!before){model=new Set(keys());return;}
      safe(primeMoves);
      if(!frame)frame=win.requestAnimationFrame(()=>safe(paint));
    }
    const resize=()=>cancel(),visibility=()=>{if(doc.hidden)cancel();},scroll=e=>{if(e.target===doc||e.target===container||e.target?.contains?.(container))cancel();},dragStart=()=>{dragging=true;cancel();},dragEnd=()=>{dragging=false;},motionChange=()=>cancel();
    win.addEventListener('resize',resize);doc.addEventListener('visibilitychange',visibility);doc.addEventListener('scroll',scroll,true);doc.addEventListener('dragstart',dragStart,true);doc.addEventListener('dragend',dragEnd,true);win.addEventListener('deck-motion-change',motionChange);reduce.addEventListener('change',cancel);
    return {prepare:options=>safe(()=>prepare(options)),finish:()=>safe(finish),cancel,stats:()=>({...stats,running:running.size,ghosts:ghosts.size,disabled:failed}),dispose(){cancel();disposed=true;win.removeEventListener('resize',resize);doc.removeEventListener('visibilitychange',visibility);doc.removeEventListener('scroll',scroll,true);doc.removeEventListener('dragstart',dragStart,true);doc.removeEventListener('dragend',dragEnd,true);win.removeEventListener('deck-motion-change',motionChange);reduce.removeEventListener('change',cancel);}};
  }
  return {identities,changes,createList};
});

;
// === shared/history-order.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckHistoryOrder=api;})(globalThis,function(){
 'use strict';
 const stamp=value=>{const n=typeof value==='number'?value:Date.parse(value||'');return Number.isFinite(n)&&n>0?n:0;};
 function sort(rows,mode='viewed'){
  const date=r=>stamp(mode==='uploaded'?r.uploadedAt:r.viewedAt||r.last);
  return rows.slice().sort((a,b)=>{
   if(mode==='time')return (b.ms||0)-(a.ms||0)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last);
   if(mode==='name')return String(a.name||a.title||'').localeCompare(String(b.name||b.title||''));
   if(mode==='streams')return (b.streams?.size||0)-(a.streams?.size||0)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last);
   return date(b)-date(a)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last)||String(a.key||'').localeCompare(String(b.key||''));
  });
 }
 return {sort,stamp};
});

;
// === shared/ai-usage.js ===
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

;
// === shared/frame-analysis.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckFrameAnalysis=api;})(globalThis,function(){
 'use strict';
 function crop(data,width,height){
  const rows=new Uint8Array(height),cols=new Uint8Array(width);let sum=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const p=(y*width+x)*4,l=(data[p]*54+data[p+1]*183+data[p+2]*19)>>8;
   sum+=l;if(l>rows[y])rows[y]=l;if(l>cols[x])cols[x]=l;
  }
  if(sum/(width*height)<16)return null;
  let t=0,b=0,l=0,r=0;
  while(t<height&&rows[t]<26)t++;
  while(b<height-t&&rows[height-1-b]<26)b++;
  while(l<width&&cols[l]<26)l++;
  while(r<width-l&&cols[width-1-r]<26)r++;
  return {t:t/height,b:b/height,l:l/width,r:r/width};
 }
 return {crop};
});

;
// === shared/video-sampling.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.DeckVideoSampling=api.create(root);root.addEventListener('pagehide',()=>root.DeckVideoSampling.dispose());root.addEventListener('pageshow',event=>{if(event.persisted)root.DeckVideoSampling=api.create(root);});}})(globalThis,function(){
 'use strict';
 function create(env){
  const pending=new Map();let worker=null,serial=0,closed=false,retryAt=0;
  const supported=()=>!!(env.Worker&&env.VideoFrame&&env.OffscreenCanvas);
  const error=(message,name='AbortError')=>Object.assign(new Error(message),{name});
  function reset(reason){
   if(worker){worker.onmessage=null;worker.onerror=null;worker.terminate();worker=null;}
   for(const task of pending.values()){env.clearTimeout(task.timer);task.reject(reason);}pending.clear();retryAt=Date.now()+5000;
  }
  function getWorker(){
   if(!worker){
    worker=new env.Worker(new URL('shared/video-sampling-worker.js',env.document.baseURI));
    worker.onmessage=({data})=>{const task=pending.get(data.id);if(!task)return;pending.delete(data.id);env.clearTimeout(task.timer);if(data.error)task.reject(error(data.error.message,data.error.name));else task.resolve(data.result);};
    worker.onerror=event=>{event.preventDefault?.();reset(error('Video sampling worker failed'));};
   }return worker;
  }
  async function sample(video,{mode='crop',width=160,height=Math.max(40,Math.round(width*video.videoHeight/video.videoWidth))}={}){
   if(closed||Date.now()<retryAt)throw error('Video sampler unavailable');
   if(!supported())throw error('Video sampling is unsupported','NotSupportedError');
   if(pending.size>=8)throw error('Video sampling queue is full','QuotaExceededError');
   if(!['crop','jpeg'].includes(mode)||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>512||height>512)throw error('Invalid sample options','RangeError');
   const target=getWorker(),frame=new env.VideoFrame(video),id=++serial;
   return new Promise((resolve,reject)=>{
    const timer=env.setTimeout(()=>reset(error('Video sampling timed out')),4000);pending.set(id,{resolve,reject,timer});
    try{target.postMessage({id,frame,width,height,mode},[frame]);}
    catch(e){pending.delete(id);env.clearTimeout(timer);reject(e);}
    finally{frame.close();}
   });
  }
  return {supported,sample,dispose(){closed=true;reset(error('Video sampler disposed'));},pending:()=>pending.size};
 }
 return {create};
});

;
// === shared/game-icons.js ===
/* Local publisher artwork. See assets/games/sources.json for original URLs. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckGameIcons=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const games={cs2:{name:'Counter-Strike 2',file:'cs2.ico'},lol:{name:'League of Legends',file:'lol.svg'},dota2:{name:'Dota 2',file:'dota2.ico'},valorant:{name:'Valorant',file:'valorant.png'},rocketleague:{name:'Rocket League',file:'rocketleague.jpg'},overwatch:{name:'Overwatch',file:'overwatch.ico'}};
  const aliases=[['valorant',/\bvalorant\b/i],['cs2',/^(?:cs|cs2|csgo)$|\bcounter[ -]?strike(?:\s*2|\s*:\s*global offensive)?\b|\bcs:\s*go\b/i],['lol',/^lol$|\bleague of legends\b/i],['dota2',/^dota2$|\bdota\s*2?\b/i],['rocketleague',/^rl$|\brocket\s*league\b/i],['overwatch',/^ow$|\boverwatch\s*2?\b/i]];
  function find(value){for(const text of (Array.isArray(value)?value.slice().reverse():[value])){const name=String(text||'').trim();if(Object.hasOwn(games,name))return name;const match=aliases.find(([,re])=>re.test(name));if(match)return match[0];}return '';}
  function get(value){const id=find(value);return id?{id,...games[id],src:'assets/games/'+games[id].file,symbolSrc:'assets/games/mono/'+id+'.svg'}:null;}
  function html(value){const g=get(value);return g?'<span class="game-icon" data-game-icon="'+g.id+'" aria-hidden="true"><img src="'+g.src+'" alt="" onerror="this.hidden=true"></span>':'';}
  return {games,find,get,html};
});

;
// === shared/chart-core.js ===
/* Shared numeric geometry. Retain extrema when reducing dense time series. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckCharts=api;})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  function niceMax(value,steps=4){const n=Number(value);if(!Number.isFinite(n)||n<=0)return 1;const rough=n/steps,pow=10**Math.floor(Math.log10(rough));const step=[1,2,2.5,5,10].find(x=>x*pow>=rough)*pow;return Math.ceil(n/step)*step;}
  function segments(rows,x,y,gap=Infinity){const out=[];let prior;for(const row of rows||[]){const t=Number(x(row)),v=Number(y(row));if(!Number.isFinite(t)||!Number.isFinite(v)){prior=undefined;continue;}if(prior===undefined||t<prior||t-prior>gap)out.push([]);out.at(-1).push(row);prior=t;}return out;}
  function reduce(rows,x,pixels){if(rows.length<=Math.max(8,pixels*4))return rows;const out=[];let bucket=[],last;const flush=()=>{if(!bucket.length)return;let min=0,max=0;bucket.forEach((r,i)=>{if(r.v<bucket[min].v)min=i;if(r.v>bucket[max].v)max=i;});[...new Set([0,min,max,bucket.length-1])].sort((a,b)=>a-b).forEach(i=>out.push(bucket[i].r));bucket=[];};for(const r of rows){const b=Math.floor(x(r));if(b!==last){flush();last=b;}bucket.push({r,v:Number(r.bps??r.privateMB??r.v)});}flush();return out;}
  function spark(rows,{w=100,h=24,x=r=>r.t,y=r=>r.v,zero=false,gap=Infinity,className=''}={}){w=Math.max(8,Number(w)||100);h=Math.max(8,Number(h)||24);const seg=segments(rows,x,y,gap),all=seg.flat(),vals=all.map(y);if(!all.length)return '';let lo=zero?0:Math.min(...vals),hi=Math.max(zero?1:lo,...vals);if(hi===lo){lo-=Math.max(1,Math.abs(lo)*.05);hi+=Math.max(1,Math.abs(hi)*.05);}const t0=x(all[0]),span=x(all.at(-1))-t0,px=r=>span?2+(x(r)-t0)/span*(w-4):w/2,py=r=>2+(hi-y(r))/(hi-lo)*(h-4),point=r=>px(r).toFixed(2)+','+py(r).toFixed(2);const paths=seg.map(a=>a.length===1?'<circle cx="'+px(a[0]).toFixed(2)+'" cy="'+py(a[0]).toFixed(2)+'" r="1.5" fill="currentColor"/>':'<polyline points="'+a.map(point).join(' ')+'" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/>').join('');return '<svg class="deck-spark '+className.replace(/[^\w -]/g,'')+'" viewBox="0 0 '+w+' '+h+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none" aria-hidden="true">'+paths+'</svg>';}
  function draw(canvas,rows,options={}){
    const {x=r=>r.t,y=r=>r.v,format=v=>String(v),ticks=[],refs=[],gap=Infinity,hover=null,empty='No samples yet',label='Time series'}=options;
    const W=Math.max(100,options.width||canvas.clientWidth||400),H=options.height||210,dpr=Math.min(4,options.pixelRatio||globalThis.devicePixelRatio||1),ctx=canvas.getContext('2d');
    canvas._deckChartSnapshot={rows,options:{...options}};
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);canvas.style.height=H+'px';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
    const css=getComputedStyle(canvas),token=(name,fallback)=>css.getPropertyValue(name).trim()||fallback,dim=token('--text-dim','#a4a9b5'),grid=token('--line','#323541'),accent=token('--focus','#ed7396');
    const fontSize=11*Math.max(.8,Math.min(1.8,parseFloat(css.getPropertyValue('--font-scale'))||1));ctx.font=fontSize+'px '+(css.fontFamily||'sans-serif');ctx.lineJoin='round';ctx.lineCap='round';
    const segs=segments(rows,x,y,gap),valid=segs.flat(),max=niceMax(Math.max(1,...valid.map(y),...refs.map(r=>r.value))),yTicks=Array.from({length:5},(_,i)=>max*i/4);
    const L=Math.max(40,...yTicks.map(v=>ctx.measureText(format(v)).width+14)),R=14,T=18,B=Math.max(30,fontSize*2.2),plotW=Math.max(10,W-L-R),plotH=H-T-B;
    const start=options.start??x(valid[0]||{t:0}),end=options.end??x(valid.at(-1)||{t:1}),span=Math.max(1,end-start),px=r=>L+(x(r)-start)/span*plotW,py=v=>T+(1-v/max)*plotH;
    canvas._deckChartLayout={left:L,right:W-R,top:T,bottom:H-B,yMax:max,rows:valid,x:valid.map(px)};
    if(canvas.getAttribute('role')!=='img')canvas.setAttribute('role','img');const description=label+'. '+valid.length+' samples'+(valid.length?', latest '+format(y(valid.at(-1))):'. '+empty);if(canvas.getAttribute('aria-label')!==description)canvas.setAttribute('aria-label',description);
    ctx.strokeStyle=grid;ctx.lineWidth=1;ctx.fillStyle=dim;ctx.textAlign='right';
    yTicks.forEach(v=>{const yp=Math.round(py(v))+.5;ctx.beginPath();ctx.moveTo(L,yp);ctx.lineTo(W-R,yp);ctx.stroke();ctx.fillText(format(v),L-10,yp+4);});
    ctx.textAlign='left';const labels=[];
    ticks.filter(k=>k.t>=start&&k.t<=end).forEach(k=>{const xp=L+(k.t-start)/span*plotW;ctx.globalAlpha=.5;ctx.beginPath();ctx.moveTo(Math.round(xp)+.5,T);ctx.lineTo(Math.round(xp)+.5,H-B);ctx.stroke();ctx.globalAlpha=1;const width=ctx.measureText(k.label).width,l=Math.max(L,Math.min(W-R-width,xp-width/2));if(!labels.some(a=>l<a[1]+12&&l+width>a[0]-12)){ctx.fillStyle=dim;ctx.fillText(k.label,l,H-8);labels.push([l,l+width]);}});
    if(!valid.length){ctx.textAlign='center';ctx.fillStyle=dim;const lines=[];let text='';for(const word of empty.split(/\s+/)){const next=text?text+' '+word:word;if(text&&ctx.measureText(next).width>plotW-20){lines.push(text);text=word;}else text=next;}if(text)lines.push(text);lines.forEach((line,i)=>ctx.fillText(line,L+plotW/2,T+plotH/2+(i-(lines.length-1)/2)*fontSize*1.5));ctx.textAlign='left';return null;}
    ctx.save();ctx.beginPath();ctx.rect(L-3,T-3,plotW+6,plotH+6);ctx.clip();
    ctx.setLineDash([4,5]);refs.forEach(r=>{ctx.strokeStyle=r.color;ctx.globalAlpha=.7;ctx.beginPath();ctx.moveTo(L,py(r.value));ctx.lineTo(W-R,py(r.value));ctx.stroke();});ctx.setLineDash([]);ctx.globalAlpha=1;
    segs.forEach(seg=>{
      const reduced=reduce(seg.map(r=>({source:r,t:x(r),v:y(r)})),r=>L+(r.t-start)/span*plotW,plotW),points=reduced.map(r=>r.source);
      if(options.style==='bars'){ctx.fillStyle=accent;let spacing=plotW;for(let i=1;i<points.length;i++){const distance=px(points[i])-px(points[i-1]);if(distance>0)spacing=Math.min(spacing,distance);}const bw=Math.max(1,Math.min(24,spacing*.7));for(const p of points)ctx.fillRect(px(p)-bw/2,py(y(p)),bw,py(0)-py(y(p)));return;}
      if(options.style==='scatter'||points.length===1){ctx.fillStyle=accent;for(const p of points){ctx.beginPath();ctx.arc(px(p),py(y(p)),2.5,0,Math.PI*2);ctx.fill();}return;}
      ctx.beginPath();points.forEach((r,i)=>i?ctx.lineTo(px(r),py(y(r))):ctx.moveTo(px(r),py(y(r))));ctx.lineTo(px(points.at(-1)),py(0));ctx.lineTo(px(points[0]),py(0));ctx.closePath();
      if(options.style!=='line'&&options.style!=='step'){ctx.save();ctx.globalAlpha=.13;ctx.fillStyle=accent;ctx.fill();ctx.restore();}
      ctx.beginPath();points.forEach((r,i)=>{if(!i)ctx.moveTo(px(r),py(y(r)));else{if(options.style==='step')ctx.lineTo(px(r),py(y(points[i-1])));ctx.lineTo(px(r),py(y(r)));}});ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.stroke();
    });
    let hit=null;if(Number.isFinite(hover)&&valid.length){hit=valid.reduce((best,r)=>!best||Math.abs(px(r)-hover)<Math.abs(px(best)-hover)?r:best,null);const xp=px(hit),yp=py(y(hit));ctx.strokeStyle=dim;ctx.lineWidth=1;ctx.setLineDash([2,4]);ctx.beginPath();ctx.moveTo(xp,T);ctx.lineTo(xp,H-B);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=accent;ctx.beginPath();ctx.arc(xp,yp,4,0,Math.PI*2);ctx.fill();ctx.strokeStyle=token('--bg','#15151c');ctx.lineWidth=2;ctx.stroke();}
    ctx.restore();return hit;
  }
  function surface(canvas){
    const w=Math.max(8,canvas.clientWidth||Number(canvas.dataset.chartW)||canvas.width),h=Math.max(8,canvas.clientHeight||Number(canvas.dataset.chartH)||canvas.height),dpr=Math.min(4,globalThis.devicePixelRatio||1),ctx=canvas.getContext('2d');if(Number(canvas.dataset.chartW)!==w)canvas.dataset.chartW=w;if(Number(canvas.dataset.chartH)!==h)canvas.dataset.chartH=h;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}ctx.setTransform(dpr,0,0,dpr,0,0);
    const css=getComputedStyle(canvas),get=(key,fallback)=>css.getPropertyValue(key).trim()||fallback;
    return {ctx,w,h,bg:get('--bg-inset','#15151c'),grid:get('--line','#323541'),text:get('--text-dim','#a4a9b5'),accent:get('--focus','#ed7396'),signal:get('--chart-positive','#48a87e'),hot:get('--chart-negative','#d86773')};
  }
  return {niceMax,segments,reduce,spark,draw,surface};
});

;
// === shared/chart-input.js ===
(function(root){
  'use strict';
  const keys=new Set(['ArrowLeft','ArrowRight','Home','End']);
  root.addEventListener('keydown',event=>{
    const canvas=event.target.closest?.('canvas[data-deck-chart-keys]');
    if(!canvas||!keys.has(event.key)||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;
    event.preventDefault();event.stopImmediatePropagation();
    canvas.dispatchEvent(new CustomEvent('deck-chart-key',{detail:{key:event.key}}));
  },{capture:true});
})(window);

;
// === shared/chart-export.js ===
(function(root){
  'use strict';
  function png(source,{title='Deck chart',subtitle='',legend=[]}={}){
    const snapshot=source?._deckChartSnapshot;if(!snapshot)throw Error('Wait for the chart to finish drawing.');
    const css=getComputedStyle(source),width=Math.max(960,Math.min(1600,source.clientWidth||960)),scale=2,plot=document.createElement('canvas');
    plot.style.cssText='position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';plot.style.width=width+'px';plot.style.fontFamily=css.fontFamily;
    for(const token of ['--text-dim','--line','--focus','--font-scale','--bg','--bg-inset'])plot.style.setProperty(token,css.getPropertyValue(token));
    document.body.append(plot);
    try{
      root.DeckCharts.draw(plot,snapshot.rows,{...snapshot.options,width,height:300,pixelRatio:scale,hover:null});
      const out=document.createElement('canvas'),height=450,ctx=out.getContext('2d');out.width=width*scale;out.height=height*scale;ctx.scale(scale,scale);
      const color=(name,fallback)=>css.getPropertyValue(name).trim()||fallback;
      ctx.fillStyle=color('--bg-inset','#15151c');ctx.fillRect(0,0,width,height);ctx.fillStyle=color('--text','#e5e7eb');ctx.font='600 21px '+(css.fontFamily||'sans-serif');ctx.fillText(String(title).slice(0,120),24,35,width-48);
      ctx.fillStyle=color('--text-dim','#a4a9b5');ctx.font='13px '+(css.fontFamily||'sans-serif');
      const line=(text,y)=>ctx.fillText(String(text),24,y,width-48);
      line(subtitle,61);ctx.drawImage(plot,0,80,width,300);
      let x=24,y=411;for(const entry of legend){const label=typeof entry==='string'?entry:entry.label,ink=typeof entry==='string'?color('--focus','#ed7396'):entry.color||color('--focus','#ed7396'),size=ctx.measureText(label).width+38;if(x+size>width-24){x=24;y+=21;}ctx.fillStyle=ink;ctx.fillRect(x,y-9,14,3);ctx.fillStyle=color('--text-dim','#a4a9b5');ctx.fillText(label,x+21,y-4);x+=size;}
      line('Deck · '+(snapshot.options.style||'area')+' · '+snapshot.rows.length+' samples · gaps indicate missing samples',height-12);
      return {dataURL:out.toDataURL('image/png'),width:out.width,height:out.height};
    }finally{plot.remove();}
  }
  root.DeckChartExport={png};
})(window);

;
// === shared/quota-alerts.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckQuotaAlerts=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const finite=v=>typeof v==='number'&&Number.isFinite(v);
  function options(p={}){return {enabled:p.enabled!==false,percent:finite(p.percent)?Math.max(0,Math.min(100,p.percent)):20,balance:finite(p.balance)?Math.max(0,p.balance):1};}
  function signals(result,p={},now=Date.now()){
    const o=options(p);if(!o.enabled||!result?.ok||!finite(result.at)||now-result.at>600000)return [];
    const all=[];
    function add(id,label,value,threshold,unit,reset){
      if(!finite(value)||value>threshold||finite(reset)&&reset<=now)return;
      const level=value<=0?3:value<=threshold/4?2:1;
      all.push({id,label,remaining:value,unit,level,resetsAt:finite(reset)?reset:null});
    }
    for(const w of result.windows||[])add('window:'+w.id,w.label,w.remaining,o.percent,'%',w.resetsAt);
    for(const b of result.balances||[]){if(b.unlimited)continue;const percent=finite(b.limit)&&b.limit>0&&finite(b.remaining)?Math.max(0,b.remaining/b.limit*100):null;if(percent!==null)add('balance:'+b.currency,b.label,percent,o.percent,'%',null);else if(b.currency)add('balance:'+b.currency,b.label,b.remaining,o.balance,b.currency,null);}
    return all;
  }
  function advance(previous,result,p={},now=Date.now()){
    const state=previous&&typeof previous==='object'&&!Array.isArray(previous)?{...previous}:{},events=[];
    if(!result?.ok||!result.accountId||!options(p).enabled||!finite(result.at)||now-result.at>600000)return {state,events};
    const current=signals(result,p,now),active=new Set(current.map(s=>s.id)),prefix=result.accountId+':';
    const reported=new Set([...(result.windows||[]).filter(w=>finite(w.remaining)).map(w=>'window:'+w.id),...(result.balances||[]).filter(b=>finite(b.remaining)||b.unlimited).map(b=>'balance:'+b.currency)]);
    for(const key of Object.keys(state))if(key.startsWith(prefix)&&reported.has(key.slice(prefix.length))&&!active.has(key.slice(prefix.length)))delete state[key];
    for(const signal of current){const key=prefix+signal.id,old=state[key],reset=old?.resetsAt&&old.resetsAt<=now&&signal.resetsAt!==old.resetsAt;
      if(!old||reset||signal.level>old.level){events.push(signal);state[key]={level:signal.level,resetsAt:signal.resetsAt,at:now};}
    }
    const kept=Object.entries(state).filter(([,v])=>v&&finite(v.at)&&now-v.at<400*86400000).sort((a,b)=>b[1].at-a[1].at).slice(0,100);
    return {state:Object.fromEntries(kept),events};
  }
  return {options,signals,advance};
});

;
// === shared/panel-runtime.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckPanelRuntime=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function policy(search=''){
    const q=new URLSearchParams(search),mode=q.get('deckwindow'),panel=mode==='panel'?q.get('panel'):'',secondary=!!mode||q.get('pip')==='1';
    const owns=name=>!secondary||name==='players'&&mode==='wall'||panel==='library'&&['favorites','recent','watchlater','continue','playlists'].includes(name)||panel==='queue'&&name==='queue'||panel==='related'&&name==='upnext';
    return {panel,secondary,owns};
  }
  const current=policy(typeof location==='object'?location.search:''),owns=current.owns;
  // Boot parts install many successive decorators. Paint collections once
  // after installation instead of rebuilding a large Library at each step.
  current.owns=name=>owns(name)&&(!(typeof window==='object'&&window.document)||name==='players'||window.__deckCoreInitialized===true);
  return {...current,policy};
});

;
// === shared/channel-artwork.js ===
(function(root) {
  'use strict';
  function identity(item) {
    const platform=String(item?.platform||'').toLowerCase(),id=String(item?.id||'').trim();
    if(!['youtube','twitch','kick','linkers'].includes(platform)||!(/^[\w-]{1,100}$/).test(id))return null;
    const channel=platform==='youtube'?id:id.toLowerCase();
    const url=platform==='youtube'
      ?'https://www.youtube.com/watch?v='+encodeURIComponent(channel)
      :platform==='linkers'
        ?'https://linkers.ooo/streaming/embed/player/'+encodeURIComponent(channel)+'?autoplay=1'
        :'https://'+(platform==='twitch'?'www.twitch.tv':'kick.com')+'/'+encodeURIComponent(channel);
    return {platform,id:channel,key:platform+':'+channel,url};
  }
  function image(value) {
    const url=String(value||'').trim().replace(/^\/\//,'https://').replace(/%7B/ig,'{').replace(/%7D/ig,'}').replace(/%?\{width\}/g,'320').replace(/%?\{height\}/g,'180');
    return /^(?:https?:\/\/|data:image\/(?:png|jpe?g|webp|gif|avif|svg\+xml);base64,)/i.test(url)?url:'';
  }
  function create(api) {
    const cache=new Map(),pending=new Map();
    const label=(value,id)=>{const text=typeof value==='string'?value.trim():'';return !text||/^https?:\/\/|^UC[\w-]{22}$/i.test(text)||text===id?'':text;};
    function snapshot(item) {
      const id=identity(item);if(!id)return null;
      const info=api.getInfo?.(id.url)||{},preview=api.getPreview?.(id.url)||{},saved=cache.get(id.key)?.value||{};
      const channelName=label(item.channelName||item.name||item.channel,id.platform==='youtube'?id.id:'')||label(info.channel)||label(preview.name)||saved.channelName||(id.platform==='youtube'?'YouTube channel':id.id);
      const mediaType=id.platform==='youtube'
        ?(info.live===true?'LIVE':info.live===false||info.pastLive===1?'VOD':saved.mediaType||'Unknown')
        :id.platform==='linkers'
          ?(item.live===true?'LIVE':item.live===false?'Offline':saved.mediaType||'Unknown')
          :(preview.ok?(preview.live?'LIVE':'Offline'):saved.mediaType||'Unknown');
      return {...id,channelName,mediaType,title:label(item.title)||label(info.title)||label(preview.live?.title)||saved.title||'',
        channelId:info.channelId||saved.channelId||'',
        viewers:mediaType==='LIVE'?[item.viewers,preview.live?.viewers,info.viewers,saved.viewers].find(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)??null:null,
        avatar:image(item.avatar||item.profileImage)||image(api.getAvatar?.(id.url))||image(preview.avatar)||saved.avatar||'',
        thumb:image(item.thumb||item.thumbnail)||image(info.thumb)||image(preview.live?.thumb)||saved.thumb||image(id.platform==='youtube'?api.getVideoThumb?.(id.url):api.getLiveThumb?.(id.url))};
    }
    async function resolve(item,force=false) {
      const id=identity(item);if(!id)return null;
      const old=cache.get(id.key);
      if(!force&&old&&Date.now()-old.at<old.ttl)return snapshot(item);
      if(pending.has(id.key))return pending.get(id.key);
      const request=(async()=>{
        let result=snapshot(item),preview=null;
        if(id.platform==='youtube') {
          if(force||!old||Date.now()-old.at>=old.ttl||!result.channelId||result.channelName==='YouTube channel'||!result.title||!result.thumb||result.mediaType==='Unknown') {
            try{await api.fetchInfo?.(id.url);}catch(_){}
            result=snapshot(item);
          }
        } else if(id.platform==='linkers') {
          result=snapshot(item);
        } else {
          try{preview=await api.fetchPreview?.(id.url,force);}catch(_){}
          if(preview?.ok) {
            result={...result,mediaType:preview.live?'LIVE':'Offline',viewers:preview.live&&typeof preview.live.viewers==='number'?preview.live.viewers:null,channelName:label(preview.name)||result.channelName,title:label(preview.live?.title)||result.title,
              avatar:image(preview.avatar)||result.avatar,thumb:image(preview.live?.thumb)||result.thumb};
          }
        }
        if(!result.avatar&&id.platform!=='linkers') {
          const channelUrl=result.channelId?'https://www.youtube.com/channel/'+encodeURIComponent(result.channelId):id.url;
          try{result.avatar=image(await api.fetchAvatar?.(channelUrl))||'';}catch(_){}
        }
        if(result.avatar) {try{api.saveAvatar?.(id.url,result.avatar);}catch(_){} }
        if(result.title||result.thumb) {try{api.saveInfo?.(id.url,{title:result.title||null,channel:result.channelName,thumb:result.thumb||null});}catch(_){} }
        const complete=!!result.avatar&&!!result.thumb&&(id.platform!=='youtube'||result.channelName!=='YouTube channel');
        cache.set(id.key,{at:Date.now(),ttl:complete?45000:25000,value:result});
        if(cache.size>100)cache.delete(cache.keys().next().value);
        return result;
      })();
      pending.set(id.key,request);
      try{return await request;}finally{pending.delete(id.key);}
    }
    return {snapshot,resolve};
  }
  const api={identity,image,create};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckChannelArtwork=api;
})(typeof window==='object'?window:globalThis);

;
// === shared/discovery-view.js ===
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDiscoveryView=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const sorts=['viewers','viewersUp','az','za','title'];
  const defaults=()=>({sort:'viewers',query:'',min:'',max:'',kind:'all',platform:'all'});
  const count=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
  const text=v=>String(v||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  function prefs(p={}){return {...defaults(),sort:sorts.includes(p.sort)?p.sort:'viewers',query:String(p.query||'').slice(0,200),min:count(p.min)!=null?String(p.min):'',max:count(p.max)!=null?String(p.max):'',kind:['all','categories','channels'].includes(p.kind)?p.kind:'all',platform:['all','youtube','twitch','kick'].includes(p.platform)?p.platform:'all'};}
  function validate(p){if(p.min!==''&&count(p.min)==null||p.max!==''&&count(p.max)==null)return 'Use a positive viewer count or leave the field empty.';if(p.min!==''&&p.max!==''&&Number(p.min)>Number(p.max))return 'Maximum viewers must be at least the minimum.';return '';}
  function platform(row){if(row.platform)return row.platform;try{const host=new URL(row.url).hostname.replace(/^www\./,'');return host.includes('youtube')||host==='youtu.be'?'youtube':host==='twitch.tv'?'twitch':host==='kick.com'?'kick':'';}catch(_){return '';}}
  function view(rows,p,category=false){
    p=prefs(p);const q=text(p.query),min=count(p.min),max=count(p.max),collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'}),name=r=>String(category?r.title||r.name:r.name||r.channel||r.login||r.title||'');
    return (rows||[]).filter(r=>{
      const v=count(r.viewers),kind=r._discoveryKind||'categories';
      if(q&&!text([r.title,r.name,r.channel,r.login,r.game].join(' ')).includes(q))return false;
      if(min!=null&&(v==null||v<min)||max!=null&&(v==null||v>max))return false;
      if(category&&p.kind!=='all'&&kind!==p.kind)return false;
      return category||p.platform==='all'||platform(r)===p.platform;
    }).map((r,i)=>({r,i})).sort((a,b)=>{
      if(p.sort==='az'||p.sort==='za')return (p.sort==='za'?-1:1)*collator.compare(name(a.r),name(b.r))||a.i-b.i;
      if(p.sort==='title')return collator.compare(String(a.r.title||name(a.r)),String(b.r.title||name(b.r)))||a.i-b.i;
      const av=count(a.r.viewers),bv=count(b.r.viewers);if(av==null||bv==null)return av==null&&bv==null?a.i-b.i:av==null?1:-1;
      return (p.sort==='viewersUp'?av-bv:bv-av)||collator.compare(name(a.r),name(b.r))||a.i-b.i;
    }).map(x=>x.r);
  }
  function active(p,category){return Number(!!p.query)+Number(p.min!==''||p.max!=='')+Number(category?p.kind!=='all':p.platform!=='all');}
  return {defaults,prefs,validate,count,view,active};
});

;
// === shared/drag-controls.js ===
(function(root) {
  'use strict';
  const controls='input,select,textarea,button,[contenteditable="true"],[role="slider"],[role="separator"],.pt-panel,.nv-progress,.pl-menu,.slot-popup,.resizer,.v-resizer,.grid-handle,.slot-dock-handle,.lay-grip,.lay-vrz,.xf-resizer,.hs-scroll-rail,.vf-gut,.vb-head';
  function isControl(target) {
    // Favorite chips and queue grips are buttons whose explicit purpose is
    // dragging. Controls nested inside a draggable row remain protected.
    if(!target?.closest||target.closest('button[draggable="true"],[data-allow-drag]'))return false;
    return !!target.closest(controls);
  }
  function install(document) {
    const win=document.defaultView;let held=null;
    const restore=()=>{
      const old=held;held=null;
      for(const [el,value]of old?.elements||[])if(el.getAttribute('draggable')==='false')el.setAttribute('draggable',value);
    };
    const down=e=>{
      if(e.button!==0||e.isPrimary===false||!isControl(e.target))return;
      restore();const elements=[];
      // Chromium otherwise starts dragging the ancestor slot/row after the
      // thumb moves a few pixels and cancels the range's native pointer drag.
      for(let el=e.target;el?.nodeType===1;el=el.parentElement)if(el.getAttribute('draggable')==='true'){
        elements.push([el,el.getAttribute('draggable')]);el.draggable=false;
      }
      if(elements.length)held={id:e.pointerId,elements};
    };
    const up=e=>{if(held&&e.pointerId===held.id)restore();};
    const move=e=>{if(held&&e.pointerId===held.id&&e.pointerType==='mouse'&&!e.buttons)restore();};
    const drag=e=>{if(held||isControl(e.target)){e.preventDefault();e.stopImmediatePropagation();}};
    const hidden=()=>{if(document.hidden)restore();};
    win.addEventListener('pointerdown',down,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',up,true);
    win.addEventListener('pointermove',move,true);win.addEventListener('blur',restore);win.addEventListener('dragstart',drag,true);document.addEventListener('visibilitychange',hidden);
    return {dispose(){restore();win.removeEventListener('pointerdown',down,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',up,true);win.removeEventListener('pointermove',move,true);win.removeEventListener('blur',restore);win.removeEventListener('dragstart',drag,true);document.removeEventListener('visibilitychange',hidden);}};
  }
  const bindings=new WeakMap(),active=new WeakMap();
  function bind(handle, callbacks) {
    if(bindings.has(handle))return bindings.get(handle);
    const document=handle.ownerDocument,win=document.defaultView;let state=null;
    handle.style.touchAction='none';
    const finish=(event,reason='up')=>{
      if(!state||event?.pointerId!=null&&event.pointerId!==state.id)return;
      const old=state;state=null;
      if(active.get(document)===binding)active.delete(document);
      win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',cancel,true);
      win.removeEventListener('blur',blur);win.removeEventListener('keydown',key,true);document.removeEventListener('visibilitychange',hidden);
      handle.removeEventListener('lostpointercapture',lost);old.observer.disconnect();
      try{if(handle.hasPointerCapture(old.id))handle.releasePointerCapture(old.id);}catch(_){}
      document.body.classList.remove('deck-pointer-dragging');
      try{callbacks.end?.(old.context,event||old.start,reason);}
      finally{document.body.style.userSelect=old.select;}
    };
    const move=e=>{
      if(!state||e.pointerId!==state.id)return;
      if(!handle.isConnected){finish(e,'removed');return;}
      if(e.pointerType==='mouse'&&!e.buttons){finish(e,'released');return;}
      callbacks.move?.(state.context,e,e.clientX-state.start.clientX,e.clientY-state.start.clientY);
    };
    const up=e=>finish(e,'up'),cancel=e=>finish(e,'cancel'),lost=e=>finish(e,'capture'),blur=()=>finish(null,'blur');
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish(null,'escape');}};
    const hidden=()=>{if(document.hidden)finish(null,'hidden');};
    const down=e=>{
      if(e.button!==0||e.isPrimary===false||state)return;
      active.get(document)?.cancel();
      const select=document.body.style.userSelect;
      const context=callbacks.start?.(e);if(context===false)return;
      e.preventDefault();e.stopPropagation();
      const observer=new win.MutationObserver(()=>{if(!handle.isConnected)finish(null,'removed');});
      observer.observe(document.body,{childList:true,subtree:true});
      state={id:e.pointerId,start:e,context,observer,select};
      active.set(document,binding);
      document.body.style.userSelect='none';document.body.classList.add('deck-pointer-dragging');
      win.addEventListener('pointermove',move,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',cancel,true);
      win.addEventListener('blur',blur);win.addEventListener('keydown',key,true);document.addEventListener('visibilitychange',hidden);handle.addEventListener('lostpointercapture',lost);
      try{handle.setPointerCapture(e.pointerId);}catch(_){}
    };
    handle.addEventListener('pointerdown',down);
    const binding={cancel:()=>finish(null,'cancel'),dispose:()=>{finish(null,'removed');handle.removeEventListener('pointerdown',down);bindings.delete(handle);}};
    bindings.set(handle,binding);return binding;
  }
  const api={isControl,install,bind};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDragControls=api;
})(typeof window==='object'?window:globalThis);

