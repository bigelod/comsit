# 14 — Mobile opt-in XR 3DOF stereo + gyro head look (2026-12-16)

Added a mobile-only opt-in `XR 3DOF` mode (Cardboard-style side-by-side stereo
rendering + gyroscope head look). It is not forced; phones remain flat/touch
immersive by default and can opt in only when `DeviceOrientationEvent` is
available in a secure context.

## UI / opt-in (`index.html`, `styles.css`, `copy.js`, `immersive.js`)

- New HUD button `#immersive-gyro-toggle` in the immersive top actions:
  - Visible only when `active && isMobileLayout && !vrOnly &&
    supportsGyroOrientation()`.
  - Label starts `XR 3DOF`; toggles to `Exit XR` while active, with
    `aria-pressed`.
  - Hidden on desktop (verified in browser smoke) and VR-only sessions.
- `supportsGyroOrientation()` requires `window.DeviceOrientationEvent` (or
  `ondeviceorientation`) and a secure context (`isSecureContext !== false`).
- Clicking:
  - If `DeviceOrientationEvent.requestPermission` exists (iOS 13+), calls it from
    the click gesture; `granted` enters mode, denied/rejected flashes
    `Gyroscope permission denied`.
  - Otherwise starts directly (Android Chrome-style).
  - If no `deviceorientation` event arrives within 3 seconds, automatically
    leaves XR mode and flashes `Gyroscope not available`.
- Copy additions: `xrMode: 'XR 3DOF'`, `xrModeExit: 'Exit XR'`,
  `xrModeOn: 'XR 3DOF mode on'`, `gyroDenied`, `gyroUnavailable`.

## Stereo rendering (`immersive.js`)

- Two `PerspectiveCamera`s (`stereoLeftCam`, `stereoRightCam`) share the scene and
  copy the main camera quaternion; each eye is offset ±IPD/2 (`IPD = 0.062m`)
  along the camera's right vector from the main camera quaternion (works with
  roll).
- `renderStereoFrame()`:
  - clears once, then uses `renderer.setScissorTest(true)` with left/right half
    viewports/scissors (`halfW = floor(w/2)`), rendering left eye then right eye
    for side-by-side stereo;
  - updates both eye aspect ratios to `(w/2)/h` on enable and resize;
  - restores full viewport, scissor test off, and previous `autoClear` after.
- Normal non-stereo frames explicitly reset viewport/scissor before rendering.
- `getState()` adds `roll`, `stereoActive`, `gyroActive`, `gyroSupported`,
  `gyroToggleVisible`.

## Gyro head look (`immersive.js`)

- Uses the Three.js DeviceOrientationControls quaternion mapping:
  `euler.set(beta, alpha, -gamma, 'YXZ')`, multiply by -90° X, multiply by
  screen-orientation rotation around Z (screen.orientation.angle or
  window.orientation).
- Relative calibration: first orientation event stores inverse reference
  quaternion + current camera base quaternion (yaw/pitch); subsequent events
  compute relative device rotation applied to base, so enabling XR while facing
  the screen keeps the current forward heading.
- Extracts `YXZ` Euler → updates `yaw`, `pitch` clamped ±1.12 rad, and `roll`
  clamped ±1.2 rad; `syncCameraRotation()` now sets `camera.rotation.z = roll`.
- Touchscreen/right-stick/mouse look still works in XR mode by adjusting
  `gyroYawOffset`/`gyroPitchOffset` in addition to immediate yaw/pitch; head
  tracking applies offsets on subsequent orientation events. Left-side touch
  stick and gamepad movement keep using current head yaw. So users without a
  gamepad can still use the touchscreen, and gamepad users keep all controls.
- Disabling XR mode / exiting immersive / entering a new session removes the
  `deviceorientation` listener, clears timers, resets offsets and roll to 0,
  updates button label, and returns to normal single-view rendering.
- `body.in-xr-stereo` class is toggled while active (reserved for future styling).

## Verification

- `npm test` in `app/`: **94/94 pass**.
- Browser smoke additions:
  - desktop immersive host verifies `#immersive-gyro-toggle` stays hidden;
  - phone re-enters immersive, button visible with text `XR 3DOF`;
  - clicking enables `stereoActive: true, gyroActive: true`, label `Exit XR`;
  - two synthetic `deviceorientation` events (first calibrates, second changes
    alpha/beta/gamma) change camera yaw/pitch/roll;
  - clicking toggle exits stereo/gyro and restores label `XR 3DOF`; phone exits
    immersive afterward as before.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced.
