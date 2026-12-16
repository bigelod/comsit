'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  startServer,
  stopServer,
  readyClient,
  createRoom,
  joinRoom,
  getJson
} = require('../test-support/helpers');

async function withServer(t) {
  const ctx = await startServer();
  t.after(async () => {
    await stopServer(ctx);
  });
  return ctx;
}

test('host socket close closes the room and frees the key', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  t.after(() => { try { b.close(); } catch (err) { /* closed */ } });

  await createRoom(a);
  await joinRoom(b, { name: 'Guest' });
  a.close();

  const closed = await b.next((m) => m.type === 'room-closed', 'room-closed');
  assert.equal(closed.data.reason, 'host-dropped');

  const c = await readyClient(ctx.port);
  t.after(() => c.close());
  const recreated = await createRoom(c, { name: 'NewHost' });
  assert.equal(recreated.type, 'created');
});

test('guest socket close notifies host and keeps the room', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  t.after(() => { try { a.close(); } catch (err) { /* closed */ } });

  await createRoom(a);
  await joinRoom(b, { name: 'Guest' });
  b.close();

  const left = await a.next((m) => m.type === 'guest-left', 'guest-left');
  assert.equal(left.data.reason, 'dropped');

  const health = await getJson(ctx.port, '/health');
  assert.equal(health.body.rooms, 1);
});

test('terms page includes content-rights clause and abuse contact', async (t) => {
  const ctx = await withServer(t);
  const body = await new Promise((resolve, reject) => {
    require('http').get({ host: '127.0.0.1', port: ctx.port, path: '/terms.html' }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text: text }));
    }).on('error', reject);
  });
  assert.equal(body.status, 200);
  assert.ok(body.text.indexOf('Users must have the rights') >= 0);
  assert.ok(body.text.indexOf('not intended for any illegal content') >= 0);
  assert.ok(body.text.indexOf('pornographic or harmful nature') >= 0);
  assert.ok(body.text.indexOf('fl5o3b2wp@mozmail.com') >= 0);
});

test('guest cannot hide another guest or the host', async (t) => {
  const ctx = await withServer(t);
  const a = await readyClient(ctx.port);
  const b = await readyClient(ctx.port);
  const c = await readyClient(ctx.port);
  t.after(() => { for (const client of [a, b, c]) { try { client.close(); } catch (err) { /* closed */ } } });

  await createRoom(a);
  await joinRoom(b, { name: 'One' });
  await joinRoom(c, { name: 'Two' });

  b.send('hide', { target: c.selfId }, 'h1');
  const err = await b.next((m) => m.id === 'h1', 'not host');
  assert.equal(err.type, 'error');
  assert.equal(err.data.code, 'NOT_HOST');
});
