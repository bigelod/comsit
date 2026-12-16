'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { RoomStore } = require('../server/rooms');

function store(maxGuests) {
  return new RoomStore({ maxRooms: 10, maxGuests: maxGuests || 10 });
}

function hostOptions(overrides) {
  return Object.assign({
    key: 'family:x7k2',
    id: 'p_host0001',
    ws: {},
    name: 'Daven',
    mode: '2d'
  }, overrides || {});
}

function guestOptions(overrides) {
  return Object.assign({
    key: 'family:x7k2',
    id: 'p_guest001',
    ws: {},
    name: 'Guest',
    mode: '2d'
  }, overrides || {});
}

test('join on an absent key creates no state', () => {
  const s = store();
  assert.equal(s.join(guestOptions()).status, 'no-room');
  assert.equal(s.count(), 0);
});

test('create is atomic and the second create becomes a guest', () => {
  const s = store();
  const first = s.create(hostOptions());
  assert.equal(first.status, 'created');
  assert.equal(first.peer.displayName, 'Daven');
  assert.equal(first.peer.seat, 0);

  const second = s.create(hostOptions({ id: 'p_host0002', name: 'Daven' }));
  assert.equal(second.status, 'exists');
  assert.equal(s.count(), 1);
  assert.equal(s.get('family:x7k2').guests.size, 0);
});

test('duplicate names get case-insensitive suffixes', () => {
  const s = store();
  s.create(hostOptions());
  const one = s.join(guestOptions({ name: 'Daven' }));
  const two = s.join(guestOptions({ id: 'p_guest002', name: 'daven' }));
  assert.equal(one.peer.displayName, 'Daven (1)');
  assert.equal(two.peer.displayName, 'daven (2)');
  assert.equal(one.peer.seat, 1);
  assert.equal(two.peer.seat, 2);
});

test('room full rejects the next guest', () => {
  const s = store(1);
  s.create(hostOptions());
  assert.equal(s.join(guestOptions()).status, 'joined');
  assert.equal(s.join(guestOptions({ id: 'p_guest002', name: 'Other' })).status, 'full');
});

test('hide removes the guest and blocks the normalized base name', () => {
  const s = store();
  const created = s.create(hostOptions());
  const joined = s.join(guestOptions({ name: 'Guest' }));
  assert.equal(s.hide(created.peer, joined.peer.id).status, 'hidden');
  assert.equal(s.get('family:x7k2').guests.size, 0);
  assert.equal(s.join(guestOptions({ id: 'p_guest003', name: 'guest' })).status, 'hidden');
  assert.equal(s.join(guestOptions({ id: 'p_guest004', name: 'Different' })).status, 'joined');
});

test('a new room starts with an empty hidden set', () => {
  const s = store();
  const created = s.create(hostOptions());
  const joined = s.join(guestOptions({ name: 'Guest' }));
  s.hide(created.peer, joined.peer.id);
  s.deleteRoom(created.room);
  const recreated = s.create(hostOptions({ id: 'p_host0009' }));
  assert.equal(recreated.status, 'created');
  assert.equal(s.join(guestOptions({ id: 'p_guest009', name: 'Guest' })).status, 'joined');
});

test('hide is host-only and unknown targets are not found', () => {
  const s = store();
  const created = s.create(hostOptions());
  const joined = s.join(guestOptions());
  assert.equal(s.hide(joined.peer, joined.peer.id).status, 'not-host');
  assert.equal(s.hide(created.peer, 'p_missing').status, 'not-found');
});

test('deleting a room frees the key and closes peers', () => {
  const s = store();
  const created = s.create(hostOptions());
  const joined = s.join(guestOptions());
  assert.equal(s.deleteRoom(created.room), true);
  assert.equal(s.count(), 0);
  assert.equal(created.peer.state, 'closed');
  assert.equal(joined.peer.state, 'closed');
  assert.equal(s.create(hostOptions({ id: 'p_host0003' })).status, 'created');
});
