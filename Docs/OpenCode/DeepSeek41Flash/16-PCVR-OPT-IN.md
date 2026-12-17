# 16 — PC VR opt-in / try-anyway WebXR fallback (2026-12-16)

Lets a desktop user who believes they have PC VR opt in to WebXR even when
automatic detection reports `canVR: false`. If WebXR is missing or session
startup fails, the client stays in the regular immersive drive-in view.

## Behavior

- `#immersive-enter-vr` is now shown on desktop immersive layouts whenever:
  - `active && !isMobileLayout && deviceForm !== 'phone' && !stereoActive &&
    !xrPresenting && !xrForcedFlat`.
- Label logic (`updateXRButton`):
  - `deviceCanVR === true` → `Enter VR` (detected PCVR / headset);
  - `deviceCanVR === false` → `Try PC VR` (manual opt-in attempt).
- Hidden on phones/mobile XR 3DOF devices, hidden while already presenting, and
  hidden under forced-flat test overrides (`?device=flat` or `?xr=off`).
- Clicking `Try PC VR` invokes the same `startXRSession()` path as `Enter VR`:
  - if `navigator.xr.requestSession` exists, it requests
    `immersive-vr` with optional `local-floor`/`bounded-floor` directly, even if
    detection previously said `isSessionSupported('immersive-vr') === false`;
  - if `navigator.xr`/`requestSession` is missing, the request throws/rejects, or
    `renderer.xr.setSession` fails, the catch path ends any partial session,
    resets state, keeps the active regular immersive view/camera/HUD, and flashes
    `Could not start VR. Staying in immersive mode.`;
  - the `Try PC VR` / `Enter VR` button remains available for another attempt.
- App passes `forcedFlat` to Immersive based on
  `deviceInfo.forcedFlat || deviceInfo.xrOff`; `deviceDetect` now also returns
  `xrOff: boolean` from the `?xr=off` override.
- Copy additions: `tryPCVR: 'Try PC VR'`, `xrTryFailed: 'Could not start VR.
  Staying in immersive mode.'`.
- Successful opt-in attempts enter the existing Phase C WebXR path (session rig,
  controllers, sticks, laser menu/seat clicks, confirm, Exit VR) and returning
  from VR lands back in regular immersive mode.

## Verification

- `npm test` in `app/`: **94/94 pass** (added `xrOff` assertion in
  `deviceDetect.test.js`).
- Browser smoke:
  - Desktop host immersive verifies the extra button is visible with label
    `Try PC VR` when `canVR` is false; clicking it with no WebXR available stays
    active in regular immersive mode (`xrPresenting === false`), flashes the
    `Staying in immersive mode` message, and leaves the `Try PC VR` button
    available.
  - Existing mocked PCVR page still verifies `Enter VR` (detected `canVR` path)
    starts WebXR, controllers/menu/sticks/seat clicks/confirm/Exit VR work.
  - Phone immersive verifies the desktop VR button is hidden (`XR 3DOF` shown
    instead).
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced (30 runtime files).
