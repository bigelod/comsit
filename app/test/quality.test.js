'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Q = require('../shared/quality');

test('senderParams computes downscale factor, bitrate, and framerate', () => {
  const p480 = Q.senderParams(1080, 480, 30);
  assert.equal(p480.scaleResolutionDownBy, 2);
  assert.equal(p480.maxBitrate, 1200000);
  assert.equal(p480.maxFramerate, 30);

  const p240 = Q.senderParams(1080, 240, 30);
  assert.equal(p240.maxBitrate, 300000);
  assert.equal(p240.scaleResolutionDownBy, 5);

  const noSource = Q.senderParams(0, 360, 0);
  assert.equal(noSource.scaleResolutionDownBy, 1);
  assert.equal(noSource.maxBitrate, 600000);
  assert.equal(noSource.maxFramerate, 30);
});

test('senderParams never scales up and normalizes unknown targets', () => {
  assert.equal(Q.senderParams(720, 720, 30).scaleResolutionDownBy, 1);
  assert.equal(Q.senderParams(480, 720, 30).scaleResolutionDownBy, 1);
  const unknown = Q.senderParams(1080, 999, 30);
  assert.equal(unknown.maxBitrate, 1200000);
});

test('ceilingFor resolves fixed and auto ceilings', () => {
  assert.equal(Q.ceilingFor('360', 720), 360);
  assert.equal(Q.ceilingFor('720', 360), 720);
  assert.equal(Q.ceilingFor('auto', 480), 480);
  assert.equal(Q.ceilingFor('auto', 'nope'), 480);
});

test('stepCeiling moves within 360/480/720 and clamps', () => {
  assert.equal(Q.stepCeiling(360, 'down'), 360);
  assert.equal(Q.stepCeiling(360, 'up'), 480);
  assert.equal(Q.stepCeiling(480, 'up'), 720);
  assert.equal(Q.stepCeiling(720, 'up'), 720);
  assert.equal(Q.stepCeiling(720, 'down'), 480);
});

test('bad and good report thresholds match the documented hysteresis inputs', () => {
  assert.equal(Q.isBadReport({ loss: 0.051, rtt: 50 }), true);
  assert.equal(Q.isBadReport({ loss: 0.01, rtt: 401 }), true);
  assert.equal(Q.isBadReport({ loss: 0.01, rtt: 50, frozen: true }), true);
  assert.equal(Q.isBadReport({ loss: 0.01, rtt: 50 }), false);

  assert.equal(Q.isGoodReport({ loss: 0.01, rtt: 100, fps: 30 }), true);
  assert.equal(Q.isGoodReport({ loss: 0.03, rtt: 100, fps: 30 }), false);
  assert.equal(Q.isGoodReport({ loss: 0.01, rtt: 251, fps: 30 }), false);
  assert.equal(Q.isGoodReport({ loss: 0.01, rtt: 100, fps: 5 }), false);
});
