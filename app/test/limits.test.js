'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startServer,
  stopServer,
  connect,
  hello,
  readyClient,
  createRoom
} = require('../test-support/helpers');

test('per-IP connection cap rejects extra connections from same proxy IP', async (t) => {
  const ctx = await startServer({ maxConnectionsPerIp: 1 });
  t.after(async () => { await stopServer(ctx); });
  const headers = { 'x-forwarded-for': '203.0.113.10' };
  const a = await readyClient(ctx.port, { headers: headers });
  t.after(() => { try { a.close(); } catch (e) {} });

  const b = await connect(ctx.port, { headers: headers });
  t.after(() => { try { b.close(); } catch (e) {} });
  const err = await b.next((m) => m.type === 'error', 'rate limited error');
  assert.equal(err.data.code, 'RATE_LIMITED');
  const closed = await b.closed;
  assert.equal(closed.code, 4005);

  const other = await readyClient(ctx.port, { headers: { 'x-forwarded-for': '203.0.113.11' } });
  t.after(() => { try { other.close(); } catch (e) {} });
  assert.ok(other.selfId);
});

test('per-IP ceiling counts only non-loopback clients without proxy header', async (t) => {
  const ctx = await startServer({ maxConnectionsPerIp: 1 });
  t.after(async () => { await stopServer(ctx); });
  // Direct loopback connections have no trustworthy forwarded IP and should share the global limit.
  const a = await connect(ctx.port);
  const b = await connect(ctx.port);
  t.after(() => { try { a.close(); } catch (e) {} try { b.close(); } catch (e) {} });
  const idA = await hello(a);
  const idB = await hello(b);
  assert.ok(idA);
  assert.ok(idB);
});

test('per-IP active room cap blocks new room creation until one closes', async (t) => {
  const ctx = await startServer({ maxRoomsPerIp: 1 });
  t.after(async () => { await stopServer(ctx); });
  const headers = { 'x-forwarded-for': '203.0.113.20' };
  const a = await readyClient(ctx.port, { headers: headers });
  const b = await readyClient(ctx.port, { headers: headers });
  t.after(() => { try { a.close(); } catch (e) {} try { b.close(); } catch (e) {} });

  const first = await createRoom(a, { room: 'One', code: 'A1' });
  assert.equal(first.type, 'created');

  b.send('create', { room: 'Two', code: 'B2', name: 'Daven', mode: '2d' }, 'second');
  const err = await b.next((m) => m.id === 'second', 'room rate limit');
  assert.equal(err.type, 'error');
  assert.equal(err.data.code, 'RATE_LIMITED');

  // Another IP can still create.
  const c = await readyClient(ctx.port, { headers: { 'x-forwarded-for': '203.0.113.21' } });
  t.after(() => { try { c.close(); } catch (e) {} });
  const other = await createRoom(c, { room: 'Three', code: 'C3', name: 'Other' });
  assert.equal(other.type, 'created');

  // Closing the first room frees that IP's room slot.
  a.send('leave', { reason: 'left' }, 'leave1');
  await new Promise((resolve) => setTimeout(resolve, 80));
  const again = await createRoom(b, { room: 'Two', code: 'B2', name: 'Daven' });
  assert.equal(again.type, 'created');
});
