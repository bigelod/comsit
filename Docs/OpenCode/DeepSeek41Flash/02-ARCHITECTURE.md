# 02 — Architecture notes (active baseline condensed)

The accepted architecture from BigPickle `02-ARCHITECTURE.md` (D-001…D-023) remains the baseline.
This file summarizes the parts needed for day-to-day work and records where the actual v01
implementation currently sits. If more detail is needed, the archived BigPickle docs have the
long rationale; anything changed from now on should be recorded here (new IDs from D-024 onward).

## Inherited decisions that drive the build

| ID | Decision (short) |
| --- | --- |
| D-001 | **Host-hub star.** Every guest has one media/state connection, to the host. Guest↔guest links exist only for host-assigned 240p relay edges. |
| D-002 | **One `RTCPeerConnection` per pair**, pre-negotiated transceivers; no renegotiation for mute/quality/relay failover; `replaceTrack`/`setParameters`. |
| D-003 | **One captured display track, two renditions** via per-sender parameters: High (360/480/720 picker) and always-available Low 240p. |
| D-004 | **Host content audio captured and mixed per recipient**: `getDisplayMedia` content audio + all guest mics except that recipient (+ optional host mic) → one mixed track per guest. Content audio is best-effort by browser/surface. |
| D-005 | **Speaking detection on host** via Web Audio `AnalyserNode` on each guest mic; broadcast as a flag. |
| D-006 | **Server is a dumb signaler/registry**; stores rooms/roster, arbitrates create, names, signal authorization, relay grants. Never touches media. |
| D-007 | **Server-authoritative lifecycle**: atomic create, first wins; host socket close/leave/track ended/failed self-check closes room immediately. |
| D-008 | **Capability is client-side only**; no `canCast` in signaling; host test = attempt `getDisplayMedia`; iPhone/iPad guest-only by product policy. |
| D-009 | **Host owns quality** (picker = global ceiling; guest Auto is a stats report; host applies High↔Low with hysteresis). |
| D-010 | **Hide = kick + block normalized base name for room instance**, public `peer-hidden`, target socket closed; different-name evasion documented. |
| D-011 | **Room/Code case-insensitive after trim**; duplicate names case-insensitive; display keeps typed casing. |
| D-012 | Opaque server-generated peer IDs; no PII. |
| D-013 | No persistence; restart ends all rooms. |
| D-014 | Logging allowlist only (timestamp, level, error class/scrubbed message, counts); never room/code/name/peer ID/IP/SDP/content. |
| D-015 | Plain ES2019/no-build client in `public/`; CommonJS server compatible with fixed production runtime; unit tests on newer Node dev/CI; JSDoc types in `shared/`. |
| D-016 | TLS reverse proxy in front; coturn UDP-only with short-lived credentials from relay; no TURN TCP. |
| D-017 | Capacity target: 1 host + up to 10 guests (optimize for 2–6). |
| D-018 | Avatar builder (2D static parts) in v1; 3D billboard/hand cubes in v2. |
| D-019 | Two DataChannels per pair: `control` reliable/ordered; `state` unreliable/unordered (10–15 Hz pose). |
| D-020 | Seats assigned by host, included in roster; 2D-only peers occupy seat, send no pose. |
| D-021 | **Host self-check + auto-release**: Gate 1 local check before `create`; any post-create capture failure sends `leave {reason:"host-failed"}`; room key freed; **no auto-promotion**. |
| D-022 | Single-origin deployment: one process serves `public/` + `/ws`; behind TLS reverse proxy/process manager; media stays P2P/TURN. |
| D-023 | Production runtime is fixed/legacy and cannot be upgraded in scope; code/deps/tooling stay compatible; exact versions only in gitignored local note. |
| D-024 | **Directional protocol codecs.** Server input uses strict `parse` (client→server only); browser uses `parseServer`/`validateServerMessageType` for server→client messages, tolerating unknown future server types. Fixes R-22 without weakening server validation. |
| D-025 | **v0.2 M1 media layout:** one `video` transceiver per guest PC (guest offer `recvonly`, host answer `sendonly` with `replaceTrack` of the display track) plus `control` (reliable) and `state` (unreliable) DataChannels. Audio transceivers are deferred to M2 when mic/mix exist; no renegotiation is needed mid-session in v0.2. |
| D-026 | **Reliable `control` DataChannel JSON messages implemented in v0.2:** host→guest `roster {seq,peers}` on channel open and roster changes; host→guest `quality {target,reason}`; guest→host `stats {loss,rtt,jitter,kbps,height,fps,framesDecoded}` every ~2s. Host roster remains authoritative. |
| D-027 | **Quality control v0.2:** host picker cycles 360/480/720/Auto (default 480) and applies per-sender `scaleResolutionDownBy`/`maxBitrate`/`maxFramerate` via `setParameters`; guest reports stats every 2s; downgrade to 240p on `loss>5%`, `rtt>400ms`, or frozen decode (0 fps after decoded frames, 5s); upgrade to current ceiling after 15s stable; Auto changes ceiling after bad/good windows and checks host `availableOutgoingBitrate` headroom. Dynamic-scale rejection retries without scale (canvas fallback not built yet). |
| D-028 | **Host hide UI included in v0.2** (Hide button per guest roster entry) even though M3.3 originally placed it later; server/protocol `hide` already existed. Semantics remain kick + normalized-name block + public notice. |
| D-029 | **Host self-check capture/frame fallback (v0.2):** try `getDisplayMedia({video, audio:true})`, retry video-only on non-user-cancel failures; require `requestVideoFrameCallback` frame only when available, otherwise accept live track with valid dimensions after a short grace wait (R-23/R-24). |
| D-030 | **STUN config:** `shared/constants.js` `ICE_SERVERS` uses a public STUN URL for now; coturn UDP with short-lived credentials stays pending M4/Q-010/D-016. |
| D-031 | **Active source tree is `app/`** (Q-021 answer, 2026-12-15). Develop/test in `app/`; `Deploy/comsit_vNN/` is only a clean runtime-only deploy snapshot cut from `app/` when deploying. `Deploy/comsit_v01/` is kept as the earlier prototype reference; the former `Deploy/comsit_v02/` prototype was moved to `app/`. |
| D-032 | **Invite link/copy invite deferred post-v1** (Q-022 answer, 2026-12-15). `Copy invite` button and `?room=&code=&name=` query prefill removed from active v1 client; can be revisited post-v1. |
| D-033 | **Always allow coturn/TURN over the public Internet** (Daven requirement, 2026-12-15; overrides earlier UDP-only/no-TURN-TCP stance). Server builds ICE config from `STUN_URLS`/`TURN_URLS`/`TURN_SECRET`/`TURN_TTL` (plus static fallback) and now issues `iceServers` only inside WebSocket room replies (`created`, `joined`, `became-guest`, `guest-joined` refresh); no public `/ice` endpoint. Client caches reply ICE servers and creates PCs with `iceTransportPolicy: 'all'`. Configure/coturn should advertise UDP + TCP + TLS transports as needed; direct path still tried first, TURN used when direct fails (VPN/guest-isolation/CGNAT). Short-lived HMAC credentials preferred; static creds fallback supported. |
| D-034 | **M2 audio topology:** guest offer has video recvonly, audio recvonly (host mix), audio sendonly (guest mic). Host mixes content audio from `getDisplayMedia` (best effort) + host mic + all guest mics except the recipient via Web Audio per-guest `MediaStreamAudioDestinationNode`; host monitors guest mics locally. Guest mic and host mic use `getUserMedia({audio:echoCancellation/noiseSuppression/autoGainControl})`; mute toggles `track.enabled`/gain on the fly; denied mic is non-fatal (`Mic off` and retry on click); guest plays host mix through hidden `#guest-audio`. |
| D-035 | **Host privacy mode (updated 2026-12-15):** toggling privacy only replaces host video senders with a black canvas capture stream (fallback disables display track); host mic and audio are NOT muted automatically (host mic mute remains independent), and guests see a `HOST HAS PAUSED STREAMING` overlay via `{t:'privacy', on}` control message. |
| D-036 | **Speaking indicator:** host runs AnalyserNode RMS meters (200 ms poll) on host/guest mic tracks, broadcasts `{t:'speaking', id, speaking}` over reliable control; roster name pills highlight with `.speaking` border glow. |
| D-037 | **Local prefs + 2D avatars:** browser `localStorage` key `comsit.prefs.v1` stores `{remember, name, avatar}` only when the title-screen "Remember username and avatar" box is checked (default on). Unchecking clears stored name/avatar and keeps only `{remember:false}` so it stays off; clearing browser site data resets all. Avatar parts are bounded/sanitized enums + hex colors (`shared/avatar.js`, canvas-drawn); guest sends avatar to host over control `{t:'avatar', avatar}` and host roster distributes avatars to guests. |

## Actual v0.2 implementation shape

Active v0.2 source lives in `app/` (moved there from the `Deploy/comsit_v02/` prototype folder
per D-031; `Deploy/comsit_v01/` remains untouched as the earlier prototype reference). Files in
`app/`:

```
Deploy/comsit_v01/
  server.js               # entry, load config, listen, graceful stop
  package.json / lock     # express + ws pinned; lockfile v1
  .env.example
  server/
    app.js                # express app, security headers, static + /shared, /health, /ws protocol
    rooms.js              # RoomStore: rooms map, peers, names, seats, hidden names
    config.js             # env parsing/clamping
    log.js                # allowlisted JSON logger
  public/
    index.html, styles.css, ui.js, media.js, app.js
  shared/
    constants.js, validation.js, protocol.js, copy.js, stateFormat.js, quality.js
  test/                   # node:test unit/integration tests (54 in v02)
  test-support/helpers.js, browserSmoke.js
```

- Shared modules use a UMD wrapper to work both in Node (`require`) and browser globals
  (`window.Comsit.*`), loaded via `<script src="/shared/...">` (including `/shared/quality.js`).
- Server serves `public/` at `/` and `shared/` at `/shared` (needed by the browser client).
- Security headers/CSP are set in `server/app.js`; `script-src 'self'`, no inline scripts.
- The client state machine in `public/app.js` uses raw `WebSocket` + JSON envelopes for signaling,
  `RTCPeerConnection` (guest offerer/host answerer) for M1 video, and `control` DataChannel JSON
  for roster/stats/quality. `public/media.js` handles host capture self-check.
- v0.2 has M0 + core M1 video path + early host hide UI; **no audio/mic/mixing, avatars, TURN,
  relay, or 3D modes yet**.

## Resolved process question (Q-021 → D-031)

Daven chose a separate `app/` folder for active source (not repo root, not `Deploy/`). Active
development/tests happen in `app/`; `Deploy/comsit_vNN/` is generated only as a clean runtime-only
deploy snapshot (`server.js`, `package.json`, lockfile, `server/`, `public/`, `shared/`) when
cutting a deploy candidate. `Deploy/README.md` documents this. `Deploy/comsit_v01/` stays as an
earlier prototype reference; tests/dev files live in `app/` and are never copied into a deploy
bundle.

## Inherited design notes worth not forgetting

- **Echo/feedback caveat (RK-03):** host content capture on speakers with guest voices can feed
  back. Prefer tab capture, headphones, or pausing host guest playback; content audio is
  best-effort. Audio unlock on Join/Test gesture; guest echo cancellation defaults on.
- **RFC/UX constraints:** always landscape (portrait shows only `Rotate to landscape`); English
  copy centralized in `shared/copy.js`; no chat/files/accounts/room list/recording/analytics/E2EE.
- **No host recovery:** host leaving/stopping share closes room immediately for everyone; title
  keeps Name/Room/Code so rejoin is easy.
- **Security posture:** room+code is a speed bump, not a password; DTLS-SRTP is browser-mandatory;
  IPs are visible between P2P peers; availability limits exist (global caps today; per-IP later).
- **v2 boundary:** immersive/Cardboard/WebXR are after v1.5; keep mode files/stubs separate so 3D
  cannot destabilize the v1 core.
