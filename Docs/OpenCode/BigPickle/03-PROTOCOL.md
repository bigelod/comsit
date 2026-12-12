# 03 — Signaling and state protocol

Draft v1. Companion to [02-ARCHITECTURE.md](02-ARCHITECTURE.md). Everything here is JSON over
WebSocket for signaling, plus a small binary format on the unreliable DataChannel for pose.

## Conventions

- All signaling messages use one envelope:

  ```json
  { "v": 1, "type": "join", "id": "c-01H...", "data": { } }
  ```

  | Field | Meaning |
  | --- | --- |
  | `v` | Protocol version. Server rejects anything but `1` with `PROTOCOL_MISMATCH`. |
  | `type` | Message type. |
  | `id` | Client-generated request ID, echoed in the matching `error`/reply where useful. Optional for fire-and-forget. |
  | `data` | Type-specific object. |
  | `from` | Added by the server on routed messages (never trusted from clients). |

- The server adds `from: peerId` when forwarding `signal`. Clients ignore it otherwise.
- Peer IDs are opaque, server-generated (`p_` + random), and never derived from names or IPs.
- Room key is normalized server-side: `room.trim().toLowerCase() + ":" + code.trim().toLowerCase()`.
  Names display with typed casing; duplicate checks are case-insensitive.
- Field rules: `name`, `room`, `code` match `^[A-Za-z0-9]{1,24}$` after trim. Reject empty,
  spaces, punctuation, non-ASCII.
- Maximum signaling payload: 64 KB. Maximum peers per room: 10 guests + 1 host.

## Client → server

### `hello`

```json
{ "v": 1, "type": "hello", "data": {
  "clientVersion": "0.1.0",
  "mode": "2d",
  "capabilities": { "displayMedia": true, "webxr": false, "gamepad": false }
} }
```

Capabilities are **advisory only** (analytics-free feature gates, never authorization).
Server replies `welcome { selfId }`. A connection that has not sent `hello` cannot `join`.

### `join`

```json
{ "v": 1, "type": "join", "data": { "room": "Family", "code": "X7K2", "name": "Daven", "mode": "2d" } }
```

Outcomes: `joined` (guest) or `no-room`. If the normalized name is in the room's hidden set:
`error { code: "HIDDEN" }` and close.

### `create`

```json
{ "v": 1, "type": "create", "data": { "room": "Family", "code": "X7K2", "name": "Daven", "mode": "2d" } }
```

Sent only after the **host self-check** passes (D-021): a live video track with valid dimensions
and at least one delivered frame. Server is atomic:

- key absent → insert host, reply `created`.
- key present → add as guest, reply `became-guest` (the client must stop its screen track).

If the self-check fails, the client never sends `create`; no room or key is created.

### `signal`

```json
{ "v": 1, "type": "signal", "data": {
  "to": "p_abc123",
  "payload": { "kind": "offer", "sdp": "v=0..." }
} }
```

`payload.kind` ∈ `offer | answer | ice`.

- Host may target any guest.
- Guest may target the host.
- Guest may target another guest **only** if the server has granted that relay edge.
- Anything else → `error { code: "NOT_AUTHORIZED" }`.

### `hide`

```json
{ "v": 1, "type": "hide", "data": { "target": "p_abc123" } }
```

Host-only. Server disconnects the target, adds its normalized base name to `hiddenNames`, and
broadcasts `peer-hidden`. Guests could be blocked by a name they did not choose; that is the
accepted v1 tradeoff (documented evasion: use a different name).

### `leave`

```json
{ "v": 1, "type": "leave", "data": { "reason": "host-failed" } }
```

`reason` is optional: `left` (default) or `host-failed` (host only). Host leave closes the room;
`host-failed` is the auto-release path after `create` when capture dies or cannot produce a live
track. The server deletes the room and frees the key immediately. Guest leave removes the guest;
a guest sending `host-failed` is treated as `left`.

### `relay-assign` (v1.5)

```json
{ "v": 1, "type": "relay-assign", "data": { "parent": "p_parent", "children": ["p_c1", "p_c2"] } }
```

Host-only. Server validates: parent is a guest on High, edges don't exceed depth 2 / 2 children,
then stores edges and sends `relay-begin` to parent and each child.

### `relay-release` (v1.5)

```json
{ "v": 1, "type": "relay-release", "data": { "child": "p_c1" } }
```

Host-only. Drops the edge and tells both sides `relay-end`.

## Server → client

| Type | Data | Meaning |
| --- | --- | --- |
| `welcome` | `{ selfId, protocol: 1 }` | Connection accepted. |
| `no-room` | `{}` | Key absent. Client decides whether to offer a host test. |
| `joined` | `{ self, host, peers, seat }` | Guest joined. `self`/`host`/`peers` below. |
| `created` | `{ self, room: { key } }` | Host created the room. |
| `became-guest` | `{ self, host, peers, seat }` | Create race lost; stop capture and join as guest. |
| `guest-joined` | `{ peer }` | Host notification of a new guest. |
| `guest-left` | `{ id, reason }` | Guest left/closed; `reason` ∈ `left`, `dropped`, `hidden`. |
| `peer-hidden` | `{ id, name }` | Public hide notice to everyone still in the room. |
| `hidden` | `{ reason: "host" }` | Sent to the target just before its socket closes. |
| `room-closed` | `{ reason }` | `host-left`, `host-share-ended`, `host-failed`, `host-dropped`, `server-shutdown`. |
| `signal` | `{ from, payload }` | Routed SDP/ICE. |
| `relay-begin` | `{ parent, child, role }` | Granted relay edge; `role` ∈ `parent`, `child`. |
| `relay-end` | `{ parent, child, reason }` | Edge revoked; `reason` ∈ `released`, `parent-left`, `child-left`, `failed`. |
| `error` | `{ code, message, id? }` | See codes below. |
| `pong` | `{}` | App-level optional; native WS ping is preferred. |

Peer shape:

```json
{
  "id": "p_abc123",
  "name": "Daven",
  "displayName": "Daven (1)",
  "mode": "2d",
  "seat": 3,
  "avatar": { "v": 1, "head": "round", "skin": "#e0ac69", "...": "..." }
}
```

`seat` is assigned by the host (0–10); 2D-only peers have a seat but send no pose.

## Error codes → user copy

| Code | Cause | UI copy |
| --- | --- | --- |
| `BAD_FIELDS` | Name/room/code failed validation | `Letters and numbers only` (inline) |
| `HIDDEN` | Name blocked by host | `You were hidden by the host` |
| `ROOM_FULL` | 10 guests already | `Room is full` |
| `NOT_HOST` | Non-host sent `hide`/`relay-*` | Silent; server logs class only |
| `NOT_AUTHORIZED` | Illegal signal target | Silent; close if repeated |
| `PEER_NOT_FOUND` | Target left mid-action | Ignore |
| `PROTOCOL_MISMATCH` | `v` ≠ 1 | `Please refresh the page` |
| `RATE_LIMITED` | Abuse guard | `Too many attempts. Wait a moment.` |
| `INTERNAL` | Unexpected server error | `Connection problem. Room closed.` |

Client-side (not server codes):

| Situation | Copy |
| --- | --- |
| Portrait | `Rotate to landscape` |
| Empty room, capable | `Test hosting?` + `Test` |
| Test failed / denied | `Cannot host on this device. Join an active room.` |
| Empty room, iPhone/iPad | `No room` |
| Guest waiting for offer/video | `Waiting for host video` |
| Mic denied | `Mic off` |
| Self muted | `Unmute me` (button reads `Mute me` when live) |
| Room closed | `Room closed` |
| Host stopped sharing / capture died | `Room closed`; host that failed sees `Sharing stopped. Room closed.` |
| Host self-check fails before create | `Cannot host on this device. Join an active room.` |

## DataChannels

Created by the guest in its offer; host accepts via `ondatachannel`.

| Label | Options | Carries |
| --- | --- | --- |
| `control` | `{ ordered: true }` | JSON: roster, avatar, seat, stats, quality, relay reports |
| `state` | `{ ordered: false, maxRetransmits: 0 }` | Binary pose/speaking snapshots at 10–15 Hz |

### `control` messages

```json
{ "t": "stats", "loss": 0.01, "rtt": 120, "jitter": 8, "kbps": 1800, "height": 480, "fps": 29 }
{ "t": "roster", "seq": 4, "peers": [ /* Peer[] */ ] }
{ "t": "quality", "target": 240, "reason": "auto-low" }
{ "t": "relay-report", "child": "p_c1", "loss": 0.02, "kbps": 260 }
{ "t": "ping", "ts": 1765... }   // optional app-level RTT probe
```

The host is the only writer of `roster` and `quality`; guests only send `stats` (to host) and
`relay-report`/`ping` on their relay PC. Unknown fields are ignored for forward compatibility.

### `state` binary format (version 1)

Little-endian. Sent by each peer to the host, and by the host to each guest as one snapshot of
all peers (the host merges and fans out).

```
u8  version = 1
u8  count
repeat count times:
  u8  slot               // 0..10, maps to roster entry
  u8  flags              // bit0 speaking, bit1 handsActive, bit2 muted
  i16 x_cm               // room-relative centimetres
  i16 z_cm
  u16 yaw_cdeg           // 0..35999 centidegrees
  i16 pitch_cdeg
  i8  handLx, handLy     // mime-wall coords, only meaningful if handsActive
  i8  handRx, handRy
```

Entry = 14 bytes; 11 peers at 15 Hz ≈ 2.3 KB/s per recipient. Snapshot, not deltas, so a lost
packet self-heals on the next one. 2D-only peers may be omitted; clients render them still.

## Sequences

### Host creation (with race)

```
Client A                 Server                  Client B
   | -- join -------------> | <------------- join -- |
   | <---------- no-room -- | -- no-room ----------> |
   | [Test: getDisplayMedia]|                        | [Test: getDisplayMedia]
   | -- create -----------> |                        |
   | <---------- created -- |                        |
   |                        | <----------- create -- |
   |                        | -- became-guest -----> |  (B stops its track)
   | <-- guest-joined ------|                        |
   |                        |                        |
   | <=========== B offers, A answers, PCs open ===========> |
```

### Guest join and offer

```
Guest                              Host
  | -- join --> server                |
  | <-- joined {host, seats} --       |
  | create PC:                        |
  |   video  recvonly                 |
  |   audio  recvonly (host mix)      |
  |   audio  sendonly (mic)           |
  |   DC control + state             |
  | -- signal {to:host, offer} -->    |  (server forwards with from)
  |                                   | setRemote; attach display track + mix;
  |                                   | answer; DC handlers
  | <-- signal {from:host, answer} -- |
  | <-- ICE both ways ---------------> |
  | <======== media + state =========> |
```

The guest is the offerer to keep one initiator and avoid glare. The host creates its PC when the
offer arrives: after `setRemoteDescription`, the offered `recvonly` video/audio transceivers
already exist, so the host attaches its display track and per-guest mix with
`sender.replaceTrack()` (or `addTrack` into the matching transceiver), then answers. Data
channels arrive through `ondatachannel`. Creating the PC earlier on `guest-joined` is optional
bookkeeping, not required for the handshake.

### Host self-check / auto-release (D-021)

```
Host (before create)                          Server
 | getDisplayMedia                            |
 | live video track + first frame?            |
 |   no  -> stop tracks, show Cannot host,     |
 |          send nothing; no room, no key      |
 |   yes -> create --------------------------> | insert host, reply created
 |                                             |
 | later: track.onended / readyState != live   |
 | -- leave { reason: "host-failed" } --------> | delete room, free key
 | close all PCs                               | -- room-closed {host-failed} --> guests
 | title, Name/Room/Code kept                  | guests: title, fields kept
```

No guest is promoted. A guest taps Join again, gets `no-room`, and may run the Test.

### Host stops sharing / leaves

```
Host                    Server                 Guests
 | leave / track.onended |                       |
 | --------------------> | room-closed {reason} ->|
 | (close all PCs)       | close guest sockets   |
 |                       | delete room, free key |
```

### Hide

```
Host            Server                 Everyone
 | -- hide {target} --> |                    |
 |                      | -- hidden --> target (then close)
 |                      | -- peer-hidden {id,name} --> others
 | close target PC      |                    |
```

### Relay assignment and failover (v1.5)

```
Host                     Server                  Parent / Child
 | -- relay-assign ------> |                            |
 | <---- ok -------------- | -- relay-begin {role} ----> |
 | pause direct Low to child                            |
 |                        | <==== guest-to-guest SDP/ICE ====>
 |                        |      (server permits edge)      |
 | <==== parent forwards Low video to child ============= |
 |                        |                            |
 | parent drops ---------> | -- relay-end {reason} ----> |
 | re-enable direct Low to child                        |
 | -- relay-assign (new parent) ----------------------> |
```

## Validation summary

- `hello` required before `join`/`create`.
- `name`/`room`/`code`: `/^[A-Za-z0-9]{1,24}$/`.
- `mode` ∈ `2d | immersive | vr` (only `2d` served in v1; others get `MODE_UNSUPPORTED` or are
  treated as `2d` — decide at implementation; default treat as `2d`).
- `signal.payload.kind` must be known; SDP is a string; candidate is an object.
- `leave.reason` ∈ `left | host-failed`; only a host may use `host-failed`; any other value is `left`.
- The server cannot verify the host self-check (it has no media); it trusts `create` and relies on
  `leave host-failed` / socket close to free the key.
- Display name assignment: base + ` (n)` for the first free `n ≥ 1`, case-insensitive.
- Hidden set stores normalized base names, not display names.
- Avatar JSON is bounded (enums and hex colors only, ~1 KB max).
- Server never echoes `room`, `code`, or raw IP back in errors.
