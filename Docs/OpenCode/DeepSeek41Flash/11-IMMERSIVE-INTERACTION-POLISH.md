# 11 — Immersive interaction + avatar polish (2026-12-16)

Follow-up changes after Phase B: PC fullscreen mouselook, explicit seat exit,
emote cancel button, yaw-facing remote avatars with gray backfaces, and hiding
static drawn hands during active emotes / for VR users.

## 1. PC fullscreen mouselook is always on (`immersive.js`)

- Pointer lock is now requested on `#immersive-touch` whenever desktop immersive
  mode enters fullscreen (`toggleFullscreen`, via `F`, gamepad `Y`, or the HUD
  Fullscreen button). In fullscreen, `pointermove` rotates the camera using
  `movementX/Y` without holding a mouse button; left click performs the
  center-reticle raycast click (seat sit) instead of starting a drag.
- Pointer lock is released while the options panel (`E` / Options) is open so the
  mouse cursor is usable for the panel, re-requested when options close if still
  fullscreen, and released on exiting fullscreen or leaving immersive. Non-
  fullscreen PC immersive keeps the previous click-drag mouselook + cursor seat
  click. Phone/touch paths are unchanged.
- `getState()` adds `pointerLocked`, `mouseLookFullscreen`, `stopEmoteVisible`,
  `standVisible`, and `standHintVisible`.
- Browser smoke stubs `fullscreenElement` / `pointerLockElement` / pointer lock
  on the page and verifies: fullscreen enters with pointer lock active, a
  synthetic pointermove with no buttons turns yaw, and exiting fullscreen releases
  pointer lock and returns to flat.

## 2. Explicit seat exit: PC `SPACE` text hint / phone `Stand up` button (`index.html`, `styles.css`, `copy.js`, `immersive.js`)

- The HUD top toolbar order is now `Emotes` (with `Stop emote` stacked directly
  below it), the stand element, `Fullscreen`, `Options`, `Flat 2D`.
- **PC (non-mobile desktop):** the clickable stand button is hidden; while seated
  a non-clickable HUD text pill `Press SPACE to stand up` (`copy.standHint`)
  appears beside Emotes inside `#immersive-hud`. Pressing `Space` (code `Space`)
  stands the local seated user up (skipped while the options panel is open so
  Space can still activate focused panel buttons). Because the hint is a child of
  the HUD and does not hold the HUD open, it fades away with the rest of the HUD
  when input stops and returns on input. It is hidden while standing and for
  VR-only sessions.
- **Phone (mobile layout):** keeps the clickable `Stand up` button (`copy.stand`);
  the PC hint stays hidden and the button appears only while seated.
- Removed accidental standing from floor raycasts: clicking/tapping the ground or
  gamepad `A` on the floor while seated now returns false instead of calling
  `standUp()`. Host seat-denial rollback still calls `standUp()` internally for
  conflict recovery.
- Browser smoke checks PC hint text/placement/inside-HUD, hidden clickable button,
  ground click keeping seat 10, `Space` standing on desktop host and guest in
  Phase B, phone button visible/clickable with hint hidden, and VR hiding both.

## 3. `Stop emote` button appears while emoting (`index.html`, `styles.css`, `copy.js`, `immersive.js`)

- Wrapped `#immersive-emotes-toggle` and new `#immersive-stop-emote` in
  `.imm-emote-stack` (`flex-direction: column`, 8px gap) so Stop emote renders
  directly underneath Emotes. Copy is `Stop emote`.
- Hidden by default; `triggerEmote` shows it; natural emote expiry, `stopEmote()`,
  enter/exit/reset hide it. Clicking Stop emote cancels the current emote,
  restores rest hand transforms, clears scared camera blocking immediately, marks
  activity, and next pose pulse reports emoteId 0/hands false.
- `ComsitImmersive.stopEmote()` exported. Browser smoke checks visibility/geometry
  beneath Emotes, cancels wave and scared (unblocking camera), and cancels clap on
  phone.

## 4. Remote avatars face their actual yaw with gray backfaces (`immersive.js`)

- Replaced the always-camera-facing avatar `Sprite` with a `bodyGroup` containing
  a unit `PlaneGeometry` rotated `-Z` forward:
  - front avatar image mesh uses `THREE.FrontSide` + `CanvasTexture` and is only
    visible from the player's forward side;
  - five stacked solid-gray `THREE.BackSide` quads (`0x747b86`) are rotated at
    local y offsets `-0.045, -0.0225, 0, +0.0225, +0.045` rad. From the front
    they are culled (transparent avatar background shows no gray); from behind
    they render as a solid gray back-of-player card; edge-on they fan slightly
    into thin gray slivers forming a border/thickness look.
- `bodyGroup.rotation.y` follows the remote pose yaw; pose entries are normalized
  to `[-PI, PI]` and yaw lerps smoothly in `updateRemoteActors`. Username label and
  speaking glow remain billboard sprites above/around the body. Hand cubes keep
  their yaw-relative world placement.
- `getState().remoteUsers[]` adds `backfaceCount` and `facingYaw` (actual
  `bodyGroup.rotation.y`). Browser smoke verifies remote yaw target propagation and
  smoothed facing yaw match within tolerance, plus stacked backfaces exist.

## 5. Static drawn hand ellipses hide for emotes and VR users (`shared/avatar.js`, `immersive.js`)

- `Avatar.drawImmersiveAvatar(canvas, raw, options)` now accepts
  `options.showHands`: default/`true` keeps the static skin-colored hand ellipses;
  `false` skips them. `test/avatar.test.js` verifies ellipse count drops by 2 when
  `showHands: false`.
- Remote actors redraw their canvas avatar with `showHands: false` whenever
  `handsActive` is true (any active emote, including `hands` flag) or the peer
  mode is `vr`; `avatarFlatHandsHidden` tracks the drawn state so redraw occurs only
  on transitions (emote start/end, VR mode change), not every pose packet.
- VR remote actors keep hand cubes visible at rest (`handsActive` true for `vr`
  even with `hands: false`); flat hand ellipses stay hidden for them. Non-VR
  actors get their static drawn hands back as soon as the emote stops.
- `getState().remoteUsers[]` adds `flatHandsHidden`. Browser smoke verifies:
  seated/non-emoting actor draws static hands; during guest wave and host clap
  `flatHandsHidden` is true; after stopping the guest emote it returns to false;
  a direct VR probe actor shows `flatHandsHidden: true` with hand cubes active.

## Verification

- `npm test` in `app/`: **85/85 pass** (added avatar `showHands:false` test).
- `node test-support/browserSmoke.js` passes all checks including locked fullscreen
  mouselook, Stand up/floor-click guard, Stop emote placement/cancel on desktop
  and phone, remote yaw-facing avatar backfaces, and static-hand hiding/restoring.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced.
