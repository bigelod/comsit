(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.constants = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROTOCOL_VERSION = 1;

  var MAX_FIELD_LEN = 24;
  var MAX_NAME_LEN = 24;
  var MAX_GUESTS = 10;
  var MAX_PAYLOAD_BYTES = 64 * 1024;

  var FIELD_PATTERN = '^[A-Za-z0-9]{1,24}$';
  var FIELD_RE = /^[A-Za-z0-9]{1,24}$/;
  var PEER_ID_RE = /^p_[a-f0-9]{8,32}$/;

  var MODES = ['2d', 'immersive', 'vr'];
  var DEFAULT_MODE = '2d';

  var MESSAGE = {
    HELLO: 'hello',
    JOIN: 'join',
    CREATE: 'create',
    SIGNAL: 'signal',
    HIDE: 'hide',
    LEAVE: 'leave'
  };

  var SERVER_MESSAGE = {
    WELCOME: 'welcome',
    NO_ROOM: 'no-room',
    JOINED: 'joined',
    CREATED: 'created',
    BECAME_GUEST: 'became-guest',
    GUEST_JOINED: 'guest-joined',
    GUEST_LEFT: 'guest-left',
    PEER_HIDDEN: 'peer-hidden',
    HIDDEN: 'hidden',
    ROOM_CLOSED: 'room-closed',
    SIGNAL: 'signal',
    ERROR: 'error',
    PONG: 'pong'
  };

  var ERROR = {
    BAD_FIELDS: 'BAD_FIELDS',
    HIDDEN: 'HIDDEN',
    ROOM_FULL: 'ROOM_FULL',
    NOT_HOST: 'NOT_HOST',
    NOT_AUTHORIZED: 'NOT_AUTHORIZED',
    PEER_NOT_FOUND: 'PEER_NOT_FOUND',
    PROTOCOL_MISMATCH: 'PROTOCOL_MISMATCH',
    RATE_LIMITED: 'RATE_LIMITED',
    INTERNAL: 'INTERNAL'
  };

  var REASON = {
    LEFT: 'left',
    HOST_FAILED: 'host-failed',
    DROPPED: 'dropped',
    HIDDEN: 'hidden'
  };

  var ROOM_CLOSE = {
    HOST_LEFT: 'host-left',
    HOST_FAILED: 'host-failed',
    HOST_DROPPED: 'host-dropped',
    SERVER_SHUTDOWN: 'server-shutdown'
  };

  var CLOSE_CODE = {
    NORMAL: 1000,
    PROTOCOL: 1002,
    UNSUPPORTED: 1003,
    TOO_BIG: 1009,
    HIDDEN: 4001,
    ROOM_CLOSED: 4002,
    HEARTBEAT: 4003,
    SHUTDOWN: 4004,
    RATE_LIMITED: 4005
  };

  var HEARTBEAT_MS = 15000;
  var HEARTBEAT_MISSES = 2;

  var SEAT = {
    HOST: 0,
    FIRST_GUEST: 1,
    LAST_GUEST: 10
  };

  var STATE = {
    VERSION: 1,
    HEADER_BYTES: 2,
    ENTRY_BYTES: 14,
    MAX_ENTRIES: 11,
    MAX_SLOT: 10,
    FLAG_SPEAKING: 1,
    FLAG_HANDS: 2,
    FLAG_MUTED: 4,
    FLAG_EMOTE_SHIFT: 3,
    FLAG_EMOTE_MASK: 56
  };

  // STUN only for now; TURN credentials/UDP stay pending (Q-010/D-016).
  var ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

  return {
    PROTOCOL_VERSION: PROTOCOL_VERSION,
    MAX_FIELD_LEN: MAX_FIELD_LEN,
    MAX_NAME_LEN: MAX_NAME_LEN,
    MAX_GUESTS: MAX_GUESTS,
    MAX_PAYLOAD_BYTES: MAX_PAYLOAD_BYTES,
    FIELD_PATTERN: FIELD_PATTERN,
    FIELD_RE: FIELD_RE,
    PEER_ID_RE: PEER_ID_RE,
    MODES: MODES,
    DEFAULT_MODE: DEFAULT_MODE,
    MESSAGE: MESSAGE,
    SERVER_MESSAGE: SERVER_MESSAGE,
    ERROR: ERROR,
    REASON: REASON,
    ROOM_CLOSE: ROOM_CLOSE,
    CLOSE_CODE: CLOSE_CODE,
    HEARTBEAT_MS: HEARTBEAT_MS,
    HEARTBEAT_MISSES: HEARTBEAT_MISSES,
    SEAT: SEAT,
    STATE: STATE,
    ICE_SERVERS: ICE_SERVERS
  };
}));
