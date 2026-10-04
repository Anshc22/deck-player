// Follow / unfollow (Twitch, Kick) and subscribe / unsubscribe (YouTube)
// through the sites themselves. Twitch removed its follow API (2021) and Kick
// has none, so Deck opens the channel page in a hidden window that shares the
// app's session (the same sign-in the chat panes use), reads the button state
// and clicks it. "Sign in" opens the site's login page in a normal window of
// that same session.
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function pageUrl(platform, channel) {
  const c = String(channel || '').trim();
  if (platform === 'twitch') return 'https://www.twitch.tv/' + encodeURIComponent(c.toLowerCase());
  if (platform === 'kick') return 'https://kick.com/' + encodeURIComponent(c.toLowerCase());
  if (platform === 'youtube') {
    if (/^UC[A-Za-z0-9_-]{22}$/.test(c)) return 'https://www.youtube.com/channel/' + c;
    return 'https://www.youtube.com/' + (c.startsWith('@') ? c : '@' + c);
  }
  return null;
}
const LOGIN_URL = {
  twitch: 'https://www.twitch.tv/login',
  kick: 'https://kick.com/?login=1',
  youtube: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F'
};

// In-page probes. Each returns { found, following, loggedIn } or clicks.
const STATE_JS = {
  twitch: `(() => {
    const q = (s) => document.querySelector(s);
    const loggedIn = !!q('[data-a-target="user-menu-toggle"]');
    const loggedOut = !!q('[data-a-target="login-button"]');
    const unf = q('[data-a-target="unfollow-button"]');
    const fol = q('[data-a-target="follow-button"]');
    return { found: !!(unf || fol), following: !!unf, loggedIn: loggedIn && !loggedOut, ready: loggedIn || loggedOut };
  })()`,
  kick: `(() => {
    const btns = [...document.querySelectorAll('button')].filter(b => b.offsetParent);
    const txt = (b) => (b.innerText || b.textContent || '').trim().toLowerCase();
    const fol = btns.find(b => txt(b) === 'follow');
    const unf = btns.find(b => /^(unfollow|following)$/.test(txt(b)));
    const login = btns.some(b => /^(log in|login|sign up)$/.test(txt(b)));
    const user = !!document.querySelector('[data-testid*="user-menu"], [data-testid*="avatar"], img[alt*="avatar" i]');
    return { found: !!(fol || unf), following: !!unf, loggedIn: !login && (user || !!unf || !!fol), ready: !!(fol || unf || login) };
  })()`,
  youtube: `(() => {
    const b = document.querySelector('#subscribe-button button, ytd-subscribe-button-renderer button, yt-subscribe-button-view-model button');
    const signIn = !!document.querySelector('ytd-masthead a[href*="accounts.google.com"], ytd-button-renderer a[href*="ServiceLogin"]');
    const label = b ? ((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')).toLowerCase() : '';
    const following = /unsubscribe|subscribed/.test(label);
    return { found: !!b, following, loggedIn: !signIn, ready: !!b || signIn };
  })()`
};
const CLICK_JS = {
  twitch: (follow) => `(() => {
    const b = document.querySelector('[data-a-target="${follow ? 'follow-button' : 'unfollow-button'}"]');
    if (!b) return false; b.click(); return true;
  })()`,
  twitchConfirm: `(() => { const b = document.querySelector('[data-a-target="modal-unfollow-button"]'); if (b) { b.click(); return true; } return false; })()`,
  kick: (follow) => `(() => {
    const btns = [...document.querySelectorAll('button')].filter(b => b.offsetParent);
    const txt = (b) => (b.innerText || b.textContent || '').trim().toLowerCase();
    const b = follow ? btns.find(x => txt(x) === 'follow') : btns.find(x => /^(unfollow|following)$/.test(txt(x)));
    if (!b) return false; b.click(); return true;
  })()`,
  kickConfirm: `(() => {
    const btns = [...document.querySelectorAll('[role="dialog"] button, dialog button')];
    const b = btns.find(x => /^(unfollow|confirm|yes)$/i.test((x.innerText || '').trim()));
    if (b) { b.click(); return true; } return false;
  })()`,
  youtube: (follow) => `(() => {
    const b = document.querySelector('#subscribe-button button, ytd-subscribe-button-renderer button, yt-subscribe-button-view-model button');
    if (!b) return false; b.click(); return true;
  })()`,
  youtubeConfirm: `(() => {
    const item = [...document.querySelectorAll('tp-yt-paper-item, ytd-menu-service-item-renderer, yt-list-item-view-model')].find(x => /unsubscribe/i.test(x.innerText || ''));
    if (item) { item.click(); return 'menu'; }
    const c = [...document.querySelectorAll('yt-confirm-dialog-renderer button, #confirm-button button, button')].find(x => /^unsubscribe$/i.test((x.innerText || '').trim()));
    if (c) { c.click(); return 'confirm'; }
    return false;
  })()`
};

function makeRunner({ BrowserWindow, session }) {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let busy = Promise.resolve();

  async function withPage(platform, channel, fn) {
    const url = pageUrl(platform, channel);
    if (!url) return { ok: false, error: 'Unsupported platform.' };
    const win = new BrowserWindow({
      show: false, width: 1280, height: 900,
      webPreferences: { session: session.defaultSession, sandbox: true, contextIsolation: true, backgroundThrottling: false }
    });
    try {
      win.webContents.setAudioMuted(true);
      win.webContents.setUserAgent(UA);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await Promise.race([win.loadURL(url).catch(() => {}), sleep(20000)]);
      const ev = (js) => win.webContents.executeJavaScript(js, true).catch(() => null);
      return await fn(ev);
    } finally {
      try { win.destroy(); } catch (_) {}
    }
  }
  async function waitState(ev, platform, ms) {
    const until = Date.now() + ms;
    let st = null;
    while (Date.now() < until) {
      st = await ev(STATE_JS[platform]);
      if (st && st.ready && (st.found || !st.loggedIn)) return st;
      await sleep(500);
    }
    return st || { found: false, following: false, loggedIn: false, ready: false };
  }

  // action: 'status' | 'follow' | 'unfollow' | 'toggle'
  function run({ platform, channel, action } = {}) {
    const job = busy.then(async () => {
      try {
        return await withPage(platform, channel, async (ev) => {
          let st = await waitState(ev, platform, 20000);
          if (!st.ready) return { ok: false, error: 'The ' + platform + ' page did not load (network or bot check).' };
          if (!st.loggedIn) return { ok: false, needLogin: true, following: false, error: 'Sign in to ' + platform + ' in Deck first.' };
          if (!st.found) return { ok: false, error: 'No follow button on that channel page.' };
          if (action === 'status') return { ok: true, following: st.following };
          const want = action === 'toggle' ? !st.following : action === 'follow';
          if (want === st.following) return { ok: true, following: st.following, unchanged: true };
          await ev(CLICK_JS[platform](want));
          if (!want) {
            // Unfollow asks for confirmation on all three sites.
            for (let k = 0; k < 8; k++) {
              await sleep(500);
              const r = await ev(CLICK_JS[platform + 'Confirm']);
              if (r === true || r === 'confirm') break;
              if (r === 'menu') continue;
              const s2 = await ev(STATE_JS[platform]);
              if (s2 && !s2.following) break;
            }
          }
          for (let k = 0; k < 16; k++) {
            await sleep(500);
            st = await ev(STATE_JS[platform]);
            if (st && st.following === want) return { ok: true, following: want };
          }
          return { ok: false, following: st && st.following, error: platform + ' did not confirm the change — try again or use the website.' };
        });
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
      }
    });
    busy = job.catch(() => {});
    return job;
  }

  function login(platform, parent) {
    return new Promise((resolve) => {
      const url = LOGIN_URL[platform];
      if (!url) return resolve({ ok: false, error: 'Unsupported platform.' });
      const win = new BrowserWindow({
        width: 520, height: 760, parent: parent || undefined, title: 'Sign in to ' + platform,
        webPreferences: { session: session.defaultSession, sandbox: true, contextIsolation: true }
      });
      win.setMenuBarVisibility(false);
      // Google blocks disguised browsers at sign-in: keep Electron's own UA there.
      if (platform !== 'youtube') win.webContents.setUserAgent(UA);
      win.loadURL(url).catch(() => {});
      win.on('closed', () => resolve({ ok: true }));
    });
  }
  return { run, login };
}

function register(ipcMain, electron, getMainWindow) {
  const runner = makeRunner(electron);
  ipcMain.handle('web-follow', (_e, opts) => runner.run(opts || {}));
  ipcMain.handle('web-login', (_e, platform) => runner.login(platform, getMainWindow && getMainWindow()));
}

module.exports = { register, pageUrl };
