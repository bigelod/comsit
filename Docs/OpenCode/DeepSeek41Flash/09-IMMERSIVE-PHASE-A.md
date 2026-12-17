# 09 — Immersive drive-in mode: Phase A implementation (2026-12-16)

Phase A of the v2 immersive plan is implemented in `app/` and verified. The flat
2D room/WebRTC/audio layer is unchanged; immersive mode is an overlay on top of the
active room that renders the same host/guest video on a 3D drive-in screen.

## Files

- **New `app/public/vendor/three.min.js`** — Three.js r128 UMD/mit minified build
  (603,445 bytes), vendored locally. Served statically; no CDN, no build step, CSP
  stays `script-src 'self'`.
- **New `app/public/immersive.js`** — WebGL scene, drive-in screen, seat meshes,
  first-person hands/emotes, HUD/options panel, PC/touch/gamepad input, window
  fullscreen, and the `window.ComsitImmersive` API.
- **New `app/shared/controlPrefs.js`** — separate saved deadzone preferences under
  `localStorage` key `comsit.controls.v1` (`{ moveDeadzone, lookDeadzone }`, each
  clamped 0–0.9, default 0.2) plus radial `applyDeadzone(x, y, dz)`.
- **New `app/shared/immersiveRules.js`** — key/name/blocking emote definitions,
  Xbox standard gamepad button constants and D-pad emote map, 2×5 seat layout
  (`SEATS`, ids 1–10), `normalizeSeat`, and `detectVrOnly(xr)`.
- **Changed `app/public/index.html`** — title-screen `Controller deadzones`
  `<details>` sliders; `Immersive theater` buttons in host/guest stage actions;
  `#immersive` overlay markup (canvas, touch surface, HUD, emote picker, reticle,
  virtual stick, options panel); new script tags.
- **Changed `app/public/styles.css`** — deadzone prefs and immersive HUD/panel/
  stick/emote styles; HUD idle fade transition; removed in flat mode unaffected.
- **Changed `app/public/ui.js`** — initial copy texts for new controls, deadzone
  slider handlers (save immediately to `comsit.controls.v1` + refresh immersive
  prefs, independent of Remember username/avatar), immersion-button label/visibility
  helpers.
- **Changed `app/public/app.js`** — room integration (`enterImmersive`,
  `exitImmersive`, seat request/change, panel label sync, flat action mirroring),
  VR-only auto-entry/escape lock, guest paused status forwarding, teardown/reset.
- **Changed `app/shared/copy.js`** — new immutable UI strings.
- **New tests** — `test/controlPrefs.test.js` (3) and `test/immersiveRules.test.js`
  (4); browser smoke extended.

## Rendering / scene

- `Immersive.enter({ role, avatar, videoElement, localSeat, vrOnly, mobile,
  initialStatus, occupiedSeats })` lazily builds the Three.js scene on first use
  (renderer created only when entering immersive; flat mode does not render 3D).
- Drive-in scene: night sky/stars/moon, asphalt parking lot with painted lines,
  large screen frame + posts + roof/base beams at `z = -18`, low fence in back,
  2 rows × 5 low-poly seats facing `-Z`, first-person camera (FOV 70, near 0.05,
  position `(0, 1.68, 9.6)` standing).
- Screen uses `THREE.VideoTexture` on `#preview` (host) or `#guest-video` (guest).
  If no stream is ready, a canvas placeholder texture shows `comsit drive-in /
  Waiting for host video`; once the video has data the texture swaps in
  automatically. Host/guest WebRTC/audio elements stay untouched underneath.
- If WebGL/Three.js is unavailable, `enter` returns false, the overlay stays
  hidden, and the room status shows `Immersive mode needs WebGL in this browser.`
- Render loop uses `requestAnimationFrame`; it starts on enter and stops on exit.
  Background tabs pause rAF naturally; browser smoke calls `Page.bringToFront`
  before immersive sections.

## Seats and first-person movement

- Seat ids 1–10 map to row 1 (left→right 1–5) and row 2 (6–10) with x spacing 2.3m.
- Seat click targets are raycastable boxes; clicking/tapping an accepted seat sits
  there (`Immersive.sitAt`) and asks the app via `onSeatRequest` (rejects seats
  currently held by another peer; flashes `Seat taken`). While seated movement is
  disabled and the camera sits at eye height 1.32 facing the screen; `Stand` HUD
  button (or center/ground click while seated via gamepad A/pointer) stands up
  behind the seat at eye height 1.68 and calls `onSeatChange(0)`. Clicking another
  free seat while seated moves there. Seat colors show self (blue), other occupied
  (muted red), free (slate).
- **Interim occupancy:** Phase A derives occupied seats from other roster peers'
  server-assigned `seat` numbers and keeps the local chosen seat in app state
  (`state.immersiveSeat`). This is local-only until Phase B presence sync; it is
  not yet broadcast.
- PC: `WASD` (plus arrow keys) moves along camera yaw, speed 4.4 m/s, clamped to
  `x ±11.5`, `z -4.5..14.5`. Mouse drag anywhere on the touch surface looks
  (sensitivity 0.0026 rad/px); pitch clamped ±1.12 rad. No pointer lock is used;
  a short click (moved < 6px) raycasts at the cursor position to sit/stand.
- Phone: touch on left half starts a virtual thumbstick under the finger (radius
  58px, appears immediately, knob follows clamped); touch on right half drags to
  look (sensitivity 0.0042 rad/px). Taps (< 8px move) raycast at touch position to
  sit/tap seats. Multi-touch allows stick + look together.
- Gamepad support runs **only inside the immersive render loop**; flat 2D never
  calls `navigator.getGamepads()` (browser smoke asserts 0 calls while flat with
  stick/A held). First connected standard gamepad:
  - left stick move, right stick look, both through radial deadzones from saved
    control prefs (`applyDeadzone`);
  - `A` clicks center raycast (seats/ground);
  - D-pad emotes 1–4 clockwise with `left = 1 wave hello`, `up = 2 clap`,
    `right = 3 cheer`, `down = 4 scared`;
  - `START` opens the options panel; `Y` toggles window fullscreen.

## Emotes and hands

- Two first-person hand cubes in the user's avatar skin color are children of the
  camera (rest positions left/right low in view). Keys `1`–`4` or the top Emotes
  picker trigger one-shot animations:
  1. `Wave hello` — right hand raises and waves.
  2. `Clap` — both hands meet/release repeatedly.
  3. `Cheer` — both hands up with bounce.
  4. `Scared` — both hand cubes scale to 4× and move to camera-local
     `(±0.27, 0, -0.42)` covering the full FOV; during the 3s emote movement, look,
     drag and seat clicks are blocked (matching the VR eye-cover requirement).
- Emotes replace each other immediately (pressing another key cancels scared).
  Animation duration 2.4s for 1–3, 3s for 4. `onEmote` callback is fired for future
  Phase B presence broadcast.

## HUD, options, fullscreen

- HUD top bar shows status pill (Standing / Seated in seat N / host paused on
  guests), top icons: `Emotes`, `Fullscreen`, `Options`, conditional `Stand`,
  `Flat 2D` exit. Bottom hint describes desktop or touch controls.
- HUD fades after 4s without any input activity (CSS 2s opacity fade), returns
  immediately on keyboard/mouse/touch/gamepad activity; it does not fade while
  options are open, the emote picker is open, the confirm dialog is open, or the
  scene is covered by scared hands. While keys/sticks/touch are held, activity is
  refreshed each frame so the HUD stays visible.
- Options panel is pinned, never auto-hides, and mirrors the flat controls through
  app callbacks: mic toggle, host privacy toggle, host quality cycle, host camera
  switch (when camera-capturing), host stop sharing, leave (host leaves via the
  existing YES/NO confirm dialog; guests leave immediately), and `Flat 2D` exit
  (hidden for VR-only). Labels stay synchronized with the flat buttons.
- PC: `E` opens/closes options. `X` in the panel closes it. Top options icon opens
  if closed; on phone it does not close the panel (X is the only close there).
  Confirm dialogs remain above the overlay and block immersive movement/input while
  open (`isModalOpen` callback).
- Fullscreen targets `document.documentElement.requestFullscreen()` (whole app
  window) — never `#preview` or `#guest-video`; `F`, gamepad `Y`, and the top
  Fullscreen icon toggle it; label flips to `Exit fullscreen` on fullscreenchange.
- Exiting immersive hides the overlay/removes `body.in-immersive` and keeps the
  room/WebRTC/audio session mounted and playing; flat controls return.

## Saved deadzone preferences

- Title-screen `Controller deadzones` panel has range sliders for Movement
  deadzone and Look / turn deadzone (`0`–`0.9`, step `0.05`, live `%` labels).
- Stored under separate key `comsit.controls.v1`; unchecking
  `Remember username and avatar` clears only `comsit.prefs.v1`, never the controls
  key. Reload restores sliders and immersive prefs. Browser smoke verifies 0.45 /
  0.65 save, survive remember opt-out, and restore on reload.

## VR behavior (Phase A groundwork)

- `detectVrOnly(navigator.xr)` checks `isSessionSupported('immersive-vr')` on load.
  If true: adds `body.vr-device`, hides flat `Immersive theater` buttons, and
  auto-enters the 3D immersive view when a room is joined/created (or immediately
  if already in a room). The HUD exit button, panel `Flat 2D` button, and app-level
  exit request all refuse leaving and flash `VR is always immersive`.
- Actual WebXR session/stereo rendering, controller laser-pointer/trigger/left-Y
  behaviors and physical thumbsticks are Phase C.

## Phase B/C still pending

- Phase B was implemented after this document — see
  [10-IMMERSIVE-PHASE-B.md](10-IMMERSIVE-PHASE-B.md) (presence/seat sync, pose
  snapshots over `state`, remote avatars, frozen 2D users, host-authoritative
  seat validation).
- Phase C: WebXR `immersive-vr` session rendering stereo, controller input (laser
  pointer in menu with right trigger, left stick move, right stick turn, left
  controller Y toggle menu, hand cubes following controllers when present), VR
  deadzones wired through `controlPrefs`.

## Verification

- `npm test` in `app/`: **81/81 pass** (74 previous + 3 `controlPrefs` + 4
  `immersiveRules`).
- `node test-support/browserSmoke.js` passes all existing checks plus:
  - desktop host immersive WebGL scene/seats/video texture on `#preview`;
  - `E` opens panel pinned for >4s, labels/actions mirror flat (quality, mic,
    stop-sharing YES/NO), `X` closes; HUD fades and returns on input;
  - projected seat click -> sit -> stand; gamepad A center click -> sit;
  - WASD movement, mouse drag look;
  - keys 1/4 wave & scared; scared blocks movement/look then clears;
  - gamepad sticks (deadzone applied), D-pad left wave, START opens panel, `Y` and
    `F` fullscreen request on `documentElement`;
  - flat mode ignores gamepad polling; exit keeps room/preview stream alive;
  - guest immersive uses `#guest-video`, guest-only panel actions;
  - phone immersive: HUD fade/wake, left virtual stick + movement, tap seat/stand,
    right drag look, emote picker, options X-only close, fullscreen icon, exit;
  - mocked VR device auto-enters immersive, hides flat/Menu exits, refuses exit;
  - deadzone prefs save/restore separately from Remember opt-out.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced with new/changed runtime
  files (including `public/vendor/three.min.js`, `public/immersive.js`,
  `shared/controlPrefs.js`, `shared/immersiveRules.js`).
