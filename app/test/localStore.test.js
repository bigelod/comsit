'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const A = require('../shared/avatar');
const Store = require('../shared/localStore');

function installStorage(overrides) {
  const map = new Map();
  const base = {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map.entries()); }
  };
  const storage = Object.assign(base, overrides || {});
  global.localStorage = storage;
  return storage;
}

test.afterEach(() => {
  delete global.localStorage;
});

test('localStore returns defaults with no saved data', () => {
  installStorage();
  const prefs = Store.load();
  assert.equal(prefs.name, '');
  assert.equal(prefs.remember, true);
  assert.deepEqual(prefs.avatar, A.defaults());
});

test('localStore saves and loads sanitized username and avatar', () => {
  installStorage();
  const avatar = A.sanitize({ head: 'square', hairStyle: 'long', shirt: '#ff6b6b' });
  assert.equal(Store.save({ name: '  Dav42  ', avatar: avatar }), true);

  const prefs = Store.load();
  assert.equal(prefs.name, 'Dav42');
  assert.equal(prefs.avatar.head, 'square');
  assert.equal(prefs.avatar.hairStyle, 'long');

  Store.saveName('NewName1');
  Store.saveAvatar({ hairStyle: 'spiky', skin: 'bad' });
  const updated = Store.load();
  assert.equal(updated.name, 'NewName1');
  assert.equal(updated.avatar.hairStyle, 'spiky');
  assert.equal(updated.avatar.skin, A.defaults().skin);
});

test('unchecking remember clears stored username/avatar and stops saving', () => {
  const storage = installStorage();
  Store.save({ name: 'Daven', avatar: { head: 'oval' } });
  Store.save({ remember: false });
  assert.deepEqual(JSON.parse(storage.getItem(Store.KEY)), { remember: false });

  const prefs = Store.load();
  assert.equal(prefs.remember, false);
  assert.equal(prefs.name, '');
  assert.deepEqual(prefs.avatar, A.defaults());

  assert.equal(Store.saveName('Nope'), false);
  assert.equal(Store.saveAvatar({ head: 'square' }), false);
  assert.deepEqual(JSON.parse(storage.getItem(Store.KEY)), { remember: false });
});

test('re-enabling remember saves new values', () => {
  installStorage();
  Store.save({ remember: false });
  Store.save({ remember: true, name: 'Back1', avatar: { mouth: 'open' } });
  const prefs = Store.load();
  assert.equal(prefs.remember, true);
  assert.equal(prefs.name, 'Back1');
  assert.equal(prefs.avatar.mouth, 'open');
});

test('localStore handles corrupt data, invalid names, and storage failures', () => {
  const storage = installStorage();
  storage.setItem(Store.KEY, '{bad json');
  assert.equal(Store.load().name, '');
  assert.equal(Store.sanitizeName('bad name'), '');
  assert.equal(Store.sanitizeName(' A1b2 '), 'A1b2');
  assert.equal(Store.clear(), true);
  assert.equal(storage.getItem(Store.KEY), null);

  installStorage({
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); }
  });
  assert.equal(Store.load().remember, true);
  assert.equal(Store.save({ name: 'A', avatar: A.defaults() }), false);
  assert.equal(Store.clear(), false);
});
