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
