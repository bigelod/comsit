'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startServer,
  stopServer,
  connect,
  hello,
  readyClient,
  createRoom,
  joinRoom,
  getJson
} = require('../test-support/helpers');

async function withServer(t, overrides) {
  const ctx = await startServer(overrides);
  t.after(async () => {
    await stopServer(ctx);
  });
  return ctx;
}

function closeAll(clients) {
  for (const client of clients) {
    try {
      client.close();
    } catch (err) {
      /* already closed */
    }
  }
}

test('health endpoint reports counts only', async (t) => {
  const ctx = await withServer(t);
  const res = await getJson(ctx.port, '/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.rooms, 0);
  assert.equal(res.body.connections, 0);
  assert.equal(res.body.selfId, undefined);
});

test('hello is required before join', async (t) => {
  const ctx = await withServer(t);
  const c = await connect(ctx.port);
  t.after(() => c.close());
  c.send('join', { room: 'Family', code: 'X7K2', name: 'Daven', mode: '2d' }, 'j1');
  const err = await c.next((m) => m.id === 'j1', 'join error');
  assert.equal(err.type, 'error');
  assert.equal(err.data.code, 'PROTOCOL_MISMATCH');
});

test('a protocol version mismatch errors and closes', async (t) => {
  const ctx = await withServer(t);
  const c = await connect(ctx.port);
  t.after(() => c.close());
  c.sendRaw(JSON.stringify({ v: 2, type: 'join', data: {} }));
  const err = await c.next((m) => m.type === 'error', 'protocol error');
  assert.equal(err.data.code, 'PROTOCOL_MISMATCH');
  const closed = await c.closed;
  assert.equal(closed.code, 1002);
});

test('create then join gives the guest the host and a suffix', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  t.after(() => closeAll([a, b]));

  const created = await createRoom(a, { name: 'Daven' });
  assert.equal(created.type, 'created');
  assert.equal(created.data.self.displayName, 'Daven');
  assert.equal(created.data.self.seat, 0);

  const joined = await joinRoom(b, { name: 'Daven' });
  assert.equal(joined.type, 'joined');
  assert.equal(joined.data.host.id, a.selfId);
  assert.equal(joined.data.self.displayName, 'Daven (1)');
  assert.equal(joined.data.self.seat, 1);
  assert.equal(joined.data.peers.length, 0);

  const notice = await a.next((m) => m.type === 'guest-joined', 'guest-joined');
  assert.equal(notice.data.peer.id, b.selfId);
  assert.equal(notice.data.peer.displayName, 'Daven (1)');
});

test('join on an absent key returns no-room and creates nothing', async (t) => {
  const ctx = await withServer(t);
  const c = await readyClient(ctx.port);
  t.after(() => c.close());

  const reply = await joinRoom(c, { room: 'Nobody', code: 'Here' });
  assert.equal(reply.type, 'no-room');
  const health = await getJson(ctx.port, '/health');
  assert.equal(health.body.rooms, 0);
});

test('simultaneous creates produce exactly one host', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  t.after(() => closeAll([a, b]));

  a.send('create', { room: 'Race', code: 'X1', name: 'Daven', mode: '2d' }, 'ra');
  b.send('create', { room: 'Race', code: 'X1', name: 'Daven', mode: '2d' }, 'rb');

  const results = await Promise.all([
    a.next((m) => m.id === 'ra', 'a create'),
    b.next((m) => m.id === 'rb', 'b create')
  ]);
  const types = results.map((r) => r.type).sort();
  assert.deepEqual(types, ['became-guest', 'created']);

  const loser = results.find((r) => r.type === 'became-guest');
  const winner = results.find((r) => r.type === 'created');
  assert.equal(loser.data.self.displayName, 'Daven (1)');
  assert.equal(loser.data.host.id, winner.data.self.id);

  const winnerClient = winner === results[0] ? a : b;
  const notice = await winnerClient.next((m) => m.type === 'guest-joined', 'guest-joined');
  assert.equal(notice.data.peer.id, loser.data.self.id);
});

test('room full rejects an eleventh guest', async (t) => {
  const ctx = await withServer(t, { maxGuests: 1 });
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  t.after(() => closeAll([a, b, c]));

  await createRoom(a);
  await joinRoom(b, { name: 'One' });

  c.send('join', { room: 'Family', code: 'X7K2', name: 'Two', mode: '2d' }, 'full');
  const err = await c.next((m) => m.id === 'full', 'room full error');
  assert.equal(err.type, 'error');
  assert.equal(err.data.code, 'ROOM_FULL');
});

test('guest leave removes the guest and the room survives', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  t.after(() => closeAll([a, b, c]));

  await createRoom(a);
  await joinRoom(b, { name: 'Guest' });

  b.send('leave', { reason: 'left' }, 'gleft');
  const notice = await a.next((m) => m.type === 'guest-left', 'guest-left');
  assert.equal(notice.data.id, b.selfId);
  assert.equal(notice.data.reason, 'left');

  const joined = await joinRoom(c, { name: 'Next' });
  assert.equal(joined.type, 'joined');
});

test('host-failed deletes the room and frees the key', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  t.after(() => closeAll([a, b, c]));

  await createRoom(a);
  await joinRoom(b, { name: 'Guest' });

  a.send('leave', { reason: 'host-failed' }, 'hf');
  const closed = await b.next((m) => m.type === 'room-closed', 'room-closed');
  assert.equal(closed.data.reason, 'host-failed');

  const recreated = await createRoom(c, { name: 'NewHost' });
  assert.equal(recreated.type, 'created');
});

test('hide kicks and blocks the normalized name', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  const d = await readyClient(ctx.port);
  t.after(() => closeAll([a, b, c, d]));

  await createRoom(a);
  await joinRoom(b, { name: 'Guest' });

  a.send('hide', { target: b.selfId }, 'hide');
  const hidden = await b.next((m) => m.type === 'hidden', 'hidden');
  assert.equal(hidden.data.reason, 'host');
  const closed = await b.closed;
  assert.equal(closed.code, 4001);

  const notice = await a.next((m) => m.type === 'peer-hidden', 'peer-hidden');
  assert.equal(notice.data.id, b.selfId);
  assert.equal(notice.data.name, 'Guest');

  c.send('join', { room: 'Family', code: 'X7K2', name: 'guest', mode: '2d' }, 'blocked');
  const err = await c.next((m) => m.id === 'blocked', 'hidden error');
  assert.equal(err.data.code, 'HIDDEN');

  const joined = await joinRoom(d, { name: 'Other' });
  assert.equal(joined.type, 'joined');
});

test('signals route host to guest and guest to host, but not guest to guest', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  t.after(() => closeAll([a, b, c]));

  await createRoom(a);
  await joinRoom(b, { name: 'One' });
  await joinRoom(c, { name: 'Two' });

  a.send('signal', { to: b.selfId, payload: { kind: 'offer', sdp: 'v=0' } }, 's1');
  const atB = await b.next((m) => m.type === 'signal', 'signal at guest');
  assert.equal(atB.data.from, a.selfId);
  assert.equal(atB.data.payload.kind, 'offer');

  b.send('signal', { to: a.selfId, payload: { kind: 'answer', sdp: 'v=0' } }, 's2');
  const atA = await a.next((m) => m.type === 'signal', 'signal at host');
  assert.equal(atA.data.from, b.selfId);

  b.send('signal', { to: c.selfId, payload: { kind: 'offer', sdp: 'v=0' } }, 's3');
  const err = await b.next((m) => m.id === 's3', 'not authorized');
  assert.equal(err.type, 'error');
  assert.equal(err.data.code, 'NOT_AUTHORIZED');
});

test('unknown message types are rejected without crashing', async (t) => {
  const ctx = await withServer(t);
  const c = await readyClient(ctx.port);
  t.after(() => c.close());

  c.send('nope', {}, 'n1');
  const err = await c.next((m) => m.type === 'error', 'unknown type error');
  assert.equal(err.data.code, 'BAD_FIELDS');

  const health = await getJson(ctx.port, '/health');
  assert.equal(health.status, 200);
});
