# comsit — DeepSeek V4.1 Flash working notes

Active working notes for **comsit**, maintained by OpenCode (DeepSeek V4.1 Flash).

- **Created:** 2026-12-15
- **Status:** onboarding complete; v0.2 active source lives in `app/` with M1 core (one-to-one host video), protocol decoder fix, quality picker/stats, roster sync and host hide UI, audio/mic/privacy hardening, avatars, **Immersive drive-in Phase A** (vendored Three.js scene, seats, first-person controls, emotes, gamepad, HUD/options, fullscreen, VR-only lock, saved deadzones), and **Phase B** (authoritative seat sync, pose/emote/hand snapshots over the state DataChannel, remote billboard avatars with usernames/speaking glow, frozen 2D users). Q-021 (separate `app/` source tree) and Q-022 (invite links deferred post-v1, removed from active client) applied. See [08-V02-IMPLEMENTATION.md](08-V02-IMPLEMENTATION.md), [09-IMMERSIVE-PHASE-A.md](09-IMMERSIVE-PHASE-A.md), and [10-IMMERSIVE-PHASE-B.md](10-IMMERSIVE-PHASE-B.md).
- **Owner:** Daven Bigelow
- **Authority:** These notes are the active working set. `Docs/MetaAI/` is **broad top-level scope and exploratory prototyping only — not intended to be final in any form**. Everything OpenCode models have done since (BigPickle's design work, decisions, and the current product source in `app/`) is more accurate to the end goal. `Docs/MetaAI/` and `Docs/OpenCode/BigPickle/` are **archival only** and will not be kept up to date; where they differ from OpenCode decisions/notes or `app/`, the OpenCode work wins.
- Inherited decisions (`D-xxx`), questions (`Q-xxx`), risks (`RK-xx`), review findings (`R-xx`), milestones (`Mx`) and test IDs (`Txx`, `Px`, `Ex`, `E2E-xx`) remain valid baseline identifiers. New items in this folder continue the numbering from the BigPickle archive.

---

## What I read first

### 1. Meta AI archive (`Docs/MetaAI/`, all six files — broad top-level scope/prototyping, not a final spec)

| File | Contents |
| --- | --- |
| `PROJECT-OVERVIEW.md` | Product vision, roles, rooms, immersive/Cardboard modes, dual video, 240p relay, avatars, moderation, platforms, explicit non-goals |
| `DEVELOPMENT-PLAN.md` | Stack, intended repo layout, signaling sketch, phases 0–4, avatar builder, UI copy |
| `DEPLOYMENT-REQUIREMENTS.md` | Static client + relay server, HTTPS/WSS, STUN/TURN UDP only, logging limits, costs |
| `TESTING-PLAN.md` | Device matrix, manual tests T1–T39, performance P1–P5, edge cases E1–E5 |
| `KNOWN-LIMITATIONS.md` | Intentional product limits and browser/technical constraints |
| `FUTURE-FEATURES.md` | Post-v1 ideas and explicit non-goals (no chat, files, accounts, recording, E2EE, etc.) |

### 2. OpenCode BigPickle archive (`Docs/OpenCode/BigPickle/`)

All files read, including the gitignored private `07-DEPLOYMENT.local.md`:

- `README.md`, `01-PLAN-REVIEW.md` — critique of the Meta AI archive (R-01…R-21)
- `02-ARCHITECTURE.md` — accepted decisions D-001…D-023, topology, media pipeline, server design, layout
- `03-PROTOCOL.md` — signaling envelope/messages, client errors, DataChannels, state codec, sequences
- `04-ROADMAP.md` — milestones M0–M8 and v1/v1.5/v2 cut line
- `05-TESTING.md` — test layers, manual/automated split, E2E list, performance, CI
- `06-RISKS-AND-QUESTIONS.md` — Q-001…Q-020 and RK-01…RK-25
- `07-DEPLOYMENT.md` — generic single-origin deployment + manual `Deploy/comsit_vNN/` workflow
- `07-DEPLOYMENT.local.md` — private host facts (gitignored; copied into this folder and remains gitignored)

### 3. Deploy folder and prototypes

- `Deploy/README.md` — versioned, tracked bundles; upload contents manually; `Deploy/opt/` ignored.
- `Deploy/comsit_v01/` — earlier prototype copy kept locally; all `Deploy/*` bundles are now gitignored (only `Deploy/README.md` is tracked).
- `Deploy/opt/` (gitignored archive) — Meta AI's **sample mesh voice prototype** and the `MetaAIExampleRelay` step files. It is a deployment proof (DNS/TLS/proxy/WebSocket/process supervision) only; its mesh signaling is explicitly not adopted by the product.

---

## Current repo state (2026-12-16)

Commits on `main`: initial commit, docs/plans commit, `Prototype stage`, v0.2 (`5fb40ff`), media/avatar/privacy polish (`c5ed777`). Immersive Phase A work is uncommitted on top of `c5ed777` (per note convention, no commit unless Daven asks); `Deploy/comsit_vNN/` bundles and `*.local.md` stay gitignored.

- **Active product source lives in `app/`** (Q-021 = separate `app/` folder, D-031). `Deploy/comsit_vNN/` are local-only, gitignored deploy staging copies; the local `Deploy/comsit_v02/` copy and deployment target `D:\Daven Bigelow\Documents\toni16\opt\comsit` are synced from `app/` for upload. `Deploy/comsit_v01/` is kept locally as the earlier prototype reference.
- **`Deploy/comsit_v01/`** (untouched reference/rollback): M0 server foundation + title/host-test client skeleton. Its browser flow is blocked by the v01 protocol decoder bug (R-22); v01 unit tests 39/39 passed because they only test server/shared code.
- **`app/`** (active source, v0.2.0): built from v01 plus:
  - **R-22 fixed:** directional protocol parsers (`parse` strict C→S server; `parseServer` tolerant S→C client).
  - **R-23/R-24 fixed:** video-only fallback for content audio capture; rVFC-unavailable fallback accepts live track with valid dimensions.
  - **M1 core:** guest-offerer/host-answerer WebRTC with one pre-negotiated video transceiver, trickle ICE queueing, guest fixed 2D video panel, per-sender High/Low parameters, guest Quality picker (360/480/720/Auto default 480), guest stats every ~2s over reliable `control` DataChannel, host Auto downgrade/upgrade with hysteresis.
  - **Roster sync (R-28):** host sends `roster` snapshots over `control` DataChannel; guests stay current on joins/leaves/hide.
  - **Host hide UI:** Hide button per guest in roster; uses existing server `hide`/`peer-hidden`/hidden-name block.
  - **Q-022 applied:** `Copy invite` button and `?room=&code=&name=` query prefill removed from active v1 client; invite links deferred post-v1.
  - **Implemented since v0.2 baseline:** audio/mic/mixing/speaking/privacy (video-only black frames + guest paused overlay), TURN config via WS room replies (no public `/ice`), per-IP limits, mobile camera host fallback + camera switch fix, local avatars + Immersive Preview card, Code field show/hide, host confirmations, and **Immersive drive-in Phase A**: Three.js r128 vendored under `public/vendor/`, drive-in scene with live 2D `VideoTexture`, 2×5 clickable seats (local sit/stand, 11th user stands), PC WASD + mouse drag look, phone left virtual stick + right drag look, emotes 1–4 (wave/clap/cheer/scared eye-cover blocking camera), HUD idle fade, pinned options panel mirroring flat controls (X-only close on phone, E toggle on PC), app-window fullscreen (F/gamepad Y), gamepad sticks/A/D-pad/START/Y only in immersive, saved deadzone sliders in `comsit.controls.v1`, and VR-only auto-immersive escape lock. See [09-IMMERSIVE-PHASE-A.md](09-IMMERSIVE-PHASE-A.md).
  - **Phase B:** `worldSeat` (0 standing / 1–10 physical seat) + `mode` presence sync over control DataChannel (`mode`, `seat`, `seat-ack`, `seat-denied`; roster snapshots include both), host-authoritative seat validation with optimistic guest sit and rollback on denial; `shared/poseState.js` pack/unpack and extended emote flag bits (stateFormat flags 0–63); 80ms (~12.5 Hz) guest→host pose pulses and host→guest multi-peer snapshots over the existing unreliable `state` DataChannel; remote billboard sprites drawn from `Avatar.drawImmersiveAvatar` with username label, speaking glow, hand cubes/emote label, smoothing, and frozen 2D-avatar placement in assigned seats/standing spots. See [10-IMMERSIVE-PHASE-B.md](10-IMMERSIVE-PHASE-B.md).
  - **Interaction/avatar polish (2026-12-16):** PC fullscreen immersive mouselook kept locked on via pointer lock on `#immersive-touch` (move without drag, left click center reticle; options panel releases lock and re-locks on close; exit/fullscreen-off releases); explicit seat exit via PC `Space` key with non-clickable `Press SPACE to stand up` HUD hint beside Emotes (hint fades with HUD when input stops; phone keeps clickable `Stand up` button) and ground-click standing removed so seats only exit via Space/button (or host deny rollback); `Stop emote` button stacked directly below Emotes, visible only while emoting, cancels hands/scared occlusion; remote avatars switched from Sprites to yaw-facing planes with five stacked solid-gray BackSide backface quads for back view/side border thickness; `Avatar.drawImmersiveAvatar(..., { showHands: false })` hides static drawn hand ellipses during any emote and for VR peers (VR hand cubes stay visible at rest), returning static hands after emote ends. See [11-IMMERSIVE-INTERACTION-POLISH.md](11-IMMERSIVE-INTERACTION-POLISH.md).
  - **Flat spectators + polish (2026-12-16):** immersive mode is per-user (no host force switch); flat 2D users are shown standing in an 11-spot line at the back boundary `z=16` outside `WALK_BOUNDS.maxZ=14.5`, do not occupy seats, and render at standing height; remote `Scared` hand cubes special-cased to cover the drawn avatar eye line (`centerY + height*0.226`, ±0.16, forward 0.11, scale 2.0) instead of being above the head; mobile/tablet WebXR support no longer counts as VR-only (only known VR headset UA tokens force immersive), so flat phone users stay flat unless they opt in. See [12-FLAT-SPECTATORS-REMOTE-HANDS-MOBILE-VR.md](12-FLAT-SPECTATORS-REMOTE-HANDS-MOBILE-VR.md).
  - **Unified device detection (2026-12-16):** new `shared/deviceDetect.js` (UMD) implementing the useful parts of `Docs/MetaAI/DETECT-STANDALONE.md`: Pico-before-Quest brand/model detection, safe Client Hints, capability-first `immersive-vr`/`immersive-ar` probing, Android XR headset exception, `devicechange` re-check, `?device=...`/`?xr=off` sessionStorage-persisted overrides, `?debug=device` console output + fixed badge, and `isImmersiveOnly(info)` preserving active “true headsets always immersive” rule (`?device=flat` opts out). `media.js` mobile detection now delegates to `deviceDetect.isMobileLike()`; old `ImmersiveRules.detectVrOnly`/UA regex removed. See [13-DEVICE-DETECTION.md](13-DEVICE-DETECTION.md).
  - **Mobile opt-in XR 3DOF (2026-12-16):** mobile immersive HUD shows `XR 3DOF` button only when secure-context `DeviceOrientationEvent` exists and not VR-only; clicking requests permission where needed (iOS) and enters side-by-side stereo rendering (two eye cameras ±IPD/2, scissor viewports) with DeviceOrientation quaternion gyro head look (relative calibration, yaw/pitch/roll), no-event timeout fallback, and touch/gamepad look offsets preserved; desktop/VR hide the button. See [14-MOBILE-XR-3DOF.md](14-MOBILE-XR-3DOF.md).
  - **Still pending:** 240p relay (v1.5), Phase C WebXR session/controller laser-pointer/stereo, Cardboard teleport (optional later).
- **Tests:** from `app/`, `npm test` passes **94/94** unit/integration tests on dev Node 24; `npm run test:browser` (dev-only headless-Chrome CDP smoke) passes all flat/audio/privacy/avatar/confirm checks plus immersive desktop, phone touch, gamepad, seats/emotes, VR-lock, deadzone persistence, Phase B presence/seat/pose/emote/2D-freeze/back-row spectators, locked fullscreen mouselook, Stand up/Stop emote, yaw-facing/static-hand avatars, remote scared eye-cover height, mobile WebXR phone staying flat, phone opt-in XR 3DOF stereo+gyro, and debug-badge/`?device=flat` override checks, with no page errors. v01 still has only its 39 unit/integration tests.
- **Deployment:** the live site (per private deployment notes) still needs manual upload/restart via WinSCP + `deploy.sh`; active `app/` and the locally synced `Deploy/comsit_v02/` bundle + `D:\Daven Bigelow\Documents\toni16\opt\comsit` target include all Phase A files. `Deploy/README.md` documents building clean runtime-only snapshots from `app/`.

---

## My read in one paragraph

The product and architecture are well-scoped, and the v01 server foundation is clean and well-tested for M0. The immediate risks are not scope creep but **integration drift**: no browser test caught the server-message decoding blocker, host self-check has two documented-edge-case divergences, and the deployment bundle is doubling as the source tree while carrying test files. Fixing the protocol decoder and settling where active source lives (Q-021) are the right first moves before building M1 (one-to-one video).

## Key new findings (v01 review) and v02 status

| ID | Severity | Summary | v02 status |
| --- | --- | --- | --- |
| R-22 | **Blocker** | Browser client rejects all server→client messages (`shared/protocol.js` validator only knows client messages), so `welcome`/`joined`/etc. are dropped and the client cannot enter a room. | **Fixed** in v02 (`parseServer` + client decoder tests + browser smoke). |
| R-23 | High | Host self-check requests `getDisplayMedia({video, audio:true})` with no video-only fallback; a capable host can be blocked on browsers/surfaces that reject audio capture. | **Fixed** in v02 (video-only retry on non-cancel capture errors). |
| R-24 | Medium | `waitForFrame` still requires `loadeddata`/`canplay` when `requestVideoFrameCallback` is unavailable, diverging from RK-21's documented fallback. | **Fixed** in v02 (accept live track with valid dimensions when rVFC unavailable). |
| R-25 | Low | Invite link prefill + `Copy invite` shipped in v01 though Meta AI's future list puts invite links after v1; ratify or defer. | **Deferred** (Q-022/D-032): removed from active `app/` client; revisit post-v1. |
| R-26 | Low | `Deploy/comsit_v01/` includes `test/`, `test-support/`, `.env.example` and is untracked, while `Deploy/README.md` says bundles contain runtime files only and are committed after verification. | **Resolved process** (Q-021/D-031): active source moved to `app/`; `Deploy/README.md` updated; `Deploy/comsit_vNN/` clean snapshots only. |
| R-27 | Low | `.env.example` implies copying to `.env` is loaded, but the server only reads `process.env` (no dotenv loader). | **Fixed wording** in v02 (docs process env only; not auto-loaded). |
| R-28 | Low | Guests' rosters never update on later joins/leaves (`guest-joined`/`guest-left` only go to host); expected until host roster fan-out, but should be tracked for M2/M3. | **Fixed** in v02 (host roster snapshots over `control` DataChannel). |

## Note set

| File | Purpose |
| --- | --- |
| [01-STATE-REVIEW.md](01-STATE-REVIEW.md) | Audit of `Deploy/comsit_v01` vs M0/M1: implemented map, test results, findings R-22…R-28 |
| [02-ARCHITECTURE.md](02-ARCHITECTURE.md) | Condensed active baseline (inherited decisions), actual v01 shape, source-tree question |
| [03-PROTOCOL.md](03-PROTOCOL.md) | Protocol status, decoder fix recommendation, implementation notes |
| [04-NEXT-STEPS.md](04-NEXT-STEPS.md) | Immediate fixes and milestone sequence from M0 → M4 (then v1.5/v2) |
| [05-TESTING.md](05-TESTING.md) | Existing test inventory/status, immediate decoder tests, later E2E/CI plan |
| [06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md) | Inherited baseline reference + new questions Q-021… and risks RK-26… |
| [07-DEPLOYMENT.md](07-DEPLOYMENT.md) | Generic deployment shape, safe-deployment rules, current deploy readiness |
| [08-V02-IMPLEMENTATION.md](08-V02-IMPLEMENTATION.md) | v0.2 implementation details: fixes, WebRTC/quality/roster/hide changes, browser smoke results, v02 limitations |
| `07-DEPLOYMENT.local.md` | **Private, gitignored** host/deployment facts carried forward from BigPickle archive; never commit or paste into tracked files/chat |

## Conventions

- `D-xxx` — decision; inherited D-001…D-023 from the BigPickle archive; new decisions start at D-024.
- `Q-xxx` — open question; inherited Q-001…Q-020; new questions start at Q-021.
- `R-xx` — review finding; inherited R-01…R-21; new findings start at R-22.
- `RK-xx` — risk; inherited RK-01…RK-25; new risks start at RK-26.
- `Mx` — milestone from the roadmap; product versions **v1** (flat 2D host/guest/audio/mute/hide/avatars), **v1.5** (240p relay), **v2** (immersive/Cardboard/WebXR).
- Archive docs are read-only history. If these notes and the archive disagree, these notes win; record intentional departures as decisions.
- Do not commit unless Daven asks. Keep private host details only in `*.local.md`.

## Change log

| Date | Change |
| --- | --- |
| 2026-12-15 | Initial note set created after reading Meta AI archive, BigPickle archive (+ private deployment notes), `Deploy/comsit_v01/` code/tests, and `Deploy/opt/` Meta AI prototype. Ran v01 tests: 39/39 pass. Recorded findings R-22…R-28 and new questions Q-021…Q-023. No code changed. |
| 2026-12-15 | Built `Deploy/comsit_v02/` (v0.2.0): fixed R-22/R-23/R-24/R-27/R-28; implemented core M1 (one-to-one WebRTC video, quality picker/stats/Auto hysteresis, guest video panel, roster sync over control DC, host hide UI); added client protocol/quality/lifecycle tests + dev-only headless Chrome smoke script. v02 tests 54/54 pass; browser smoke all checks pass. v01 untouched. Added decisions D-024…D-030 and [08-V02-IMPLEMENTATION.md](08-V02-IMPLEMENTATION.md). |
| 2026-12-15 | Daven answered Q-021 (separate `app/` source folder) and Q-022 (defer invite links). Moved `Deploy/comsit_v02/` to `app/`; removed `Copy invite` + query prefill from active client; updated `Deploy/README.md` for `app/` source / clean `Deploy/comsit_vNN/` snapshots; recorded D-031/D-032; re-ran 54 unit tests + browser smoke from `app/` — all pass. |
| 2026-12-15 | Recorded authority clarification: Meta AI docs are broad top-level scope/exploratory prototyping only, not final in any form; subsequent OpenCode design/notes/code are more accurate to the end goal. |
| 2026-12-15 | Cut clean runtime-only `Deploy/comsit_v02/` snapshot from `app/` (`server.js`, `package.json`, `package-lock.json`, `server/`, `public/`, `shared/`; no tests/dev files) and copied contents to local deployment target `D:\Daven Bigelow\Documents\toni16\opt\comsit`; fixed Deploy docs to include `server/` in bundle contents; verified hashes and target `require` load. |
| 2026-12-15 | Live server verified running v0.2 (`/health` shows uptime/rooms/connections). Mobile guest video patch: `#guest-video` muted + autoplay properties + gesture retry; guest connection failure message; browser smoke runs without autoplay-policy override and asserts muted/playing. Re-synced `Deploy/comsit_v02/` and local target; 54 tests + smoke pass. Voice/audio still pending M2. |
| 2026-12-15 | Join/Test gesture now primes guest video playback (`primeGuestVideoPlayback`). Added D-033 always-allow coturn/TURN: server `/ice` endpoint with env-configured STUN/TURN URLs + HMAC short-lived credentials/static fallback, client fetch before join, `iceTransportPolicy: 'all'`; added `test/ice.test.js` (59 tests total); Android no-capture copy explains cannot host. Re-synced `Deploy/comsit_v02/` and local target. |
| 2026-12-15 | Added content-rights clause (`Only share content you have the right to share.`) and abuse contact `fl5o3b2wp@mozmail.com` to app footer + static `/terms.html` Terms & privacy page (Content/Privacy/Abuse); tests 60/60 + browser smoke pass; re-synced bundle/target. |
| 2026-12-15 | Added mobile camera host fallback (`getUserMedia` video) for browsers where screen capture is unavailable; browser smoke verifies Android-UA mobile camera host streaming to a guest. Re-synced bundle/target. |
| 2026-12-15 | Terms page adds explicit no-illegal/pornographic/harmful content statement; camera restricted to mobile host-only fallback (no desktop camera fallback); mobile host camera switch front/back (`Switch camera`); fullscreen buttons for host preview + guest video with fullscreen CSS; 60 tests + browser smoke pass; bundle/target re-synced. |
| 2026-12-15 | Added `deploy.sh` server helper (verify files, `npm install --production`, read TURN realm/secret from `/etc/turnserver.conf`, PM2 start/restart with env + save, `/health` + `/ice` checks, logs on failure); copied to bundle and local deployment target. |
| 2026-12-15 | Implemented M2 audio: guest/host mic capture + on-the-fly `Mute me`/`Unmute me`, host per-recipient Web Audio mix (content audio + host mic + other guest mics), guest host-mix playback, host-side speaking meters broadcast via control DC for roster glow, and host Privacy mode (black canvas video frames + muted content/host mic for guests, guest mics preserved). Added `public/audio.js`; extended browser smoke (mic toggles, audio stream presence, privacy pixel black check); 60 tests + smoke pass; bundle/target re-synced (22 files). |
| 2026-12-15 | Host prompt changed to “This room doesn't exist yet, want to try to Host?” with YES/NO; NO clears Room/Code and keeps Name; blank-field validation message added; portrait allowed on title screen, landscape enforced only in-room (`body.in-room`). Browser smoke extended; bundle/target re-synced. |
| 2026-12-15 | Added host screen-audio capability warning: non-Chromium browsers (Firefox/desktop Safari) warn before host test advising Google Chrome/Edge and offer Host without sound / Cancel; host area warns when screen capture yields no audio track. Browser smoke adds Firefox-UA warning/continue flow; bundle/target re-synced. |
| 2026-12-15 | Added local username/avatar persistence (`localStorage` with Remember checkbox checked by default, opt-out clears name/avatar and keeps flag off), simple 2D avatar builder + canvas roster avatars + control-channel avatar broadcast; tests 69/69 + browser smoke pass; bundle/target synced (24 files). |
| 2026-12-15 | Avatar updates: long hair layered behind head and shoulders; facial hair + lipstick options; Randomize button; tests 70/70 + browser smoke pass; bundle/target synced. |
| 2026-12-15 | Added `Continue anyway` button on rotate-to-landscape overlay (`ignore-portrait` body class) so portrait/narrow windows can bypass the gate; browser smoke covers it; bundle/target synced. |
| 2026-12-15 | Restricted rotate gate to mobile devices only (`body.mobile-device`); PC portrait/narrow windows never get rotate prompt. Browser smoke verifies desktop PC portrait shows room UI and mobile UA uses gate. Bundle/target synced. |
| 2026-12-15 | Security/accessibility hardening: removed public `/ice` (TURN creds issued only in WS room replies, validated/bounded client/server); per-IP connection + active room caps; focus/target-size/ARIA accessibility tweaks; tests 74/74 + browser smoke pass. Deploy bundles excluded from git (`Deploy/*` ignored except README); bundle/target synced locally. |
| 2026-12-15 | Git checkpoint: committed active `app/`, `Deploy/README.md`, `.gitignore`, and `Docs/OpenCode/DeepSeek41Flash/` notes; `Deploy/comsit_vNN/` bundles and local deployment notes stay gitignored. |
| 2026-12-15 | Guest mic Android/Chrome fix: silent placeholder track in mic sendonly transceiver before real mic replaceTrack; host local monitoring of guest mics via hidden `<audio>` elements; browser smoke asserts guest-mic RTP flows to host. 74 tests + smoke pass; local bundle/target synced (uncommitted). |
| 2026-12-15 | Added Immersive Preview card in avatar builder: head/face in front of generic long torso + floating skin-colored hands, long hair behind; smoke test checks non-empty preview render; 74 tests + smoke pass; local bundle/target synced. |
| 2026-12-15 | Fixed Android camera switch: stop old camera stream before opening new facing mode, exact with ideal fallback, restore previous camera on failure; smoke checks preview track id changes while guest video continues. 74 tests + smoke pass; local bundle/target synced. |
| 2026-12-15 | Added password-style Code input hidden by default with eye show/hide toggle button (accessible labels/pressed state; resets hidden on clear/reset); smoke checks hidden/reveal/hide; 74 tests + smoke pass; local bundle/target synced. |
| 2026-12-15 | Privacy mode changed to video-only (no automatic mic/audio mute) with guest `HOST HAS PAUSED STREAMING` overlay; host Leave/Stop sharing now require YES/NO confirmation dialogs (guest leave unconfirmed); smoke updated; 74 tests + smoke pass; local bundle/target synced. |
| 2026-12-16 | Immersive drive-in Phase A: vendored Three.js r128; new `immersive.js` (scene/screen video texture/seats/hands/emotes/HUD/options/PC+touch+gamepad/fullscreen), `shared/controlPrefs.js` (saved deadzones `comsit.controls.v1`), `shared/immersiveRules.js` (emotes/seats/gamepad/VR detect), title deadzone sliders, host/guest Immersive buttons, pinned options panel mirroring flat controls, phone X-only options close, scared camera occlusion, gamepad only in immersive, VR-only auto-immersive lock. Tests 81/81 + browser smoke extended (desktop/phone/gamepad/VR/deadzones); `Docs/OpenCode/DeepSeek41Flash/09-IMMERSIVE-PHASE-A.md` added; bundle/target synced (uncommitted). |
| 2026-12-16 | Immersive Phase B: `worldSeat` + `mode` presence/seat control sync (`mode`, `seat`, `seat-ack`, `seat-denied`, roster includes worldSeat/mode; host-authoritative seat validation + optimistic guest rollback); new `shared/poseState.js` with stateFormat flags 0–63 (emote id bits 3–5); 80ms pose pulses/snapshots over unreliable `state` DataChannel; remote billboard avatars (existing immersive avatar art), username labels, speaking glow, hand cubes/emote state, smoothing, frozen 2D avatars in assigned seats/standing spots. Tests 84/84 + browser smoke extended with Phase B presence/seat/pose/emote/2D-freeze checks; `10-IMMERSIVE-PHASE-B.md` added; bundle/target synced (uncommitted). |
| 2026-12-16 | Immersive interaction + avatar polish: PC fullscreen pointer-lock mouselook always on (options release/re-lock, exit release); `Stand up` button beside Emotes with accidental ground-click standing removed; `Stop emote` button directly under Emotes visible while emoting, cancels emote/scared occlusion; remote avatars now yaw-facing planar quads with five stacked gray BackSide backfaces for back view/thickness; `drawImmersiveAvatar` `showHands:false` hides static drawn hands during emotes and for VR users while hand cubes remain active/rest. Tests 85/85 + browser smoke extended (locked mouselook, seat floor guard, Stop emote desktop/phone, yaw/backfaces, static-hand hide/restore + VR probe); `11-IMMERSIVE-INTERACTION-POLISH.md` added; bundle/target synced (uncommitted). |
| 2026-12-16 | PC seat-exit clarification: desktop now uses `Space` key with non-clickable `Press SPACE to stand up` HUD text beside Emotes that fades/holds with the HUD (hidden while standing/VR/options); clickable `Stand up` button retained on phone touch; ground-click guard unchanged. Browser smoke updated to use Space on PC host/guest and assert hint text/placement/inside-HUD/fade container, phone button-only, VR hidden. Tests 85/85 + smoke pass; bundle/target synced (uncommitted). |
| 2026-12-16 | Flat spectators + remote scared hands + phone VR detection: confirmed immersive mode is per-user, not host-controlled; flat 2D users now stand along back boundary (`FLAT_SPOTS` z=16, `WALK_BOUNDS` max z=14.5), skip seat occupancy and render standing height; remote `Scared` hand cubes special-cased to cover avatar eye line (centerY+height*0.226, x±0.16, forward 0.11, scale 2.0) with `handWorld` debug; `detectVrOnly` now takes `{isMobile,userAgent}` and never forces phones/tablets immersive unless known VR headset UA, fixing flat phone auto-immersive. Tests 86/86 + browser smoke extended; `12-FLAT-SPECTATORS-REMOTE-HANDS-MOBILE-VR.md` added; bundle/target synced (uncommitted). |
| 2026-12-16 | Unified device detection per DETECT-STANDALONE guidance: new `shared/deviceDetect.js` with Pico-first brand/model, safe Client Hints, capability probing, Android XR exception, `?device`/`?xr` sessionStorage overrides, `?debug=device` badge+logs, `isImmersiveOnly` (headsets always immersive, `?device=flat` escape), `devicechange` refresh; `media.js` delegates mobile check; old `ImmersiveRules.detectVrOnly`/UA regex removed. Tests 94/94 + browser smoke extended (phone+XR stays flat, debug badge, flat override); `13-DEVICE-DETECTION.md` added; bundle/target synced (uncommitted). |
| 2026-12-16 | Mobile opt-in XR 3DOF: added mobile/gyro-supported `#immersive-gyro-toggle` (`XR 3DOF` / `Exit XR`, permission request on iOS, no-event auto-disable fallback); side-by-side stereo rendering via two eye cameras ±IPD/2 and scissor viewports (eye aspect half-width); gyro head look using DeviceOrientation quaternion mapping with relative calibration, yaw/pitch/roll, and touch/gamepad look offsets; normal rendering viewport/scissor restored. Browser smoke extended (desktop hidden, phone opt-in state/text, synthetic orientation changes camera look, toggle off); `14-MOBILE-XR-3DOF.md` added; bundle/target synced (uncommitted). |
