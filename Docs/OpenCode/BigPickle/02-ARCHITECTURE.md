# 02 — Architecture and decisions

Status: **accepted 2026-12-11.** Daven accepted the review fixes and defaults; these are the
working baseline. Reopen an item only by explicit decision and update the register. Q-011
(deployment) is now verified in [07-DEPLOYMENT.md](07-DEPLOYMENT.md). See
[06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md).

> The production site currently runs Meta AI's **sample mesh voice prototype** to prove the
> deployment leg only. It is not this design; do not treat its mesh signaling as a decision.
> Real host details are kept in a gitignored local file; see
> [07-DEPLOYMENT.md](07-DEPLOYMENT.md).

## Decision register

| ID | Decision | Why |
| --- | --- | --- |
| D-001 | **Host-hub star topology.** Every guest has exactly one media/state connection, to the host. Guest↔guest connections exist only for host-assigned 240p relay edges. | Makes hide, mute, speaking detection, and roster authority trivial. Matches "audio and pose always through host". |
| D-002 | **One `RTCPeerConnection` per pair, with pre-negotiated transceivers.** No renegotiation for mute, quality, or relay failover. | Avoids glare and repeated SDP churn. `replaceTrack`/`setParameters` handle the common cases. |
| D-003 | **One captured display track, two renditions by per-sender encoding parameters.** High = 360/480/720 picker; Low = 240 always available. | One `getDisplayMedia` source; no second canvas/capture pipeline. Per-peer encoding is unavoidable in P2P anyway. |
| D-004 | **Host content audio is captured and mixed per recipient.** `getDisplayMedia({audio:true})` content audio + all guest mics except that recipient (+ optional host mic) → one mixed audio track per guest. | A cinema needs the movie's sound, and per-recipient mixing avoids sending the recipient their own mic back. |
| D-005 | **Speaking detection runs on the host**, from each guest's individual mic track (Web Audio `AnalyserNode`), and is broadcast as a flag. | The host already has every individual track; clients only receive a mixed track and cannot attribute speech. |
| D-006 | **Server is a dumb signaler and room registry.** It stores rooms/roster, arbitrates create, assigns names, enforces who may signal whom, grants relay edges. It never touches media. | Minimal, cheap, restart-safe-by-design (rooms just end). |
| D-007 | **Room lifecycle is server-authoritative on create/close.** `create` is atomic (Node single thread); first wins, second becomes guest. Host socket close, leave, screen-share `track.onended`, or a failed host self-check closes the room immediately. | Removes the race and handles the browser "Stop sharing" path the archive missed. |
| D-008 | **Capability is client-side only.** No `canCast` in signaling. Host test = call `getDisplayMedia`, accept any surface that yields a live video track and a first frame. iPhone/iPad are guest-only by product policy. | The server cannot verify capability; surface sniffing is brittle; policy is honest. |
| D-009 | **Host owns quality**; "Guest Auto" is a stats report. Host applies High↔Low with hysteresis. The host picker is a global ceiling. | One controller prevents oscillation. |
| D-010 | **Hide = kick + block normalized name for the room instance.** Public `peer-hidden` broadcast; target's PC closed, target socket closed, rejoin under the same name refused. | Simple, matches "hide is public", and makes bandwidth savings real. Different-name evasion is documented. |
| D-011 | **Room/Code are case-insensitive after trim; duplicate names compare case-insensitively.** Display keeps typed casing; key is `room.toLowerCase() + ":" + code.toLowerCase()`. | Elderly users mistype case; lowercasing removes a whole class of "it says no room" confusion. |
| D-012 | **Opaque server-generated peer IDs; no PII.** Names are display-only. | Avoids identity/database drift. |
| D-013 | **No persistence.** Restart ends all rooms. No DB, Redis, files, analytics, or content storage. | Matches product. |
| D-014 | **Logging allowlist only:** timestamp, level, error class, scrubbed message, connection/room counts. Never room, code, name, peer ID, IP, SDP, or media content. | Meets "no logging of user activity" while keeping operations possible. |
| D-015 | **Plain ES2019 client served from `public/`; CommonJS server using the production-pinned Express and `ws` majors.** Unit tests run on a newer Node on dev/CI, not on the production runtime. JSDoc types in `shared/`. | Matches the fixed production stack. A build step is optional; avoid tooling that needs a newer Node than production. |
| D-016 | **TLS reverse proxy in front; coturn UDP-only with short-lived credentials issued by the relay.** No TURN TCP. | TLS is terminated by the host's proxy; abuse/cost protection without adding app accounts. |
| D-017 | **Capacity target: 1 host + up to 10 guests per room.** Design and load-test for 10; optimize for 2–6. | Small family rooms; explicit limit for testing. |
| D-018 | **Avatar builder in v1** (2D static parts), rendered as a canvas texture. 3D billboard/hand cubes are v2. | 2D-only mode needs avatars to be social; don't leave it to the last phase. |
| D-019 | **State sync uses two DataChannels per pair:** `control` (reliable, ordered) and `state` (unreliable, unordered). WebSocket carries signaling only. | Pose at 10–15 Hz must not head-of-line block control messages. |
| D-020 | **Seats are assigned by the host** and included in the roster; 2D-only peers occupy a seat but send no pose. | Prevents two avatars sharing a seat; static figures are intentional. |
| D-021 | **A host that cannot actually cast releases the room automatically.** A local self-check runs before `create`; any post-create capture failure (track ended, no live video track) sends `leave` with `reason: "host-failed"`. The server deletes the room and frees the key; guests return to title with Name/Room/Code filled. **No auto-promotion.** | A dead room key must never linger. Anyone can rejoin and become host through the normal test. Auto-promotion would break the "first host, no recovery" rule. |
| D-022 | **Single-origin deployment.** One Node process serves the client from `public/` and WSS at `/ws`, bound to loopback behind the host's TLS reverse proxy and process manager; no separate static host. Media stays P2P/TURN. | Verified deployment shape; removes cross-origin/CORS/cert split. The prototype's mesh signaling is not adopted. Exact host details are kept locally, not in git. |
| D-023 | **The production runtime is fixed** and cannot be upgraded in this project's scope (no kernel, host, or Docker changes). Code, dependencies, test runners, and build tooling must stay compatible with its pinned versions. | Product code must fit the host that exists. Exact versions and constraints are in the gitignored local deployment file. |

---

## Topology

```
                         ┌──────────────────────────┐
                         │  Signaling server (WSS)  │
                         │  rooms · roster · names  │
                         │  SDP/ICE routing · relay │
                         │  grants · no media · no  │
                         │  database · no PII logs  │
                         └────────────┬─────────────┘
              join/create/signal      │      join/signal/state
             ┌────────────────────────┼────────────────────────┐
             │                        │                        │
        ┌────▼─────┐   PC-1     ┌─────▼────┐   PC-2     ┌─────▼────┐
        │   HOST   │◄──────────►│ Guest A  │◄──────────►│ Guest B  │
        │ screen   │            │ mic      │            │ mic      │
        │ +content │            │          │            │          │
        │ +mixer   │            │          │            │          │
        └────┬─────┘            └────┬─────┘            └──────────┘
             │                       │
             │  PC-3 (Low relay)     │  only if host grants the edge
             └───────────────────────┘
```

- **Host** terminates all guest PCs and is the only source of video and content audio.
- **Guests** talk only to the host in v1. In v1.5 a host-assigned relay parent gets one extra
  PC to its Low children.
- **Server** never sees media. It routes SDP/ICE and grant/roster messages, so its bandwidth
  stays tiny.
- A guest's host PC always carries **control + audio**. Video is either High or Low direct from
  host, or (when relayed) Low from a parent. Audio and control never move to the relay.

## Room lifecycle

```
                 join (key absent)
   ┌─────────┐ ─────────────────────► reply no-room   (no server state)
   │  TITLE  │
   └────┬────┘ ◄──── create (key still absent) ────┐
        │                                          │
        │ join/create (key present)                │
        ▼                                          ▼
   ┌──────────┐   host socket close / leave /   ┌────────┐
   │  ROOM    │   share stopped / cast failed    │ HOST   │
   │ (guest)  │ ───────────────────────────────► │(host)  │
   └──────────┘        room-closed broadcast     └────────┘
```

Rules:

- `create` is a single synchronous map insert on the server. Two clients that both saw
  `no-room` and both tested: the first `create` inserts; the second sees the key present,
  is inserted as a guest, receives `became-guest`, **and must stop its screen track**.
- A guest that joins while the host is still setting up gets `joined` with the host identity
  and waits for the host's offer / video. No "pending room" state is needed.
- Room close is immediate on: host `leave`, host WebSocket close, host display track
  `ended`, or a failed host self-check (`reason: "host-failed"`). Guests get `room-closed`,
  their PCs close, title keeps Name/Room/Code, and the key is immediately free for a new
  `create`.
- Guest leave/close removes the guest, broadcasts `peer-left`; the room survives.
- Server heartbeat (`ping`/`pong`, 15 s interval, 2 misses) detects dead TCP without adding a
  grace period.

## Media pipeline

### Host video

1. `getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 } }, audio: true })`.
2. Keep the video track; measure `track.getSettings().height` as the source height.
3. Each guest PC has one `video` transceiver. The host sender uses the same source track and
   sets per-sender parameters:

   ```
   scaleResolutionDownBy = max(1, round(sourceHeight / targetHeight))
   maxBitrate            = 240p: ~300k, 360p: ~600k, 480p: ~1.2M, 720p: ~2.5M
   maxFramerate          = 30 (Cap 60 only if all peers are strong; 30 is enough for film)
   ```

4. Quality change = `sender.setParameters()` on the affected senders. No renegotiation.
5. If a browser rejects dynamic `scaleResolutionDownBy`, fall back to a hidden `<video>` +
   canvas downscale pipeline producing a real 240p track, then `replaceTrack`. Feature-detect
   once and cache the result.
6. Host preview is rendered **muted** locally (audio comes from the source app/window).

> Per-peer encoding is inherent to P2P: sending the same track to six guests means six
> encoders. Capacity tests must measure host CPU, not just upload.

### Host self-check and auto-release (D-021)

A client must not create a room it cannot actually cast into. Because Gate 1 runs **before**
`create`, the ordinary "this device can't cast" case never creates a room or holds a key at all;
Gate 2 is only for a cast that initially worked and then failed. Two gates:

**Gate 1 — before `create` (local only; no server state yet):**

1. Secure context and `navigator.mediaDevices.getDisplayMedia` exist. If not, skip the prompt
   and show `Cannot host on this device. Join an active room.`
2. `getDisplayMedia({ video: true, audio: true })` resolves with at least one **live** video
   track: `readyState === "live"`, `enabled`, `getSettings().width > 0`, `height > 0`.
3. Confirm frames actually arrive: attach the track to a hidden muted `<video>` and wait for
   `requestVideoFrameCallback` (or `loadeddata` + `videoWidth > 0`); 2 s timeout. If the API is
   unavailable, accept the live track with valid dimensions. A static screen still counts once
   one frame has been delivered.
4. Only then send `create`. On any failure: stop every track, show
   `Cannot host on this device. Join an active room.`, keep Name/Room/Code, and create nothing.

**Gate 2 — after `create` (definitive failures):**

- `videoTrack.onended` (user pressed "Stop sharing", OS revoked capture, source closed);
- the track list becomes empty or the video track leaves `live`;
- capture setup throws after `create` but before streaming.

On any of these, the host sends `leave { reason: "host-failed" }` and closes its PCs. The
server deletes the room, broadcasts `room-closed { reason: "host-failed" }`, and frees the
key. Guests go back to title with fields filled; **nobody is promoted**. A guest who wants to
host taps Join again, gets `no-room`, and runs the normal Test.

Do **not** auto-release on a track `mute` event or on "no new frames for N seconds": a paused or
static screen is still a valid share, and browser tab throttling would create false positives.
Track `ended`/`readyState` is the reliable signal; per-guest ICE failure is a network problem,
not a casting problem, and must not close the room.

### Host content audio and mixing

Inputs available to the host:

- content audio track from `getDisplayMedia` (present only if the browser/OS allows it);
- one mic track per guest (received on each guest PC);
- optional host mic (Q-006).

For each guest *G*, host builds a Web Audio graph:
`content + all guest mics except G (+ host mic) → MediaStreamAudioDestinationNode → G's audio sender`.
That is N destination nodes for N guests; for 10 peers this is trivial. Sending one mixed
track per guest caps host audio upload at ~N × 48–64 kbps instead of N² individual tracks.

Practical constraints to document:

- Tab capture is the most reliable way to get content audio; full-screen/window capture may
  offer no audio on macOS, and Windows system-audio loopback captures **all** output.
- If host speakers play guest voices while system-audio loopback is active, host voices can be
  captured back into the content track (feedback). Mitigation: prefer tab capture, headphones,
  or pause host-side guest playback while capturing. This is a real risk (see `06`).
- Guest echo cancellation stays on by default (`getUserMedia({audio:{echoCancellation:true}})`).
- Audio playback needs the Join/Test gesture to unlock; keep an `AudioContext.resume()` on the
  first room interaction.

Host hears the room as: content from the source (already audible) + all guest mics played
locally (own preview muted). Guests hear: one host mix + nothing of themselves.

### Guest microphone

- `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`.
- Mute = `track.enabled = false` (no renegotiation, no track removal).
- Mic denial is non-fatal: guest joins as viewer, UI shows `Mic off` and can retry.
- Speaking flag is computed on the host from the incoming track, not on the guest.

### Quality model

- Host picker: `360p | 480p | 720p | Auto` sets the **High ceiling** (default 480p).
- Each guest sender starts at the ceiling.
- Guest client reports `{ loss, rtt, jitter, kbps, decodedFps, height }` every 2 s on `control`.
- Host downgrades to 240p when loss > 5% **or** RTT > 400 ms **or** frozen decode for 5 s;
  upgrades after 15 s stable. Hysteresis prevents flapping.
- Host Auto raises/lowers the ceiling based on its own outbound `getStats` and aggregate guest
  reports; it never exceeds the picker value.
- Host may pin a guest Low (debug/ops path); not exposed as UI in v1.

### 240p relay (v1.5)

- Host selects a relay parent for each Low guest: on High, free slot (max 2 children), low loss,
  upload headroom, depth ≤ 2. v1.5 starts with **one relay for all Low guests**, then a tree.
- Host asks the server to grant edges (`relay-assign`); server records them and tells both
  sides. Only granted guest↔guest pairs may exchange SDP/ICE.
- Parent receives Low from host, attaches that decoded track to each child PC (browser re-encodes;
  expect +100–200 ms and some softening per hop).
- While a child is served by a parent, host pauses video on that child's host PC (audio/control
  stay). Brief overlap during switch avoids a freeze.
- Failover: parent leaves → server notifies host and children → host immediately re-enables
  direct Low on the child's host PC, then reassigns. Children keep audio/control throughout.
- High is never relayed. Relay nodes report per-child stats to the host over `control`.

### State and avatars

- `control` (reliable, ordered): roster updates, avatar parts, seat assignment, quality notice,
  guest stats, relay reports.
- `state` (unreliable, unordered, `maxRetransmits: 0`): 10–15 Hz pose/speaking snapshots.
- Roster is authoritative from the host: `{ peerId, displayName, mode: "2d"|"immersive"|"vr", seat, avatar }`.
- 2D-only peers have a seat but no state entries; their avatar is a still figure by design.
- Avatar parts are built locally, sent once on join, validated (bounded enum values), and fanned
  out to everyone. No accounts, no persistence (`FUTURE-FEATURES` may add local storage later).

## Server design

```js
// In memory only.
rooms: Map<roomKey, {
  host: Peer,
  peers: Map<peerId, Peer>,
  hiddenNames: Set<string>,     // normalized base names
  relayEdges: Map<childId, parentId>,
  createdAt: number
}>

Peer: {
  id, ws, role: "host" | "guest",
  baseName, displayName, mode, avatar, seat,
  state: "connected" | "closed",
  joinedAt
}
```

- `join`: validate fields, normalize key, case-insensitive duplicate-name suffix, add peer,
  reply `joined` / `no-room`. Notify host `guest-joined`.
- `create`: atomic; if key absent insert host and reply `created`; if present add as guest and
  reply `became-guest` with host info.
- `signal`: allowed host→any guest, guest→host, plus granted relay edges only. Server adds
  `from`, enforces 64 KB max payload.
- `hide`: host-only; removes target, closes its socket, adds normalized name to `hiddenNames`,
  broadcasts `peer-hidden`.
- `leave` / socket close / display ended: host closes the room; guest removes self.
- No `GET /rooms`, no roster endpoint, no room list over WS. Health endpoint only (`/healthz`,
  counts only).

## Security, privacy, and abuse posture

- The room key is the only access control. It is a short speed bump, not a password (per product).
- DTLS-SRTP is mandatory in WebRTC; the app adds no E2EE and does not pretend to.
- Host IP is visible to guests; guest IPs are visible to the host; relay children see the parent.
  That is inherent to P2P and consistent with "no privacy theater". Document it.
- TURN credentials are short-lived and issued by the relay; coturn is UDP-only.
- Basic protective limits even though "security is not a priority": max rooms and connections
  per IP, max peers per room, max message size, SDP/ICE shape checks, avatar JSON bounds.
  These are availability controls, not identity.
- Client should ship a CSP (no inline script) and avoid `innerHTML` for names/avatars.

## Proposed repo layout (not created yet)

```
comsit/
  package.json                # single root; pinned Express + ws; tests on newer Node dev/CI
  server.js                   # entry: HTTP static + WSS
  server/
    rooms.js, router.js, config.js
    test/rooms.test.js, names.test.js, protocol.test.js
  client/
    index.html
    src/
      main.js
      ui/title.js, room.js, landscape.js
      rtc/peer.js, host.js, guest.js, relay.js, stats.js
      media/screen.js, mic.js, mixer.js, speaking.js
      state/store.js
      avatar/builder.js, render2d.js
      modes/flat2d.js
      modes/immersive.js, cardboard.js, webxr.js   # v2 stubs
    assets/
  public/                     # static client served by server.js (no-build preferred)
  shared/
    protocol.js, validation.js, constants.js, copy.js, stateFormat.js
  test/e2e/
  Deploy/
    README.md                 # how to build and upload a bundle
    comsit_v01/               # tracked, self-contained deploy bundle (contents uploaded manually)
    opt/                      # gitignored read-only archives of the live server
  Docs/
```

In production the deployed layout is flat, as in [07-DEPLOYMENT.md](07-DEPLOYMENT.md): the app
entry, `public/`, `shared/`, dependencies, and `package.json` sit together. The server imports
`shared/` at runtime, so it ships alongside the entry file. If a bundler is used, build on
dev/CI and deploy only `public/`; do not add a build step that needs a newer Node than
production.

Why this differs from the archive's layout: a single root `package.json` avoids workspace
overhead for a two-target project; `shared/` is imported by both client and server so protocol
and validation cannot drift; v2 mode files exist as stubs so the boundary is real.

## Non-goals (enforced in review)

No accounts, DB, room list, discovery, persistent rooms, host promotion/recovery, text chat,
file sharing, 3D movie formats, recording, analytics, E2EE layer, TURN TCP, or auto-reconnect
that changes room semantics. If any of these appear, they are a new request (per archive).
