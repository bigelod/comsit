(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.immersiveRules = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_SEATS = 10;
  var MAX_USERS = 11;

  // Key 1-4 and top-icon picker order.
  var EMOTES = [
    { id: 1, key: 'wave', name: 'Wave hello', durationMs: 2400, blocksCamera: false },
    { id: 2, key: 'clap', name: 'Clap', durationMs: 2400, blocksCamera: false },
    { id: 3, key: 'cheer', name: 'Cheer', durationMs: 2400, blocksCamera: false },
    { id: 4, key: 'scared', name: 'Scared', durationMs: 3000, blocksCamera: true }
  ];

  // Xbox-style standard gamepad button indices.
  var GAMEPAD_BUTTON = {
    A: 0,
    B: 1,
    X: 2,
    Y: 3,
    LB: 4,
    RB: 5,
    LT: 6,
    RT: 7,
    BACK: 8,
    START: 9,
    L3: 10,
    R3: 11,
    DPAD_UP: 12,
    DPAD_DOWN: 13,
    DPAD_LEFT: 14,
    DPAD_RIGHT: 15
  };

  // D-pad emotes 1-4 clockwise with left = wave hello.
  var DPAD_EMOTE = {};
  DPAD_EMOTE[GAMEPAD_BUTTON.DPAD_LEFT] = 1;
  DPAD_EMOTE[GAMEPAD_BUTTON.DPAD_UP] = 2;
  DPAD_EMOTE[GAMEPAD_BUTTON.DPAD_RIGHT] = 3;
  DPAD_EMOTE[GAMEPAD_BUTTON.DPAD_DOWN] = 4;

  // 2 rows x 5 seats, facing the screen at -Z. Seat ids are 1..10.
  var SEATS = [];
  for (var row = 0; row < 2; row++) {
    for (var col = 0; col < 5; col++) {
      var id = row * 5 + col + 1;
      var x = (col - 2) * 2.3;
      var z = 2.6 + row * 3.4;
      SEATS.push({
        id: id,
        row: row,
        col: col,
        x: x,
        z: z,
        eyeY: 1.32,
        standX: x,
        // Stand up on the front (screen-facing) side of the chair, matching the
        // seated facing direction, rather than behind the backrest.
        standZ: z - 1.25,
        standY: 1.68
      });
    }
  }

  // Immersive walkable bounds; the flat-user spectator line sits behind maxZ.
  var WALK_BOUNDS = {
    minX: -11.5,
    maxX: 11.5,
    minZ: -4.5,
    maxZ: 14.5
  };

  // Default frozen standing positions for immersive/not-yet-posed users, keyed by server slot 0..10.
  var STANDING_SPOTS = [{ slot: 0, x: 0, z: 9.6 }];
  for (var spotIndex = 1; spotIndex <= MAX_SEATS; spotIndex++) {
    var spotCol = (spotIndex - 1) % 5;
    var spotRow = Math.floor((spotIndex - 1) / 5);
    STANDING_SPOTS.push({
      slot: spotIndex,
      x: -6 + spotCol * 3,
      z: spotRow === 0 ? 8.3 : 10.9
    });
  }

  // Flat 2D users stand in a line along the back of the level, outside WALK_BOUNDS.maxZ.
  var FLAT_SPOTS = [];
  for (var flatSlot = 0; flatSlot <= MAX_SEATS; flatSlot++) {
    FLAT_SPOTS.push({
      slot: flatSlot,
      x: (flatSlot - 5) * 1.55,
      z: 16.0
    });
  }

  function clampSlot(slot) {
    var n = Number(slot);
    if (!isFinite(n)) n = 0;
    n = Math.round(n);
    if (n < 0) n = 0;
    if (n > MAX_SEATS) n = MAX_SEATS;
    return n;
  }

  function standingSpot(slot) {
    return STANDING_SPOTS[clampSlot(slot)];
  }

  function flatSpot(slot) {
    return FLAT_SPOTS[clampSlot(slot)];
  }

  function emoteById(id) {
    var n = Number(id);
    for (var i = 0; i < EMOTES.length; i++) {
      if (EMOTES[i].id === n) return EMOTES[i];
    }
    return null;
  }

  function emoteByKey(key) {
    var text = typeof key === 'string' ? key : '';
    for (var i = 0; i < EMOTES.length; i++) {
      if (EMOTES[i].key === text) return EMOTES[i];
    }
    return null;
  }

  function emoteForNumberKey(key) {
    var text = typeof key === 'string' ? key : String(key);
    if (!/^[1-4]$/.test(text)) return null;
    return emoteById(parseInt(text, 10));
  }

  function emoteForDpad(buttonIndex) {
    var id = DPAD_EMOTE[buttonIndex];
    return id ? emoteById(id) : null;
  }

  function seatById(id) {
    var n = Number(id);
    for (var i = 0; i < SEATS.length; i++) {
      if (SEATS[i].id === n) return SEATS[i];
    }
    return null;
  }

  function normalizeSeat(value) {
    var n = Number(value);
    if (!isFinite(n)) return 0;
    n = Math.round(n);
    if (n < 0 || n > MAX_SEATS) return 0;
    return n;
  }

  return {
    MAX_SEATS: MAX_SEATS,
    MAX_USERS: MAX_USERS,
    EMOTES: EMOTES,
    GAMEPAD_BUTTON: GAMEPAD_BUTTON,
    DPAD_EMOTE: DPAD_EMOTE,
    SEATS: SEATS,
    WALK_BOUNDS: WALK_BOUNDS,
    STANDING_SPOTS: STANDING_SPOTS,
    FLAT_SPOTS: FLAT_SPOTS,
    standingSpot: standingSpot,
    flatSpot: flatSpot,
    emoteById: emoteById,
    emoteByKey: emoteByKey,
    emoteForNumberKey: emoteForNumberKey,
    emoteForDpad: emoteForDpad,
    seatById: seatById,
    normalizeSeat: normalizeSeat
  };
}));
