# 05 — Testing strategy

The archive's `TESTING-PLAN.md` is a good manual checklist; it is not a test plan. This adds
automation where automation is honest, and marks the places where only real hardware will do.

## Layers

| Layer | Tool | What it proves | Runs |
| --- | --- | --- | --- |
| Unit | `node:test` | Validation, names, room state machine, hide, routing, relay grants, state codec | Every push |
| Protocol contract | `node:test` + shared schemas | Both sides accept/reject the same messages; malformed input is safe | Every push |
| Browser e2e | Playwright + Chromium, fake media | Join/create race, suffix, video/quality, mute, hide, close, multi-guest | Every PR |
| Manual device | Real phones/headsets | Display picker, gyro, iOS audio, WebXR, gamepad, real NAT/TURN | Every release |
| Performance | `getStats` + OS metrics | Host CPU/upload, relay cost, Auto behaviour | Each milestone |

> **Runtime split:** production runs an **older pinned Node** that may not include `node:test`.
> The tools above are for dev/CI on a newer Node. Keep server code compatible with the
> production runtime (CommonJS, no modern-only syntax), and do not run `node --test` in
> production. If on-server smoke tests are needed, use a compatible runner rather than changing
> the runtime. Exact versions are in the gitignored local deployment file.

## Unit tests (highest value first)

**Validation / normalization**
- ASCII alphanumeric 1–24 for name/room/code; trim; reject spaces, emoji, punctuation, empty.
- Room key lowercasing; Name display casing preserved; duplicate check case-insensitive.
- Name suffix: `Daven`, `Daven (1)`, `Daven (2)`; `daven` collides; suffix never typed.

**Room state machine**
- `join` absent → `no-room`, no state created.
- `create` absent → host; second `create` → guest + `became-guest`; second client must stop track.
- `create` then `join` while host PC is still opening → guest waits, no pending state leak.
- Guest leave → room survives, host notified; host leave/close → room deleted, guests closed.
- Host `leave { reason:"host-failed" }` → room deleted, key freed, `room-closed` reason `host-failed`; a guest sending `host-failed` is treated as `left`.
- Two simultaneous creates processed one-at-a-time (atomic insert).
- Room full at 10 guests; 11th gets `ROOM_FULL`.
- Hidden name rejoin → `HIDDEN`; different name → allowed; new room clears the set.
- Server restart → maps empty, no persistence writes.

**Signaling routing**
- Host→guest and guest→host allowed; guest→guest denied.
- Guest→guest allowed only for a granted relay edge; released edge denies again.
- `from` is overwritten by the server, never trusted from a client.
- `hide`/`relay-assign` from a guest → `NOT_HOST`.
- Oversized payload rejected; unknown `type` ignored or errored without crashing.
- `hello` required before `join`; version mismatch closes cleanly.

**Relay (v1.5)**
- Parent must be a guest, not the host; max 2 children; max depth 2; no cycles.
- Parent leaving revokes edges and notifies host + children.
- Child leaving revokes its edge.
- High guest cannot be a relay child.

**State codec**
- Round-trip at bounds (`x/z` min/max, yaw 0/359.99, pitch, hand coords).
- Truncated/short packets rejected without throwing; unknown version ignored.
- 11-peer snapshot size stays under budget (~154 bytes).

## Protocol contract tests

- `shared/protocol.js` exports a validator per message type; test valid + one invalid per field.
- Snapshot each server→client message shape so accidental field renames fail fast.
- Fuzz: random JSON, deeply nested objects, huge strings, `NaN`/`Infinity`, null bytes.
- Assert error codes never contain room/code/name/IP.

## Browser e2e (Playwright, Chromium)

Launch flags:

```
--use-fake-device-for-media-stream
--use-fake-ui-for-media-stream
--autoplay-policy=no-user-gesture-required   # test only
--auto-select-desktop-capture-source=Entire screen
```

Use one browser, separate `BrowserContext`s per peer (separate storage/permissions). Grant
`microphone`. For quality tests, throttle per page with CDP `Network.emulateNetworkConditions`.

| Test | Flow |
| --- | --- |
| E2E-01 | Host create: A joins empty → test → create; B joins → guest; A sees `guest-joined` |
| E2E-02 | Race: A and B both `create`; exactly one `created`, one `became-guest`; loser's track is stopped |
| E2E-03 | Username suffix: three contexts named `Daven` → `Daven`, `Daven (1)`, `Daven (2)` |
| E2E-04 | Video: guest receives a video track and `videoWidth/Height` matches target |
| E2E-05 | Quality: host cycles 360/480; guest height/texture changes without renegotiation |
| E2E-06 | Auto: throttle guest; host downgrades to 240 within 10 s; no flap over 30 s |
| E2E-07 | Mute: guest disables track; host speaking flag stops; other guest hears silence (track stats) |
| E2E-08 | Hide: host hides B; B socket closes, others get `peer-hidden`, B cannot rejoin same name |
| E2E-09 | Close: host `leave` sends `room-closed host-left`; host `track.stop()` sends `room-closed host-failed`; guests return to title |
| E2E-10 | Guest leave: room survives; host roster shrinks |
| E2E-11 | Mic denied: guest joins as viewer with `Mic off`, no crash |
| E2E-12 | Refresh: guest refresh is a new join; old peer is gone; name suffix updates |
| E2E-13 | Multi-guest: 1 host + 4 guests, all receive video, roster stable 2 min |
| E2E-14 | Landscape: portrait viewport hides room UI and shows only `Rotate to landscape` |
| E2E-15 | Protocol: bad version / malformed message closes without server crash |
| E2E-16 | Relay (v1.5): 1 host + 3 guests, 2 Low; parent→child video flows; parent leave fails over |
| E2E-17 | Self-check fail: fake stream with no video track / 0×0 → no `create`, no room, `Cannot host...` copy |
| E2E-18 | Auto-release: A creates, B joins, A `track.stop()` → B gets `host-failed`, title; C can immediately `create` the same key as host |

Not reliable in headless Chromium (do manually): real display picker UI, iOS Safari audio
unlock, gyro permission, WebXR sessions, Bluetooth gamepads, TURN over real NAT.

## Manual device matrix (from the archive, kept)

- PC: Chrome, Edge, Firefox — flat 2D, immersive WASD/mouse (v2).
- Android: Chrome — 2D, touch immersive, Cardboard + gamepad (v2).
- iPhone/iPad: Safari — 2D guest only (host must be blocked), immersive touch/gyro (v2).
- Meta Quest / Pico 4 Ultra / Steam Frame — WebXR (v2).
- Cardboard: iPhone + Android, gamepad with and without thumbsticks (v2).
- Network: same LAN, mobile hotspot, throttled 1 Mbps/200 ms, UDP-blocked network (expected fail).

Manual pass records: device, browser version, result, notes, screenshot. No room/name data.

## Mapping to archive tests

| Archive test | Milestone | Automated? |
| --- | --- | --- |
| T1–T3 host test / no room | M0/M4 | E2E-01/17, partial; real picker manual |
| T4 guest connects | M1 | E2E-04 |
| T5 create race | M0 | E2E-02 |
| T6–T8 close / leave / blip | M1 | E2E-09/10/18; blip manual |
| T9–T12 usernames | M0/M3 | E2E-03 + unit |
| T13–T16 quality/no sync | M1 | E2E-05/06; T16 manual |
| T17–T20 relay | M5 | E2E-16 partial; tree manual |
| T21–T24 mute/hide | M2/M3 | E2E-07/08 + unit |
| T25 landscape | M1 | E2E-14 |
| T26–T27 2D-only | M2/M6 | T26 E2E; T27 manual |
| T28–T31 immersive/VR | M6/M8 | Manual |
| T32–T36 Cardboard | M7 | Manual |
| T37–T39 avatars | M2/M6/M7 | Builder unit + manual visuals |

## Performance tests

Measure with `RTCPeerConnection.getStats()`:

- `outbound-rtp`: `bytesSent`, `framesEncoded`, `totalEncodeTime`, `qualityLimitationReason`.
- `remote-inbound-rtp`: `packetsLost`, `roundTripTime`, `jitter`.
- `candidate-pair`: `currentRoundTripTime`, `availableOutgoingBitrate`.
- Host process CPU: Chrome Task Manager / OS counters; also board temperature on phones.

Scenarios:

| ID | Scenario | Pass shape |
| --- | --- | --- |
| P1 | Host 1080p source, 1/3/6/10 guests on High 480p | Upload grows ~linearly; CPU < 60% on a mid laptop at 6; UI stays responsive |
| P2 | 6 guests, 3 Low, one relay | Host upload drops vs direct; relay CPU acceptable on a mid phone |
| P3 | Relay hop latency | +100–200 ms per hop; no visible freeze |
| P4 | Guest 200 ms RTT / 1 Mbps | Drops to 240p and remains watchable |
| P5 | Same phone, 2D vs immersive | 2D uses less CPU/GPU |
| P6 | 2-hour room | No growth in listeners/tracks/PCs; memory flat |

Budgets are starting points, not product promises; tune after first measurements.

## CI plan

- `npm test` — unit + protocol on every push (Linux, newer Node; production stays on its older pinned runtime).
- `npm run test:e2e` — Chromium headless on PRs (may be skipped for docs-only changes).
- On failure: save Playwright trace/screenshot/video; no user data (fake names only).
- Release: manual matrix + performance sheet + v1 acceptance checklist.

## New tests the archive does not cover

1. Host content audio present/absent; tab vs window share (manual).
2. `track.onended` / browser "Stop sharing" auto-releases (`host-failed`), frees the key; a failed self-check creates no room; the next client can immediately `create`.
3. Mic permission denied, then retry.
4. Audio unlock after gesture on iOS; double-play/echo check.
5. Case-insensitive room/code join; case-insensitive duplicate names.
6. Hidden user rejoin same name (blocked) vs different name (allowed), then new room (allowed).
7. Room full / 11th guest.
8. Protocol version mismatch and oversized payload.
9. Server restart mid-room; guests get a clean close, no zombie rooms.
10. UDP-blocked network: explicit failure copy, no hang.
11. Multiple tabs on one device with the same name.
12. Guest leaves during offer; host leaves during offer.
13. Quality hysteresis: no flapping under borderline loss.
14. Relay parent leaves while child is mid-offer.
15. Resource leak: close 50 rooms/PCs; check listeners, tracks, AudioContexts, map sizes.

## Observability (no PII)

- `/healthz`: `{ ok, uptime, rooms, connections }` — counts only.
- Optional `/metrics`: connection/room/error counters; no labels containing room/name/ID/IP.
- TURN: bytes relayed and allocation count, for detecting UDP-blocked users.
- No analytics, no crash reporting with identifiers, no packet/content capture.
