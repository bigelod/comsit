'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Prefs = require('../shared/controlPrefs');

function installStorage(overrides) {
  const map = new Map();
  const base = {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); }
  };
  const storage = Object.assign(base, overrides || {});
  global.localStorage = storage;
  return storage;
}

test.afterEach(() => {
  delete global.localStorage;
});

test('controlPrefs defaults and separate storage key', () => {
  installStorage();
  assert.equal(Prefs.KEY, 'comsit.controls.v1');
  assert.deepEqual(Prefs.load(), { moveDeadzone: 0.2, lookDeadzone: 0.2 });
});

test('controlPrefs saves, loads, clamps, and survives corrupt data', () => {
  const storage = installStorage();
  assert.equal(Prefs.save({ moveDeadzone: 0.35, lookDeadzone: 0.5 }), true);
  assert.deepEqual(JSON.parse(storage.getItem(Prefs.KEY)), { moveDeadzone: 0.35, lookDeadzone: 0.5 });
  assert.deepEqual(Prefs.load(), { moveDeadzone: 0.35, lookDeadzone: 0.5 });

  assert.equal(Prefs.save({ moveDeadzone: -3, lookDeadzone: 4 }), true);
  assert.deepEqual(Prefs.load(), { moveDeadzone: 0, lookDeadzone: 0.9 });

  storage.setItem(Prefs.KEY, '{bad');
  assert.deepEqual(Prefs.load(), Prefs.defaults());

  installStorage({
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  });
  assert.deepEqual(Prefs.load(), Prefs.defaults());
  assert.equal(Prefs.save({ moveDeadzone: 0.1 }), false);
});

test('radial deadzone ignores inside ring and rescales outside ring', () => {
  const zero = Prefs.applyDeadzone(0.1, 0.1, 0.2);
  assert.equal(zero.active, false);
  assert.equal(zero.x, 0);
  assert.equal(zero.y, 0);

  const full = Prefs.applyDeadzone(1, 0, 0.2);
  assert.equal(full.active, true);
  assert.ok(Math.abs(full.x - 1) < 1e-9);
  assert.equal(full.y, 0);

  const half = Prefs.applyDeadzone(0.6, 0, 0.2);
  assert.ok(Math.abs(half.magnitude - 0.5) < 1e-9);
  assert.ok(Math.abs(half.x - 0.5) < 1e-9);

  const diagonal = Prefs.applyDeadzone(0.6, 0.8, 0.0);
  assert.ok(Math.abs(diagonal.x - 0.6) < 1e-9);
  assert.ok(Math.abs(diagonal.y - 0.8) < 1e-9);
});
