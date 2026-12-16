(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./avatar'));
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.localStore = factory(root.Comsit.avatar);
  }
}(typeof self !== 'undefined' ? self : this, function (Avatar) {
  'use strict';

  var KEY = 'comsit.prefs.v1';
  var NAME_RE = /^[A-Za-z0-9]{1,24}$/;

  function storage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (err) {
      /* storage blocked */
    }
    return null;
  }

  function sanitizeName(value) {
    if (typeof value !== 'string') return '';
    var trimmed = value.trim();
    return NAME_RE.test(trimmed) ? trimmed : '';
  }

  function defaults() {
    return {
      name: '',
      avatar: Avatar ? Avatar.defaults() : null,
      remember: true
    };
  }

  function load() {
    var store = storage();
    if (!store) return defaults();
    try {
      var raw = store.getItem(KEY);
      if (!raw) return defaults();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaults();
      if (parsed.remember === false) {
        return { name: '', avatar: Avatar ? Avatar.defaults() : null, remember: false };
      }
      return {
        name: sanitizeName(parsed.name),
        avatar: Avatar ? Avatar.sanitize(parsed.avatar) : null,
        remember: true
      };
    } catch (err) {
      return defaults();
    }
  }

  function save(prefs) {
    var store = storage();
    if (!store) return false;
    if (prefs && prefs.remember === false) {
      try {
        store.setItem(KEY, JSON.stringify({ remember: false }));
        return true;
      } catch (err) {
        return false;
      }
    }
    var data = {
      remember: true,
      name: sanitizeName(prefs && prefs.name),
      avatar: Avatar ? Avatar.sanitize(prefs && prefs.avatar) : null
    };
    try {
      store.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      return false;
    }
  }

  function saveName(name) {
    var current = load();
    if (!current.remember) return false;
    current.name = sanitizeName(name);
    return save(current);
  }

  function saveAvatar(avatar) {
    var current = load();
    if (!current.remember) return false;
    current.avatar = Avatar ? Avatar.sanitize(avatar) : null;
    return save(current);
  }

  function clear() {
    var store = storage();
    if (!store) return false;
    try {
      store.removeItem(KEY);
      return true;
    } catch (err) {
      return false;
    }
  }

  return {
    KEY: KEY,
    sanitizeName: sanitizeName,
    defaults: defaults,
    load: load,
    save: save,
    saveName: saveName,
    saveAvatar: saveAvatar,
    clear: clear
  };
}));
