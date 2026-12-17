# 10 — Immersive drive-in mode: Phase B implementation (2026-12-16)

Phase B adds multiplayer presence to immersive mode: authoritative seat sync,
first-person pose/emote/hand state over the existing unreliable `state`
DataChannel, and remote billboard avatars for both immersive and flat 2D users.
Phase A behavior and the flat 2D room/WebRTC/audio code remain intact.

## Shared protocol/state changes

- **`app/shared/constants.js`** — `STATE` adds `FLAG_EMOTE_SHIFT: 3` and
  `FLAG_EMOTE_MASK: 56` (emote id 0–7 packed into flag bits 3–5).
- **`app/shared/stateFormat.js`** — `encode` now clamps `flags` to `0..63` instead
  of `0..7`; `decode` is unchanged (reads the full flags byte). Updated
  `test/stateFormat.test.js`.
- **New `app/shared/poseState.js`** (loaded in `index.html` before `app.js`) —
  pure codec between app pose objects and state-format entries:
  - slot 0–10; x/z meters ×100 (int16 cm); yaw radians → centidegrees wrapped
    `0..35999`; pitch radians ×1000; hand local x/y ×100 (int8 cm);
  - flags: speaking bit 1, hands bit 2, muted bit 4, emote id bits 3–5;
  - `encodeFlags/decodeFlags`, `yawToCode`, `toEntry`, `fromEntry`.
  - `test/poseState.test.js` covers flag packing, round-trip through
    `stateFormat`, yaw wrapping, and clamping/defaults.
- **`app/shared/immersiveRules.js`** — adds deterministic `STANDING_SPOTS` /
  `standingSpot(slot)` for frozen standing users (slot 0 host at `(0, 9.6)`;
  guest slots 1–5 and 6–10 in two rows behind the seats at x `-6..6`, z `8.3` /
  `10.9`). Tested in `immersiveRules.test.js`.

## Presence and seat sync (control DataChannel)

- Peer objects gain `worldSeat` (0 = standing, 1–10 = physical seat) independent
  of the server-assigned `seat` used for identity/hide checks and pose slots.
  Initial `worldSeat` falls back to the server seat for guests (so 2D guests
  appear seated in their assigned seats) and 0 for the host; explicit
  `worldSeat: 0` is preserved.
- **Guest → host** JSON control messages:
  - `{ t: 'mode', mode: '2d' | 'immersive' | 'vr' }` on entering/exiting
    immersive and in the initial presence snapshot when the control channel opens.
  - `{ t: 'seat', seat: 0..10 }` on sit/stand and in the initial snapshot.
  - Existing `{ t: 'avatar' }` still sent on channel open.
- **Host → guest** additions:
  - `{ t: 'seat-ack', seat }` on accepted seat requests.
  - `{ t: 'seat-denied', seat }` when another peer already occupies the seat.
  - Host roster broadcasts (existing `{ t: 'roster', peers }`) now include each
    peer's `mode` and `worldSeat`; guests normalize/preserve explicit 0.
- Host is authoritative for seats: `handleGuestSeat` rejects seats held by any
  other peer (including the host), accepts 0 (standing), updates
  `peer.worldSeat`, acks, updates local seat visuals, and rebroadcasts roster.
- Guests sit optimistically (immediate local camera move) after checking known
  occupancy; a host `seat-denied` calls `Immersive.standUp()`, sends seat 0, and
  flashes `Seat taken`. Guests preserve their own local `mode`/`worldSeat` when
  applying roster snapshots (remote peers' fields are taken from the roster).
- Host local enter/exit/sit/stand updates its own peer `mode`/`worldSeat` and
  broadcasts roster. Guests on control open (and on enter/exit) send presence.
- `applyRosterSnapshot` prunes cached remote poses for slots no longer present;
  `removePeer` deletes that peer's cached pose. Host-side/guest-side
  `renderRoster` updates occupied seat colors and pushes remote actors.

## Pose snapshots (unreliable `state` DataChannel)

- `setupStateChannel` sets `binaryType = 'arraybuffer'` and decodes packets with
  `stateFormat`; Blob payloads are accepted via `arrayBuffer()` fallback.
- **Pose loop** (`startPoseLoop` in host/guest room entry, stopped in
  `closeAllPeers`) ticks every **80ms (~12.5 Hz)**:
  - Host tick: builds one snapshot containing its own pose (live `Immersive.getPose()`
    when immersive, otherwise frozen default seat/standing pose) plus every guest
    entry (latest pose received from immersive guests, or frozen default pose for
    2D guests); overrides the speaking flag from host-side speaking meters; encodes
    once and sends over every open host-side `state` DataChannel, skipping channels
    with >16 KB buffered.
  - Guest tick: while immersive is active, encodes a single self-slot entry from
    `Immersive.getPose()` and sends it to the host over the guest→host `state`
    channel (skips if >16 KB buffered).
- Host `onmessage`: accepts only the entry whose `slot` matches that guest's
  server-assigned slot, stores it in `state.remotePosesBySlot`, pushes actors.
- Guest `onmessage`: replaces the cached map from the host snapshot (slots 0–10)
  and pushes remote actors. Snapshots include host and all guests; self is ignored
  for rendering.
- Poses are droppable by design; no error path when channel/buffer unavailable.

## Remote avatar rendering (`immersive.js`)

- New `Immersive.setRemoteUsers(users)` / `Immersive.getPose()` APIs. App builds
  remote users from roster peers (excluding self) and their cached/default poses:
  - **Avatar quad** (updated after Phase B, see
    [11-IMMERSIVE-INTERACTION-POLISH.md](11-IMMERSIVE-INTERACTION-POLISH.md)):
    originally a camera-facing `THREE.Sprite`; now a yaw-facing `PlaneGeometry`
    canvas drawn with existing `Avatar.drawImmersiveAvatar` (128×160 canvas),
    scaled 0.8 aspect, plus five stacked gray `BackSide` backface quads for the
    back view and side border thickness. Seated (worldSeat > 0) avatars are
    smaller/lower, standing avatars taller. Avatar changes redraw via sanitized
    avatar JSON comparison; static drawn hands hide during emotes and for VR
    peers.
  - **Username label**: separate canvas sprite above the head, dark rounded-ish
    plate, white bold text, border turns accent blue when speaking; emote name
    appended (`Name - Cheer`) while an emote is active.
  - **Speaking glow**: additive radial-gradient glow sprite behind avatar plus
    brighter avatar tint when `state.speaking` or pose speaking flag is true.
  - **Hand/emote state**: two skin-colored cube meshes positioned from decoded
    remote camera-local hand x/y mapped into world via the remote yaw (right/up/
    forward basis) and eye height (seated 1.32 / standing 1.68); shown while
    `hands` or `emoteId` active (hidden for 2D actors), scaled larger for scared.
    Positions update from pose snapshots; hidden at rest.
  - **2D-only users** (updated after Phase B, see
    [12-FLAT-SPECTATORS-REMOTE-HANDS-MOBILE-VR.md](12-FLAT-SPECTATORS-REMOTE-HANDS-MOBILE-VR.md)):
    mode `2d` now renders frozen standing in an 11-spot line along the back
    boundary (`flatSpot(slot)`, `z = 16`, outside `WALK_BOUNDS.maxZ = 14.5`), with
    no hand/emote animation and no seat occupancy even if stale pose/worldSeat
    data exists. Exiting immersive flips the user to mode 2d and removes their
    pose cache on the host.
  - **Smoothing**: actor x/z/yaw lerp toward snapshot targets in the render loop
    (`1 - exp(-dt*12)`); debug `getState().remoteUsers` exposes target values,
    mode/frozen/seated/worldSeat, speaking, emote key/id, hands and hand coords,
    label text; `getState().remoteCount` added.
  - Actors removed when absent from `setRemoteUsers`; textures/materials/group
    disposed. `exitImmersive`/`resetImmersiveSession` clear actors; re-entering
    repopulates from current roster/poses.
- Host pose loop and guest pose snapshots include `hands`/`emoteId` from
  `Immersive.getPose()` (hand cube x/y and active emote), so remote emote
  gestures and speaking glow appear for other clients in both directions.

## Verification

- `npm test` in `app/`: **84/84 pass** (81 + 3 `poseState` tests).
- `node test-support/browserSmoke.js` passes all Phase A checks plus Phase B:
  - host/guest re-enter immersive; presence control sync shows each other's
    remote avatar with correct mode/seat/label/position (guest seated in seat 2,
    host standing with `Daven` label);
  - guest stand -> host sees `worldSeat 0`/not seated; guest sits seat 2 again ->
    host sees seat 2; host sits seat 10 -> guest sees host seated in seat 10;
    both stand -> both observers update;
  - guest moves with `W`: host remote actor x/z follows guest's pose snapshot over
    the unreliable state channel; guest emote `1` -> host remote actor shows
    `emote: 'wave'`, `hands: true`, `emoteId: 1`;
  - host moves with `W`: guest remote actor follows host snapshot; host emote `2`
    -> guest remote actor shows `emote: 'clap'`, `hands: true`, `emoteId: 2`;
  - guest exits immersive -> host remote actor becomes `mode: '2d'`,
    `frozen: true`, no emote/hands; host exit clears actors.
- Note: browser smoke calls `Page.bringToFront` before immersive sections because
  background CDP tabs throttle/pause `requestAnimationFrame` and timers.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced (includes new
  `shared/poseState.js`).

## Still pending (Phase C)

- WebXR `immersive-vr` stereo session, controller laser pointer in menu with
  right trigger click, left stick move / right stick turn, left controller Y
  menu toggle, VR hand cubes following controllers when present, and wiring VR
  thumbsticks through saved deadzones. Cardboard gyro/teleport remain later v2.
