(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'));
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.validation = factory(root.Comsit.constants);
  }
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function trimString(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function isValidField(value) {
    if (typeof value !== 'string') return false;
    var text = value.trim();
    return text.length >= 1 && text.length <= C.MAX_FIELD_LEN && C.FIELD_RE.test(text);
  }

  function normalizeName(value) {
    return trimString(value).toLowerCase();
  }

  function roomKey(room, code) {
    return trimString(room).toLowerCase() + ':' + trimString(code).toLowerCase();
  }

  function normalizeMode(value) {
    return C.MODES.indexOf(value) >= 0 ? value : C.DEFAULT_MODE;
  }

  // base + " (n)" for the first free n >= 1, compared case-insensitively.
  function displayNameFor(base, existingDisplayNames) {
    var taken = Object.create(null);
    var list = Array.isArray(existingDisplayNames) ? existingDisplayNames : [];
    for (var i = 0; i < list.length; i++) {
      taken[normalizeName(list[i])] = true;
    }
    var candidate = trimString(base);
    if (!taken[normalizeName(candidate)]) return candidate;
    var n = 1;
    while (taken[normalizeName(candidate + ' (' + n + ')')]) n++;
    return candidate + ' (' + n + ')';
  }

  function nextSeat(usedSeats) {
    var used = Object.create(null);
    var list = Array.isArray(usedSeats) ? usedSeats : [];
    for (var i = 0; i < list.length; i++) used[list[i]] = true;
    for (var seat = C.SEAT.FIRST_GUEST; seat <= C.SEAT.LAST_GUEST; seat++) {
      if (!used[seat]) return seat;
    }
    return 0;
  }

  function ok(value) {
    return { ok: true, value: value };
  }

  function bad(code) {
    return { ok: false, code: code || C.ERROR.BAD_FIELDS };
  }

  function validateHello(data) {
    if (data !== undefined && !isPlainObject(data)) return bad();
    var src = data || {};
    var capabilities = isPlainObject(src.capabilities) ? src.capabilities : {};
    return ok({
      clientVersion: typeof src.clientVersion === 'string' ? src.clientVersion.slice(0, 32) : 'unknown',
      mode: normalizeMode(src.mode),
      capabilities: {
        displayMedia: !!capabilities.displayMedia,
        webxr: !!capabilities.webxr,
        gamepad: !!capabilities.gamepad
      }
    });
  }

  function validateJoinLike(data) {
    if (!isPlainObject(data)) return bad();
    var name = trimString(data.name);
    var room = trimString(data.room);
    var code = trimString(data.code);
    if (!isValidField(name) || !isValidField(room) || !isValidField(code)) return bad();
    return ok({
      name: name,
      room: room,
      code: code,
      mode: normalizeMode(data.mode)
    });
  }

  function validateSignalPayload(payload) {
    if (!isPlainObject(payload)) return bad();
    if (payload.kind === 'offer' || payload.kind === 'answer') {
      if (typeof payload.sdp !== 'string' || payload.sdp.length < 1 || payload.sdp.length > 60000) return bad();
      return ok({ kind: payload.kind, sdp: payload.sdp });
    }
    if (payload.kind === 'ice') {
      if (!isPlainObject(payload.candidate)) return bad();
      return ok({ kind: 'ice', candidate: payload.candidate });
    }
    return bad();
  }

  function validateSignal(data) {
    if (!isPlainObject(data)) return bad();
    if (typeof data.to !== 'string' || !C.PEER_ID_RE.test(data.to)) return bad();
    var result = validateSignalPayload(data.payload);
    if (!result.ok) return result;
    return ok({ to: data.to, payload: result.value });
  }

  function validateHide(data) {
    if (!isPlainObject(data)) return bad();
    if (typeof data.target !== 'string' || !C.PEER_ID_RE.test(data.target)) return bad();
    return ok({ target: data.target });
  }

  function validateLeave(data) {
    var reason = isPlainObject(data) && data.reason === C.REASON.HOST_FAILED
      ? C.REASON.HOST_FAILED
      : C.REASON.LEFT;
    return ok({ reason: reason });
  }

  return {
    isPlainObject: isPlainObject,
    trimString: trimString,
    isValidField: isValidField,
    normalizeName: normalizeName,
    roomKey: roomKey,
    normalizeMode: normalizeMode,
    displayNameFor: displayNameFor,
    nextSeat: nextSeat,
    validateHello: validateHello,
    validateJoinLike: validateJoinLike,
    validateSignalPayload: validateSignalPayload,
    validateSignal: validateSignal,
    validateHide: validateHide,
    validateLeave: validateLeave
  };
}));
