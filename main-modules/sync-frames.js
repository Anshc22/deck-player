// Ad-tech user-sync frames. The Twitch embed's display-ad code (Amazon
// header bidding) opens a chain of invisible cookie-sync iframes — gumgum,
// pubmatic, openx, doubleclick… — and keeps adding more while a stream plays.
// With site isolation these cross-site frames can add renderer processes
// (~125 MB each in the probe): two slots grew 25+ within a minute, adding
// several GB of memory pressure. Only sub-frame navigations to the listed
// tracking hosts are cancelled. Scripts, video, and the player's own ads
// (stitched into the stream; see player-ads) are untouched.
const SYNC_HOSTS = [
  'amazon-adsystem.com', 'gumgum.com', 'casalemedia.com', 'presage.io', 'openx.net',
  'smaato.net', 'sharethrough.com', 'pubmatic.com', 'seedtag.com', 'kargo.com',
  'lijit.com', 'inmobi.com', 'onetag-sys.com', 'loopme.me', 'everesttech.net',
  'doubleclick.net', 'adnxs.com', 'rubiconproject.com', 'criteo.com', 'criteo.net',
  '3lift.com', 'triplelift.com', 'bidswitch.net', 'adsrvr.org', 'demdex.net',
  'rlcdn.com', 'agkn.com', 'mathtag.com', 'contextweb.com', 'sonobi.com',
  'yieldmo.com', '33across.com', 'smartadserver.com', 'teads.tv', 'liadm.com',
  'id5-sync.com', 'crwdcntrl.net', 'tapad.com', 'media.net', 'adform.net',
  'yahoo.com/sync', 'unrulymedia.com', 'sovrn.com', 'districtm.io', 'emxdgt.com',
  'indexww.com', 'quantserve.com', 'scorecardresearch.com', 'bluekai.com', 'turn.com'
];
function hostBlocked(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    return SYNC_HOSTS.some(d => {
      const slash = d.indexOf('/');
      if (slash > 0) { const dh = d.slice(0, slash); return (h === dh || h.endsWith('.' + dh)) && u.pathname.startsWith(d.slice(slash)); }
      return h === d || h.endsWith('.' + d);
    });
  } catch (_) { return false; }
}
const cdnBreaker = require('./cdn-breaker');
const stats = { blocked: 0, hosts: {} };
const installed = new WeakSet();
const installedAllTypes = new WeakSet();
const extraHooks = new WeakMap(); // ses -> Array<(details) => { cancel?: boolean } | null>
// Electron keeps one onBeforeRequest listener per session; compose sync-frame
// blocking, the dead-CDN fast-fail breaker, and any session-specific hooks
// (e.g. persist:web ad/tracker shield) inside a single listener.
function install(ses, forceAllTypes = false) {
  try {
    if (!ses || !ses.webRequest) return;
    const hooks = extraHooks.get(ses);
    const needAll = !!(forceAllTypes || (hooks && hooks.length));
    if (installed.has(ses) && (!needAll || installedAllTypes.has(ses))) return;
    cdnBreaker.installResponseHooks(ses);
    const resolveProxy = typeof ses.resolveProxy === 'function' ? (u) => ses.resolveProxy(u) : null;
    const filter = needAll ? { urls: ['*://*/*'] } : { urls: ['*://*/*'], types: ['subFrame', 'xhr', 'media'] };
    ses.webRequest.onBeforeRequest(filter, (details, callback) => {
      try {
        const list = extraHooks.get(ses);
        if (list && list.length) {
          for (let i = 0; i < list.length; i++) {
            const res = list[i](details);
            if (res && res.cancel) { callback({ cancel: true }); return; }
          }
        }
        if (details.resourceType === 'subFrame' && hostBlocked(details.url)) {
          stats.blocked++;
          try { const h = new URL(details.url).hostname; stats.hosts[h] = (stats.hosts[h] || 0) + 1; } catch (_) {}
          callback({ cancel: true });
          return;
        }
        if (details.resourceType === 'xhr' || details.resourceType === 'media') {
          const decision = cdnBreaker.shared.checkRequest(details, resolveProxy);
          if (decision === true) { callback({ cancel: true }); return; }
          if (decision && typeof decision.then === 'function') {
            decision.then((cancel) => callback(cancel ? { cancel: true } : {}), () => callback({}));
            return;
          }
        }
      } catch (_) {}
      callback({});
    });
    installed.add(ses);
    if (needAll) installedAllTypes.add(ses);
  } catch (e) { console.warn('sync-frames install:', e && e.message); }
}
function addBeforeRequestHook(ses, hookFn) {
  if (!ses || typeof hookFn !== 'function') return;
  let list = extraHooks.get(ses);
  if (!list) { list = []; extraHooks.set(ses, list); }
  if (!list.includes(hookFn)) list.push(hookFn);
  install(ses, true);
}
const SKIP_SESSIONS = new WeakSet();
function skipSession(ses) { if (ses) SKIP_SESSIONS.add(ses); }
function isSkippedSession(ses) {
  if (!ses) return true;
  if (SKIP_SESSIONS.has(ses)) return true;
  try {
    const p = typeof ses.getStoragePath === 'function' ? String(ses.getStoragePath() || '') : '';
    if (/[\\/](?:kick-resolve|web-sniff)(?:[\\/]|$)/i.test(p)) return true;
  } catch (_) {}
  return false;
}
function register(electron) {
  const { app, session, ipcMain } = electron;
  try { install(session.defaultSession); } catch (_) {}
  try { install(session.fromPartition('persist:spotify')); } catch (_) {}
  // Webview partitions (YouTube watch pages, popouts) are created later.
  try { app.on('session-created', (ses) => { if (!isSkippedSession(ses)) install(ses); }); } catch (_) {}
  try { ipcMain.handle('sync-frames-stats', () => ({ blocked: stats.blocked, hosts: Object.assign({}, stats.hosts) })); } catch (_) {}
  try { cdnBreaker.registerIpc(ipcMain); } catch (_) {}
}
module.exports = { register, install, addBeforeRequestHook, skipSession, hostBlocked, SYNC_HOSTS };
