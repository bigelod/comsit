'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Rules = require('../shared/immersiveRules');

test('emotes map to keys 1-4 and scared blocks the camera', () => {
  assert.equal(Rules.EMOTES.length, 4);
  assert.equal(Rules.emoteForNumberKey('1').key, 'wave');
  assert.equal(Rules.emoteForNumberKey('2').key, 'clap');
  assert.equal(Rules.emoteForNumberKey('3').key, 'cheer');
  assert.equal(Rules.emoteForNumberKey('4').key, 'scared');
  assert.equal(Rules.emoteForNumberKey('5'), null);
  assert.equal(Rules.emoteByKey('scared').blocksCamera, true);
  assert.equal(Rules.emoteByKey('wave').blocksCamera, false);
  assert.equal(Rules.emoteById(3).name, 'Cheer');
});

test('gamepad d-pad emotes run 1-4 clockwise from left', () => {
  const B = Rules.GAMEPAD_BUTTON;
  assert.equal(Rules.emoteForDpad(B.DPAD_LEFT).key, 'wave');
  assert.equal(Rules.emoteForDpad(B.DPAD_UP).key, 'clap');
  assert.equal(Rules.emoteForDpad(B.DPAD_RIGHT).key, 'cheer');
  assert.equal(Rules.emoteForDpad(B.DPAD_DOWN).key, 'scared');
  assert.equal(Rules.emoteForDpad(0), null);
});

test('seat layout is 2 rows of 5 unique seats facing the screen', () => {
  assert.equal(Rules.SEATS.length, 10);
  assert.equal(Rules.MAX_SEATS, 10);
  assert.equal(Rules.MAX_USERS, 11);
  const rows = new Set();
  const cols = new Set();
  const ids = new Set();
  for (const seat of Rules.SEATS) {
    rows.add(seat.row);
    cols.add(seat.col);
    ids.add(seat.id);
    assert.equal(typeof seat.x, 'number');
    assert.equal(typeof seat.z, 'number');
    assert.ok(seat.z > 0);
    assert.equal(seat.standX, seat.x);
    assert.ok(seat.standZ < seat.z, 'stand position must be in front of the seat toward the screen');
  }
  assert.deepEqual(Array.from(rows).sort(), [0, 1]);
  assert.equal(cols.size, 5);
  assert.equal(ids.size, 10);
  assert.deepEqual(Rules.seatById(1), Rules.SEATS[0]);
  assert.deepEqual(Rules.seatById(10), Rules.SEATS[9]);
  assert.equal(Rules.seatById(11), null);
  assert.equal(Rules.normalizeSeat(3.4), 3);
  assert.equal(Rules.normalizeSeat('bad'), 0);
  assert.equal(Rules.normalizeSeat(99), 0);
  assert.equal(Rules.standingSpot(0).x, 0);
  assert.equal(Rules.standingSpot(10).x, 6);
  assert.ok(Rules.standingSpot(10).z > Rules.standingSpot(1).z);
  assert.equal(Rules.standingSpot(999).slot, 10);
  assert.equal(Rules.FLAT_SPOTS.length, 11);
  const flatXs = new Set();
  for (const spot of Rules.FLAT_SPOTS) {
    assert.ok(spot.z > Rules.WALK_BOUNDS.maxZ, 'flat spot must be behind walkable bounds');
    assert.ok(spot.x > Rules.WALK_BOUNDS.minX && spot.x < Rules.WALK_BOUNDS.maxX);
    flatXs.add(spot.x);
  }
  assert.equal(flatXs.size, 11);
  assert.equal(Rules.flatSpot(999).slot, 10);
});
