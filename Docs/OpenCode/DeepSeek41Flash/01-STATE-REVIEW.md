# 01 — Review of current implementation (`Deploy/comsit_v01/`)

> **Follow-up 2026-12-15:** this review is of the original v01 prototype and is kept as the
> audit record. Active v0.2 source in `app/` fixes R-22, R-23, R-24, R-27 and R-28, adds the core
> M1 one-to-one video path and host hide UI, and passes 54 unit/integration tests plus a headless
> Chrome smoke test. R-25 was deferred and the invite button/prefill removed from `app/` (Q-022,
> D-032); R-26 is resolved by moving active source to `app/` and updating `Deploy/README.md`
> (Q-021, D-031). Details: [08-V02-IMPLEMENTATION.md](08-V02-IMPLEMENTATION.md).

Reviewed 2026-12-15. Method: read every file in `Deploy/comsit_v01/` (server, shared, client,
tests, config), read the archived Meta AI prototype for context, ran `npm test` in
`Deploy/comsit_v01/` on the dev machine.

This is a status review against the accepted OpenCode/BigPickle M0/M1 baseline, not a rewrite.
Meta AI's archive is treated as broad exploratory scope/prototyping only; where it conflicts with
OpenCode's decisions/notes, OpenCode wins.

## What `comsit_v01` actually contains

| Area | Files | State |
| --- | --- | --- |
| Entry/config/log | `server.js`, `server/config.js`, `server/log.js` | Done for M0. Binds loopback, env config, allowlisted JSON log lines, graceful shutdown. |
| HTTP + WS server | `server/app.js` | Done for M0. Express static `public/` + `/shared`, CSP/security headers, `/health` and `/healthz`, `/ws` with `hello`, `join`, `create`, `signal`, `hide`, `leave`, heartbeat, limits. |
| Room store | `server/rooms.js` | Done for M0. Atomic create, guest cap, case-insensitive name suffix + seats, hidden-name set, room delete. |
| Shared protocol | `shared/constants.js`, `validation.js`, `protocol.js`, `copy.js`, `stateFormat.js` | Validation/constants/copy/state codec done and unit-tested. **Protocol parser is one-directional** (client→server only) — see R-22. State codec not wired to WebRTC yet. |
| Client HTML/CSS | `public/index.html`, `public/styles.css` | Title, host test, room shell, host preview, roster, portrait `Rotate to landscape` gate. |
| Client UI logic | `public/ui.js`, `public/media.js`, `public/app.js` | Title/join/no-room/host-test/create/became-guest/close/stop-sharing wired. **Signal handling is a no-op placeholder.** `handleRaw` cannot decode server messages (R-22). |
| Tests | `test/*.test.js`, `test-support/helpers.js` | 39 passing unit/integration tests on dev Node. No client/browser/E2E tests. |
| Deployment bundle | `package.json`, `package-lock.json` (lockfile v1), `.env.example` | Lockfile v1 is compatible with the production npm generation. Bundle includes dev files (R-26). Untracked in git. |

### Server behaviors already covered by tests

- Health endpoint reports counts only (`ok`, `uptime`, `rooms`, `connections`; no IDs).
- `hello` required before `join`; protocol version mismatch errors + closes (1002).
- Create then join: host + guest, seat 0/1, case-insensitive `Daven (1)`, `guest-joined` to host.
- Join on absent key → `no-room`, no room state created.
- Simultaneous creates → exactly one `created`, one `became-guest`; loser gets suffix and host sees `guest-joined`.
- Room full rejects next guest with `ROOM_FULL` (max guests configurable).
- Guest `leave` removes guest, notifies host, room survives.
- Host `leave {reason:"host-failed"}` deletes room, broadcasts `room-closed {reason:"host-failed"}`, frees key immediately.
- `hide`: target gets `hidden`, socket closes (4001), host/guests get `peer-hidden`, normalized base name blocked; different name allowed; new room clears hidden set.
- `signal`: host↔guest allowed with server-supplied `from`; guest→guest denied `NOT_AUTHORIZED`; unknown target `PEER_NOT_FOUND` (code path exists).
- Unknown message types rejected with `BAD_FIELDS`; server stays healthy.
- Shared validation: field rules (ASCII alnum 1–24, trim), case-insensitive room key, name suffix, seats, modes, hello capabilities, signal shapes, leave reason.
- State codec: round-trip/clamping/bounds, 11-entry snapshot size, truncation, unknown version.

### Not implemented yet (expected gaps by milestone)

| Planned capability | Milestone | Status |
| --- | --- | --- |
| WebRTC `RTCPeerConnection`, pre-negotiated transceivers, trickle ICE, SDP/ICE handling in client | M1 | Not started (`SIGNAL` case in `app.js` is a no-op) |
| Guest video element/rendering in fixed 2D panel | M1 | Not started (`guest-area` only shows waiting copy) |
| Per-sender High/Low encoding params, host Quality picker, guest stats/Auto hysteresis | M1 | Not started |
| Host self-check / auto-release | M0/M1 | Implemented in v01 (with findings R-23/R-24) |
| Landscape behaviour | M1 | CSS gate implemented; manual device testing pending |
| Guest mic, mute, host content-audio capture and per-recipient mix, speaking detection | M2 | Not started (copy strings exist) |
| Avatar builder + static avatar strip + border-glow speaking | M2 | Not started |
| Roster fan-out to all guests, peer join/leave banners | M3 | Partial: host gets `guest-joined`; guests' roster is stale (R-28) |
| Hide UI for host | M3 | Server + protocol done; no client button/flow |
| Per-IP connection/rate limits | M3.6 | Not started (only global max rooms/connections) |
| Playwright E2E, CI, accessibility pass | M1/M4 | Not started |
| TURN credential endpoint / coturn config | M4 | Not started (Q-010 pending) |
| Relay messages (`relay-assign`, `relay-release`, `relay-begin`, `relay-end`) | v1.5 | Not started (constants absent) |
| Control/state DataChannel messages, pose broadcast | v1.5/v2 | State codec exists, channels not wired |
| Immersive / Cardboard / WebXR | v2 | Not started |

## Test run

```text
cd Deploy/comsit_v01
npm test        # node --test, dev machine Node 24
# tests 39 / pass 39 / fail 0
```

Note the inherited runtime split: tests use `node:test` on dev/CI only; the production runtime is
an older fixed stack (details in the gitignored `07-DEPLOYMENT.local.md`) and must not be
assumed to run `node --test`. The server code itself stays CommonJS/ES5-style with `var`, which
is appropriate.

## Findings

Severity key: **Blocker** = blocks basic browser use; **High** = affects a shipping workflow;
**Medium** = should fix during build; **Low** = polish/process/doc.

### R-22 — Blocker — Browser client rejects every server→client message

- **Where:** `public/app.js` `handleRaw()` (lines ~202–209) calls `P.parse()` on incoming
  WebSocket frames; `shared/protocol.js` `parse()` → `validateMessageType()` only knows
  `hello | join | create | signal | hide | leave` (the client→server set). Every server message
  (`welcome`, `no-room`, `joined`, `created`, `became-guest`, `guest-joined`, `guest-left`,
  `peer-hidden`, `hidden`, `room-closed`, `signal`, `error`, `pong`) falls into `default` and
  returns `{ ok: false, code: "BAD_FIELDS" }`. `handleRaw` then silently returns (only
  `PROTOCOL_MISMATCH` does anything).
- **Repro:**

  ```js
  const P = require('./shared/protocol');
  P.parse(JSON.stringify({ v: 1, type: 'welcome', data: { selfId: 'p_0123456789abcdef', protocol: 1 } }));
  // => { ok: false, code: 'BAD_FIELDS' }
  ```

- **Impact:** the browser times out waiting for `welcome` (8 s), shows a connection error, and
  can never join/create a room. Server unit tests never exercise the browser parser, so they
  stay green.
- **Recommended fix:** split directional parsing:
  - keep strict `parseClientMessage` / `validateMessageType` for the server;
  - add a client-side `parseServerMessage` (or per-type server message guards) that checks the
    envelope `v === 1`, validates/whitelists known server message shapes, ignores unknown fields
    and unknown message types for forward compatibility, and never reuses client validators.
  - Add tests that encode every server→client message through the shared encoder/server shape
    and decode it with the client parser; then add a browser smoke E2E (E2E-01 style).

### R-23 — High — Host self-check requires content audio and has no video-only fallback

- **Where:** `public/media.js` `selfCheck()` calls
  `getDisplayMedia({ video: {...}, audio: true })` directly.
- **Why it matters:** content audio is best-effort across browsers/surfaces (D-004, Q-001,
  RK-03/RK-17). If a browser/OS/surface rejects `audio: true` or treats the combined request as
  unsupported, a device that can cast video is told `Cannot host on this device`, and no room is
  created. The archive expects capability to be about a live video track.
- **Recommendation:** try `{ video, audio: true }`; on a capture/constraint failure that
  indicates audio unsupported, retry `{ video }` only (or use a capability check/branch), and
  surface content-audio status in room UI later. Keep the live-video + first-frame requirement.

### R-24 — Medium — `waitForFrame` diverges from the RK-21 fallback

- **Where:** `public/media.js` `waitForFrame()` always resolves `false` on the 2 s timeout. When
  `requestVideoFrameCallback` is unavailable it waits for `loadeddata`/`canplay` only and never
  accepts the live track with valid dimensions on its own.
- **Baseline:** D-021 / RK-21 say the host self-check should fall back to accepting a live track
  with non-zero dimensions when `requestVideoFrameCallback` is unavailable (avoid false negatives
  on capable browsers with static/slow first frames).
- **Recommendation:** if `requestVideoFrameCallback` is unavailable, accept a live track with
  valid dimensions after `loadeddata`/short grace period rather than failing solely on timeout;
  keep timeout only where frames can be confirmed. Document behavior in tests for fake streams.

### R-25 — Low — Invite link prefill / `Copy invite` is a post-v1 idea already in v01

- **Where:** `public/ui.js` (`prefillFromQuery`, `inviteUrl`, `copyText`), `public/app.js`
  (`onCopyInvite`), `public/index.html` host actions, `shared/copy.js` (`copyInvite`, etc.).
- **Baseline:** `Docs/MetaAI/FUTURE-FEATURES.md` lists invite link as a future idea, not v1
  (BigPickle did not explicitly add it as a decision).
- **Note:** `Referrer-Policy: no-referrer` is already set server-side, which mitigates URL
  leakage; still, room/code would live in copied URL query/history. Copy wording also differs
  slightly from the archive (`Join / Sit down` vs `Join`, extra hint text).
- **Recommendation:** either ratify invite-link prefill as an accepted small v1 feature (record
  a decision) or defer it. Also confirm whether Button copy `Join / Sit down` stays.

### R-26 — Low — Bundle contents / git status drift from `Deploy/README.md`

- **Where:** `Deploy/comsit_v01/` currently includes `test/`, `test-support/`, `.env.example`,
  and shows as untracked (`??`) in git. `Deploy/README.md` says a bundle contains only what the
  running process needs (`server.js`, `package.json`/lockfile, `public/`, `shared/`), no tests,
  and is committed after verification.
- **Impact:** uploading the folder contents as-is would ship tests to the server (harmless but
  contrary to the process), and the source-of-truth/bundle relationship is currently blurred
  (see Q-021).
- **Recommendation:** decide active source location (Q-021), and define a simple bundle step or
  rule before the first product deploy. Do not commit anything until Daven asks.

### R-27 — Low — `.env.example` implies env-file loading that does not exist

- **Where:** `.env.example` header says "Copy to .env on the host if the process manager does not
  keep these values itself"; `server/config.js` reads only `process.env`; there is no dotenv
  loader and the fixed production runtime has no built-in env-file flag.
- **Recommendation:** document that configuration is supplied via process-manager environment
  (as the deployment guide's example command does), or add an explicit small env loader if `.env`
  files are wanted. Keep `.env.example` as documentation only if wording is corrected.

### R-28 — Low — Guest roster does not update for later joins/leaves

- **Where:** `server/app.js` `onJoin`/`notifyGuestJoined` sends `guest-joined` only to the host;
  `removeGuest` sends `guest-left` only to the host. Guests receive initial `peers` in `joined` /
  `became-guest` and `peer-hidden` broadcasts, but no updates for subsequent joins/leaves.
- **Baseline:** the protocol table labels `guest-joined` as host notification, and host-side
  roster fan-out is planned for the control DataChannel around M2/M3. This is expected for M0,
  but means guest roster views will be stale until that lands.
- **Recommendation:** keep as a tracked M2/M3 item and add an explicit roster sync message/test
  when DataChannels arrive.

## Positive observations

- Server state machine is small and readable; create race, hide, names, seats and room close are
  covered by focused tests.
- Logging allowlist (`server/log.js`) is genuinely PII-free in the current call sites.
- Security headers and CSP are already in place; no inline script in `index.html`.
- Shared modules use UMD wrappers, so validation/protocol/copy/state codec can be tested in
  Node and loaded in the browser without a build step.
- Deployment bundle uses a lockfile v1, which matches the older production npm.
- The Meta AI prototype is clearly isolated under gitignored `Deploy/opt/` and documented as a
  deployment proof, not the product.
