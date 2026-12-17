# 12 — Flat spectators, remote scared hands, and mobile VR detection (2026-12-16)

## Immersive mode is per-user, not host-controlled

Immersive mode is optional and individual for every participant. Each host/guest
has their own `Immersive theater` / `Flat 2D` button; entering/exiting only
changes that client's local view and broadcasts its own `mode` to the room. There
is no host switch that forces guests into or out of immersive mode. VR-only
headsets are the only exception (always immersive). `mode` is synced through the
existing control channel + host roster snapshots (Phase B), and the host still
streams the same single flat 2D video to everyone.

## Flat 2D users now stand along the back boundary (`immersiveRules.js`, `app.js`, `immersive.js`)

- **`shared/immersiveRules.js`** adds:
  - `WALK_BOUNDS = { minX: -11.5, maxX: 11.5, minZ: -4.5, maxZ: 14.5 }` (used by
    `applyMoveInput` instead of hardcoded bounds);
  - `FLAT_SPOTS` / `flatSpot(slot)` — 11 evenly spaced standings at `z = 16.0`,
    `x = (slot - 5) * 1.55` (slot 0..10), all behind `WALK_BOUNDS.maxZ`;
  - tests verify 11 unique spots behind walk bounds.
- **App default pose** (`defaultPoseForPeer`): any peer with `mode === '2d'` uses
  `flatSpot(peer.seat)` regardless of `worldSeat` or stale pose, so flat users are
  displayed standing in a line along the back of the level. This applies to host
  pose broadcasts (`poseForPeerBroadcast`), guest snapshots, and local flat self
  pose (`buildSelfPose`).
- **Immersive scene** (`setRemoteUsers`): `actor.seated = mode !== '2d' &&
  worldSeat > 0`, so flat users render at standing height even if their saved
  seat number is nonzero.
- **Seat occupancy:** `isSeatOccupied` and `occupiedSeatsByOthers` skip
  `mode === '2d'` peers, so flat users do not block seats. On `enterImmersive`,
  if the local saved seat is now occupied by someone else, the client falls back
  to standing (`state.immersiveSeat = 0`) instead of conflicting.
- Immersive movement is clamped to `WALK_BOUNDS`, so players cannot walk into the
  back spectator line at `z = 16`.
- Browser smoke verifies a guest who exits immersive becomes a frozen 2D avatar at
  `x ≈ -4.65, z ≈ 16` (`z > 14.5`), not in a seat/walkable area.

## Remote `Scared` eye-cover hands fixed (`immersive.js`)

- First-person `Scared` hands were already correct (large cubes covering the
  camera). On remote avatars, hand cubes previously used first-person camera eye
  height (`1.68` standing / `1.32` seated) plus `handLy = 0`, which put them near
  the top of / above the drawn avatar's head on other clients.
- `updateRemoteActorHands` now special-cases `emoteId === 4`:
  - computes the avatar's drawn eye line:
    `faceEyeY = actor.centerY + actor.avatarHeight * 0.226` (≈1.35 standing,
    ≈1.06 seated with current avatar scaling);
  - places left/right cubes symmetrically across the face at local x ±0.16,
    slightly in front of the face plane (`faceForward = 0.11`), y = eye line,
    scale `2.0`;
  - ignores pose `handLx/Ly` for this emote so it does not jump back above the
    head at speaker eye height.
- Wave/clap/cheer remote hand mapping is unchanged.
- `getState().remoteUsers[]` adds `handWorld` (`lx/ly/lz/rx/ry/rz/scale`) for
  verification. Browser smoke checks a remote `Scared` actor has both hand cubes
  at `y ∈ (1.2, 1.45)`, matching y values and scale > 1.5, then stops the emote
  and checks static hands return.

## Phones are not forced into immersive mode (`immersiveRules.js`, `app.js`)

- Root cause of “flat phone forced into touchscreen immersive”: `detectVrOnly`
  treated any `navigator.xr.isSessionSupported('immersive-vr') === true` device as
  VR-only. Some phones/browsers expose WebXR support, which incorrectly triggered
  `state.vrOnly`/auto-enter immersive.
- `detectVrOnly(xr, environment)` now accepts `{ isMobile, userAgent }` from app
  (`Media.isMobileDevice()`, `navigator.userAgent`):
  - mobile/tablet devices return `false` even when WebXR reports support, unless
    the user agent matches a known VR headset browser token
    (`OculusBrowser`, `Meta Quest`, `Quest ...`, `PicoBrowser`/`Pico`, `Vive`,
    `Valve`, `SteamVR`, `VisionOS`/`Vision Pro`, `Wolvic`);
  - non-mobile desktop WebXR devices keep the previous VR-only behavior;
  - `isVrHeadsetUserAgent(ua)` exported and unit-tested with Android Pixel UA
    (false) and Quest 3 / OculusBrowser UA (true).
- Browser smoke now injects a mock `navigator.xr` supporting `immersive-vr` into
  the Android phone page, asserts `body.vr-device` is absent, and asserts the flat
  phone host stays in flat 2D mode (does not auto-enter immersive). Flat phone
  users remain optional immersive via the `Immersive theater` button.

## Verification

- `npm test` in `app/`: **86/86 pass** (including flat-spot/walk-bounds and
  phone-vs-headset VR detection tests).
- `node test-support/browserSmoke.js` passes all checks including flat back-row
  spectator placement, remote scared-hand eye height, and mobile WebXR phone not
  being forced into immersive.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced.
