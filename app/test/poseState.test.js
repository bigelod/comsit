'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../shared/stateFormat');
const Pose = require('../shared/poseState');

test('poseState packs flags including emote bits 0-7', () => {
  const flags = Pose.encodeFlags({ speaking: true, hands: true, muted: true, emoteId: 4 });
  assert.equal(flags, 1 | 2 | 4 | (4 << 3));
  assert.deepEqual(Pose.decodeFlags(flags), { speaking: true, hands: true, muted: true, emoteId: 4 });
  assert.equal(Pose.decodeFlags(Pose.encodeFlags({ emoteId: 99 })).emoteId, 7);
  const clamped = Pose.encodeFlags({ emoteId: 2 });
  assert.ok(clamped <= 63);
});

test('poseState converts and round-trips world pose through stateFormat', () => {
  const source = {
    slot: 4,
    x: 4.6,
    z: 7.25,
    yaw: -1.25,
    pitch: 0.4,
    handLx: -0.38,
    handLy: 0.28,
    handRx: 0.38,
    handRy: 0.28,
    speaking: true,
    hands: true,
    muted: false,
    emoteId: 3
  };
  const entry = Pose.toEntry(source);
  assert.equal(entry.slot, 4);
  assert.equal(entry.x, 460);
  assert.equal(entry.z, 725);
  assert.equal(entry.pitch, 400);
  const packet = S.encode({ entries: [entry] });
  const decoded = S.decode(packet);
  const pose = Pose.fromEntry(decoded.entries[0]);
  assert.equal(pose.slot, 4);
  assert.ok(Math.abs(pose.x - 4.6) < 1e-9);
  assert.ok(Math.abs(pose.z - 7.25) < 1e-9);
  assert.ok(Math.abs(pose.pitch - 0.4) < 1e-9);
  assert.ok(Math.abs(pose.handLx - -0.38) < 1e-9);
  assert.ok(Math.abs(pose.handLy - 0.28) < 1e-9);
  assert.ok(Math.abs(pose.handRx - 0.38) < 1e-9);
  assert.ok(Math.abs(pose.handRy - 0.28) < 1e-9);
  assert.equal(pose.speaking, true);
  assert.equal(pose.hands, true);
  assert.equal(pose.emoteId, 3);
  // Yaw wraps into [0, 2*pi).
  assert.ok(pose.yaw >= 0 && pose.yaw < Math.PI * 2);
  assert.ok(Math.abs(Math.sin(pose.yaw) - Math.sin(-1.25)) < 0.01);
  assert.ok(Math.abs(Math.cos(pose.yaw) - Math.cos(-1.25)) < 0.01);
});

test('poseState clamps and defaults bad values', () => {
  const entry = Pose.toEntry({ slot: 99, x: 9999, z: -9999, yaw: 0, pitch: 9999, emoteId: -2 });
  assert.equal(entry.slot, 10);
  assert.equal(entry.x, 32767);
  assert.equal(entry.z, -32768);
  assert.equal(entry.pitch, 32767);
  const pose = Pose.fromEntry(entry);
  assert.equal(pose.slot, 10);
  assert.equal(pose.emoteId, 0);
  assert.equal(pose.speaking, false);
  assert.ok(pose.yaw >= 0 && pose.yaw < Math.PI * 2);
});
