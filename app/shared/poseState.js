(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.poseState = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var POSITION_SCALE = 100;
  var YAW_SCALE = 100;
  var PITCH_SCALE = 1000;
  var HAND_SCALE = 100;

  var FLAG_SPEAKING = 1;
  var FLAG_HANDS = 2;
  var FLAG_MUTED = 4;
  var EMOTE_SHIFT = 3;
  var EMOTE_MASK = 7;

  function finite(value, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return n;
  }

  function clampInt(value, min, max) {
    var n = Math.round(finite(value, min));
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function yawToCode(radians) {
    var deg = finite(radians, 0) * 180 / Math.PI;
    var code = Math.round(deg * YAW_SCALE) % 36000;
    if (code < 0) code += 36000;
    return code;
  }

  function encodeFlags(options) {
    var o = options || {};
    var emoteId = clampInt(o.emoteId, 0, EMOTE_MASK);
    var flags = (o.speaking ? FLAG_SPEAKING : 0) |
      (o.hands ? FLAG_HANDS : 0) |
      (o.muted ? FLAG_MUTED : 0) |
      ((emoteId & EMOTE_MASK) << EMOTE_SHIFT);
    return flags & 63;
  }

  function decodeFlags(flags) {
    var f = clampInt(flags, 0, 255);
    return {
      speaking: !!(f & FLAG_SPEAKING),
      hands: !!(f & FLAG_HANDS),
      muted: !!(f & FLAG_MUTED),
      emoteId: (f >> EMOTE_SHIFT) & EMOTE_MASK
    };
  }

  function toEntry(pose) {
    var p = pose || {};
    return {
      slot: clampInt(p.slot, 0, 10),
      flags: encodeFlags(p),
      x: clampInt(finite(p.x, 0) * POSITION_SCALE, -32768, 32767),
      z: clampInt(finite(p.z, 0) * POSITION_SCALE, -32768, 32767),
      yaw: yawToCode(p.yaw),
      pitch: clampInt(finite(p.pitch, 0) * PITCH_SCALE, -32768, 32767),
      handLx: clampInt(finite(p.handLx, -0.3) * HAND_SCALE, -128, 127),
      handLy: clampInt(finite(p.handLy, -0.26) * HAND_SCALE, -128, 127),
      handRx: clampInt(finite(p.handRx, 0.3) * HAND_SCALE, -128, 127),
      handRy: clampInt(finite(p.handRy, -0.26) * HAND_SCALE, -128, 127)
    };
  }

  function fromEntry(entry) {
    var e = entry || {};
    var flags = decodeFlags(e.flags);
    return {
      slot: clampInt(e.slot, 0, 10),
      x: finite(e.x, 0) / POSITION_SCALE,
      z: finite(e.z, 0) / POSITION_SCALE,
      yaw: clampInt(e.yaw, 0, 35999) / YAW_SCALE * Math.PI / 180,
      pitch: finite(e.pitch, 0) / PITCH_SCALE,
      handLx: finite(e.handLx, -30) / HAND_SCALE,
      handLy: finite(e.handLy, -26) / HAND_SCALE,
      handRx: finite(e.handRx, 30) / HAND_SCALE,
      handRy: finite(e.handRy, -26) / HAND_SCALE,
      speaking: flags.speaking,
      hands: flags.hands,
      muted: flags.muted,
      emoteId: flags.emoteId
    };
  }

  return {
    POSITION_SCALE: POSITION_SCALE,
    YAW_SCALE: YAW_SCALE,
    PITCH_SCALE: PITCH_SCALE,
    HAND_SCALE: HAND_SCALE,
    encodeFlags: encodeFlags,
    decodeFlags: decodeFlags,
    yawToCode: yawToCode,
    toEntry: toEntry,
    fromEntry: fromEntry
  };
}));
