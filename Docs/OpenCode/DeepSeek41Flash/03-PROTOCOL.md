# 03 — Protocol notes and status

Baseline protocol is BigPickle `03-PROTOCOL.md`. This file records the status as implemented in
`app/` (v0.2, active source). The v01 directional-parsing blocker R-22 is **fixed** in v0.2 by adding
`parseServer()`/`validateServerMessageType()` alongside the strict server-side `parse()`.

## Envelope

```json
{ "v": 1, "type": "join", "id": "c-...", "data": { } }
```

- `v` must be `1`; mismatch → `PROTOCOL_MISMATCH` (server sends error and closes 1002).
- `id` is optional client request id, echoed on replies/errors; client resolves pending requests by
  id.
- Room key normalization: `room.trim().toLowerCase() + ":" + code.trim().toLowerCase()`.
- Field rules: `name`, `room`, `code` are ASCII alphanumeric 1–24 after trim (`^[A-Za-z0-9]{1,24}$`).
- Max WS payload 64 KB; max peers per room = host + 10 guests.
- `hello` must precede `join`/`create` (implemented; server returns `PROTOCOL_MISMATCH` if not).

## Message status matrix

| Direction / type | Planned in baseline | v01 implementation |
| --- | --- | --- |
| C→S `hello` | client version, mode, advisory capabilities | Implemented + validated |
| S→C `welcome` | `{ selfId, protocol }` | Implemented |
| C→S `join` | `{ room, code, name, mode }` | Implemented |
| S→C `no-room` | `{}` | Implemented |
| S→C `joined` | `{ self, host, peers, seat }` | Implemented |
| C→S `create` | sent only after Gate-1 self-check | Implemented |
| S→C `created` | `{ self, room: { key } }` | Implemented |
| S→C `became-guest` | create race lost; loser must stop its screen track | Server implemented; client stops stream |
| S→C `guest-joined` | host notified of new guest | Server sends to host only (guests get host `roster` DC snapshot in v02) |
| S→C `guest-left` | `{ id, reason }` (`left`, `dropped`, `hidden`) | Server sends to host only (guests get host `roster` DC snapshot in v02) |
| C→S `signal` | `{ to, payload: {kind:"offer"/"answer"/"ice", ...} }` | Server routing implemented (host↔guest only); v02 client sends offers/answers/ICE |
| S→C `signal` | `{ from, payload }` | Implemented server-side; v02 client decodes (`parseServer`) and handles offer/answer/ICE with queueing |
| C→S `hide` | `{ target }` host-only | Server implemented; v02 host roster Hide button sends it |
| S→C `hidden` | `{ reason: "host" }`, then socket closes 4001 | Implemented; v02 client returns target to title with hidden copy |
| S→C `peer-hidden` | `{ id, name }` broadcast | Implemented |
| C→S `leave` | `{ reason?: "left" \| "host-failed" }` | Implemented; non-host `host-failed` treated as `left` |
| S→C `room-closed` | `{ reason }` (`host-left`, `host-failed`, `host-dropped`, `server-shutdown`, planned `host-share-ended`) | Implemented reasons listed in `constants.ROOM_CLOSE` (no separate `host-share-ended`; stopped share uses `host-failed` from client) |
| S→C `error` | `{ code, message, id? }` | Implemented |
| `relay-assign`/`relay-release`/`relay-begin`/`relay-end` | v1.5 relay grants | Not implemented |
| `pong` | optional app-level | Native WS ping/pong used; `pong` constant exists but unused |

Notes:
- Server adds `from` inside `signal.data` (`{ from: peer.id, payload }`), matching the data shape
  in the protocol table. BigPickle's conventions paragraph also mentioned an envelope `from`;
  implementation follows the table shape.
- Native WebSocket ping/pong heartbeat: 15 s interval; a peer that misses a cycle is terminated on
  the next interval (15–30 s detection). No grace period for host close (T8/RK-09).
- `stateFormat.js` implements the binary pose snapshot codec (version 1, 2-byte header, 14-byte
  entries) and has tests. It remains unconnected to the `state` DataChannel (v2).

## Decoder design (R-22 fixed in v02)

- `shared/protocol.js` `parse()` remains strict **client→server** validation used by the server
  (`hello`, `join`, `create`, `signal`, `hide`, `leave`).
- `parseServer()` + `validateServerMessageType()` implement **server→client** decoding for the
  browser: checks envelope `v === 1`, validates/whitelists known server message shapes
  (peer ids, bounded text, valid peer lists, signal payloads, error codes), tolerates unknown
  future server message types as `{ ok:true, unknown:true }` (client ignores them), and rejects
  malformed known types.
- `public/app.js` `handleRaw()` uses `P.parseServer()`. Tests: `test/clientProtocol.test.js`
  (all S→C types, malformed shapes, wrong version, oversize, sanitization) and browser smoke.

### Implemented `control` DataChannel JSON messages (v0.2)

| Direction | Message | Status / notes |
| --- | --- | --- |
| Host→guest | `{ "t": "roster", "seq": n, "peers": [Peer...] }` | Implemented; sent on control open and on join/leave/hide changes; guests normalize/replace roster (fixes R-28). |
| Host→guest | `{ "t": "quality", "target": 240\|360\|480\|720, "reason": "auto-low"\|"auto-high" }` | Implemented; informational on guest for now. |
| Host→guest | `{ "t": "speaking", "id": "p_...", "speaking": true\|false }` | Implemented in audio milestone: host-side mic level detection broadcast to guests for roster speaking highlight. |
| Host→guest | `{ "t": "privacy", "on": true\|false }` | Host privacy mode state; sent on change and when guest control channel opens; guest shows `HOST HAS PAUSED STREAMING` overlay while on. |
| Guest→host | `{ "t": "avatar", "avatar": { ... } }` | Implemented with local prefs/avatars: client sends bounded sanitized avatar parts on control open; host stores on roster peer and broadcasts updated roster. |
| Guest→host | `{ "t": "stats", "loss": n, "rtt": ms, "jitter": s, "kbps": n, "height": n, "fps": n, "framesDecoded": n }` | Implemented; guest sends using `getStats()` inbound video/candidate pair every ~2s after video arrives. |

`state` DataChannel is negotiated (`ordered:false`, `maxRetransmits:0`) but unused in flat 2D v1;
pose snapshots remain v2. Server WS signaling still only carries SDP/ICE routing (no media).

Planned but not implemented yet: `relay-assign`/`relay-release`/`relay-begin`/`relay-end` (v1.5),
`relay-report`/`ping` control messages (v1.5), audio transceivers/mix (M2).

## ICE/TURN config delivery (D-033, hardened 2026-12-15)

- TURN config is built server-side from `STUN_URLS` (default public Google STUN), `TURN_URLS`
  (comma-separated; include UDP/TCP/TLS as needed), `TURN_SECRET` (HMAC-SHA1 short-lived REST
  credentials, username `<unix-expiry>:comsit`), `TURN_TTL` (seconds, default 3600), with static
  `TURN_USERNAME`/`TURN_CREDENTIAL` fallback. The secret is never returned.
- **No public `/ice` endpoint** (returns 404). `iceServers` is delivered only in WebSocket room
  replies: `created` (host), `joined` and `became-guest` (guest), and `guest-joined` (host refresh
  before new guest offers). Shared `parseServer` validates/bounds URLs (`stun:`/`turn:`/`turns:`)
  and credential strings.
- Client stores `state.iceServers` from those replies and `createPeerConnection()` uses them with
  `iceTransportPolicy: 'all'` (direct + relay fallback). Fallback to shared STUN constant only if
  no reply ICE config is present.

## Error codes → copy

Implemented server error codes: `BAD_FIELDS`, `HIDDEN`, `ROOM_FULL`, `NOT_HOST`,
`NOT_AUTHORIZED`, `PEER_NOT_FOUND`, `PROTOCOL_MISMATCH`, `RATE_LIMITED`, `INTERNAL`. Client
pending-request synthetic codes: `TIMEOUT`, `NETWORK`. Copy mapping lives in `shared/copy.js` and
`public/app.js`.

## Validation notes / small details

- `validateSignal`: offer/answer require non-empty SDP string ≤ 60 KB; `ice` requires plain-object
  candidate. Unknown payload kinds rejected.
- `hide`: only guest targets can be hidden; host cannot hide self (room.guests lookup).
- `create` when key exists: treated as join; hidden names are refused (`HIDDEN`); room-full
  returns `ROOM_FULL`.
- `hello` capabilities are advisory and stored on `ws.hello`; not used for authorization.
- Display names: base + ` (n)` for first free `n ≥ 1`, compared case-insensitively; base keeps
  typed casing. Hidden set stores normalized base name.
- Client must ignore unknown fields for forward compatibility; server currently rejects unknown
  top-level message types (`BAD_FIELDS`) rather than ignoring (acceptable per baseline).

## DataChannels / offer layout in v0.2

Guest creates offer with a single `video` transceiver (`recvonly`) plus `control` (reliable,
ordered) and `state` (unreliable, unrelated, `maxRetransmits: 0`) DataChannels. Host answers with
the video transceiver `sendonly` and attaches the captured display track via `replaceTrack`.
Trickle ICE candidates are queued until remote description is set and outbound candidates are
held until offer/answer signaling is sent. Audio transceivers (host mix recvonly + guest mic
sendonly) are planned for M2 when audio capture/mixing exists; adding them to the offer then
avoids a second negotiation.
