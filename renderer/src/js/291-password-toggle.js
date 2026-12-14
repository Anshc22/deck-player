  // ═══ Universal Password / Secret Field Visibility Toggle ═══
  // Automatically decorates every static, dynamic, and lazy input[type="password"]
  // in Deck with an in-field eye button to show/hide the value, and re-masks any
  // revealed fields inside Settings when the modal closes.
  const DK_EYE_SHOW_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const DK_EYE_HIDE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.94 10.94 0 0 1 12 5c6.5 0 10 7 10 7a21.8 21.8 0 0 1-3.17 4.27"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  function dkSetPwVisibility(input, btn, show) {
    if (!input || !btn) return;
    const prevStart = input.selectionStart;
    const prevEnd = input.selectionEnd;
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    btn.setAttribute('aria-label', show ? 'Hide value' : 'Show value');
    btn.title = show ? 'Hide' : 'Show';
    btn.innerHTML = show ? DK_EYE_HIDE_SVG : DK_EYE_SHOW_SVG;
    if (document.activeElement === btn) {
      try {
        input.focus({ preventScroll: true });
        if (typeof prevStart === 'number' && typeof prevEnd === 'number') {
          input.setSelectionRange(prevStart, prevEnd);
        }
      } catch (_) {}
    }
  }

  function dkWrapPasswordInput(input) {
    if (!input || input.tagName !== 'INPUT' || input.dataset.pwWired === '1') return;
    if (input.type !== 'password') return;
    const parent = input.parentElement;
    if (!parent || parent.classList.contains('dk-pw-wrap')) return;
    input.dataset.pwWired = '1';
    const wrap = document.createElement('span');
    wrap.className = 'dk-pw-wrap';
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dk-pw-toggle';
    btn.setAttribute('data-no-action-icon', '1');
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-label', 'Show value');
    btn.title = 'Show';
    btn.innerHTML = DK_EYE_SHOW_SVG;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dkSetPwVisibility(input, btn, input.type === 'password');
    });
    wrap.appendChild(btn);
  }

  function deckWirePasswordFields(root) {
    const scope = root && root.querySelectorAll ? root : document;
    if (scope.tagName === 'INPUT' && scope.type === 'password') {
      dkWrapPasswordInput(scope);
      return;
    }
    scope.querySelectorAll('input[type="password"]:not([data-pw-wired])').forEach(dkWrapPasswordInput);
  }

  function deckMaskPasswordFields(root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('.dk-pw-wrap').forEach((wrap) => {
      const inp = wrap.querySelector('input[data-pw-wired="1"]');
      const btn = wrap.querySelector('.dk-pw-toggle');
      if (inp && btn && inp.type !== 'password') dkSetPwVisibility(inp, btn, false);
    });
  }

  try {
    deckWirePasswordFields(document);
    if (typeof deckBodyObserve === 'function') {
      deckBodyObserve((records) => {
        for (const r of records) {
          if (r.type !== 'childList' || !r.addedNodes.length) continue;
          for (const n of r.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.tagName === 'INPUT' && n.type === 'password') dkWrapPasswordInput(n);
            else if (n.querySelector && n.querySelector('input[type="password"]:not([data-pw-wired])')) deckWirePasswordFields(n);
          }
        }
      }, { childList: true });
    }
    const settingsModalEl = document.getElementById('settingsModal');
    if (settingsModalEl) {
      new MutationObserver(() => {
        if (!settingsModalEl.classList.contains('open')) deckMaskPasswordFields(settingsModalEl);
      }).observe(settingsModalEl, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('291-password-toggle:boot', e); }
