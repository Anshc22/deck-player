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
