(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.controlPrefs = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Always saved regardless of the "Remember username and avatar" checkbox.
  var KEY = 'comsit.controls.v1';
  var MIN_DEADZONE = 0;
  var MAX_DEADZONE = 0.9;

  function finite(value, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return n;
  }

  function clampDeadzone(value, fallback) {
    var n = finite(value, fallback);
    if (n < MIN_DEADZONE) n = MIN_DEADZONE;
    if (n > MAX_DEADZONE) n = MAX_DEADZONE;
    return Math.round(n * 100) / 100;
  }

  function defaults() {
    return { moveDeadzone: 0.2, lookDeadzone: 0.2 };
  }

  function sanitize(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var base = defaults();
    return {
      moveDeadzone: clampDeadzone(src.moveDeadzone, base.moveDeadzone),
      lookDeadzone: clampDeadzone(src.lookDeadzone, base.lookDeadzone)
    };
  }

  function storage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (err) {
      /* storage blocked */
    }
    return null;
  }

  function load() {
    var store = storage();
    if (!store) return defaults();
    try {
      var raw = store.getItem(KEY);
      if (!raw) return defaults();
      return sanitize(JSON.parse(raw));
    } catch (err) {
      return defaults();
    }
  }

  function save(prefs) {
    var store = storage();
    if (!store) return false;
    var data = sanitize(prefs);
    try {
      store.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      return false;
    }
  }

  // Radial deadzone: inside the ring is zero, then smoothly rescaled to full range.
  function applyDeadzone(x, y, deadzone) {
    var nx = finite(x, 0);
    var ny = finite(y, 0);
    var dz = clampDeadzone(deadzone, 0);
    var magnitude = Math.sqrt(nx * nx + ny * ny);
    if (magnitude <= 0 || magnitude <= dz) {
      return { x: 0, y: 0, magnitude: 0, active: false };
    }
    var clamped = magnitude > 1 ? 1 : magnitude;
    var scaled = (clamped - dz) / (1 - dz);
    if (scaled < 0) scaled = 0;
    if (scaled > 1) scaled = 1;
    var unit = 1 / magnitude;
    return {
      x: nx * unit * scaled,
      y: ny * unit * scaled,
      magnitude: scaled,
      active: scaled > 0
    };
  }

  return {
    KEY: KEY,
    MIN_DEADZONE: MIN_DEADZONE,
    MAX_DEADZONE: MAX_DEADZONE,
    defaults: defaults,
    sanitize: sanitize,
    clampDeadzone: clampDeadzone,
    load: load,
    save: save,
    applyDeadzone: applyDeadzone
  };
}));
