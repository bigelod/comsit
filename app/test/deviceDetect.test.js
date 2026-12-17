'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const D = require('../shared/deviceDetect');

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map.entries()); }
  };
}

function xr(canVR, canAR) {
  return {
    isSessionSupported(mode) {
      if (mode === 'immersive-vr') return Promise.resolve(!!canVR);
      if (mode === 'immersive-ar') return Promise.resolve(!!canAR);
      return Promise.resolve(false);
    }
  };
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const PICO_UA = 'Mozilla/5.0 (X11; Linux x86_64; PICO 4 Ultra OS5.20.0 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/5.0.0 Chrome/125.0.6422.53 VR Safari/537.36 OculusBrowser/7.0';
const QUEST_UA = 'Mozilla/5.0 (X11; Linux x86_64; Quest 2) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/18.1.0.2.46.337441587 SamsungBrowser/4.0 Chrome/95.0.4638.74 VR Safari/537.36';

function env(overrides) {
  return Object.assign({
    userAgent: DESKTOP_UA,
    xr: xr(false, false),
    search: '',
    sessionStorage: memoryStorage(),
    maxTouchPoints: 0
  }, overrides || {});
}

test('Pico is detected before Quest despite OculusBrowser + like Quest tokens', async () => {
  const info = await D.detectDevice(env({ userAgent: PICO_UA, xr: xr(true, true) }));
  assert.equal(info.brand, 'pico');
  assert.equal(info.form, 'standalone-vr');
  assert.ok(/PICO 4 Ultra/i.test(info.model));
  assert.equal(info.canVR, true);
  assert.equal(info.canAR, true);
  assert.equal(D.isImmersiveOnly(info), true);
});

test('Quest UA maps to standalone-vr/quest with model extraction', async () => {
  const info = await D.detectDevice(env({ userAgent: QUEST_UA, xr: xr(true, true) }));
  assert.equal(info.brand, 'quest');
  assert.equal(info.form, 'standalone-vr');
  assert.equal(info.model, 'Quest 2');
  assert.equal(info.hasVRToken, true);
});

test('Android phone stays phone with optional immersive even when WebXR immersive-vr is true', async () => {
  const info = await D.detectDevice(env({ userAgent: PHONE_UA, xr: xr(true, false) }));
  assert.equal(info.form, 'phone');
  assert.equal(info.brand, null);
  assert.equal(info.canVR, true);
  assert.equal(D.isImmersiveOnly(info), false);
  assert.equal(D.isMobileLike(env({ userAgent: PHONE_UA })), true);
  assert.equal(D.isMobileLike(env({ userAgent: DESKTOP_UA })), false);
});

test('unknown WebXR-capable desktop maps to generic headset; non-XR desktop maps to desktop', async () => {
  const headset = await D.detectDevice(env({ xr: xr(true, false) }));
  assert.equal(headset.form, 'headset');
  assert.equal(headset.brand, null);
  assert.equal(headset.canVR, true);
  assert.equal(D.isImmersiveOnly(headset), true);

  const desktop = await D.detectDevice(env({ xr: xr(false, false) }));
  assert.equal(desktop.form, 'desktop');
  assert.equal(desktop.canVR, false);
  assert.equal(D.isImmersiveOnly(desktop), false);
});

test('missing, throwing, or rejecting XR never throws detection', async () => {
  const missing = await D.detectDevice(env({ xr: null }));
  assert.equal(missing.form, 'desktop');
  assert.equal(missing.canVR, false);
  assert.equal(missing.canAR, false);

  const throwing = await D.detectDevice(env({
    xr: { isSessionSupported() { throw new Error('blocked'); } }
  }));
  assert.equal(throwing.canVR, false);
  assert.equal(throwing.canAR, false);

  const rejecting = await D.detectDevice(env({
    xr: { isSessionSupported() { return Promise.reject(new Error('nope')); } }
  }));
  assert.equal(rejecting.canVR, false);
  assert.equal(rejecting.canAR, false);
});

test('Client Hints model is used and failing Client Hints still complete', async () => {
  const hinted = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    xr: xr(true, false),
    userAgentData: {
      async getHighEntropyValues() {
        return { model: 'Quest 3', platform: 'Android' };
      }
    }
  }));
  assert.equal(hinted.brand, 'quest');
  assert.equal(hinted.model, 'Quest 3');
  assert.equal(hinted.form, 'standalone-vr');

  const rejected = await D.detectDevice(env({
    userAgent: PHONE_UA,
    userAgentData: {
      getHighEntropyValues() { return Promise.reject(new Error('blocked')); }
    }
  }));
  assert.equal(rejected.form, 'phone');

  const syncThrow = await D.detectDevice(env({
    userAgent: PHONE_UA,
    userAgentData: {
      getHighEntropyValues() { throw new Error('sync throw'); }
    }
  }));
  assert.equal(syncThrow.form, 'phone');
});

test('Android XR headset exception prefers headset over phone when VR/XR hint exists', async () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14; Galaxy XR) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile VR Safari/537.36';
  const info = await D.detectDevice(env({ userAgent: ua, xr: xr(true, true) }));
  assert.equal(info.form, 'headset');
  assert.equal(info.canVR, true);
  assert.equal(D.isImmersiveOnly(info), true);
});

test('Vision Pro and Steam Frame classification uses capability + brand fallbacks', async () => {
  const vision = await D.detectDevice(env({
    userAgent: 'Mozilla/5.0 (Macintosh; Apple Vision Pro) AppleWebKit/605.1.15 VisionOS/2.0 Safari/605.1.15',
    xr: xr(true, false)
  }));
  assert.equal(vision.brand, 'vision-pro');
  assert.equal(vision.form, 'headset');
  assert.equal(vision.model, 'Apple Vision Pro');

  const frame = await D.detectDevice(env({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    xr: xr(true, false)
  }));
  assert.equal(frame.form, 'headset');

  const frameOld = await D.detectDevice(env({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    xr: xr(false, false)
  }));
  assert.equal(frameOld.form, 'desktop');
});

test('URL device/xr overrides persist in session storage and clear with auto/on', async () => {
  const storage = memoryStorage();
  const picoOverride = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    search: '?device=pico',
    sessionStorage: storage
  }));
  assert.equal(picoOverride.form, 'standalone-vr');
  assert.equal(picoOverride.brand, 'pico');
  assert.equal(picoOverride.overridden, true);
  assert.equal(storage.getItem(D.STORE_DEVICE_KEY), 'pico');

  const persisted = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    search: '',
    sessionStorage: storage
  }));
  assert.equal(persisted.form, 'standalone-vr');
  assert.equal(persisted.brand, 'pico');

  const cleared = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    search: '?device=auto',
    sessionStorage: storage
  }));
  assert.equal(cleared.form, 'desktop');
  assert.equal(storage.getItem(D.STORE_DEVICE_KEY), null);

  const flat = await D.detectDevice(env({
    userAgent: QUEST_UA,
    xr: xr(true, true),
    search: '?device=flat',
    sessionStorage: memoryStorage()
  }));
  assert.equal(flat.forcedFlat, true);
  assert.equal(D.isImmersiveOnly(flat), false);

  const xrOffStorage = memoryStorage();
  const xrOff = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    xr: xr(true, true),
    search: '?xr=off',
    sessionStorage: xrOffStorage
  }));
  assert.equal(xrOff.canVR, false);
  assert.equal(xrOff.canAR, false);
  assert.equal(xrOff.xrOff, true);
  assert.equal(xrOffStorage.getItem(D.STORE_XR_KEY), '1');
  const xrOffPersist = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    xr: xr(true, true),
    search: '',
    sessionStorage: xrOffStorage
  }));
  assert.equal(xrOffPersist.canVR, false);

  const xrBackOn = await D.detectDevice(env({
    userAgent: DESKTOP_UA,
    xr: xr(true, true),
    search: '?xr=on',
    sessionStorage: xrOffStorage
  }));
  assert.equal(xrBackOn.canVR, true);
  assert.equal(xrOffStorage.getItem(D.STORE_XR_KEY), null);
});

test('debug= device flag is detected from search string', () => {
  assert.equal(D.isDebugRequested({ search: '?debug=device' }), true);
  assert.equal(D.isDebugRequested({ search: '?debug=other' }), false);
  assert.equal(D.isDebugRequested({ search: '' }), false);
});
