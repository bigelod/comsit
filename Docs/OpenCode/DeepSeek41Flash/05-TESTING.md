# 05 — Testing notes

Baseline testing strategy is BigPickle `05-TESTING.md` (kept in archive for detail). This file
tracks what exists and what to add next.

## Current automated tests (`app/`, v0.2 active source)

Run from `app/`: `npm test` (`node --test`, dev machine Node 24; **not** on the fixed production
runtime).

Result 2026-12-15: **74 passed, 0 failed** (includes `test/avatar.test.js` 5, `test/localStore.test.js`
5, `test/ice.test.js` 5 with WS-reply TURN test, `test/limits.test.js` 3 per-IP limit tests,
`test/lifecycle.test.js` 4 incl. `/terms.html`). (v01 baseline in `Deploy/comsit_v01/` remains
39/39, untouched.)

New v02 test files:

- `test/clientProtocol.test.js` (7): `parseServer` decodes every known server→client message,
  rejects malformed known shapes/version/JSON/oversize, tolerates unknown future types, bounds
  fields; R-22 `welcome` regression.
- `test/quality.test.js` (5): sender params/bitrates/framerate, no upscaling/normalization,
  ceiling/step helpers, bad/good report thresholds.
- `test/lifecycle.test.js` (3): host socket close closes room/frees key; guest socket close
  notifies host/keeps room; guest cannot hide.
- `test/ice.test.js` (5): ICE defaults/URL parsing/TURN credentials/TTL clamp; TURN delivered in
  WS room replies (`created`/`joined`/`guest-joined`) and `/ice` is 404.
- `test/limits.test.js` (3): per-IP connection cap (close 4005), loopback-without-proxy skip,
  per-IP active room cap frees after host leaves.
- `test/avatar.test.js` (5) + `test/localStore.test.js` (5): avatar schema/sanitize/randomize and
  localStorage remember/opt-out/corrupt/blocked storage behavior.
- Browser smoke includes host/guest audio mics, privacy black frames, PC portrait bypass, mobile
  camera switch, Firefox warning/continue, local prefs persistence/remember opt-out.

### Browser smoke test (dev-only)

Run from `app/`: `npm run test:browser` (script `test-support/browserSmoke.js`; requires Chrome
or Edge installed, or `CHROME_PATH`; uses fake media flags and CDP). Result 2026-12-15:
**passes** (also re-run after moving source to `app/` and removing invite UI).

Checks: host joins empty room → Test → hosts; guest joins with lowercase room/code → receives
real WebRTC video frames; host/guest roster sync; quality button cycles labels; second guest joins
with suffix, both rosters update to 3 and second guest gets video; host hides first guest (target
secret/title, rosters shrink); host leaves, remaining guest returns to title; no page console
errors or uncaught exceptions.

Not in CI yet, not run on production runtime, headless Chrome only. Real device/Firefox/Safari
matrix remains manual.

## v01 baseline tests (`Deploy/comsit_v01/`)

Result 2026-12-15: **39 passed, 0 failed**.

| File | Coverage |
| --- | --- |
| `test/validation.test.js` (8) | Field rules, room keys, name suffixes, seats, join/hello/signal/leave validation |
| `test/protocol.test.js` (6) | Envelope encode/parse, UTF-8 buffer, version mismatch, malformed input, oversized payload, signal normalization |
| `test/stateFormat.test.js` (5) | Binary state codec round-trip/clamping/bounds/size/truncation |
| `test/rooms.test.js` (8) | Room store: absent join, atomic create, suffixes, full, hide, new-room hidden reset, host-only hide, delete/close |
| `test/server.test.js` (12) | Health, hello requirement, version close, create+join, no-room, create race, room full, guest leave, host-failed auto-release, hide, signal routing, unknown types |

Note: these v01 tests exercise the **server** and **shared modules** only. There is no browser
test and no test that decodes server→client messages with the browser path, which is why R-22 was
not caught in v01. (Server tests assert server-emitted JSON directly; v02 added client decoder
tests and the browser smoke.)

## Remaining test layers / priorities

- Extend browser smoke/E2E with: host self-check failure (no video track → no create), host
  stop-sharing (`track.stop()` → `host-failed`, key freed, next host can create), create race with
  fake capture, mic denied/mute (with M2), quality target actually changing decoded height under
  throttled CDP network, portrait viewport gate (E2E-14), malformed protocol (E2E-15).
- Move browser smoke/Playwright into CI (E2E-01…E2E-18 in baseline) and add screenshots/traces on
  failure with fake data only; keep dev-only script out of deploy bundle.
- Manual device matrix: Firefox/Safari/Android/iOS, real picker, iOS audio unlock, gyro, WebXR,
  gamepad, real NAT/TURN, UDP-blocked network failure.
- Unit: relay grants v1.5 (`relay-*`), client control message normalization if needed; fuzz
  malformed server messages (already have basics).
- Manual real-device matrix (display picker, iOS audio unlock, gyro, WebXR, gamepads, real
  NAT/TURN, UDP-blocked network failure).
- Performance P1/P4/P5 at least before v1; P2/P3/P6 at relay/long-run stages.
- CI: unit tests on every push; E2E on PRs (or at least before deploy); no user data in traces.

## Test environment rule

- Dev/CI use a modern Node with `node:test`.
- Production runtime is fixed/older (see gitignored `07-DEPLOYMENT.local.md`); do not make product
  startup depend on `node --test` or modern-only APIs. If on-server smoke checks are needed later,
  use a compatible runner or external checks.
