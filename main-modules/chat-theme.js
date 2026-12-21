// Live chat panes (Twitch embed, YouTube live_chat, Kick popout) are
// cross-origin, so the renderer's CSS cannot reach them. The renderer sends
// its current theme colours here; every chat frame gets a <style> built from
// them — on load, and again whenever the theme or accent changes.
'use strict';

const CHAT_URL = /^https:\/\/(www\.twitch\.tv\/embed\/[^/]+\/chat|www\.youtube\.com\/live_chat|kick\.com\/popout\/[^/]+\/chat)/;
const CHAT_SCROLL_URL = /^https:\/\/((?:www\.)?destiny\.gg\/embed\/chat|www\.twitch\.tv\/embed\/[^/]+\/chat|www\.youtube\.com\/live_chat|kick\.com\/popout\/[^/]+\/chat)/;

let colors = null;   // { bg, raised, inset, text, dim, line, accent, onAccent, light }

function platformOf(url) {
  if (/twitch\.tv\/embed/.test(url)) return 'twitch';
  if (/youtube\.com\/live_chat/.test(url)) return 'youtube';
  if (/kick\.com\/popout/.test(url)) return 'kick';
  return null;
}

function cssFor(platform, c) {
  if (!c) return '';
  if (platform === 'twitch') {
    return `
:root, html, body, .tw-root--theme-dark, .tw-root--theme-light {
  --color-background-base: ${c.bg} !important; --color-background-body: ${c.bg} !important;
  --color-background-alt: ${c.raised} !important; --color-background-alt-2: ${c.raised} !important;
  --color-background-float: ${c.raised} !important; --color-background-input: ${c.inset} !important;
  --color-background-input-focus: ${c.inset} !important; --color-background-interactable-hover: ${c.raised} !important;
  --color-text-base: ${c.text} !important; --color-text-alt: ${c.dim} !important; --color-text-alt-2: ${c.dim} !important;
  --color-text-input: ${c.text} !important; --color-text-link: ${c.accent} !important;
  --color-border-base: ${c.line} !important; --color-border-input: ${c.line} !important;
  --color-background-button-primary-default: ${c.accent} !important; --color-background-button-primary-hover: ${c.accent} !important;
  --color-text-button-primary: ${c.onAccent} !important;
}
html, body, .chat-room, .stream-chat, .chat-shell, .chat-list--default, .chat-list--other, .stream-chat-header,
.chat-input, .chat-room__content { background: ${c.bg} !important; color: ${c.text} !important; }
.chat-line__message, .text-fragment { color: ${c.text} !important; }`;
  }
  if (platform === 'youtube') {
    return `
html, yt-live-chat-app, yt-live-chat-renderer {
  --yt-live-chat-background-color: ${c.bg} !important; --yt-live-chat-header-background-color: ${c.raised} !important;
  --yt-live-chat-action-panel-background-color: ${c.raised} !important; --yt-live-chat-primary-text-color: ${c.text} !important;
  --yt-live-chat-secondary-text-color: ${c.dim} !important; --yt-live-chat-tertiary-text-color: ${c.dim} !important;
  --yt-live-chat-banner-background-color: ${c.raised} !important; --yt-live-chat-vem-background-color: ${c.raised} !important;
  --yt-live-chat-dialog-background-color: ${c.raised} !important; --yt-live-chat-poll-primary-text-color: ${c.text} !important;
  --yt-spec-general-background-a: ${c.bg} !important; --yt-spec-general-background-b: ${c.raised} !important;
  --yt-spec-base-background: ${c.bg} !important; --yt-spec-raised-background: ${c.raised} !important;
  --yt-spec-menu-background: ${c.raised} !important; --yt-spec-text-primary: ${c.text} !important;
  --yt-spec-text-secondary: ${c.dim} !important; --yt-spec-10-percent-layer: ${c.line} !important;
  --yt-live-chat-text-input-field-inactive-underline-color: ${c.line} !important;
  --yt-live-chat-text-input-field-active-underline-color: ${c.accent} !important;
}
html, body, yt-live-chat-app, yt-live-chat-renderer, #contents, yt-live-chat-item-list-renderer, #item-scroller,
#item-list, yt-live-chat-message-input-renderer, #panel-pages, yt-live-chat-header-renderer { background: ${c.bg} !important; }
yt-live-chat-header-renderer, #panel-pages { background: ${c.raised} !important; }
#message.yt-live-chat-text-message-renderer { color: ${c.text} !important; }`;
  }
  if (platform === 'kick') {
    // Kick has no theme variables: base colours here; KICK_RECOLOR_JS maps
    // Kick's own dark surfaces and light text onto the theme element by
    // element (banners / pinned messages keep a solid background).
    return `
html, body { background: ${c.bg} !important; color: ${c.text} !important; }
body #chatroom-footer, body [id*="chat-input"], body textarea, body [contenteditable="true"], body input {
  background-color: ${c.inset} !important; color: ${c.text} !important; }
body [role="dialog"], body [role="menu"], body [data-radix-popper-content-wrapper] > div { background-color: ${c.raised} !important; }
body button[class*="bg-green"], body button[class*="bg-primary"] { background-color: ${c.accent} !important; color: ${c.onAccent} !important; }`;
  }
  return '';
}

// Kick: recolour elements whose computed background is Kick-dark (or text is
// Kick-light) to the theme; watches for new chat messages. Usernames and
// badges have their own colours (saturated) and are left alone.
function kickRecolorJs(c) {
  return `(() => {
    try {
      window.__deckKickTheme = ${JSON.stringify(c)};
      const lum = (rgb) => { const m = String(rgb).match(/[\\d.]+/g); if (!m) return null; const [r, g, b, a] = m.map(Number); if (a === 0) return null; return { l: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, sat: Math.max(r, g, b) - Math.min(r, g, b), a: a == null ? 1 : a }; };
      const paint = (el) => {
        const t = window.__deckKickTheme; if (!t || !el || el.nodeType !== 1 || el.id === 'deck-theme') return;
        const cs = getComputedStyle(el);
        const bgRaw = el.dataset.deckBg || cs.backgroundColor;
        const bg = lum(bgRaw);
        if (bg && bg.l < 0.25 && bg.sat < 40) {
          if (!el.dataset.deckBg) el.dataset.deckBg = cs.backgroundColor;
          const floating = /absolute|sticky|fixed/.test(cs.position);
          el.style.setProperty('background-color', floating ? t.raised : (bg.l < 0.08 ? t.bg : t.raised), 'important');
        }
        const fgRaw = el.dataset.deckFg || cs.color;
        const fg = lum(fgRaw);
        if (fg && fg.l > 0.7 && fg.sat < 40) {
          if (!el.dataset.deckFg) el.dataset.deckFg = cs.color;
          el.style.setProperty('color', fg.l > 0.85 ? t.text : t.dim, 'important');
        }
      };
      const all = () => { document.querySelectorAll('body, body *').forEach(paint); };
      all();
      if (!window.__deckKickObs) {
        window.__deckKickObs = new MutationObserver((ms) => { ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) { paint(n); n.querySelectorAll && n.querySelectorAll('*').forEach(paint); } })); });
        window.__deckKickObs.observe(document.body, { childList: true, subtree: true });
      }
      return true;
    } catch (e) { return false; }
  })()`;
}

function injectJs(css) {
  return `(() => {
    try {
      let s = document.getElementById('deck-theme');
      if (!s) { s = document.createElement('style'); s.id = 'deck-theme'; (document.head || document.documentElement).appendChild(s); }
      s.textContent = ${JSON.stringify(css)};
      return true;
    } catch (e) { return false; }
  })()`;
}

function applyToFrame(frame) {
  try {
    if (!frame || !colors) return;
    const url = String(frame.url || '');
    if (!CHAT_URL.test(url)) return;
    const plat = platformOf(url);
    const css = cssFor(plat, colors);
    if (css) frame.executeJavaScript(injectJs(css)).catch(() => {});
    if (plat === 'kick') {
      frame.executeJavaScript(kickRecolorJs(colors)).catch(() => {});
      // Kick renders its chat after load: paint again once it is up.
      setTimeout(() => { try { frame.executeJavaScript(kickRecolorJs(colors)).catch(() => {}); } catch (_) {} }, 2500);
    }
  } catch (_) {}
}
function applyToContents(wc) {
  try {
    if (!wc || wc.isDestroyed()) return;
    const root = wc.mainFrame;
    (root.framesInSubtree || [root]).forEach(applyToFrame);
  } catch (_) {}
}

const SAFE_COLOR = /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\(\s*[\d.%\s,/+-]+\)|transparent|currentColor|inherit|[a-zA-Z]{3,24})$/;
function sanitizeColors(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  for (const k of ['bg', 'raised', 'inset', 'text', 'dim', 'line', 'accent', 'onAccent']) {
    const v = typeof c[k] === 'string' ? c[k].trim() : '';
    if (!v || !SAFE_COLOR.test(v)) return null;
    out[k] = v;
  }
  out.light = !!c.light;
  return out;
}

// Fullscreen enter/exit changes the OS window height, which shrinks embedded
// chat iframes on exit and leaves a scroll gap that trips DGG/Twitch/YouTube/
// Kick's "More messages below" auto-scroll pause. Capture whether each chat
// frame was following on enter, and resume it on exit if it was.
function chatFsScrollJs(phase) {
  return `(() => {
    try {
      const findScroller = () => {
        const direct = document.querySelector('.chat-lines, .chat-scrollable-area__message-container, #item-scroller, #chatroom-messages');
        if (direct && direct.scrollHeight > direct.clientHeight) return direct;
        let best = null, bestH = 0;
        const all = document.querySelectorAll('div, section, main, ul');
        for (let i = 0; i < all.length; i++) {
          const el = all[i];
          if (el.clientHeight > 80 && el.scrollHeight > el.clientHeight + 16) {
            const ov = getComputedStyle(el).overflowY;
            if (ov === 'auto' || ov === 'scroll' || ov === 'overlay') {
              if (el.clientHeight > bestH) { best = el; bestH = el.clientHeight; }
            }
          }
        }
        return best;
      };
      const isPaused = (sc) => {
        const dgg = document.querySelector('.chat-scroll-notify');
        if (dgg && parseFloat(getComputedStyle(dgg).opacity || '0') > 0.05) return true;
        const tw = document.querySelector('[data-a-target="chat-paused-footer"], .chat-paused-footer');
        if (tw && getComputedStyle(tw).display !== 'none' && tw.offsetHeight > 0) return true;
        if (sc) return (sc.scrollHeight - sc.scrollTop - sc.clientHeight) > 36;
        return false;
      };
      const resumeOnce = () => {
        const dgg = document.querySelector('.chat-scroll-notify');
        if (dgg && parseFloat(getComputedStyle(dgg).opacity || '0') > 0.05) {
          try { dgg.click(); } catch (_) {}
        }
        const btn = document.querySelector('[data-a-target="chat-paused-footer"] button, .chat-paused-footer button, yt-live-chat-item-list-renderer #show-more button, yt-live-chat-item-list-renderer #show-more');
        if (btn && getComputedStyle(btn).display !== 'none' && btn.offsetHeight > 0) {
          try { btn.click(); } catch (_) {}
        }
        const sc = findScroller();
        if (sc) {
          sc.scrollTop = sc.scrollHeight;
          try { sc.dispatchEvent(new Event('scroll')); } catch (_) {}
        }
      };
      if (${JSON.stringify(phase)} === 'enter') {
        const sc = findScroller();
        window.__deckFsWasFollowing = !isPaused(sc);
        return { phase: 'enter', following: window.__deckFsWasFollowing };
      }
      if (window.__deckFsWasFollowing === false) return { phase: 'exit', skipped: true };
      resumeOnce();
      setTimeout(resumeOnce, 160);
      setTimeout(resumeOnce, 480);
      return { phase: 'exit', resumed: true };
    } catch (e) { return { error: String(e && e.message || e) }; }
  })()`;
}

function runChatFsScroll(wc, phase) {
  try {
    if (!wc || wc.isDestroyed()) return;
    const root = wc.mainFrame;
    const js = chatFsScrollJs(phase);
    (root.framesInSubtree || [root]).forEach((frame) => {
      try {
        if (frame && CHAT_SCROLL_URL.test(String(frame.url || ''))) {
          frame.executeJavaScript(js).catch(() => {});
        }
      } catch (_) {}
    });
  } catch (_) {}
}

function register(ipcMain, electron) {
  const { app, webContents, webFrameMain } = electron;
  ipcMain.handle('deck-chat-theme', (_e, c) => {
    const clean = sanitizeColors(c);
    if (!clean) return { ok: false, error: 'invalid-colors' };
    colors = clean;
    webContents.getAllWebContents().forEach(applyToContents);
    return { ok: true };
  });
  ipcMain.handle('deck-chat-fs-scroll', (e, phase) => {
    const p = phase === 'enter' ? 'enter' : 'exit';
    if (e && e.sender) runChatFsScroll(e.sender, p);
    else webContents.getAllWebContents().forEach((wc) => runChatFsScroll(wc, p));
    return { ok: true, phase: p };
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.on('did-frame-finish-load', (_ev, isMain, pid, rid) => {
      try { applyToFrame(webFrameMain.fromId(pid, rid)); } catch (_) {}
    });
    // Chat pages are single-page apps: re-assert after in-page navigation too.
    wc.on('did-frame-navigate', (_ev, _url, _code, _text, isMain, pid, rid) => {
      try { setTimeout(() => applyToFrame(webFrameMain.fromId(pid, rid)), 800); } catch (_) {}
    });
  });
}

module.exports = { register, cssFor };
