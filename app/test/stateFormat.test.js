'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../shared/stateFormat');

function entry(overrides) {
  return Object.assign({
    slot: 3,
    flags: 5,
    x: 120,
    z: -340,
    yaw: 18000,
    pitch: -450,
    handLx: 10,
    handLy: -20,
    handRx: 30,
    handRy: -40
  }, overrides || {});
}

test('state codec round-trips a snapshot', () => {
  const input = { entries: [entry(), entry({ slot: 10, flags: 7, x: -32768, z: 32767, yaw: 35999 })] };
  const decoded = S.decode(S.encode(input));
  assert.equal(decoded.version, 1);
  assert.equal(decoded.count, 2);
  assert.deepEqual(decoded.entries[0], entry());
  assert.equal(decoded.entries[1].slot, 10);
  assert.equal(decoded.entries[1].x, -32768);
  assert.equal(decoded.entries[1].z, 32767);
  assert.equal(decoded.entries[1].yaw, 35999);
});

test('state codec clamps out-of-range values', () => {
  const decoded = S.decode(S.encode({
    entries: [entry({ slot: 255, flags: 255, x: 99999, z: -99999, yaw: -20, pitch: 99999, handLx: 400 })]
  }));
  assert.equal(decoded.entries[0].slot, 10);
  assert.equal(decoded.entries[0].flags, 63);
  assert.equal(decoded.entries[0].x, 32767);
  assert.equal(decoded.entries[0].z, -32768);
  assert.equal(decoded.entries[0].yaw, 0);
  assert.equal(decoded.entries[0].pitch, 32767);
  assert.equal(decoded.entries[0].handLx, 127);
});

test('an 11-peer snapshot stays small', () => {
  const entries = [];
  for (let i = 0; i < 11; i++) entries.push(entry({ slot: i }));
  const bytes = S.encode({ entries: entries });
  assert.equal(bytes.length, S.byteLengthFor(11));
  assert.ok(bytes.length <= 160);
});

test('truncated packets throw and unknown versions are ignored', () => {
  assert.throws(() => S.decode(new Uint8Array([1])), /Truncated/);
  const encoded = S.encode({ entries: [entry()] });
  assert.throws(() => S.decode(encoded.slice(0, encoded.length - 1)), /Truncated/);
  assert.equal(S.decode(new Uint8Array([9, 0])), null);
});

test('decode accepts ArrayBuffer and byte arrays', () => {
  const encoded = S.encode({ entries: [] });
  assert.equal(S.decode(encoded.buffer).count, 0);
  assert.equal(S.decode(Array.from(encoded)).count, 0);
});
