'use strict';

// Kick live-chat realtime bootstrap (Centrifugo / Pusher).
// Kick migrated live chat off its legacy static Pusher key to Centrifugo via
// POST https://web.kick.com/api/v1/realtime/channels/<id>/chat/connection
// + POST https://web.kick.com/api/v1/realtime/auth/connection.

const crypto = require('node:crypto');

const REALTIME_BASE = 'https://web.kick.com/api/v1/realtime';
const REQ_HEADERS = Object.freeze({
  'User-Agent': 'DeckPlayer/1.0',
  Accept: 'application/json',
  'Content-Type': 'application/json',
  Referer: 'https://kick.com/',
  Origin: 'https://kick.com',
  'x-app-platform': 'web'
});

async function postJson(url, body, fetchImpl) {
  const fn = fetchImpl || fetch;
  const res = await fn(url, {
    method: 'POST',
    headers: REQ_HEADERS,
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(15000)
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { ok: res.ok, status: res.status, data };
}

function pickConnection(connections) {
  if (!Array.isArray(connections)) return null;
  const valid = connections.filter((c) => c && typeof c === 'object' && c.credentials && typeof c.credentials === 'object');
  const centrifugo = valid.find((c) => c.provider === 'centrifugo' && typeof c.credentials.url === 'string' && /^wss:\/\//i.test(c.credentials.url));
  if (centrifugo) return { provider: 'centrifugo', url: centrifugo.credentials.url };
  const pusher = valid.find((c) => c.provider === 'pusher');
  if (pusher) {
    const cred = pusher.credentials;
    if (typeof cred.url === 'string' && /^wss:\/\//i.test(cred.url)) {
      return { provider: 'pusher', url: cred.url, key: cred.key || '', cluster: cred.cluster || '' };
    }
    if (cred.key && cred.cluster) {
      const url = 'wss://ws-' + encodeURIComponent(String(cred.cluster)) + '.pusher.com/app/' + encodeURIComponent(String(cred.key)) + '?protocol=7&client=js&version=8.4.0-rc2&flash=false';
      return { provider: 'pusher', url, key: String(cred.key), cluster: String(cred.cluster) };
    }
  }
  return null;
}

async function fetchAuthToken(clientId, fetchImpl) {
  const r = await postJson(REALTIME_BASE + '/auth/connection', { client_id: clientId }, fetchImpl);
  const token = r && r.ok && r.data && r.data.data && typeof r.data.data.token === 'string' ? r.data.data.token : '';
  if (!token) return { ok: false, status: r && r.status, error: 'Kick realtime auth failed' };
  return { ok: true, token };
}

async function getKickRealtimeConfig(opts, fetchImpl) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const action = String(o.action || 'connect');

  if (action === 'refresh') {
    const cid = typeof o.clientId === 'string' && /^[a-z0-9-]{8,64}$/i.test(o.clientId) ? o.clientId : '';
    if (!cid) return { ok: false, error: 'invalid clientId' };
    return fetchAuthToken(cid, fetchImpl);
  }

  const clientId = crypto.randomUUID();
  const rawChan = o.channelId != null ? String(o.channelId).trim() : '';
  const channelId = /^\d{1,16}$/.test(rawChan) ? rawChan : '';
  const body = {
    client: { id: clientId, type: 'web' },
    capabilities: {
      accepted_providers: [
        { provider: 'centrifugo' },
        { provider: 'pusher' }
      ]
    }
  };

  let connRes = null;
  if (channelId) {
    connRes = await postJson(REALTIME_BASE + '/channels/' + encodeURIComponent(channelId) + '/chat/connection', body, fetchImpl).catch(() => null);
  }
  let picked = connRes && connRes.ok && connRes.data && connRes.data.data ? pickConnection(connRes.data.data.connections) : null;
  if (!picked) {
    connRes = await postJson(REALTIME_BASE + '/connection', body, fetchImpl).catch(() => null);
    picked = connRes && connRes.ok && connRes.data && connRes.data.data ? pickConnection(connRes.data.data.connections) : null;
  }
  if (!picked) {
    return { ok: false, status: connRes && connRes.status, error: 'Kick realtime connection discovery failed' };
  }

  if (picked.provider === 'centrifugo') {
    const auth = await fetchAuthToken(clientId, fetchImpl);
    if (!auth.ok) return auth;
    return { ok: true, provider: 'centrifugo', url: picked.url, token: auth.token, clientId };
  }

  return { ok: true, provider: 'pusher', url: picked.url, clientId };
}

function register(ipcMain) {
  ipcMain.handle('kick-realtime', async (_evt, opts) => {
    try {
      return await getKickRealtimeConfig(opts);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
}

module.exports = {
  getKickRealtimeConfig,
  pickConnection,
  register
};
