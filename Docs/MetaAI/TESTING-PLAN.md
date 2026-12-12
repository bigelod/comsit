# TESTING_PLAN.md

## Device matrix

Test on each, in landscape:

- PC Chrome, Edge, Firefox: flat 2D only, flat immersive with WASD and mouse
- Android Chrome: flat 2D only, flat immersive with touchscreen, Cardboard with gamepad
- iPhone Safari: flat 2D only, flat immersive with touchscreen and gyro, Cardboard with gamepad, guest only, cannot host
- Meta Quest, Pico 4 Ultra, Steam Frame: WebXR immersive, head tracking, controllers if present
- Cardboard viewer: iPhone and Android, with Bluetooth gamepad, with and without thumbsticks

## Manual tests

### Join and host

- T1: Capable device Joins empty Room plus Code, gets `No room` internally, sees `Test hosting?`, taps `Test`, picks screen, becomes host, video goes live, no second prompt.
- T2: Capable device Joins empty Room plus Code, taps `Test`, cancels picker, sees `Cannot host on this device. Join an active room.`, no room created, back to title, Name Room Code still filled.
- T3: iPhone Joins empty Room plus Code, gets `No room`, no room created, stays on title.
- T4: Guest Joins existing Room plus Code, gets host info, connects as client only, sees video.
- T5: Two users Join empty Room plus Code at same time, both test, first to finish Create becomes host, second becomes guest.
- T6: Host leaves, all guests get `Room closed`, go to title, Name Room Code still filled, no host promotion.
- T7: Guest leaves, room stays, host stays.
- T8: Host network blip, room closes immediately, guests go to title, no grace period.

### Username

- T9: First `Daven` joins, shows as `Daven` above head.
- T10: Second `Daven` joins, shows as `Daven (1)` above head.
- T11: Third `Daven` joins, shows as `Daven (2)`.
- T12: Username input rejects non alphanumeric, rejects over 24 chars.

### Video and Quality

- T13: Host streams High 360p, 480p, 720p, and Low 240p always. Guest on fast connection sees High, guest on slow sees Low.
- T14: Host cycles Quality 360p, 480p, 720p, Auto, video changes.
- T15: Guest Auto drops to 240p when bandwidth is throttled.
- T16: No sync check: guests receive at different times, no sync error shown.

### Peer relay for 240p

- T17: With 4 guests, 2 on Low, host sends Low once to relay peer, relay forwards to other Low guest.
- T18: Relay peer leaves, Low guest gets Low direct from host until new parent assigned, no freeze over 5 seconds.
- T19: High is never relayed, High guest always direct from host.
- T20: Relay parent has max 2 children, max depth 2.

### Audio, mute, hide

- T21: Guest mutes self, others do not hear them, avatar does not highlight.
- T22: Guest unmutes, others hear them, avatar highlights when speaking.
- T23: Host hides a guest, that guest disappears for everyone, no longer receives video, hide is visible to all.
- T24: New room, hide list is cleared, previously hidden user can join new room.

### Modes

- T25: Always landscape: hold phone portrait, see `Rotate to landscape`, no other UI.
- T26: Flat 2D only: video in fixed panel, avatars static images, speaking avatar highlights with border glow.
- T27: Flat 2D only user viewed from immersive: appears sat perfectly still in free seat, no head or hand move.
- T28: Flat immersive touchscreen: left half drag moves, right half drag looks, no buttons conflict.
- T29: Flat immersive PC: WASD moves, mouse drag looks.
- T30: Flat immersive gyro: if device supports gyro, head look works, drag to look overrides.
- T31: VR always immersive: stereo view, head look shows people around, screen stays fixed to front wall.

### Cardboard

- T32: Cardboard landscape, stereo L and R, both eyes show same cinema, same names above heads.
- T33: Cardboard teleport: look at seating spot, press gamepad button, teleport there facing look direction, no smooth walk.
- T34: Cardboard thumbsticks: left stick moves left hand cube on mime wall, right stick moves right hand cube, sticks at rest for 3 seconds, cubes ease back to sides over 1 second.
- T35: Cardboard no thumbsticks: teleport works, hands stay at rest.
- T36: Cardboard no gamepad: hands stay at rest, head look works, no teleport.

### Avatars

- T37: Builder changes head shape, skin, eyes, eyebrows, hair, mouth, nose, all reflect in room.
- T38: Username above head in all modes, white bold, black outline, readable at distance.
- T39: Hand cubes same skin color as face, no fingers, cube shape.

## Performance tests

- P1: Host upload with 6 guests, all on High: measure host upload, CPU, encode time. Should be host High plus Low only in direct mode, plus relay saving in relay mode.
- P2: Host upload with 6 guests, 3 on Low with one relay: host upload should be lower than direct mode by about 500 kbps.
- P3: 240p relay delay: measure extra delay per hop, expect 100 to 200ms per hop with re-encode.
- P4: Slow network: guest in South America or Europe simulation with 200ms RTT and 1 Mbps, should drop to 240p and stay watchable.
- P5: CPU on low device: 2D only mode should use less CPU than immersive mode.

## Edge cases

- E1: User enters Room with spaces or special chars, rejected by input validation.
- E2: Host cancels host test, then retries test, succeeds, becomes host.
- E3: Guest with same Name as host, gets `(1)` suffix, host keeps base name.
- E4: Room Code is shared openly, Room Name is shared openly, anyone with both can join, host hides them if needed.
- E5: Browser without `getDisplayMedia`, test fails, shows cannot host message.

## Acceptance for v1

- Title, Join, Host test, Guest join, Room close, Username suffix, Mute, Hide, Dual stream, 2D only, Landscape, No room list, No host promotion, all pass.
- No text chat code, no file sharing code, no 3D movie code, no account code, no logging code.

## Acceptance for v1.5

- Peer relay tests T17 to T20 pass, automatic, invisible.

## Acceptance for v2

- Immersive and Cardboard tests T28 to T36 pass, WebXR tests pass.
