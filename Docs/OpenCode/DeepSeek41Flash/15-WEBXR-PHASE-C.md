# 15 — Phase C WebXR session, controllers, and VR laser menu (2026-12-16)

Implements real WebXR `immersive-vr` support on top of the existing immersive
drive-in scene. Headsets remain immersive-only (`state.vrOnly`), but a browser
WebXR session is started only from the user-gesture `Enter VR` button.

## Session entry / rendering (`immersive.js`)

- New HUD button `#immersive-enter-vr` (`Enter VR`) in the immersive top actions:
  - Visible only when `active`, device detection reports `canVR` (not
    `?device=flat`), `deviceForm !== 'phone'`, not already in XR/stereo, and
    `navigator.xr.requestSession` exists.
  - Hidden on phones (phones use the opt-in 3DOF stereo/gyro mode), hidden during
    an XR session, updated by `setPanel`/`enter`/device detection.
- **Camera rig:** buildScene creates `xrRig` (`THREE.Group`) at scene root and
  parents the main camera under it (identity transform in non-XR mode). The
  existing first-person camera/children continue to work unchanged outside XR.
  In XR, the rig carries world headset position/heading while WebXR supplies the
  per-view headset pose (local-floor reference space).
- **Animation loop:** switched from custom `requestAnimationFrame` to
  `renderer.setAnimationLoop(renderFrame)`, so the same update/render callback
  runs both as the normal browser loop and as the WebXR per-frame callback (Three
  r128 `WebXRManager`). Exiting immersive calls `renderer.setAnimationLoop(null)`.
- `renderer.xr.enabled = true`, reference space type `local-floor`.
- `startXRSession()`:
  - calls `navigator.xr.requestSession('immersive-vr', { optionalFeatures:
    ['local-floor', 'bounded-floor'] })` directly from the button click;
  - sets `xrRig.position` to the current player floor x/z and `xrRig.rotation.y =
    yaw`, adds a session `end` listener after `renderer.xr.setSession(session)`
    starts (so WebXRManager cleanup runs first), marks `xrPresenting`, updates
    hand/button visibility, hides the VR menu, marks activity;
  - request failure/denial restores flat immersive state and flashes
    `WebXR is not available here`.
- **Session end / cleanup (`handleXRSessionEnded`):** computes world headset yaw/
  pitch from the last XR camera orientation, restores the non-XR camera to the
  rig x/z with standing eye height 1.68 (or seat eye height if seated), resets the
  rig to identity, hides controllers/menu/pointer, clears connected controller
  records, restores hand visibility, updates `Enter VR` button, and leaves the
  normal flat immersive canvas active. `exit()` / leaving the room ends an active
  XR session and performs cleanup.
- **Pose sync in XR (`getPose`):** when presenting, sends world head x/z and
  headset-derived yaw/pitch via `getPose` (camera world position/direction);
  hand x/y come from left/right XR controller positions transformed into camera-
  local space when connected (otherwise the rest hand coords), with `hands` true
  when controllers are present, so remote VR avatars' hand cubes follow
  controller positions through the existing pose codec.

## Controllers, movement, and hand cubes

- Controllers are acquired from `renderer.xr.getController(0/1)`, added under
  `xrRig`, and wired to `connected`, `disconnected`, `selectstart`, and
  `selectend` events. `connected` reads `event.data.handedness` (fallback index 0
  left, index 1 right; avoids duplicate handedness) and `gamepad` input source.
- Each controller has a skin-colored cube (`0.06m`, shared `handMaterial` so avatar
  changes recolor it) and a laser line (0..-1 local Z, scaled to distance). Camera-
  attached rest hands are hidden per hand while that XR controller is connected,
  restored when it disconnects / session ends; with no controllers connected the
  normal camera rest hand cubes remain (`updateXRHandVisibility`).
- **Left stick move:** polling XR gamepads (`pollXRControllers`) reads thumbstick
  axes (uses axes 2/3 when present/non-zero, else 0/1) into `rec.stickX/Y`;
  `updateControls` applies `Prefs.applyDeadzone(..., moveDeadzone)` and passes
  forward/strafe to `applyMoveInput`. In XR, movement follows the headset's
  world-forward direction projected to XZ, moves `xrRig` x/z within
  `Rules.WALK_BOUNDS`, and keeps rig y=0. Seated users do not move.
- **Right stick turn left/right:** `updateControls` applies
  `Prefs.applyDeadzone(..., lookDeadzone)` to right-stick x and rotates
  `yaw`/`xrRig.rotation.y` left/right (no pitch change; headset gives look).
- `pollGamepad()` skips `navigator.getGamepads()` while XR is presenting so flat
  gamepad polling does not conflict with XR controllers.
- Mouse/keyboard/touch paths remain non-XR only.
- Debug `getState()` adds `xrSupported`, `xrButtonVisible`, `xrPresenting`,
  `xrSessionActive`, `xrDeviceCanVR`, `xrDeviceForm`, `xrControllers` connected
  flags, `xrRig` transform, `xrLaserVisible`, `xrPointerVisible`,
  `xrHandCubesVisible`, `vrMenuOpen`, `vrMenuHover`, `vrMenuButtons` (action/
  label/rect), and `vrConfirmActive`.

## In-headset VR menu + laser pointer

- A camera-attached canvas-textured `PlaneGeometry` (`1.28×0.8m` at local
  `(0,-0.05,-1.55)`, `depthTest:false`) is created in `createVRMenuMesh` and
  hidden outside an XR session. A world-space white pointer dot sphere marks the
  menu hit point.
- **Left controller `Y`** (`buttons[5]` edge when handedness left) toggles the
  menu popup (`toggleVRMenu`); ignored while a confirm dialog is active. The menu
  is closed on session end/start.
- **Right controller laser pointer:** each XR frame `updateXRMenuAndLaser` casts
  from the right controller target-ray pose (`origin` at controller matrixWorld,
  direction local `-Z`). When menu is open it raycasts `vrMenuMesh`, maps hit UV to
  canvas pixels, finds the hovered button, updates `vrMenuHover` (redraws/highlights
  the button), shows the pointer dot at the hit point, shortens the laser to hit
  distance and colors it amber; otherwise the laser remains 4.5m at accent blue.
- **Right trigger select:** `selectstart` on the right controller
  (`onXRControllerSelectStart`) calls `handleXRSelect`: if menu is open it
  activates the hovered menu button; if closed it raycasts seats/ground with the
  same `clickRaycastWithRaycaster` seat logic (authoritative seat requests via
  `onSeatRequest`, `sitAt`, `onSeatChange`, status/flash).
- **Menu buttons (`buildVRMenuButtons`):** two-column grid on 1024×640 canvas.
  Guest: Mic, Leave, [Stand up while seated], [Flat 2D only if not VR-only],
  Exit VR, Close. Host adds Privacy, Quality, optional Switch camera, Stop
  sharing. Includes Close; `Exit VR` calls `endXRSession()`; `Stand up` calls
  `standUp()` and closes menu; other actions fire the existing `onAction`
  callback so labels stay synced with flat controls via `setPanel` redraw.
  Menu also includes `Stand up` for VR-only users so seated VR players can leave
  their seat and move.
- **VR confirm dialog:** `showVRConfirm(text)` / `clearVRConfirm()` draw a
  Confirm panel with wrapped message and YES/NO laser buttons. App
  `requestHostConfirm` forwards host Leave/Stop sharing text to
  `Immersive.showVRConfirm`; `onConfirmYes`/`onConfirmNo` call
  `clearVRConfirm`; new Immersive callback `onVRConfirm(yes)` invokes
  `onConfirmYes`/`onConfirmNo` respectively.
- Touchscreen HUD/settings DOM stays for non-XR; in XR all menu interaction is
  available through the controller laser and sticks.

## Testing

- `npm test`: **94/94 pass**.
- Browser smoke extends the mocked VR headset page with a full fake WebXR
  implementation (`XRWebGLLayer`, fake session with render-state/reference-space/
  rAF/end events, fake viewer pose projection matrices + eye pose at y=1.6, fake
  input sources with gamepads and target-ray pose matrices, left/right controller
  poses, stick/button/select helpers). It verifies:
  - `Enter VR` button visible with text `Enter VR`, clicking starts XR session
    (`xrPresenting`/`xrSessionActive` true, button hides);
  - adding left/right controllers connects them and shows both hand cubes;
  - left controller Y toggles `vrMenuOpen` open then closed;
  - menu open includes `stand`; aiming right controller ray at Stand up button
    yields `vrMenuHover === 'stand'`, pointer dot/laser visible, right trigger
    click stands up (`seat 0`) and closes menu;
  - menu closed + right trigger ray at seat clickbox sits in seat 2;
  - `standUp()` then left stick moves `xrRig` forward; right stick turns yaw;
  - menu Close/Exit VR buttons hover/click via laser; synthetic VR confirm dialog
    shows NO button, laser click NO clears confirm and returns to menu; clicking
    Exit VR ends session (`xrPresenting`/`xrSessionActive` false) while flat
    immersive remains active.
  - Existing phone 3DOF, desktop, device detection, and flat checks still pass.
- Real headset manual verification (Quest/Pico/Steam Frame/Vision Pro) is still
  needed for controller profiles, local-floor height, and WebXR input sources.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced (30 runtime files).
