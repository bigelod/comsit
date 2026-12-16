# 04 — Next steps

Baseline roadmap is BigPickle `04-ROADMAP.md` (M0–M8). This is the working sequence from the
current v01 state.

## Done in v0.2 (active source `app/`)

1. **R-22 fixed:** directional protocol parsers + decoder tests; browser flow verified in headless
   Chrome smoke (host create, guest join, duplicate name suffix, hide, room close).
2. **R-23/R-24 fixed:** video-only self-check retry and rVFC-unavailable fallback.
3. **Core M1 built:** guest-offerer/host-answerer WebRTC video, fixed guest 2D video panel,
   quality picker 360/480/720/Auto, guest stats over `control` DataChannel, host downgrade/upgrade
   hysteresis, host Auto ceiling loop, roster sync to guests, host Hide button in roster.
4. **R-27 wording fixed**; host hide UI added early.
5. **Q-021 applied (D-031):** active source moved to `app/`; `Deploy/README.md` updated for clean
   runtime-only snapshots.
6. **Q-022 applied (D-032):** `Copy invite` button and query prefill removed from active client;
   invite links deferred post-v1.
7. **Tests:** from `app/`, 54 unit/integration pass; dev-only headless Chrome smoke passes (see
   [08-V02-IMPLEMENTATION.md](08-V02-IMPLEMENTATION.md)).

## Immediate next steps

1. **Manual/real-browser M1 verification:** Firefox, Safari, Android Chrome, iPhone Safari guest in
   landscape; real screen picker; real network quality changes; measure actual 240p downscale and
   Auto behavior (RK-31/RK-32). Verify host stop-sharing/failed self-check paths in browser too.
2. **Remaining M1 polish:**
   - Implement canvas downscale fallback if dynamic `scaleResolutionDownBy` is rejected on target
     browsers (currently retry without scale only).
   - Convert the dev browser smoke into repeatable CI E2E where Chrome is available and extend
     with self-check failure (no track) / host track stop / create race cases.
   - Confirm whether `Join / Sit down` wording stays or changes to `Join` (small copy check).
3. Then proceed to **M2** (audio/avatars) — the biggest missing v1 feature block.

## M1 exit status

- Core path working on headless Chromium fake media: PC host + guest video frames, quality
  picker changes, host hide, room close, roster sync.
- Still needed for formal M1 exit: phone/real-device landscape verification, real network/TURN,
  manual A/V check (once audio lands), and Firefox/Safari pass.

## M2 — Audio, avatars, flat social (next major block)

- Add audio transceivers to the guest offer now that media exists: host mixed audio `recvonly`,
  guest mic `sendonly`; host attaches per-recipient Web Audio mix; guest mic `getUserMedia` +
  mute/unmute (`track.enabled`), mic denial non-fatal (`Mic off`).
- Host content audio from `getDisplayMedia` best-effort + local host playback of guest mics;
  speaking detection on host (AnalyserNode) + roster flag fan-out; avatar strip border glow.
- Avatar builder (canvas 2D parts) + local session state; send once, bound/validate, fan out;
  render static avatars/names in roster/2D strip.
- Audio unlock on Join/Test gesture; echo guidance/status; copy for mic off/hidden/closed.
- Consider adding guest mic audio into the existing v0.2 video smoke and testing echo/mute.

## M3 — Multi-guest, names, moderation (remaining)

- Join/leave visual banners if desired (no chat); load pass 1 host + 6–10 guests; multiple
  tabs/refresh/duplicate edge cases; server per-IP connection/rate limits.
- Hide UI already present in v0.2 (server semantics already tested).

## M4 — v1 hardening and deployment

- Playwright/CI integration (move dev browser smoke into repeatable E2E on CI where Chrome is
  available), accessibility pass, clean deploy bundles, coturn UDP + short-lived TURN credential
  endpoint, staging/shared-host verification, v1 acceptance + performance P1/P4/P5.

## M2 — Audio, avatars, flat social

- Guest mic `getUserMedia` + mute/unmute via `track.enabled`; mic denial non-fatal (`Mic off`).
- Host content audio capture (best-effort, tab capture most reliable) + per-recipient Web Audio mix
  (content + other guest mics, excluding recipient; optional host mic).
- Host-side speaking detection (AnalyserNode) + fan-out flag; avatar strip with border glow.
- Audio unlock on gesture; local host playback of guests; echo caveats documented.
- Avatar builder (canvas, 2D static parts; skin/eye/hair/etc.) + local session state; send once,
  validate/bound, fan out.
- Copy/UX for waiting, mic off, hidden, closed; centralized in `shared/copy.js`.

## M3 — Multi-guest, names, moderation

- Roster fan-out / seat collision handling / join-leave visual banners (no chat).
- Hide UI for host + client teardown of target PC; verify public notice, name block, key stays per
  room instance. (Server + protocol already implemented; UI missing.)
- Live roster updates for guests (fix R-28 via control roster or server broadcast as decided).
- Load pass 1 host + 6–10 guests (host CPU/upload measurement).
- Multiple tabs, refresh/rejoin, duplicate-name edge cases.
- Defensive limits: room size, message size, per-IP connection/room caps (availability only).

## M4 — v1 hardening and deployment

- Playwright E2E + CI; accessibility pass (large hit targets, contrast, focus, no hover-only).
- Single-origin deploy of clean bundle under process manager/TLS proxy; coturn UDP + short-lived
  credential endpoint; staging verification; failure UX for UDP-blocked networks.
- Browser matrix pass (Chrome/Edge/Firefox/Safari, Android/iOS) + real device manual checks.
- v1 acceptance: T1–T16, T21–T27, T37–T39 (adapt where 3D parts later), P1/P4/P5; no forbidden
  features; docs updated.

## After v1 (do not start before v1 sign-off)

- **M5 / v1.5:** 240p peer relay (one relay for all Low first, then tree), `relay-*` protocol,
  failover, max 2 children/depth 2, High never relayed.
- **M6–M8 / v2:** flat immersive Three.js cinema, Cardboard stereo/teleport/hand cubes, WebXR.
