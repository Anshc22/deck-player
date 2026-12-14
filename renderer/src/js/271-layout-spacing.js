  // Detached panels reserve their toolbar height above the content.
  (() => {
    let frame = 0, bar = null, footerHeight = -1;
    const resize = new ResizeObserver(() => {
      const height = bar?.isConnected ? Math.ceil(bar.getBoundingClientRect().height) : 0;
      if (height !== footerHeight) {
        footerHeight = height;
        document.documentElement.style.setProperty('--deck-panel-footer-height', height + 'px');
      }
    });
    function layout() {
      frame = 0;
      const panelBar = document.getElementById('panelBar');
      if (panelBar !== bar) {
        if (bar) resize.unobserve(bar);
        bar = panelBar;
        if (bar) resize.observe(bar);
      }
      if (bar) for (const button of bar.querySelectorAll(':scope > .pb-btn:not(#pbSlot)')) {
        if (!button.hasAttribute('data-compact-action')) {
          button.dataset.compactAction = '';
          button.dataset.actionIcon = { pbDisplay: 'monitor', pbTop: 'pin', pbClose: 'x' }[button.id] || 'gear';
        }
      }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(layout); }
    const relevant = '#panelBar';
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === 'attributes'
        ? record.target.matches(relevant)
        : [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 && (node.matches(relevant) || node.querySelector(relevant))))) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    layout();
    window.addEventListener('pagehide', () => { observer.disconnect(); resize.disconnect(); cancelAnimationFrame(frame); }, { once: true });
  })();
