'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const C = require('../shared/constants');
const P = require('../shared/protocol');

const HOST_ID = 'p_0123456789abcdef';
const GUEST_ID = 'p_fedcba9876543210';

function peer(id, overrides) {
  return Object.assign({
    id: id,
    name: 'Daven',
    displayName: 'Daven',
    mode: '2d',
    seat: 0,
    avatar: null
  }, overrides || {});
}

function serverEncode(type, data, id) {
  return JSON.stringify(P.makeEnvelope(type, data, id));
}

test('client parses welcome (R-22 regression)', () => {
  const parsed = P.parseServer(serverEncode('welcome', { selfId: GUEST_ID, protocol: 1 }, 'h-1'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.unknown, undefined);
  assert.equal(parsed.msg.type, 'welcome');
  assert.equal(parsed.msg.data.selfId, GUEST_ID);
  assert.equal(parsed.msg.data.protocol, 1);
  assert.equal(parsed.msg.id, 'h-1');
});

test('client parses every known server message type', () => {
  const self = peer(GUEST_ID, { seat: 1, displayName: 'Daven (1)' });
  const host = peer(HOST_ID);
  const rosterPayload = { self: self, host: host, peers: [host], seat: 1 };

  const samples = [
    ['welcome', { selfId: GUEST_ID, protocol: 1 }],
    ['no-room', {}],
    ['joined', rosterPayload],
    ['became-guest', rosterPayload],
    ['created', { self: host, room: { key: 'family:x7k2' } }],
    ['guest-joined', { peer: self }],
    ['guest-left', { id: GUEST_ID, reason: 'left' }],
    ['peer-hidden', { id: GUEST_ID, name: 'Daven (1)' }],
    ['hidden', { reason: 'host' }],
    ['room-closed', { reason: 'host-left' }],
    ['signal', { from: HOST_ID, payload: { kind: 'offer', sdp: 'v=0' } }],
    ['signal', { from: HOST_ID, payload: { kind: 'answer', sdp: 'v=0' } }],
    ['signal', { from: HOST_ID, payload: { kind: 'ice', candidate: { candidate: 'candidate:1', sdpMid: '0' } } }],
    ['error', { code: 'ROOM_FULL', message: 'ROOM_FULL' }],
    ['pong', {}]
  ];

  for (const [type, data] of samples) {
    const parsed = P.parseServer(serverEncode(type, data));
    assert.equal(parsed.ok, true, 'expected ' + type + ' to parse');
    assert.equal(parsed.msg.type, type);
  }
});

test('client parses and bounds ICE servers in room replies', () => {
  const self = peer(GUEST_ID, { seat: 1, displayName: 'Daven (1)' });
  const host = peer(HOST_ID);
  const iceServers = [
    { urls: ['stun:stun.example.com:3478'] },
    { urls: ['turn:turn.example.com:3478?transport=udp'], username: 'u', credential: 'c' }
  ];
  const joined = P.parseServer(serverEncode('joined', {
    self: self, host: host, peers: [host], seat: 1, iceServers: iceServers
  }));
  assert.equal(joined.ok, true);
  assert.deepEqual(joined.msg.data.iceServers, iceServers);

  const created = P.parseServer(serverEncode('created', {
    self: host, room: { key: 'family:x7k2' }, iceServers: iceServers
  }));
  assert.equal(created.ok, true);
  assert.equal(created.msg.data.iceServers.length, 2);

  const bad = P.parseServer(serverEncode('joined', {
    self: self, host: host, peers: [], seat: 1,
    iceServers: [{ urls: ['javascript:alert(1)'] }]
  }));
  assert.equal(bad.ok, false);
  assert.equal(bad.code, C.ERROR.BAD_FIELDS);
});

test('client preserves error id for pending request rejection', () => {
  const raw = P.encode(
    C.SERVER_MESSAGE.ERROR,
    { code: C.ERROR.ROOM_FULL, message: C.ERROR.ROOM_FULL },
    'c-9'
  );
  const parsed = P.parseServer(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.msg.type, 'error');
  assert.equal(parsed.msg.id, 'c-9');
  assert.equal(parsed.msg.data.code, C.ERROR.ROOM_FULL);
});

test('client rejects malformed known server messages', () => {
  const bad = [
    ['welcome', { selfId: 'bad-id', protocol: 1 }],
    ['joined', { self: { id: 'bad' }, host: peer(HOST_ID), peers: [], seat: 1 }],
    ['guest-left', { id: 'nope', reason: 'left' }],
    ['signal', { from: HOST_ID, payload: { kind: 'nope' } }],
    ['signal', { from: HOST_ID, payload: { kind: 'offer', sdp: '' } }],
    ['error', { code: '', message: '' }]
  ];
  for (const [type, data] of bad) {
    const parsed = P.parseServer(serverEncode(type, data));
    assert.equal(parsed.ok, false, 'expected ' + type + ' to be rejected');
    assert.equal(parsed.code, C.ERROR.BAD_FIELDS);
  }
});

test('client tolerates unknown server message types for forward compatibility', () => {
  const parsed = P.parseServer(serverEncode('future-thing', { anything: true }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.unknown, true);
  assert.equal(parsed.msg.type, 'future-thing');
});

test('client rejects wrong version, malformed JSON, and oversized payloads', () => {
  assert.equal(P.parseServer(JSON.stringify({ v: 2, type: 'welcome', data: {} })).code, C.ERROR.PROTOCOL_MISMATCH);
  assert.equal(P.parseServer('{nope').code, C.ERROR.BAD_FIELDS);
  assert.equal(P.parseServer(JSON.stringify({ v: 1, type: 'pong', data: {} }), 4).code, C.ERROR.RATE_LIMITED);
});

test('client sanitizes bounded server fields', () => {
  const parsed = P.parseServer(serverEncode('peer-hidden', {
    id: GUEST_ID,
    name: 'x'.repeat(200)
  }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.msg.data.name.length, 64);
});
