'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const C = require('../shared/constants');
const V = require('../shared/validation');

test('validation accepts trimmed ASCII alphanumeric fields', () => {
  assert.equal(V.isValidField('Daven'), true);
  assert.equal(V.isValidField('  Family  '), true);
  assert.equal(V.isValidField('A1'.repeat(12)), true);
  assert.equal(V.isValidField('A1'.repeat(12) + 'B'), false);
  assert.equal(V.isValidField(''), false);
  assert.equal(V.isValidField('   '), false);
  assert.equal(V.isValidField('two words'), false);
  assert.equal(V.isValidField('daven!'), false);
  assert.equal(V.isValidField('Däven'), false);
  assert.equal(V.isValidField('🙂'), false);
  assert.equal(V.isValidField(null), false);
  assert.equal(V.isValidField(42), false);
});

test('room keys are case-insensitive and trimmed', () => {
  assert.equal(V.roomKey(' Family ', ' x7K2 '), 'family:x7k2');
  assert.equal(V.roomKey('FAMILY', 'X7K2'), V.roomKey('family', 'x7k2'));
});

test('display name suffix is case-insensitive and keeps typed casing', () => {
  assert.equal(V.displayNameFor('Daven', []), 'Daven');
  assert.equal(V.displayNameFor('Daven', ['Daven']), 'Daven (1)');
  assert.equal(V.displayNameFor('Daven', ['Daven', 'Daven (1)']), 'Daven (2)');
  assert.equal(V.displayNameFor('daven', ['Daven']), 'daven (1)');
  assert.equal(V.displayNameFor('Daven', ['daven', 'DAVEN (1)']), 'Daven (2)');
  assert.equal(V.displayNameFor('  Daven  ', []), 'Daven');
});

test('nextSeat fills the first free guest seat', () => {
  assert.equal(V.nextSeat([]), C.SEAT.FIRST_GUEST);
  assert.equal(V.nextSeat([1, 2, 3]), 4);
  assert.equal(V.nextSeat([1, 3]), 2);
  const all = [];
  for (let seat = C.SEAT.FIRST_GUEST; seat <= C.SEAT.LAST_GUEST; seat++) all.push(seat);
  assert.equal(V.nextSeat(all), 0);
});

test('join validation trims fields and normalizes modes', () => {
  const result = V.validateJoinLike({ name: '  Dav  ', room: ' Room ', code: ' Code ', mode: 'vr' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { name: 'Dav', room: 'Room', code: 'Code', mode: 'vr' });

  const fallback = V.validateJoinLike({ name: 'Dav', room: 'Room', code: 'Code', mode: 'nope' });
  assert.equal(fallback.value.mode, '2d');

  assert.equal(V.validateJoinLike({ name: 'bad name', room: 'Room', code: 'Code' }).ok, false);
  assert.equal(V.validateJoinLike({ name: 'Dav', room: '', code: 'Code' }).ok, false);
  assert.equal(V.validateJoinLike(null).ok, false);
});

test('hello validation is advisory and bounded', () => {
  const result = V.validateHello({
    clientVersion: '0.1.0',
    mode: 'immersive',
    capabilities: { displayMedia: true, webxr: 1, gamepad: false }
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.mode, 'immersive');
  assert.equal(result.value.capabilities.displayMedia, true);
  assert.equal(result.value.capabilities.webxr, true);

  const empty = V.validateHello(undefined);
  assert.equal(empty.ok, true);
  assert.equal(empty.value.mode, '2d');
});

test('signal validation checks peer ids and payload shape', () => {
  const offer = V.validateSignal({
    to: 'p_0123456789abcdef',
    payload: { kind: 'offer', sdp: 'v=0' }
  });
  assert.equal(offer.ok, true);
  assert.equal(offer.value.payload.kind, 'offer');

  const ice = V.validateSignal({
    to: 'p_0123456789abcdef',
    payload: { kind: 'ice', candidate: { candidate: 'candidate:1', sdpMid: '0' } }
  });
  assert.equal(ice.ok, true);

  assert.equal(V.validateSignal({ to: 'p_short', payload: { kind: 'offer', sdp: 'v=0' } }).ok, false);
  assert.equal(V.validateSignal({ to: 'p_0123456789abcdef', payload: { kind: 'nope' } }).ok, false);
  assert.equal(V.validateSignal({ to: 'p_0123456789abcdef', payload: { kind: 'ice', candidate: null } }).ok, false);
  assert.equal(V.validateSignal({ to: 'p_0123456789abcdef', payload: { kind: 'offer', sdp: '' } }).ok, false);
});

test('leave reason defaults safely', () => {
  assert.equal(V.validateLeave({ reason: 'host-failed' }).value.reason, 'host-failed');
  assert.equal(V.validateLeave({ reason: 'left' }).value.reason, 'left');
  assert.equal(V.validateLeave({ reason: 'other' }).value.reason, 'left');
  assert.equal(V.validateLeave(undefined).value.reason, 'left');
});
