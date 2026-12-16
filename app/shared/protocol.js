(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'), require('./validation'));
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.protocol = factory(root.Comsit.constants, root.Comsit.validation);
  }
}(typeof self !== 'undefined' ? self : this, function (C, V) {
  'use strict';

  var textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  var SERVER_TYPES = {};
  (function () {
    for (var key in C.SERVER_MESSAGE) {
      if (Object.prototype.hasOwnProperty.call(C.SERVER_MESSAGE, key)) {
        SERVER_TYPES[C.SERVER_MESSAGE[key]] = true;
      }
    }
  }());

  function byteLength(text) {
    if (typeof Buffer !== 'undefined' && Buffer.byteLength) return Buffer.byteLength(text, 'utf8');
    if (textEncoder) return textEncoder.encode(text).length;
    return text.length;
  }

  function makeEnvelope(type, data, id) {
    var envelope = { v: C.PROTOCOL_VERSION, type: type, data: data === undefined ? {} : data };
    if (typeof id === 'string' && id.length > 0) envelope.id = id;
    return envelope;
  }

  function encode(type, data, id) {
    return JSON.stringify(makeEnvelope(type, data, id));
  }

  function validateMessageType(type, data) {
    switch (type) {
      case C.MESSAGE.HELLO:
        return V.validateHello(data);
      case C.MESSAGE.JOIN:
      case C.MESSAGE.CREATE:
        return V.validateJoinLike(data);
      case C.MESSAGE.SIGNAL:
        return V.validateSignal(data);
      case C.MESSAGE.HIDE:
        return V.validateHide(data);
      case C.MESSAGE.LEAVE:
        return V.validateLeave(data);
      default:
        return { ok: false, code: C.ERROR.BAD_FIELDS };
    }
  }

  function decodeEnvelope(raw, maxBytes) {
    var text;
    if (typeof raw === 'string') {
      text = raw;
    } else if (raw && typeof raw.toString === 'function') {
      text = raw.toString('utf8');
    } else {
      return { ok: false, code: C.ERROR.BAD_FIELDS };
    }

    var limit = typeof maxBytes === 'number' ? maxBytes : C.MAX_PAYLOAD_BYTES;
    if (byteLength(text) > limit) return { ok: false, code: C.ERROR.RATE_LIMITED };

    var envelope;
    try {
      envelope = JSON.parse(text);
    } catch (err) {
      return { ok: false, code: C.ERROR.BAD_FIELDS };
    }

    if (!V.isPlainObject(envelope)) return { ok: false, code: C.ERROR.BAD_FIELDS };
    if (envelope.v !== C.PROTOCOL_VERSION) return { ok: false, code: C.ERROR.PROTOCOL_MISMATCH };
    if (typeof envelope.type !== 'string' || envelope.type.length === 0) {
      return { ok: false, code: C.ERROR.BAD_FIELDS };
    }
    return { ok: true, envelope: envelope };
  }

  function resultOk(value) {
    return { ok: true, value: value };
  }

  function resultBad(code) {
    return { ok: false, code: code || C.ERROR.BAD_FIELDS };
  }

  function sanitizeText(value, maxLen) {
    return typeof value === 'string' ? value.slice(0, maxLen) : '';
  }

  function clampSeat(value, fallback) {
    var n = typeof value === 'number' && isFinite(value) ? Math.round(value) : fallback;
    if (n < 0) return 0;
    if (n > 10) return 10;
    return n;
  }

  function normalizePeer(raw) {
    if (!V.isPlainObject(raw)) return null;
    if (typeof raw.id !== 'string' || !C.PEER_ID_RE.test(raw.id)) return null;
    var name = sanitizeText(raw.name, C.MAX_NAME_LEN);
    var displayName = sanitizeText(raw.displayName, 64) || name;
    var avatar = (raw.avatar === null || raw.avatar === undefined)
      ? null
      : (V.isPlainObject(raw.avatar) ? raw.avatar : null);
    return {
      id: raw.id,
      name: name,
      displayName: displayName,
      mode: V.normalizeMode(raw.mode),
      seat: clampSeat(raw.seat, 0),
      avatar: avatar
    };
  }

  function normalizePeerList(raw) {
    if (!Array.isArray(raw)) return null;
    if (raw.length > C.MAX_GUESTS + 1) return null;
    var peers = [];
    for (var i = 0; i < raw.length; i++) {
      var peer = normalizePeer(raw[i]);
      if (!peer) return null;
      peers.push(peer);
    }
    return peers;
  }

  function validIceUrl(url) {
    return typeof url === 'string' && url.length > 0 && url.length <= 256 && /^(stun|turn|turns):/i.test(url);
  }

  function normalizeIceServers(raw) {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) return null;
    var servers = [];
    for (var i = 0; i < raw.length; i++) {
      var entry = raw[i];
      if (!V.isPlainObject(entry)) return null;
      var urls;
      if (typeof entry.urls === 'string') {
        if (!validIceUrl(entry.urls)) return null;
        urls = [entry.urls];
      } else if (Array.isArray(entry.urls) && entry.urls.length > 0 && entry.urls.length <= 12) {
        urls = [];
        for (var j = 0; j < entry.urls.length; j++) {
          if (!validIceUrl(entry.urls[j])) return null;
          urls.push(entry.urls[j]);
        }
      } else {
        return null;
      }
      var server = { urls: urls };
      if (typeof entry.username === 'string' && entry.username.length > 0) {
        server.username = entry.username.slice(0, 128);
      }
      if (typeof entry.credential === 'string' && entry.credential.length > 0) {
        server.credential = entry.credential.slice(0, 128);
      }
      servers.push(server);
    }
    return servers;
  }

  // Server -> client message validation. Kept separate from client input validation
  // so the browser client never reuses the server's request rules (R-22).
  function validateServerMessageType(type, data) {
    var src = V.isPlainObject(data) ? data : null;

    switch (type) {
      case C.SERVER_MESSAGE.WELCOME:
        if (!src || typeof src.selfId !== 'string' || !C.PEER_ID_RE.test(src.selfId)) return resultBad();
        return resultOk({
          selfId: src.selfId,
          protocol: typeof src.protocol === 'number' ? src.protocol : C.PROTOCOL_VERSION
        });

      case C.SERVER_MESSAGE.NO_ROOM:
      case C.SERVER_MESSAGE.PONG:
        if (data !== undefined && !V.isPlainObject(data)) return resultBad();
        return resultOk({});

      case C.SERVER_MESSAGE.JOINED:
      case C.SERVER_MESSAGE.BECAME_GUEST: {
        if (!src) return resultBad();
        var self = normalizePeer(src.self);
        var host = normalizePeer(src.host);
        var peers = normalizePeerList(src.peers);
        if (!self || !host || !peers) return resultBad();
        var joinedIce = src.iceServers === undefined ? undefined : normalizeIceServers(src.iceServers);
        if (src.iceServers !== undefined && !joinedIce) return resultBad();
        var joinedData = {
          self: self,
          host: host,
          peers: peers,
          seat: clampSeat(src.seat, self.seat)
        };
        if (joinedIce !== undefined) joinedData.iceServers = joinedIce;
        return resultOk(joinedData);
      }

      case C.SERVER_MESSAGE.CREATED: {
        if (!src) return resultBad();
        var createdSelf = normalizePeer(src.self);
        if (!createdSelf || !V.isPlainObject(src.room)) return resultBad();
        var createdIce = src.iceServers === undefined ? undefined : normalizeIceServers(src.iceServers);
        if (src.iceServers !== undefined && !createdIce) return resultBad();
        var createdData = {
          self: createdSelf,
          room: { key: sanitizeText(src.room.key, 128) }
        };
        if (createdIce !== undefined) createdData.iceServers = createdIce;
        return resultOk(createdData);
      }

      case C.SERVER_MESSAGE.GUEST_JOINED: {
        if (!src) return resultBad();
        var joinedPeer = normalizePeer(src.peer);
        if (!joinedPeer) return resultBad();
        var guestJoinedIce = src.iceServers === undefined ? undefined : normalizeIceServers(src.iceServers);
        if (src.iceServers !== undefined && !guestJoinedIce) return resultBad();
        var guestJoinedData = { peer: joinedPeer };
        if (guestJoinedIce !== undefined) guestJoinedData.iceServers = guestJoinedIce;
        return resultOk(guestJoinedData);
      }

      case C.SERVER_MESSAGE.GUEST_LEFT: {
        if (!src) return resultBad();
        if (typeof src.id !== 'string' || !C.PEER_ID_RE.test(src.id)) return resultBad();
        return resultOk({
          id: src.id,
          reason: sanitizeText(src.reason, 32) || 'left'
        });
      }

      case C.SERVER_MESSAGE.PEER_HIDDEN: {
        if (!src) return resultBad();
        if (typeof src.id !== 'string' || !C.PEER_ID_RE.test(src.id)) return resultBad();
        return resultOk({
          id: src.id,
          name: sanitizeText(src.name, 64)
        });
      }

      case C.SERVER_MESSAGE.HIDDEN:
        if (!src) return resultBad();
        return resultOk({ reason: sanitizeText(src.reason, 32) || 'host' });

      case C.SERVER_MESSAGE.ROOM_CLOSED:
        if (!src) return resultBad();
        return resultOk({ reason: sanitizeText(src.reason, 32) || 'host-left' });

      case C.SERVER_MESSAGE.SIGNAL: {
        if (!src) return resultBad();
        if (typeof src.from !== 'string' || !C.PEER_ID_RE.test(src.from)) return resultBad();
        var payloadResult = V.validateSignalPayload(src.payload);
        if (!payloadResult.ok) return payloadResult;
        return resultOk({ from: src.from, payload: payloadResult.value });
      }

      case C.SERVER_MESSAGE.ERROR: {
        if (!src) return resultBad();
        var code = sanitizeText(src.code, 64);
        if (!code) return resultBad();
        return resultOk({
          code: code,
          message: sanitizeText(src.message, 200) || code
        });
      }

      default:
        return resultBad();
    }
  }

  function isServerMessageType(type) {
    return typeof type === 'string' && SERVER_TYPES[type] === true;
  }

  // Parses and validates a client -> server message. Never throws.
  function parse(raw, maxBytes) {
    var decoded = decodeEnvelope(raw, maxBytes);
    if (!decoded.ok) return decoded;

    var envelope = decoded.envelope;
    var result = validateMessageType(envelope.type, envelope.data);
    if (!result.ok) return result;

    var msg = {
      v: C.PROTOCOL_VERSION,
      type: envelope.type,
      data: result.value
    };
    if (typeof envelope.id === 'string' && envelope.id.length > 0) msg.id = envelope.id;
    return { ok: true, msg: msg };
  }

  // Parses a server -> client message for the browser client. Unknown server types are
  // tolerated for forward compatibility (the caller ignores them); malformed known types fail.
  function parseServer(raw, maxBytes) {
    var decoded = decodeEnvelope(raw, maxBytes);
    if (!decoded.ok) return decoded;

    var envelope = decoded.envelope;
    if (!isServerMessageType(envelope.type)) {
      return { ok: true, unknown: true, msg: { v: C.PROTOCOL_VERSION, type: envelope.type, data: {} } };
    }

    var result = validateServerMessageType(envelope.type, envelope.data);
    if (!result.ok) return result;

    var msg = {
      v: C.PROTOCOL_VERSION,
      type: envelope.type,
      data: result.value
    };
    if (typeof envelope.id === 'string' && envelope.id.length > 0) msg.id = envelope.id;
    return { ok: true, msg: msg };
  }

  return {
    byteLength: byteLength,
    makeEnvelope: makeEnvelope,
    encode: encode,
    validateMessageType: validateMessageType,
    validateServerMessageType: validateServerMessageType,
    isServerMessageType: isServerMessageType,
    parse: parse,
    parseServer: parseServer
  };
}));
