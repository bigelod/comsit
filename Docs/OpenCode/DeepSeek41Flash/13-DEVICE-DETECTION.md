# 13 — Unified device detection (2026-12-16)

Implemented the useful, non-conflicting parts of `Docs/MetaAI/DETECT-STANDALONE.md`
in one shared module while keeping comsit's active product rule: **true
headsets are always immersive; phones/desktops remain optional**, and
`?device=flat` is the manual escape hatch for testing.

## New `app/shared/deviceDetect.js`

UMD module loaded before `media.js` in `index.html`.

### `detectDevice(options)` → Promise<info>

Returns:

```
{
  form: 'standalone-vr' | 'headset' | 'phone' | 'desktop',
  brand: 'quest' | 'pico' | 'steam-frame' | 'vision-pro' | null,
  model: string,
  canVR: boolean,
  canAR: boolean,
  hasVRToken: boolean,
  ua: string,
  // comsit extras for overrides/debug:
  forcedFlat: boolean,
  overridden: boolean,
  override: string | null,
  realForm: string
}
```

- **No direct global-only assumptions:** options/env may inject `userAgent`,
  `xr`, `userAgentData`, `maxTouchPoints`, `platform`, `search`, `sessionStorage`
  and `navigator` for unit tests; defaults read browser globals.
- **Client Hints:** calls `navigator.userAgentData.getHighEntropyValues(['model',
  'platform', 'platformVersion'])` when available; missing, sync-throwing, or
  rejecting hints resolve to null and never fail detection.
- **Pico-first brand order:** checks `/pico/` before `/quest|oculus/` so Pico UAs
  containing `OculusBrowser/7.0` and `like Quest` map to `brand: 'pico'`, not
  Quest. Then `vision pro|visionos`, then `steam frame|steamframe`.
- **Best-effort model extraction:** Quest 2/3/3S/Pro, PICO 4 Ultra/PICO 4/Pico
  Neo3, Apple Vision Pro, Steam Frame, falling back to Client Hints model/empty.
- **Capability first:** checks `navigator.xr.isSessionSupported('immersive-vr')`
  and `'immersive-ar'` separately, both guarded with sync try/catch + Promise
  `.catch`; missing/throwing/rejecting XR produces `canVR: false`, `canAR: false`.
- **Form classification:**
  1. brand `quest`/`pico` → `standalone-vr` (even if `canVR` is false);
  2. `canVR && !mobile` → `headset`;
  3. mobile UA → `phone`;
  4. otherwise `desktop`;
  5. Android XR exception: `phone` + `canVR` + (`hasVRToken` or UA/model contains
     `xr` or known brand) → `headset`.
- **Mobile detection** (`isMobileLike()`): UA Android/iPhone/iPad/iPod/Mobile,
  Client Hint `mobile`, or Macintosh with `maxTouchPoints > 1`. `media.js`
  `isMobileLike()` now delegates to this module, so there is only one UA/mobile
  detector (camera capture, portrait gate, device detection all agree).
- `hasVRToken = /\bvr\b/i.test(ua)`.

### URL/session overrides

- Query params read + persisted in `sessionStorage` for the tab:
  - `?device=auto|flat|quest|pico|headset|standalone-vr|phone|desktop`
  - `?xr=off` forces `canVR=false`/`canAR=false`; `?xr=on|auto` clears it.
  - `?device=auto` clears the persistent device override.
  - `?device=flat` keeps real detected form/brand but sets `forcedFlat: true`
    (used by comsit to opt out of VR-only mode for testing/mis-detects).
  - `?device=quest|pico` sets form/brand/model consistently; other device overrides
    set form/brand as documented.
  - Overrides log via `console.info('[detect] override ...')`.
- `isDebugRequested()` detects `?debug=device`.
- `isImmersiveOnly(info)` implements comsit's active rule: true only when
  `!forcedFlat && (form === 'standalone-vr' || form === 'headset')`.

### `app.js` integration

- Added `DeviceDetect` import; removed old `ImmersiveRules.detectVrOnly` /
  `isVrHeadsetUserAgent` (and their UA regexes) from `immersiveRules.js` so there
  is one detector.
- Startup runs `setupDeviceDetection()`:
  - `refreshDeviceDetection()` resolves `detectDevice()`, stores
    `state.deviceInfo`, sets `state.vrOnly = DeviceDetect.isImmersiveOnly(info)`,
    toggles `body.vr-device`, updates flat/immersive button visibility, updates
    local presence/panel if immersive, and auto-enters immersive when `vrOnly`
    and in a room.
  - Attaches `navigator.xr.addEventListener('devicechange', ...)` when present to
    re-run detection without requesting an XR session.
  - `?debug=device` prints the human summary + full detection object to console and
    shows a fixed bottom-left `#device-debug-badge` (`form / brand / canVR / override`).
- `Media.isMobileDevice()` now flows through `deviceDetect.isMobileLike()`,
  so all device branching shares one detector.
- Kept `pages` flat fallback if detection fails: `detectDevice` catch returns a
  safe desktop object with `canVR: false`.

## Tests

- New `app/test/deviceDetect.test.js` covers:
  - Pico UA (with `OculusBrowser/7.0` + `like Quest`) → `brand: pico`,
    `form: standalone-vr`, model `PICO 4 Ultra`;
  - Quest UA → `brand: quest`, model `Quest 2`;
  - Android phone with `canVR: true` still `form: phone`, not immersive-only;
  - unknown desktop `canVR: true` → `headset`; no XR → `desktop`;
  - missing/throwing/rejecting XR never throws;
  - Client Hints success + rejection + sync throw;
  - Android XR phone-like UA with VR token → headset;
  - Vision Pro / Steam Frame capability classification;
  - `?device=pico` persistence in sessionStorage, `?device=auto` clear,
    `?device=flat` forcedFlat and not immersive-only, `?xr=off` persistence and
    `?xr=on` clear;
  - `?debug=device` detection.
- Updated `immersiveRules.test.js` (UA detection tests moved to deviceDetect);
  `npm test` in `app/`: **94/94 pass**.
- Browser smoke updates:
  - Android phone page still injects mock `navigator.xr` supporting
    `immersive-vr` and asserts it stays flat (`vr-device` absent, host not
    auto-immersed), verifying phone WebXR doesn't force immersive.
  - Desktop VR mock page navigates with `?debug=device`, asserts debug badge
    contains `form=headset` + `canVR=true`.
  - After VR lock checks, navigates the same page to `?device=flat&debug=device`
    and asserts badge contains `(flat override)` and the page stays flat (no
    `vr-device`, immersive inactive).
  - All existing smoke checks still pass.

## Deploy

Local `Deploy/comsit_v02/` and target `D:\Daven Bigelow\Documents\toni16\opt\comsit`
synced (new `shared/deviceDetect.js` included).
