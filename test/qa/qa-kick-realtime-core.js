'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getKickRealtimeConfig, pickConnection } = require('../../main-modules/kick-realtime');
const { parseActions, parseDeletions } = require('../../main-modules/live-chat');

function mockRes(ok, status, data) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data)
  });
}

test('getKickRealtimeConfig resolves Centrifugo connection and guest JWT token', async () => {
  const calls = [];
  const fakeFetch = (url, init) => {
    calls.push({ url, method: init.method, body: JSON.parse(init.body) });
    if (url.endsWith('/channels/52384/chat/connection')) {
      return mockRes(true, 200, {
        data: {
          connections: [{ provider: 'centrifugo', credentials: { url: 'wss://realtime.us-east-1.platform.kick.com/connection/websocket' } }]
        }
      });
    }
    if (url.endsWith('/auth/connection')) {
      return mockRes(true, 200, { data: { token: 'jwt.test.token' } });
    }
    return mockRes(false, 404, {});
  };

  const res = await getKickRealtimeConfig({ channelId: 52384 }, fakeFetch);
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'centrifugo');
  assert.equal(res.url, 'wss://realtime.us-east-1.platform.kick.com/connection/websocket');
  assert.equal(res.token, 'jwt.test.token');
  assert.ok(res.clientId);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].body.client_id, res.clientId);
});

test('getKickRealtimeConfig falls back to global /connection when channel endpoint fails', async () => {
  const calls = [];
  const fakeFetch = (url) => {
    calls.push(url);
    if (url.includes('/channels/')) return mockRes(false, 500, {});
    if (url.endsWith('/realtime/connection')) {
      return mockRes(true, 200, {
        data: {
          connections: [{ provider: 'centrifugo', credentials: { url: 'wss://realtime.us-west-2.platform.kick.com/connection/websocket' } }]
        }
      });
    }
    if (url.endsWith('/auth/connection')) {
      return mockRes(true, 200, { data: { token: 'jwt.fallback' } });
    }
    return mockRes(false, 404, {});
  };

  const res = await getKickRealtimeConfig({ channelId: '52384' }, fakeFetch);
  assert.equal(res.ok, true);
  assert.equal(res.url, 'wss://realtime.us-west-2.platform.kick.com/connection/websocket');
  assert.equal(res.token, 'jwt.fallback');
  assert.equal(calls.length, 3);
});

test('getKickRealtimeConfig refreshes JWT token with clientId and rejects invalid clientId', async () => {
  const bad = await getKickRealtimeConfig({ action: 'refresh', clientId: 'bad!' }, () => { throw new Error('should not fetch'); });
  assert.equal(bad.ok, false);

  const good = await getKickRealtimeConfig(
    { action: 'refresh', clientId: '12345678-1234-1234-1234-1234567890ab' },
    (url, init) => {
      assert.ok(url.endsWith('/auth/connection'));
      assert.equal(JSON.parse(init.body).client_id, '12345678-1234-1234-1234-1234567890ab');
      return mockRes(true, 200, { data: { token: 'jwt.refreshed' } });
    }
  );
  assert.equal(good.ok, true);
  assert.equal(good.token, 'jwt.refreshed');
});

test('pickConnection supports Pusher fallback credentials when Centrifugo is absent', () => {
  const p = pickConnection([{ provider: 'pusher', credentials: { key: 'abc123', cluster: 'us2' } }]);
  assert.equal(p.provider, 'pusher');
  assert.match(p.url, /^wss:\/\/ws-us2\.pusher\.com\/app\/abc123\?/);
});

test('YouTube live-chat parseActions captures authorId and parseDeletions captures deleted items and authors', () => {
  const actions = [
    {
      addChatItemAction: {
        item: {
          liveChatTextMessageRenderer: {
            id: 'msg-1',
            timestampUsec: '1700000000000000',
            authorName: { simpleText: 'Alice' },
            authorExternalChannelId: 'UC_ALICE',
            message: { runs: [{ text: 'hello' }] }
          }
        }
      }
    },
    { markChatItemAsDeletedAction: { targetItemId: 'msg-1' } },
    { removeChatItemAction: { targetItemId: 'msg-2' } },
    { removeChatItemByAuthorAction: { externalChannelId: 'UC_SPAM' } }
  ];
  const msgs = parseActions(actions);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].id, 'msg-1');
  assert.equal(msgs[0].authorId, 'UC_ALICE');
  const dels = parseDeletions(actions);
  assert.deepEqual(dels.deletedIds, ['msg-1', 'msg-2']);
  assert.deepEqual(dels.deletedAuthors, ['UC_SPAM']);
});
