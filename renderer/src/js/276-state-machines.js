  // State-machine inspector: one place to see live machines, recent
  // transitions and the catalog of implicit machines that still need work.
  // This is an agent-facing surface as much as a support tool.
  const STM = window.DeckStateMachines || null;
  async function stmReport() {
    let main = [];
    try {
      const result = await window.deck?.transcription?.({ action: 'machines' });
      if (result?.ok) main = result.machines || [];
    } catch (_e) { deckDebugCatch('276-state-machines', _e); }
    return {
      at: new Date().toISOString(),
      renderer: STM ? STM.list() : [],
      main,
      events: STM ? STM.log(60) : [],
      inventory: window.DeckStateMachineCatalog?.inventory || []
    };
  }
  function stmFormat(report) {
    const rows = ['STATE MACHINES · ' + report.at, ''];
    const live = [...report.renderer, ...report.main];
    for (const machine of live) {
      rows.push((machine.label || machine.id) + '  [' + machine.id + ']');
      rows.push('  state: ' + machine.state + ' · age ' + Math.round((machine.ageMs || 0) / 1000) + 's · transitions ' + machine.transitions + (machine.final ? ' · final' : ''));
      const context = JSON.stringify(machine.context || {});
      if (context && context !== '{}') rows.push('  context: ' + context);
      rows.push('');
    }
    if (!live.length) rows.push('No live machines yet.');
    rows.push('KNOWN IMPLICIT MACHINES');
    const gaps = report.inventory.filter(row => row.status !== 'explicit');
    for (const row of gaps) rows.push('  [' + row.risk + '] ' + row.label + ' — ' + row.owner);
    rows.push('');
    rows.push('RECENT TRANSITIONS');
    for (const event of report.events.slice(-20)) {
      rows.push('  ' + new Date(event.at).toISOString() + '  ' + event.machine + '  ' + event.type + '  ' + event.event + (event.from ? '  ' + event.from + ' -> ' + (event.to || '') : ''));
    }
    return rows.join('\n');
  }
  function stmOpen() {
    const bd = fxDialog('stateMachines', 'State machines');
    const body = bd.querySelector('.fx-body');
    const summary = document.createElement('p');
    summary.className = 'hint';
    const pre = document.createElement('pre');
    pre.setAttribute('tabindex', '0');
    pre.style.cssText = 'max-height:52vh;overflow:auto;white-space:pre-wrap;font:12px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;';
    body.append(summary, pre);
    const actions = bd.querySelector('.actions');
    let busy = false;
    async function paint() {
      if (busy || !bd.isConnected) return;
      busy = true;
      try {
        const report = await stmReport();
        if (!bd.isConnected) return;
        const explicit = report.renderer.length + report.main.length;
        const gaps = report.inventory.filter(row => row.status !== 'explicit').length;
        summary.textContent = explicit + ' live machine' + (explicit === 1 ? '' : 's') + ' · ' + gaps + ' catalogued gaps';
        pre.textContent = stmFormat(report);
      } finally { busy = false; }
    }
    actions.prepend(
      fxButton('Copy report', async () => {
        try { await navigator.clipboard.writeText(pre.textContent); deckToast('State-machine report copied.'); }
        catch (_) { deckToast('Could not copy the report.', 'warn'); }
      }),
      fxButton('Refresh', paint)
    );
    fxInterval(bd, paint, 1500);
    paint();
    return bd;
  }
  try {
    window.__deck25 = Object.assign(window.__deck25 || {}, {
      stateMachines: () => stmReport(),
      stateMachineInventory: () => (window.DeckStateMachineCatalog?.inventory || []),
      openStateMachines: stmOpen
    });
    deckPaletteExtra.push({ label: 'Diagnostics: state machines…', run: stmOpen, hay: 'state machine transitions playback jobs diagnostics debug explicit implicit' });
  } catch (error) { if (typeof deckWarn === 'function') deckWarn('276-state-machines', error); }
