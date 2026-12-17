(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.deviceDetect = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORE_DEVICE_KEY = 'comsit.device.override.v1';
  var STORE_XR_KEY = 'comsit.device.xroff.v1';
  var DEVICE_VALUES = {
    auto: true,
    flat: true,
    quest: true,
    pico: true,
    headset: true,
    'standalone-vr': true,
    phone: true,
    desktop: true
  };

  function safeStorage(explicit) {
    if (explicit !== undefined) return explicit;
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) return sessionStorage;
    } catch (err) {
      /* storage blocked */
    }
    return null;
  }

  function storageGet(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    try {
      return storage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(storage, key, value) {
    if (!storage || typeof storage.setItem !== 'function') return;
    try {
      if (value === null || value === undefined) {
        if (typeof storage.removeItem === 'function') storage.removeItem(key);
      } else {
        storage.setItem(key, String(value));
      }
    } catch (err) {
      /* ignore */
    }
  }

  function parseSearch(search) {
    if (typeof search !== 'string' || !search) return '';
    return search.charAt(0) === '?' ? search.slice(1) : search;
  }

  function queryParam(search, name) {
    var text = parseSearch(search);
    if (!text) return null;
    try {
      if (typeof URLSearchParams !== 'undefined') return new URLSearchParams(text).get(name);
    } catch (err) {
      /* fall through to manual parser */
    }
    var parts = text.split('&');
    for (var i = 0; i < parts.length; i++) {
      var pair = parts[i].split('=');
      var key = pair[0] || '';
      try { key = decodeURIComponent(key.replace(/\+/g, ' ')); } catch (e1) { /* keep raw */ }
      if (key !== name) continue;
      var value = pair.slice(1).join('=');
      try { value = decodeURIComponent(value.replace(/\+/g, ' ')); } catch (e2) { /* keep raw */ }
      return value;
    }
    return null;
  }

  function readEnvironment(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var nav = opts.navigator !== undefined
      ? opts.navigator
      : (typeof navigator !== 'undefined' ? navigator : null);
    var loc = opts.location !== undefined
      ? opts.location
      : (typeof location !== 'undefined' ? location : null);
    var ua = typeof opts.userAgent === 'string'
      ? opts.userAgent
      : (nav && typeof nav.userAgent === 'string' ? nav.userAgent : '');
    return {
      ua: ua,
      xr: opts.xr !== undefined ? opts.xr : (nav ? nav.xr : null),
      userAgentData: opts.userAgentData !== undefined
        ? opts.userAgentData
        : (nav ? nav.userAgentData : null),
      maxTouchPoints: opts.maxTouchPoints !== undefined
        ? opts.maxTouchPoints
        : (nav && typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0),
      platform: opts.platform !== undefined
        ? opts.platform
        : (nav && typeof nav.platform === 'string' ? nav.platform : ''),
      search: typeof opts.search === 'string'
        ? opts.search
        : (loc && typeof loc.search === 'string' ? loc.search : ''),
      sessionStorage: safeStorage(opts.sessionStorage)
    };
  }

  // Synchronous mobile/tablet check used by media/layout helpers too.
  function isMobileLike(options) {
    var env = readEnvironment(options);
    var hay = String(env.ua || '').toLowerCase();
    if (/android|iphone|ipad|ipod|mobile/i.test(hay)) return true;
    if (env.userAgentData && env.userAgentData.mobile) return true;
    if (/macintosh/i.test(hay) && env.maxTouchPoints > 1) return true;
    return false;
  }

  function readOverride(env) {
    var storage = env.sessionStorage;
    var stored = storageGet(storage, STORE_DEVICE_KEY);
    var device = null;
    if (typeof stored === 'string') {
      var normalized = stored.trim().toLowerCase();
      if (normalized && normalized !== 'auto' && DEVICE_VALUES[normalized]) device = normalized;
    }
    var storedXr = storageGet(storage, STORE_XR_KEY);
    var xrOff = storedXr === '1';

    var queryDevice = queryParam(env.search, 'device');
    if (queryDevice !== null) {
      queryDevice = String(queryDevice).trim().toLowerCase();
      if (queryDevice === 'auto') {
        device = null;
        storageSet(storage, STORE_DEVICE_KEY, null);
      } else if (DEVICE_VALUES[queryDevice]) {
        device = queryDevice;
        storageSet(storage, STORE_DEVICE_KEY, queryDevice);
      }
    }
    var queryXr = queryParam(env.search, 'xr');
    if (queryXr !== null) {
      queryXr = String(queryXr).trim().toLowerCase();
      if (queryXr === 'off') {
        xrOff = true;
        storageSet(storage, STORE_XR_KEY, '1');
      } else if (queryXr === 'on' || queryXr === 'auto') {
        xrOff = false;
        storageSet(storage, STORE_XR_KEY, null);
      }
    }
    return { device: device, xrOff: xrOff };
  }

  // Brand detection order is important: Pico UAs spoof OculusBrowser + "like Quest".
  function detectBrand(ua, hintModel) {
    var hay = (String(ua || '') + ' ' + String(hintModel || '')).toLowerCase();
    var brand = null;
    if (/pico/.test(hay)) brand = 'pico';
    else if (/quest|oculus/.test(hay)) brand = 'quest';
    else if (/vision pro|visionos/.test(hay)) brand = 'vision-pro';
    else if (/steam frame|steamframe/.test(hay)) brand = 'steam-frame';

    var model = typeof hintModel === 'string' ? hintModel : '';
    if (brand === 'quest') {
      var qm = hay.match(/quest\s*(2|3s|3|pro)/i);
      if (qm) {
        var value = qm[1].toLowerCase();
        model = value === '3s' ? 'Quest 3S' : (value === 'pro' ? 'Quest Pro' : 'Quest ' + value);
      } else if (!model) {
        model = 'Quest';
      }
    } else if (brand === 'pico') {
      if (/4\s*ultra/i.test(hay)) model = 'PICO 4 Ultra';
      else if (/pico\s*4/i.test(hay)) model = 'PICO 4';
      else if (/pico\s*neo\s*3/i.test(hay)) model = 'Pico Neo3';
    } else if (brand === 'vision-pro' && !model) {
      model = 'Apple Vision Pro';
    } else if (brand === 'steam-frame' && !model) {
      model = 'Steam Frame';
    }
    return { brand: brand, model: model, hay: hay };
  }

  function safeSessionSupport(xr, mode) {
    if (!xr || typeof xr.isSessionSupported !== 'function') return Promise.resolve(false);
    try {
      return Promise.resolve(xr.isSessionSupported(mode)).then(function (supported) {
        return !!supported;
      }, function () {
        return false;
      });
    } catch (err) {
      return Promise.resolve(false);
    }
  }

  function classifyForm(brand, canVR, isMobile, hasVRToken, hay) {
    var form = 'desktop';
    if (brand === 'quest' || brand === 'pico') form = 'standalone-vr';
    else if (canVR && !isMobile) form = 'headset';
    else if (isMobile) form = 'phone';
    // Android XR class headsets can report an Android phone-like UA while still
    // exposing immersive-vr plus an XR/VR hint; prefer headset over phone.
    if (form === 'phone' && canVR && (hasVRToken || hay.indexOf('xr') >= 0 || brand !== null)) {
      form = 'headset';
    }
    return form;
  }

  function applyOverride(info, device) {
    if (!device || device === 'auto') return;
    info.overridden = true;
    info.override = device;
    if (device === 'flat') {
      info.forcedFlat = true;
      return;
    }
    if (device === 'quest') {
      info.form = 'standalone-vr';
      info.brand = 'quest';
      if (!info.model) info.model = 'Quest';
    } else if (device === 'pico') {
      info.form = 'standalone-vr';
      info.brand = 'pico';
      if (!info.model) info.model = 'PICO';
    } else if (device === 'headset') {
      info.form = 'headset';
      info.brand = null;
    } else if (device === 'standalone-vr') {
      info.form = 'standalone-vr';
      info.brand = null;
    } else if (device === 'phone') {
      info.form = 'phone';
      info.brand = null;
    } else if (device === 'desktop') {
      info.form = 'desktop';
      info.brand = null;
    }
  }

  function fallbackInfo(ua) {
    return {
      form: 'desktop',
      brand: null,
      model: '',
      canVR: false,
      canAR: false,
      hasVRToken: false,
      ua: typeof ua === 'string' ? ua : '',
      forcedFlat: false,
      xrOff: false,
      overridden: false,
      override: null,
      realForm: 'desktop'
    };
  }

  function detectDevice(options) {
    var env = readEnvironment(options);
    var override = readOverride(env);
    var hintsPromise;
    try {
      if (env.userAgentData && typeof env.userAgentData.getHighEntropyValues === 'function') {
        hintsPromise = Promise.resolve(env.userAgentData.getHighEntropyValues([
          'model',
          'platform',
          'platformVersion'
        ])).catch(function () {
          return null;
        });
      } else {
        hintsPromise = Promise.resolve(null);
      }
    } catch (err) {
      hintsPromise = Promise.resolve(null);
    }

    return hintsPromise.then(function (hints) {
      var hintModel = hints && typeof hints.model === 'string' ? hints.model : '';
      var brandInfo = detectBrand(env.ua, hintModel);
      var mobile = isMobileLike(options);

      var capsPromise;
      if (override.xrOff || !env.xr || typeof env.xr.isSessionSupported !== 'function') {
        capsPromise = Promise.resolve({ canVR: false, canAR: false });
      } else {
        capsPromise = Promise.all([
          safeSessionSupport(env.xr, 'immersive-vr'),
          safeSessionSupport(env.xr, 'immersive-ar')
        ]).then(function (values) {
          return { canVR: !!values[0], canAR: !!values[1] };
        });
      }

      return capsPromise.then(function (caps) {
        var hasVRToken = /\bvr\b/i.test(env.ua || '');
        var form = classifyForm(brandInfo.brand, caps.canVR, mobile, hasVRToken, brandInfo.hay);
        var info = {
          form: form,
          brand: brandInfo.brand,
          model: brandInfo.model || '',
          canVR: caps.canVR,
          canAR: caps.canAR,
          hasVRToken: hasVRToken,
          ua: env.ua || '',
          forcedFlat: false,
          xrOff: !!override.xrOff,
          overridden: false,
          override: null,
          realForm: form
        };
        if (override.device) {
          applyOverride(info, override.device);
          if (info.overridden && typeof console !== 'undefined' && typeof console.info === 'function') {
            console.info('[detect] override ?device=' + override.device + ' -> ' + info.form +
              (info.forcedFlat ? ' (forced flat)' : ''));
          }
        }
        return info;
      });
    }).catch(function () {
      return fallbackInfo(env.ua);
    });
  }

  // Active comsit rule: true VR/headset devices are always immersive; phones and
  // desktops remain optional, and ?device=flat always opts out for testing.
  function isImmersiveOnly(info) {
    if (!info || info.forcedFlat) return false;
    return info.form === 'standalone-vr' || info.form === 'headset';
  }

  function isDebugRequested(options) {
    var env = readEnvironment(options);
    var value = queryParam(env.search, 'debug');
    return String(value || '').trim().toLowerCase() === 'device';
  }

  return {
    STORE_DEVICE_KEY: STORE_DEVICE_KEY,
    STORE_XR_KEY: STORE_XR_KEY,
    DEVICE_VALUES: DEVICE_VALUES,
    isMobileLike: isMobileLike,
    detectBrand: detectBrand,
    classifyForm: classifyForm,
    detectDevice: detectDevice,
    isImmersiveOnly: isImmersiveOnly,
    isDebugRequested: isDebugRequested
  };
}));
