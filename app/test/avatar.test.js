'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const A = require('../shared/avatar');

test('avatar defaults are complete and valid', () => {
  const defaults = A.defaults();
  assert.equal(defaults.v, 1);
  assert.equal(defaults.head, 'round');
  assert.ok(/^#[0-9a-f]{6}$/i.test(defaults.skin));
  assert.deepEqual(A.sanitize(defaults), defaults);
});

test('sanitize accepts valid part choices and colors', () => {
  const avatar = A.sanitize({
    head: 'oval',
    skin: '#8D5524',
    hairStyle: 'spiky',
    hairColor: '#d8d8d8',
    facialHair: 'beard',
    eyeStyle: 'happy',
    eyeColor: '#3b6ea5',
    browStyle: 'raised',
    nose: 'wide',
    mouth: 'open',
    lipstick: 'red',
    shirt: '#9b51e0'
  });
  assert.equal(avatar.head, 'oval');
  assert.equal(avatar.skin, '#8D5524');
  assert.equal(avatar.hairStyle, 'spiky');
  assert.equal(avatar.facialHair, 'beard');
  assert.equal(avatar.eyeStyle, 'happy');
  assert.equal(avatar.mouth, 'open');
  assert.equal(avatar.lipstick, 'red');
});

test('sanitize rejects unknown enums, bad colors, and missing input', () => {
  const avatar = A.sanitize({
    head: 'triangle',
    skin: 'red',
    hairStyle: 'mohawk',
    hairColor: '#fff',
    facialHair: 'wings',
    eyeStyle: 'wink',
    nose: 'giant',
    mouth: 'frown',
    lipstick: 'glitter',
    shirt: 'javascript:alert(1)'
  });
  assert.deepEqual(avatar, A.defaults());
  assert.deepEqual(A.sanitize(null), A.defaults());
  assert.deepEqual(A.sanitize('nope'), A.defaults());
});

test('randomize returns valid sanitized avatar values', () => {
  const values = [0, 0.25, 0.5, 0.75, 0.99];
  let i = 0;
  const rng = () => values[(i++) % values.length];
  const avatar = A.randomize(rng);
  assert.deepEqual(A.sanitize(avatar), avatar);
  assert.ok(A.OPTIONS.head.includes(avatar.head));
  assert.ok(A.PALETTES.skin.includes(avatar.skin));
  assert.ok(A.OPTIONS.facialHair.includes(avatar.facialHair));
  assert.ok(A.OPTIONS.lipstick.includes(avatar.lipstick));
  assert.ok(/^#[0-9a-f]{6}$/i.test(avatar.shirt));
  assert.deepEqual(A.randomize(() => -1), A.sanitize(A.randomize(() => -1)));
});

test('drawAvatar is a no-op without a canvas and sanitizes input', () => {
  assert.doesNotThrow(() => A.drawAvatar(null, {}));
  let calls = 0;
  const fakeCtx = {
    save() { calls += 1; },
    restore() {},
    clearRect() {},
    translate() {},
    scale() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {}
  };
  const canvas = { width: 36, height: 36, getContext() { return fakeCtx; } };
  A.drawAvatar(canvas, A.defaults());
  assert.ok(calls >= 1);

  calls = 0;
  assert.doesNotThrow(() => A.drawImmersiveAvatar(null, {}));
  A.drawImmersiveAvatar({ width: 96, height: 120, getContext() { return fakeCtx; } }, A.defaults());
  assert.ok(calls >= 1);
});

test('drawImmersiveAvatar can hide static hand ellipses for emotes/VR', () => {
  let ellipses = 0;
  const ctx = {
    save() {},
    restore() {},
    clearRect() {},
    translate() {},
    scale() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    arc() {},
    ellipse() { ellipses += 1; },
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {}
  };
  const canvas = { width: 96, height: 120, getContext() { return ctx; } };
  A.drawImmersiveAvatar(canvas, A.defaults());
  const withHands = ellipses;
  ellipses = 0;
  A.drawImmersiveAvatar(canvas, A.defaults(), { showHands: false });
  const withoutHands = ellipses;
  assert.equal(withHands, withoutHands + 2);
});
