  // Re-read native displays while the picker is open; use stable IDs so an
  // unplug/replug cannot send the window to a different monitor by accident.
  async function deckDisplayPicker(target) {
    const params = new URLSearchParams(location.search);
    target ||= params.get('deckwindow') === 'panel' ? 'panel:' + params.get('panel') : ['wall','control'].includes(params.get('deckwindow')) ? params.get('deckwindow') : 'main';
    let bd = document.getElementById('displayPicker');
    if (bd) { bd.querySelector('#displayRefresh')?.click(); return bd; }
    bd = msModal('displayPicker', '<h2>Switch display</h2><p class="hint">Move this window to any connected display. Its size and window mode are preserved where the display allows.</p><div id="displayChoices" class="display-choices" aria-label="Connected displays"></div><p id="displayStatus" role="status" aria-live="polite">Checking connected displays…</p><div class="actions"><button type="button" id="displayRefresh">Refresh displays</button><button type="button" id="displayDone">Close</button></div>', 'ms-modal');
    const choices = bd.querySelector('#displayChoices'), status = bd.querySelector('#displayStatus');
    let loading = false, signature = '', moving = false, moveError = '';
    const refresh = async () => {
      if (loading || moving || !bd.isConnected) return;
      loading = true;
      try {
        const info = await window.deck.placesInfo();
        if (!bd.isConnected) return;
        if (!info?.ok) throw Error(info?.error || 'Could not check connected displays. Try Refresh displays.');
        const current = info.windows.find(w => w.key === target)?.display;
        const next = JSON.stringify([info.displays, current]);
        if (next !== signature) {
          signature = next;
          const focused = choices.contains(document.activeElement) ? document.activeElement.dataset.displayId : null;
          choices.replaceChildren();
          for (const d of info.displays) {
            const button = document.createElement('button'); button.type = 'button'; button.dataset.displayId = d.id;
            const here = d.index === current;
            button.innerHTML = deckIcon('monitor');
            const text = document.createElement('span');
            text.textContent = 'Display ' + (d.index + 1) + (d.label ? ' · ' + d.label : '') + ' · ' + d.w + ' × ' + d.h + (d.primary ? ' · Primary' : '') + (here ? ' · Current' : '');
            button.append(text); button.disabled = here; button.classList.toggle('current', here);
            choices.append(button);
          }
          if (focused) (choices.querySelector('[data-display-id="' + CSS.escape(focused) + '"]:not(:disabled)')||choices.querySelector('button:not(:disabled)')||bd.querySelector('#displayDone'))?.focus({preventScroll:true});
        }
        status.textContent = moveError || (info.displays.length < 2 ? 'Only one display is connected. Connect another display to switch.' : info.displays.length + ' connected displays. Choose one to move this window.');
      } catch (e) { status.textContent = e.message || 'Could not check displays. Try Refresh displays.'; }
      finally { loading = false; }
    };
    choices.addEventListener('click', async event => {
      const button = event.target.closest('[data-display-id]'); if (!button || moving) return;
      moving = true; choices.setAttribute('aria-busy','true');
      try {
        const result = await window.deck.windowToDisplay(target, {displayId:button.dataset.displayId});
        if (!result?.ok) throw Error(result?.error || 'Could not move this window. Refresh displays and retry.');
        errorLine.textContent = 'Moved to display ' + (result.display + 1) + '.';
        bd.remove();
      } catch (e) { status.textContent = moveError = e.message; signature = ''; }
      finally { moving = false; choices.removeAttribute('aria-busy'); }
    });
    bd.querySelector('#displayRefresh').onclick = () => { moveError='';refresh(); };
    bd.querySelector('#displayDone').onclick = () => bd.remove();
    const timer = setInterval(() => { if (!bd.isConnected) clearInterval(timer); else refresh(); }, 1500);
    await refresh(); return bd;
  }
  {
    const button = document.createElement('button'); button.type='button'; button.id='switchDisplayBtn'; button.className='has-ic'; button.innerHTML=deckIcon('displaySwap')+'Switch display…';
    button.addEventListener('click',()=>deckDisplayPicker());
    const menu = deckMenuSection('View & slots') || document.getElementById('moreMenu');
    // Control decks and video walls remove the main navigation. The picker
    // API still initializes there, without assuming a menu exists.
    if (menu) menu.append(button);
    DECK_MENU_ICONS.switchDisplayBtn='displaySwap';
    deckPaletteExtra.push({label:'Switch display…',run:()=>deckDisplayPicker(),hay:'move screen monitor connected displays window'});
    Object.assign(window.__deck25,{displayPicker:target=>deckDisplayPicker(target)});
  }
