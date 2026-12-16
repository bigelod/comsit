'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const C = require('../shared/constants');
const P = require('../shared/protocol');

test('envelope round-trips through encode and parse', () => {
  const raw = P.encode('join', { room: 'Family', code: 'X7K2', name: 'Daven', mode: '2d' }, 'abc');
  const parsed = P.parse(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.msg.type, 'join');
  assert.equal(parsed.msg.id, 'abc');
  assert.equal(parsed.msg.data.room, 'Family');
});

test('parse accepts a UTF-8 buffer', () => {
  const raw = P.encode('hello', { clientVersion: 'test', mode: '2d' });
  const parsed = P.parse(Buffer.from(raw, 'utf8'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.msg.type, 'hello');
});

test('wrong protocol version is rejected with PROTOCOL_MISMATCH', () => {
  const parsed = P.parse(JSON.stringify({ v: 2, type: 'join', data: {} }));
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, C.ERROR.PROTOCOL_MISMATCH);
});

test('malformed JSON, unknown types, and missing data are rejected', () => {
  assert.equal(P.parse('{nope').code, C.ERROR.BAD_FIELDS);
  assert.equal(P.parse('null').code, C.ERROR.BAD_FIELDS);
  assert.equal(P.parse('[]').code, C.ERROR.BAD_FIELDS);
  assert.equal(P.parse(JSON.stringify({ v: 1, type: 'nope', data: {} })).code, C.ERROR.BAD_FIELDS);
  assert.equal(P.parse(JSON.stringify({ v: 1, type: 'join' })).code, C.ERROR.BAD_FIELDS);
});

test('oversized payloads are rejected before JSON parsing', () => {
  const huge = JSON.stringify({ v: 1, type: 'hello', data: { pad: 'x'.repeat(C.MAX_PAYLOAD_BYTES) } });
  const parsed = P.parse(huge, C.MAX_PAYLOAD_BYTES);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, C.ERROR.RATE_LIMITED);
});

test('signal parse keeps only normalized fields', () => {
  const parsed = P.parse(JSON.stringify({
    v: 1,
    type: 'signal',
    data: {
      to: 'p_0123456789abcdef',
      payload: { kind: 'answer', sdp: 'v=0', extra: 'dropped' }
    }
  }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.msg.data.payload.extra, undefined);
  assert.equal(parsed.msg.data.payload.sdp, 'v=0');
});
