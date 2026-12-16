'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { buildIceConfig, DEFAULT_STUN_URLS } = require('../server/ice');
const { loadConfig } = require('../server/config');
const { startServer, stopServer, readyClient, createRoom, joinRoom } = require('../test-support/helpers');

test('ice config defaults to public STUN when no TURN is configured', () => {
  const result = buildIceConfig({});
  assert.equal(result.ttl, 3600);
  assert.deepEqual(result.iceServers, [{ urls: DEFAULT_STUN_URLS.slice() }]);
});

test('ice config includes all TURN transports with short-lived HMAC credentials', () => {
  const nowMs = 1700000000000;
  const turnUrls = [
    'turn:turn.example.com:3478?transport=udp',
    'turn:turn.example.com:3478?transport=tcp',
    'turns:turn.example.com:5349?transport=tcp'
  ];
  const secret = 'super-secret';
  const result = buildIceConfig({
    stunUrls: ['stun:stun.example.com:3478'],
    turnUrls: turnUrls,
    turnSecret: secret,
    turnTtl: 600
  }, nowMs);

  assert.equal(result.ttl, 600);
  assert.equal(result.iceServers.length, 2);
  assert.deepEqual(result.iceServers[0], { urls: ['stun:stun.example.com:3478'] });

  const turn = result.iceServers[1];
  assert.deepEqual(turn.urls, turnUrls);
  const expectedUsername = String(Math.floor(nowMs / 1000) + 600) + ':comsit';
  assert.equal(turn.username, expectedUsername);
  const expectedCredential = crypto.createHmac('sha1', secret).update(expectedUsername).digest('base64');
  assert.equal(turn.credential, expectedCredential);
  assert.equal(JSON.stringify(result).indexOf(secret), -1);
});

test('ice config supports static TURN credentials and clamps TTL', () => {
  const result = buildIceConfig({
    stunUrls: [],
    turnUrls: ['turn:turn.example.com:3478?transport=udp'],
    turnUsername: 'user1',
    turnCredential: 'pass1',
    turnTtl: 999999
  });
  assert.equal(result.iceServers.length, 1);
  assert.deepEqual(result.iceServers[0], {
    urls: ['turn:turn.example.com:3478?transport=udp'],
    username: 'user1',
    credential: 'pass1'
  });
  assert.equal(result.ttl, 86400);
});

test('loadConfig parses comma-separated ICE URL lists and TURN env', () => {
  const config = loadConfig({
    STUN_URLS: ' stun:a.example:3478 , stun:b.example:3478 ',
    TURN_URLS: 'turn:x.example:3478?transport=udp,turn:x.example:3478?transport=tcp',
    TURN_SECRET: 'abc',
    TURN_TTL: '1200'
  });
  assert.deepEqual(config.stunUrls, ['stun:a.example:3478', 'stun:b.example:3478']);
  assert.deepEqual(config.turnUrls, [
    'turn:x.example:3478?transport=udp',
    'turn:x.example:3478?transport=tcp'
  ]);
  assert.equal(config.turnSecret, 'abc');
  assert.equal(config.turnTtl, 1200);

  const defaults = loadConfig({});
  assert.deepEqual(defaults.turnUrls, []);
  assert.deepEqual(defaults.stunUrls, ['stun:stun.l.google.com:19302']);
});

test('TURN ICE servers are issued in WebSocket room replies, not a public endpoint', async (t) => {
  const ctx = await startServer({
    stunUrls: ['stun:stun.example.com:3478'],
    turnUrls: ['turn:turn.example.com:3478?transport=udp', 'turn:turn.example.com:3478?transport=tcp'],
    turnSecret: 'endpoint-secret',
    turnTtl: 900
  });
  t.after(async () => { await stopServer(ctx); });
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  t.after(() => { try { a.close(); } catch (e) {} try { b.close(); } catch (e) {} });

  const created = await createRoom(a);
  assert.equal(created.type, 'created');
  assert.equal(created.data.iceServers.length, 2);
  assert.deepEqual(created.data.iceServers[1].urls, [
    'turn:turn.example.com:3478?transport=udp',
    'turn:turn.example.com:3478?transport=tcp'
  ]);
  assert.match(created.data.iceServers[1].username, /^[0-9]+:comsit$/);
  assert.ok(created.data.iceServers[1].credential.length > 10);
  assert.equal(JSON.stringify(created.data).indexOf('endpoint-secret'), -1);

  const joined = await joinRoom(b, { name: 'Guest' });
  assert.equal(joined.type, 'joined');
  assert.equal(joined.data.iceServers.length, 2);
  assert.match(joined.data.iceServers[1].username, /^[0-9]+:comsit$/);

  const notice = await a.next((m) => m.type === 'guest-joined', 'guest-joined');
  assert.equal(notice.data.iceServers.length, 2);

  const res = await new Promise((resolve, reject) => {
    require('http').get({ host: '127.0.0.1', port: ctx.port, path: '/ice' }, (r) => {
      r.resume();
      r.on('end', () => resolve(r.statusCode));
    }).on('error', reject);
  });
  assert.equal(res, 404);
});
