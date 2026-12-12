# 04 — Roadmap and milestones

Product versions: **v1** flat 2D, **v1.5** 240p relay, **v2** immersive/Cardboard/WebXR.
Milestones `Mx` are build order; they are not the same as the archive's "Phases".

## Sequencing change vs the Meta AI plan

The archive puts the avatar sub-agent last (sub-agent 8) while 2D-only mode needs avatars from
day one, and it builds the WebRTC layer implicitly under "host video". This roadmap:

1. builds **shared protocol + server state machine first**, with unit tests (cheapest place to
   get race/username/hide logic right);
2. proves **one host + one guest video** before adding people, audio, or avatars;
3. moves the **avatar builder into v1** (D-018);
4. makes **v1 hardening/deployment its own milestone** before relay;
5. keeps **immersive/Cardboard/WebXR as v2**, after v1.5, so 3D cannot destabilize the core.

```
M0 Foundation ─► M1 One-to-one video ─► M2 Audio + avatars ─► M3 Multi-guest + hide
                                                                      │
                                          M5 Relay v1.5 ◄── M4 Hardening v1
                                                │
                                                ▼
                                          M6 Immersive ─► M7 Cardboard ─► M8 WebXR
```

## M0 — Foundation (protocol + server + title)

| # | Task | Notes |
| --- | --- | --- |
| M0.1 | Scaffold root `package.json`, no-build `public/` client, `server/`, `shared/` | Server compatible with the production runtime; pinned Express + `ws`; tests on newer Node dev/CI; no framework |
| M0.2 | `shared/`: constants, validation, copy, protocol guards, binary state codec | Unit-tested |
| M0.3 | Server: `hello`/`join`/`create`/`leave`, in-memory rooms, case-insensitive keys | Atomic create |
| M0.4 | Server: username suffix, hidden set, room close (incl. `host-failed`), heartbeat, allowlist logging | Tests for race/names/close |
| M0.5 | Client: landscape gate, title fields, inline validation, Join, no-room, Test host, host self-check, create, copy | Works with a dummy track |
| M0.6 | Client: show/stop screen track, auto-release on capture failure (`leave host-failed`), handle `became-guest`, keep Name/Room/Code on close | Track cleanup |
| M0.7 | Health endpoint, config via env, `.env.example` | No secrets committed |

**Exit:** two browser tabs can create/join the same room; first wins; second sees `became-guest`;
duplicate names get `(1)`; a failed self-check creates no room/key; a host that fails after
create frees the key; server unit tests green; no media needed yet. The deployment leg (DNS, TLS,
reverse proxy, process manager, WSS) is already proven by the Meta AI sample prototype; M0
replaces its signaling beside it, not its hosting.

## M1 — One-to-one video (flat 2D)

| # | Task | Notes |
| --- | --- | --- |
| M1.1 | Pre-negotiated transceiver offer/answer; trickle ICE; server routing | One offerer (guest) |
| M1.2 | Host `getDisplayMedia` self-check (live track + first frame), attach track, muted preview | D-021; any surface with a live track |
| M1.3 | Guest renders video in the fixed 2D panel | `video` autoplay, playsinline |
| M1.4 | Per-sender High/Low parameters; host quality picker 360/480/720/Auto | D-003, D-009 |
| M1.5 | Guest stats report + Auto downgrade/upgrade with hysteresis | Loss/RTT/freeze |
| M1.6 | Host auto-release on `track.onended` (`host-failed`), host `leave`, guest leave, room close | Browser "Stop sharing"; key freed |
| M1.7 | Landscape behaviour on phones; portrait shows only the rotate copy | CSS orientation |

**Exit:** PC host + phone guest watch together in landscape; quality changes without
renegotiation; stopping the share frees the room key and guests return to title; A/V basic e2e
passes.

## M2 — Audio, avatars, flat social

| # | Task | Notes |
| --- | --- | --- |
| M2.1 | Guest mic `getUserMedia`, mute/unmute via `track.enabled` | Mic denial non-fatal |
| M2.2 | Host content audio capture + per-recipient Web Audio mix | D-004; echo caveats |
| M2.3 | Host-side speaking detection + speaking flag fan-out | D-005 |
| M2.4 | Avatar builder (canvas parts) + local session state | D-018 |
| M2.5 | Roster/seat assignment, static avatar strip, border-glow speaking | 2D-only look |
| M2.6 | Audio unlock on first gesture; local host playback of guests | Autoplay/iOS |
| M2.7 | Copy/UX for mic off, waiting, hidden, closed | Centralized `copy.js` |

**Exit:** 1 host + 2 guests hear the shared content and each other; mute works; speaking glows
the right avatar; avatars persist for the session; no self-echo.

## M3 — Multi-guest, names, moderation

| # | Task | Notes |
| --- | --- | --- |
| M3.1 | Roster fan-out, seat collisions resolved, peer join/leave banners (visual only) | No chat |
| M3.2 | Username suffix display everywhere (2D row, 3D later) | Base name only typed |
| M3.3 | Hide: kick + name block + public notice + PC teardown | D-010 |
| M3.4 | Load: 1 host + 6–10 guests, measure host CPU/upload | D-017 |
| M3.5 | Multiple tabs, refresh/rejoin, duplicate-name edge cases | New session each time |
| M3.6 | Server defensive limits: room size, message size, connection caps | Availability only |

**Exit:** 6+ guests stable for 30 minutes; hide is visible to all and the target cannot rejoin
under the same name; host upload/CPU within budget; T9–T12, T21–T24 pass.

## M4 — v1 hardening and deployment

| # | Task | Notes |
| --- | --- | --- |
| M4.1 | Playwright-Chromium e2e with fake media; CI unit + e2e | See `05-TESTING.md` |
| M4.2 | Browser pass: Chrome/Edge/Firefox/Safari, Android/iOS | Manual matrix |
| M4.3 | Accessibility pass: hit areas, contrast, focus, no hover-only | Elderly audience |
| M4.4 | Single-origin deploy: build a tracked `Deploy/comsit_vNN/` bundle, upload manually via SFTP, run under the process manager, TLS reverse proxy scoped to the app host only, `public/` + `/ws`, coturn UDP with short-lived creds, firewall/docs; leave the other site on the shared parent domain untouched | D-016, D-022; exact host details in the local deployment file |
| M4.5 | Staging deploy + TURN verification + failure UX | UDP-only by design |
| M4.6 | v1 acceptance run (T1–T16, T21–T27, T37–T39) + performance P1/P4/P5 | Sign-off |

**Exit:** staging URL works on a real phone over cellular; v1 acceptance signed off; no
forbidden features; docs updated.

## M5 — Relay for 240p (v1.5)

| # | Task | Notes |
| --- | --- | --- |
| M5.1 | Host RTT/loss/upload collection; candidate ranking | Host-relative first |
| M5.2 | `relay-assign` / `relay-begin` / `relay-release` + edge-gated signaling | Protocol already defined |
| M5.3 | Parent forwards Low to children; host pauses direct Low | Brief overlap |
| M5.4 | Failover on parent leave/failure; host direct fallback | No freeze > 5 s |
| M5.5 | Max 2 children, depth 2, High never relayed | T20 |
| M5.6 | Simple "one relay for all Low" mode first, then tree | Archive's v1.5 path |
| M5.7 | Load/quality test P2/P3; relay CPU on mid device | Re-encode cost |

**Exit:** T17–T20 pass; host upload drops as expected; failover invisible; High always direct.

## M6 — Flat immersive (v2)

Three.js cinema: flat screen, seating area, seat anchors; touch left-half joystick, right-half
look; PC WASD + mouse-drag; optional gyro with drag override; billboard avatars + name sprites;
2D-only peers as still figures; binary state at 10–15 Hz (already built in M0/M2).

**Exit:** T28–T30, T27, T38; 2D-only CPU lower than immersive on the same device (P5).

## M7 — Cardboard (v2)

Stereo L/R with IPD, 3DOF head look via device orientation, gamepad teleport (head raycast),
hand cubes on the mime wall, 3-second idle → 1-second ease to rest, no-thumbstick/no-gamepad
fallbacks.

**Exit:** T32–T36; usable with a real Cardboard + Bluetooth pad.

## M8 — WebXR (v2)

`navigator.xr` session, head tracking, controller hand cubes when present, same cinema/roster;
teleport default, thumbstick walk optional.

**Exit:** manual pass on Quest / Pico 4 Ultra / Steam Frame (or the hardware available).

## Cross-cutting definition of done (every milestone)

- Landscape only; portrait shows only `Rotate to landscape`.
- No accounts, DB, room list, chat, file sharing, 3D movie format, recording, analytics.
- No host promotion/recovery; no grace period unless Daven explicitly asks.
- A host that cannot cast never leaves a room key behind (D-021).
- Every new server message has a schema guard and a unit test.
- No PII in logs; no secrets in the repo.
- Related archive tests updated in `05-TESTING.md` status table.
- Copy comes from `shared/copy.js`, not scattered strings.

## Rough sizing (for planning only, not a promise)

| Milestone | Shape |
| --- | --- |
| M0 | Small–medium; most value per line |
| M1 | Medium; WebRTC edge cases dominate |
| M2 | Medium–large; audio mixing + avatar UI |
| M3 | Medium; load and moderation edges |
| M4 | Medium; deployment/QA, little new product |
| M5 | Large; relay is the riskiest feature |
| M6 | Large; 3D scene/controls |
| M7 | Medium–large; stereo/gamepad |
| M8 | Medium; reuses M6/M7 |

M0–M1 is the point where the concept becomes real; do not start M5–M8 before v1 is signed off.
