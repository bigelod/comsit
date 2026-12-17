(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.stateFormat = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 1;
  var HEADER_BYTES = 2;
  var ENTRY_BYTES = 14;
  var MAX_ENTRIES = 255;

  function clamp(value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return Math.round(n);
  }

  function byteLengthFor(count) {
    return HEADER_BYTES + count * ENTRY_BYTES;
  }

  function toBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value && typeof value.length === 'number') return new Uint8Array(value);
    throw new Error('Expected a byte array');
  }

  function encode(snapshot) {
    var entries = snapshot && Array.isArray(snapshot.entries) ? snapshot.entries : [];
    if (entries.length > MAX_ENTRIES) throw new RangeError('Too many entries');

    var bytes = new Uint8Array(byteLengthFor(entries.length));
    var view = new DataView(bytes.buffer);
    bytes[0] = VERSION;
    bytes[1] = entries.length;

    var offset = HEADER_BYTES;
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i] || {};
      bytes[offset++] = clamp(entry.slot, 0, 10);
      bytes[offset++] = clamp(entry.flags, 0, 63);
      view.setInt16(offset, clamp(entry.x, -32768, 32767), true);
      offset += 2;
      view.setInt16(offset, clamp(entry.z, -32768, 32767), true);
      offset += 2;
      view.setUint16(offset, clamp(entry.yaw, 0, 35999), true);
      offset += 2;
      view.setInt16(offset, clamp(entry.pitch, -32768, 32767), true);
      offset += 2;
      view.setInt8(offset, clamp(entry.handLx, -128, 127));
      offset += 1;
      view.setInt8(offset, clamp(entry.handLy, -128, 127));
      offset += 1;
      view.setInt8(offset, clamp(entry.handRx, -128, 127));
      offset += 1;
      view.setInt8(offset, clamp(entry.handRy, -128, 127));
      offset += 1;
    }

    return bytes;
  }

  function decode(value) {
    var bytes = toBytes(value);
    if (bytes.length < HEADER_BYTES) throw new Error('Truncated state packet');
    if (bytes[0] !== VERSION) return null;

    var count = bytes[1];
    if (bytes.length < byteLengthFor(count)) throw new Error('Truncated state packet');

    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var entries = [];
    var offset = HEADER_BYTES;

    for (var i = 0; i < count; i++) {
      var entry = {
        slot: bytes[offset],
        flags: bytes[offset + 1],
        x: view.getInt16(offset + 2, true),
        z: view.getInt16(offset + 4, true),
        yaw: view.getUint16(offset + 6, true),
        pitch: view.getInt16(offset + 8, true),
        handLx: view.getInt8(offset + 10),
        handLy: view.getInt8(offset + 11),
        handRx: view.getInt8(offset + 12),
        handRy: view.getInt8(offset + 13)
      };
      entries.push(entry);
      offset += ENTRY_BYTES;
    }

    return { version: VERSION, count: count, entries: entries };
  }

  return {
    VERSION: VERSION,
    HEADER_BYTES: HEADER_BYTES,
    ENTRY_BYTES: ENTRY_BYTES,
    byteLengthFor: byteLengthFor,
    encode: encode,
    decode: decode
  };
}));
