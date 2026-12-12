# DEVELOPMENT_PLAN.md

## Tech stack

- Frontend: plain HTML, CSS, JavaScript, no heavy framework required. Three.js for 3D cinema in immersive and VR modes. Canvas for 2D avatar builder.
- Media: WebRTC, `getDisplayMedia` for host screen, `getUserMedia` for guest mic, `RTCPeerConnection`, `RTCDataChannel` for pose and control.
- Backend: lightweight relay server, Node.js or equivalent. WebSocket for signaling. In-memory map only, no database, no logging of user activity.
- Transport: UDP only for media. Use STUN and TURN over UDP only. No TCP fallback for media.

## Repo structure for sub-agents

- `/client` : title, room, avatar builder, video, audio, pose, controls
- `/client/flat-2d` : 2D only mode, fixed panel, static avatars, highlight on speak
- `/client/immersive` : Three.js cinema, seating area, move and look, gyro, mouse and keyboard
- `/client/cardboard` : stereo rendering, teleport, hand cubes, gamepad
- `/client/webxr` : WebXR immersive, head tracking, controller hands
- `/client/avatar` : builder, parts, rendering, username sprite above head
- `/server` : signaling, room map, host coordination, peer relay assignment
- `/shared` : constants, room key format, binary pose format, message types

## Signaling protocol

Room key: plain `Room:Code`. No hashing. Code is suffix to avoid accidental joins, not a password.

Server state: one map `roomKey -> { hostWs, guests: Set }`. No list endpoint. No `GET /rooms`.

Messages, all over WebSocket:

- Client to server: `join` with `{ name, room, code, canCast }`
- Server to client: `no-room` or `room-exists` with `{ hostInfo }`
- Client to server: `create` after host test passes, with `{ name, room, code }`
- Server to client: `host-confirmed` or `became-guest` if race lost
- Server to client: `room-closed` when host disconnects
- Server to client: `username-assigned` with final display name, for example `Daven (1)`
- Client to client via server relay: `offer`, `answer`, `ice` for WebRTC
- Client to server: `need-low-parent` for peer relay failover
- Server to client: `low-parent` with parent ID

`canCast` is derived from local test attempt: `true` if `getDisplayMedia` can do full screen, `false` if it fails for full screen or app casting. Client sends `failed to request screen/app casting` as `canCast: false`. Server uses it to decide if room can be created.

## Phases

### Phase 0: Setup

- Scaffold client with landscape only layout. If portrait, show `Rotate to landscape`.
- Scaffold server with in-memory map, no DB, no logging.
- HTTPS and WSS setup for local dev with self signed cert, production with real cert.
- STUN config, TURN UDP only config.

Acceptance: title loads in landscape, shows Name, Room, Code, Join.

### Phase 1: Flat v1, host, guest, dual stream

Tasks for sub-agent 1: Title and Join

- Title fields: Name 1 to 24 chars, ASCII alphanumeric only, Room same rules, Code same rules, Join button only. No Show my screen, no Watch.
- On Join, send `join` to server. Handle `no-room`, `room-exists`, `room-closed`, `username-assigned`.
- If `no-room` and `canCast` is true, show `Test hosting?` with `Test` button. Test calls `getDisplayMedia`. On success, reuse track as live share, send `create`. On fail, show `Cannot host on this device. Join an active room.` and return to title.
- If `no-room` and `canCast` is false, show `No room` and stay on title.
- If `room-exists`, join as guest, connect to host as client only.
- If host leaves, on `room-closed`, close PeerConnections, show `Room closed` on title, keep Name, Room, Code filled.

Tasks for sub-agent 2: Host video and Quality

- Host: `getDisplayMedia` for screen, app, or tab. Encode High at 360p, 480p, or 720p based on Quality picker. Encode Low at 240p always. Two outgoing video tracks or two PeerConnections, one for High, one for Low.
- Host Quality button cycles 360p, 480p, 720p, Auto. Auto picks based on host upload stats.
- Guest Auto: picks High if bandwidth allows, else Low.
- Show video in fixed panel in 2D only mode. In immersive mode, video is texture on flat cinema screen.

Tasks for sub-agent 3: Audio, mute, hide

- Guest mic via `getUserMedia` audio only. Per session mute button: `Mute me`, `Unmute me`.
- Host hide: host selects a user, sends `hide` to server, server tells all guests to remove that avatar and stop forwarding to them. Hide is public, avatar disappears for everyone. Block list is per room instance, cleared on new room.
- Speaking detection: audio level or `RTCRtpSender` stats to highlight avatar in 2D only, and to light up avatar in immersive.

### Phase 1.5: Peer relay for 240p

Tasks for sub-agent 4: Relay

- Host collects RTT: each guest measures RTT to host and to a few other guests via DataChannel ping or `getStats` candidate pair `currentRoundTripTime`, reports to host.
- Host assigns Low parent: lowest RTT, free slot, on High, low loss under 1 percent, good upload. Max 2 children, max depth 2.
- Simple version first: one relay peer. Host picks strongest guest as Low relay for all Low guests. Host sends Low once to relay, relay forwards to Low guests.
- Failover: child detects parent closed or track ended, sends `need-low-parent`, host sends Low direct until new parent assigned.
- Relay is automatic, no UI. High is never relayed. Audio and pose are never relayed, always through host.

### Phase 2: Flat immersive

Tasks for sub-agent 5: Immersive 3D

- Three.js cinema: flat screen on front wall, seating area in front, seats as positions.
- Move: touchscreen left half drag creates virtual joystick, drag to walk in seating area. PC WASD to move.
- Look: touchscreen right half drag to look. PC mouse drag to look. Gyro optional if device supports it, drag overrides.
- Avatars: 2D character billboarded, username sprite above head, separate sprite so name stays readable at distance. Username white bold, black outline.
- 2D only users appear as still figures in free seats. No head move, no hand move.
- Pose channel: binary format for position, yaw, pitch, speaking flag, hand positions if applicable. Send at 10 to 15 Hz, UDP via DataChannel, unreliable if available, else normal DataChannel.

### Phase 3: Cardboard VR

Tasks for sub-agent 6: Cardboard

- Force landscape, stereo rendering: two eye views, L and R, with IPD offset, same cinema.
- Head look: 3DOF head angle from device orientation, controls view.
- Gamepad: listen for `gamepadconnected`. One button is teleport. On press, raycast from head direction to seating area floor, teleport there facing look direction.
- Hand cubes: if thumbsticks present, left stick moves left cube, right stick moves right cube on mime wall plane in front of player. When sticks at rest for 3 seconds, ease cubes back to rest beside character over 1 second.
- If no gamepad, hands stay at rest. If gamepad has no thumbsticks, teleport still works, hands stay at rest.
- 2D only users still appear as still figures.

### Phase 4: WebXR

Tasks for sub-agent 7: WebXR

- WebXR session for Quest, Pico 4 Ultra, Steam Frame, PCVR.
- Head tracking for look, controller tracking for hand cubes when controllers present. If no controllers, hands at rest.
- Same cinema, same flat screen, same username above head.
- Same teleport logic as Cardboard, but also allow thumbstick walk if device supports it and user prefers it. Keep teleport as default for Cardboard compatibility.

## Avatar builder

Tasks for sub-agent 8: Avatar

- Builder UI in landscape, simple picker: head shape, skin color, eye color, eye shape, eyebrow shape and color, hair shape and color, mouth shape, nose shape.
- Store avatar choice locally, per session only, no account. Send avatar parts to room on join via DataChannel.
- Render: Canvas texture for 2D avatar. In 3D, plane with that texture, billboarded. Username sprite above head.
- Hand cubes: cube geometry, material color equals skin color of face. No fingers.

## UI copy, minimal English only

- Title: `Name`, `Room`, `Code`, `Join`, `Rotate to landscape`
- Host test: `Test hosting?`, `Test`, `Cannot host on this device. Join an active room.`
- Errors: `No room`, `Room closed`, `Room taken` is removed, second joiner becomes guest.
- Room: `Mute me`, `Unmute me`, `Leave`, `Share`, `Quality`, `Hide`
- Waiting: `Waiting for host video`

No extra screens, no settings page, no help page in v1.

## Definition of done for each sub-agent

- Code runs in landscape, no portrait layout.
- No text chat, no file sharing, no 3D movie format code.
- No room list code, no host promotion code.
- No extra security code beyond browser required HTTPS, WSS, DTLS-SRTP.
- All messages use plain room key, no hashing.
- Manual test in Testing Plan passes for that phase.
