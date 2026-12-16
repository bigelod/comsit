# 08 — v0.2 implementation notes (`app/`)

Created 2026-12-15. Originally built in `Deploy/comsit_v02/` as a copy of `comsit_v01` with fixes
and the core M1 one-to-one video path; after Q-021 (D-031) the folder was moved to `app/`, which
is now the active source tree. `Deploy/comsit_v01/` is left untouched as the earlier prototype
reference.

**Follow-up applied 2026-12-15:** Q-022 (D-032) deferred invite links to post-v1, so the
`Copy invite` button, invite query prefill (`?room=&code=&name=`), clipboard helper and related
copy were removed from `app/public/` and `app/shared/copy.js`. Tests (54) and browser smoke were
re-run from `app/` after the move/removal and pass.

## What changed vs v01

### Fixes for earlier findings

| Finding | Status in v02 | Change |
| --- | --- | --- |
| R-22 (blocker) | Fixed | `shared/protocol.js` now has directional parsing: `parse()` stays strict for client→server (server use); new `parseServer()` + `validateServerMessageType()` decode/validate server→client messages for the browser client. `public/app.js` `handleRaw()` uses `parseServer()`; unknown future server types are tolerated/ignored. Tests cover all S→C types. |
| R-23 | Fixed | `public/media.js` tries `getDisplayMedia({video, audio:true})`, then retries video-only for non-user-cancel failures; user cancel/denial is not retried. |
| R-24 | Fixed | `selfCheck()` requires a frame wait only when `requestVideoFrameCallback` exists; otherwise it accepts a live track with valid dimensions after a short grace wait (RK-21 fallback). |
| R-27 | Fixed wording | `.env.example` now states the server reads the process environment only and the file is not auto-loaded. |
| R-28 | Fixed via control roster | Host sends a `roster` JSON message over the reliable `control` DataChannel on channel open and after join/leave/hide changes; guests replace their peer list from it. |
| R-25 (invite link/copy invite) | Deferred + removed (Q-022/D-032) | Invite button/prefill/clipboard helper/copy strings removed from active `app/` client; revisit post-v1. |
| R-26 (bundle contents/uncommitted) | Resolved process (Q-021/D-031) | Active source moved to `app/` (tests/dev files stay with source); `Deploy/README.md` updated so `Deploy/comsit_vNN/` clean snapshots are cut from `app/` only when deploying. Source remains untracked/uncommitted until Daven asks. |

### M1 one-to-one video (core)

- Client WebRTC flow in `public/app.js`:
  - Guest is the offerer: creates one `RTCPeerConnection` with a `video` `recvonly` transceiver and
    two DataChannels (`control` ordered, `state` unordered/`maxRetransmits:0`), creates an offer,
    sends it through the existing `signal` WS route, and sends queued trickle ICE after the
    offer.
  - Host is the answerer: on receiving a guest's offer it creates a per-guest PC, sets the remote
    offer, finds the offered video transceiver, sets it `sendonly`, attaches the captured display
    track with `sender.replaceTrack()`, flushes queued incoming ICE, creates/sets the answer, sends
    it back, then applies initial sender encoding parameters.
  - Both sides queue incoming ICE until the remote description is set and queue outgoing ICE until
    offer/answer signaling has been sent, so trickle candidates cannot race SDP.
  - Incoming offers/answers/ICE are serialized per peer with a promise queue.
  - `ontrack` on the guest attaches the received video stream to the new fixed 2D panel video
    element (`#guest-video`) and starts guest stats reporting.
- UI:
  - `public/index.html` guest stage now has `<video id="guest-video" autoplay playsinline hidden>`
    alongside `#guest-waiting`.
  - `public/ui.js` has `setGuestVideoStream(stream)` to show/play the stream or return to waiting.
  - Host preview remains the existing muted local preview.
- Peer lifecycle cleanup:
  - Guest/host `leave`, host stop-sharing/track-ended (`host-failed`), host socket close,
    `room-closed`, `hidden`, and `resetToTitle()` close all PCs, DataChannels, stats timers and
    host quality timer; UI clears both video elements.

### Quality picker, stats reporting, and hysteresis (M1)

- New `shared/quality.js` (UMD, unit-tested):
  - Bitrates: 240p 300k, 360p 600k, 480p 1.2M, 720p 2.5M; max framerate 30.
  - `senderParams(sourceHeight, targetHeight, maxFramerate)` computes
    `scaleResolutionDownBy = max(1, round(sourceHeight / targetHeight))`, `maxBitrate`,
    `maxFramerate`.
  - `ceilingFor(setting, autoCeiling)`, `stepCeiling(current, direction)` among 360/480/720.
  - Report thresholds: bad if `loss > 5%` or `rtt > 400 ms` or `frozen === true`; good if
    `loss < 3%` and `rtt <= 250 ms` and `fps > 5`.
- Host Quality button (`#quality`) cycles `360p → 480p → 720p → Auto → 360p…`; default is
  `480p`; label comes from `shared/copy.js`.
- Host applies encoding params with `sender.setParameters()`; if the browser rejects
  `scaleResolutionDownBy`, it retries with bitrate/framerate only (no canvas downscale pipeline
  yet — see limitations).
- Guest sends `{t:"stats", loss, rtt, jitter, kbps, height, fps, framesDecoded}` over `control`
  every ~2 s after video arrives, computed from `inbound-rtp` video and `candidate-pair` stats.
- Host per-guest controller:
  - Bad report → target 240p immediately (`entry.down = true`) and sends
    `{t:"quality", target:240, reason:"auto-low"}`.
  - While at 240p, good reports for 15 s → target returns to current ceiling and sends
    `{t:"quality", target:<ceiling>, reason:"auto-high"}`.
  - Frozen detection requires previously decoded frames (`framesDecoded > 0`) with `fps <= 0`
    for 5 s, so startup decode does not trigger false downgrades.
  - Initial/missed sender application is retried on subsequent stats until applied target matches.
- Host Auto mode:
  - Maintains `autoCeiling` (starts from the previous fixed value when switching to Auto, else 480).
  - If any non-down guest has a fresh bad report for ≥ 4 s (and cooldown ≥ 8 s), steps ceiling
    down (720→480→360).
  - If all non-down guests have fresh good reports for ≥ 15 s, cooldown elapsed, and host
    candidate-pair `availableOutgoingBitrate` has headroom for each guest at next bitrate ×1.25,
    steps ceiling up (360→480→720).
  - Entries already individually at 240p are ignored for global Auto ceiling decisions.
  - If `availableOutgoingBitrate` is unavailable, Auto stays conservative and does not raise.

### Roster sync and host hide UI

- New reliable `control` DataChannel JSON messages implemented in v0.2:
  - Host→guest `{ "t": "roster", "seq": n, "peers": [Peer...] }` on channel open and whenever the
    roster changes (join/leave/hide). Guests validate/normalize peers and re-render; this removes
    the stale guest roster gap R-28.
  - Host→guest `{ "t": "quality", "target": height, "reason": "auto-low"|"auto-high" }`.
  - Guest→host `{ "t": "stats", ... }` (above).
- Host roster entries for guests now include a `Hide` button (`public/ui.js`, styled
  `.button.small`). Clicking sends fire-and-forget `hide {target}`; the existing server
  `peer-hidden` broadcast then removes the peer, closes its host PC, updates rosters and shows
  the public notice. Guest target gets `hidden` and returns to title as before.
- `state` DataChannel is negotiated and kept open but unused in flat 2D v1 (pose codec comes in v2).

### Other changes

- `shared/constants.js`: adds `ICE_SERVERS` with public Google STUN
  (`stun:stun.l.google.com:19302`) for now; TURN/UDP credentials remain pending (Q-010/D-016).
- `shared/validation.js`: extracts `validateSignalPayload()` for reuse by server and client
  `parseServer()` validation.
- `shared/copy.js`: adds hide and quality labels.
- `package.json` / lock: version `0.2.0`; adds `test:browser` script (dev-only).
- `public/app.js` hello `clientVersion` is `0.2.0`.

## Tests run (from `app/`)

### Unit / integration (`npm test`)

**54 passed, 0 failed** on dev Node 24 (re-run after move to `app/` and invite removal). New tests
vs v01 (39):

- `test/clientProtocol.test.js` (7): R-22 `welcome` regression; every known server→client message
  decoded; error id preserved; malformed known messages rejected; unknown type tolerated;
  version/JSON/oversize rejected; bounded sanitization.
- `test/quality.test.js` (5): sender params, bitrates/framerate, no upscaling/normalization,
  ceiling helpers, bad/good report thresholds.
- `test/lifecycle.test.js` (3): host socket close closes room/frees key; guest socket close
  notifies host/keeps room; guest cannot hide.

### Browser smoke (`npm run test:browser`)

Dev-only script `test-support/browserSmoke.js` launches headless Chrome/Edge over CDP with fake
media/auto-selected desktop capture, starts an in-process server, and drives three pages. Result
2026-12-15: **all checks passed**:

- Host joins empty room → sees `No room`, clicks Test → hosts room, preview live.
- Guest joins with lower-case room/code → receives real WebRTC video (`videoWidth/Height > 0`,
  frames delivered).
- Host roster has both names; guest roster receives host roster snapshot.
- Quality button cycles `720p | Auto | 360p | 480p` labels from default 480p.
- Second guest joins as duplicate name suffix; both existing guest and host rosters update to 3;
  second guest also receives video.
- Host hides first guest; target returns to title with hidden status; host and remaining guest
  rosters shrink to 2.
- Host leaves; remaining guest returns to title with room-closed status.
- No page console errors or uncaught exceptions across all pages.

## Known gaps / limitations in v02

- Audio (guest mic/mute, host content-audio capture, per-recipient mix, speaking detection) is
  **not** implemented (M2); audio transceivers are deliberately not in the offer yet — they should
  be added together with M2 so negotiation includes `recvonly` host mix + `sendonly` guest mic.
- Avatars/builder not implemented (M2).
- Canvas downscale fallback for browsers rejecting `scaleResolutionDownBy` is not implemented;
  current fallback only drops the scale constraint and keeps bitrate/framerate.
- Auto quality heuristics are a first pass; real-network/CPU tuning and P1/P4 measurements pending.
- Browser smoke is headless Chrome only, dev machine; Firefox/Safari/iOS/Android and real network
  /TURN tests still manual. `test:browser` is not in CI and requires Chrome/Edge installed.
- Per-IP connection/rate limits still not implemented (only global max rooms/connections).
- Invite links are deferred post-v1 (Q-022/D-032) and not present in active source.
- Active source `app/` is untracked (nothing committed). It intentionally contains tests/dev files
  (`test/`, `test-support/`, `.env.example`); only clean runtime files belong in a
  `Deploy/comsit_vNN/` snapshot when cutting a deploy candidate (Q-021/D-031).
- **Live-test patch 2026-12-15:** after deploying v0.2 to the dev/test server, mobile guest video
  could remain black because `#guest-video` lacked `muted` (autoplay policy). `guest-video` now has
  `muted` attribute + JS `video.muted/autoplay/playsInline` and a one-time gesture retry; added
  guest `connectionState`/`iceConnectionState` failure handling with `Could not connect video. Try
  the same Wi-Fi network.` copy (STUN-only caveat). Browser smoke now omits
  `--autoplay-policy=no-user-gesture-required` and asserts guest video is muted/playing. Re-synced
  `Deploy/comsit_v02/` and local deployment target. Voice/audio is still not implemented (M2).
- **TURN requirement + Android UX patch 2026-12-15 (D-033):** `GET /ice` serves
  STUN/TURN config from env (`STUN_URLS`, `TURN_URLS`, `TURN_SECRET` HMAC short-lived creds,
  `TURN_TTL`, static fallback); client fetches `/ice` before joining and creates PCs with
  `iceTransportPolicy: 'all'`, supporting coturn over UDP/TCP/TLS as configured. `server/ice.js`
  added; `test/ice.test.js` added (59 tests total). `noRoomCannotHost` copy now tells devices
  without screen-capture support (e.g. Android Chrome, which does not allow `getDisplayMedia`
  screen capture) to join an active room instead of showing only `No room`. Re-synced
  `Deploy/comsit_v02/` + local target. Requires coturn configured and env vars on server.
- **Terms/privacy/abuse note 2026-12-15:** added footer on app pages with
  `Only share content you have the right to share.` and abuse contact
  `fl5o3b2wp@mozmail.com`; added static `/terms.html` with Content (rights clause), Privacy
  (no accounts/analytics/recording, ephemeral room state, P2P/TURN metadata caveat), and Abuse
  contact; added legal-page styles; browser smoke checks footer + terms page; lifecycle test covers
  `/terms.html` (60 tests total). Re-synced `Deploy/comsit_v02/` + local target.
- **Mobile camera host fallback 2026-12-15:** `public/media.js` adds `supportsCameraCapture()`,
  `captureMode()` (mobile UA prefers camera; desktop prefers screen capture with camera fallback
  if display capture lacks support) and `requestCameraStream()` (`getUserMedia` front camera, video
  only for now); `selfCheck()` validates live camera track + frames like screen capture.
  `app.js` uses `supportsHosting()` for the no-room Test button and `Testing your camera...` copy
  on camera hosts. Browser smoke adds an Android-UA emulated mobile page that creates a room via
  fake camera and streams to a desktop guest; all checks pass. Re-synced `Deploy/comsit_v02/` +
  local target. This enables phone webcam hosting, not system screen capture (mobile browser
  limitation).
- **Follow-up 2026-12-15 (terms/camera/fullscreen):**
  - `/terms.html` Content section explicitly states comsit is not intended for any illegal
    content, especially pornographic or harmful content.
  - Camera is host-only and restricted to mobile devices where screen capture isn't available;
    desktop no longer falls back to camera.
  - Mobile camera hosts get a `Switch camera` button (`getUserMedia` facingMode user ↔
    environment) that replaces the track on all host senders and updates preview; old stream is
    stopped only after successful switch.
  - Both host preview and guest video have `Fullscreen` buttons using
    `requestFullscreen`/`webkitRequestFullscreen`/`webkitEnterFullscreen` with fullscreen CSS
    (`100vw × 100vh`, `object-fit: contain`). Browser smoke verifies buttons, mobile camera
    switch to a live guest stream, and desktop host has no camera switch button. 60 tests + smoke
    pass; bundle/target re-synced.
- **Deploy helper 2026-12-15:** added `app/deploy.sh` (also copied to `Deploy/comsit_v02/deploy.sh`
  and local deployment target). Run on server after uploading: `cd /opt/comsit && bash deploy.sh`.
  It verifies required runtime files, runs `npm install --production`, reads `realm` and
  `static-auth-secret` from `/etc/turnserver.conf` to set `TURN_URLS`/`TURN_SECRET`/`TURN_TTL`
  (overridable via env), exports `HOST=127.0.0.1 PORT=3000`, starts or restarts PM2 `comsit` with
  `--update-env`, runs `pm2 save`, waits for `/health`, prints `/health` + `/ice`, warns if TURN
  entries are missing, and dumps PM2 logs on failure.
- **M2 audio + mics + privacy mode 2026-12-15:** added `public/audio.js` (Web Audio helpers,
  source/gain/destination, local playback, level meters, unlock/close); guest offer now has three
  transceivers in order video recvonly, audio recvonly (host mix), audio sendonly (guest mic);
  host attaches a per-guest Web Audio mix destination (content audio + host mic + other guest
  mics, excluding recipient), monitors guest mics locally, detects speaking with 200ms analyser
  meters and broadcasts `{t:'speaking', id, speaking}` to guests for roster highlight.
  - Host and guest `Mute me`/`Unmute me` buttons (`#host-mic`, `#guest-mic`) toggle live mic
    tracks; mic denial non-fatal (`Mic off`, click retries). Host also requests mic and guest
    audio plays via hidden `#guest-audio` with autoplay priming/gesture retry.
  - Host `Privacy mode: Off/On` button replaces outgoing video senders with a black canvas
    `captureStream` track and silences content audio + host mic for guests (privacy button hides
    mic label as Mic off while active; guest mics still mixed to other guests).
  - Browser smoke extended: host mic ready + privacy toggle, guest mic mute/unmute + guest host
    audio track presence, mobile host mic ready, privacy mode black-frame pixel check
    (luma ~49 -> 0.0) and restored video afterward. 60 unit tests + smoke pass. `deploy.sh`
    required-files list updated for `public/audio.js`; bundle/target re-synced (22 files).
- **Prompt/validation/portrait follow-up 2026-12-15:** host test prompt is now
  “This room doesn't exist yet, want to try to Host?” with `YES` (`#test-host`) and `NO`
  (`#decline-host`) buttons; `NO` hides the prompt, clears Room and Code, keeps Name, clears
  status/errors, focuses Room. Blank Name/Room/Code are always rejected client-side before the
  network call with `Please fill in Name, Room, and Code.` (invalid characters still show
  `Letters and numbers only`). Portrait is now allowed on the title screen on mobile; only
  `body.in-room` hides the app and shows `Rotate to landscape` in portrait (UI.showRoomScreen adds
  `in-room`, UI.showTitle removes it). Browser smoke covers YES/NO prompt, NO clearing, blank-field
  validation, and portrait title allowed vs portrait room requiring landscape. 60 tests + smoke
  pass; bundle/target re-synced.
- **Host screen-audio warning 2026-12-15:** `Media.supportsDisplayAudio()` detects browsers that
  cannot capture screen audio (Firefox always, desktop Safari); on desktop screen host YES, if
  unsupported, title shows warning `This browser can't share screen audio. For shared sound, use
  Google Chrome or Edge. You can still host video without shared audio.` with `Host without sound`
  and `Cancel`. Cancel returns to host prompt; Host without sound proceeds. After capture, if a
  screen host has no captured content audio track, host area shows a warning status advising
  Chrome/Edge and enabling Share audio. Browser smoke adds Firefox-UA flow verifying warning,
  cancel, and hosting without sound. 60 tests + smoke pass; bundle/target re-synced.
- **OS-aware screen-audio warning 2026-12-15:** `Media.supportsSystemDisplayAudio()` identifies
  Windows/ChromeOS (Chromium whole-screen audio possible) vs Linux/macOS (Chromium only shares tab
  audio). Post-capture missing-audio warning now tells Linux/macOS users to share a browser tab
  with Share tab audio enabled or use a loopback device, instead of just telling them to use
  Chrome. Bundle/target re-synced.
- **Windows screen-audio hint wording 2026-12-15:** Windows/ChromeOS missing-content-audio status
  now explicitly tells users to choose Entire screen and tick “Share system audio” (or choose a
  tab and tick “Share tab audio”). Re-synced bundle/target.
- **Local prefs + avatar builder 2026-12-15:** added `shared/avatar.js` (bounded avatar schema,
  sanitize, canvas 2D avatar drawing) and `shared/localStore.js` (`localStorage` key
  `comsit.prefs.v1` for `{remember,name,avatar}` with safe fallbacks). Title screen has collapsible
  Avatar editor (head, skin, hair style/color, eyes style/color, brows, nose, mouth, shirt color)
  with live preview, plus `Remember username and avatar` checkbox checked by default. Name is
  saved on change/validation; avatar on change; unchecking clears stored name/avatar and keeps
  `{remember:false}`. Roster renders small canvas avatars; guest sends `{t:'avatar'}` over control,
  host stores/broadcasts via roster snapshots. Added `test/avatar.test.js` +
  `test/localStore.test.js` (69 tests total). Browser smoke verifies host roster avatar canvas,
  Firefox-UA name/avatar persistence across reload, and remember opt-out clearing/defaults. Bundle
  and deploy target synced (24 files).
- **Avatar follow-up 2026-12-15:** draw order fixed so long back hair is behind head and
  shoulders (hair first, then shirt/shoulders, neck, head, top hair); added `facialHair` dropdown
  (none/stubble/mustache/goatee/beard using hair color), `lipstick` dropdown
  (none/natural/red/pink/berry/purple), and `Randomize` button (`Avatar.randomize()` picks valid
  parts/colors, updates preview, saves when Remember is checked). Avatar editor controls/schema/
  tests/smoke (randomize + persistence incl. new fields) updated; 70 tests + smoke pass; bundle
  and target synced (24 files).
- **Portrait bypass 2026-12-15:** rotate overlay has `Continue anyway` button; clicking adds
  `body.ignore-portrait` and CSS portrait gate applies only to `body.in-room:not(.ignore-portrait)`,
  so users (e.g. desktop window with portrait aspect) can proceed. Browser smoke verifies bypass
  hides overlay and shows room UI in portrait. Bundle/target synced.
- **PC never sees rotate gate 2026-12-15:** `Media.isMobileDevice()` exported; app adds
  `body.mobile-device` only for mobile UA/touch detection. CSS rotate gate now targets
  `body.mobile-device.in-room:not(.ignore-portrait)`, so PC/narrow desktop windows always render
  room UI; mobile flat/Cardboard still get rotate prompt with Continue anyway. Browser smoke
  verifies desktop portrait viewport has no mobile class/no rotate overlay and mobile UA does.
  Bundle/target synced.
- **Security/accessibility hardening 2026-12-15:** removed public `GET /ice` endpoint; TURN
  `iceServers` now delivered only in authenticated WS room replies (`created`, `joined`,
  `became-guest`, and `guest-joined` host refresh); client caches them in state and no longer
  fetches HTTP; server protocol validators bound/validate ICE URLs/credentials. Added per-IP
  connection cap (`MAX_CONNECTIONS_PER_IP`, default 20, close code 4005) and per-IP active room
  cap (`MAX_ROOMS_PER_IP`, default 5) keyed off last `X-Forwarded-For` IP (or non-loopback socket
  IP; loopback without proxy header skips per-IP limiting). Added tests `limits.test.js` and
  updated `ice.test.js`/client protocol tests (74 tests total). Accessibility: focus outlines for
  selects/summary, 44px small buttons/avatar controls/remember row, canvas/video ARIA labels.
  `.gitignore` now excludes all `Deploy/*` bundles except `Deploy/README.md` per Daven decision.
  Bundle/target synced.
- **Guest mic Android/Chrome hardening 2026-12-15:** guest offer now negotiates the mic
  `sendonly` transceiver with a silent WebAudio destination placeholder track (then `replaceTrack`s
  the real mic) so browsers that struggle with replacing a track on a trackless sendonly sender
  still transmit. Host local monitoring of guest mics now uses hidden native `<audio>` elements
  per guest (gesture-retry if autoplay blocks) instead of Web Audio `context.destination`; Web Audio
  graph remains for per-guest outgoing mixes. Browser smoke adds WebRTC stats assertion that guest
  mic packets are sent by guest and received by host plus presence of host `.host-guest-audio`
  element. 74 tests + smoke pass; local bundle/target synced (uncommitted after checkpoint).
- **Immersive avatar preview 2026-12-15:** `Avatar.drawImmersiveAvatar()` added (canvas 96×120
  under a labeled `Immersive Preview` card below Randomize in the avatar builder): scaled head/face
  in front of one long generic rounded-rectangle torso (shirt color regardless of gender), floating
  hands same skin color as face; back long hair behind torso/head. 2D preview/refactored head
  drawing shares helpers; unit test verifies both draw paths; browser smoke checks immersive
  preview label/canvas renders (non-empty data URL). 74 tests + smoke pass; bundle/target synced
  (uncommitted).
- **Android camera-switch fix 2026-12-15:** camera switch now stops the current camera stream
  before requesting the new facing mode (many Android devices only allow one open camera at a
  time), requests `facingMode` `{exact}` first with ideal fallback, and restores the previous
  camera (or ends host-failed if restoration fails) on switch failure. Browser smoke verifies a
  new camera track id replaces the old one while guest video continues. 74 tests + smoke pass;
  bundle/target synced (uncommitted).
- **Code field privacy toggle 2026-12-15:** Code input is `type=password` hidden by default with
  an eye SVG button (`#toggle-code`, 44px, aria-label Show code/Hide code, aria-pressed) that
  toggles text/password and eye slash visibility. Visibility resets to hidden on NO/clear,
  title reset, and initial load. Browser smoke checks default hidden, reveal, and hide again.
  74 tests + smoke pass; bundle/target synced (uncommitted).
- **Privacy-mode adjustment + host confirmations 2026-12-15:** privacy mode now only blanks
  host outgoing video (black canvas/track) and no longer touches content/host mic audio; guest
  overlay shows `HOST HAS PAUSED STREAMING` via `{t:'privacy', on}` control messages (sent on
  toggle and channel open). Host `Stop sharing` and `Leave` now open a YES/NO confirmation dialog
  (`Leave??This will close the room for everyone.` / `Stop sharing??This will close the room for
  everyone.`), with cancel on NO/Escape and focus handling; guests leave without confirmation.
  Browser smoke updated to assert host mic stays live during privacy, guest paused overlay
  text/toggle, both confirmation dialogs cancel, leave YES and stop-sharing YES close rooms.
  74 tests + smoke pass; bundle/target synced (uncommitted).
