# PROJECT_OVERVIEW.md

## What this is

A minimal web social app for private family and friend rooms. One host shares a plain live video of an app, a game, or a whole desktop or phone screencast. A handful of family or close friends watch together in a bare bones cinema style space.

It is like Bigscreen VR, stripped to the minimum, for all devices. No accounts. No logging. No identity validation. No room list.

## Core principles

- Always landscape. Movie first, socializing second.
- Minimal as possible. One Join button, one video, a few controls.
- Performance over security. UDP only media, no sync, everyone receives at whatever time they get it.
- Public discussion, zero anonymity. Names are always visible. No hidden viewers, no invisible mode, no privacy theater.
- No centralized database system. If any centralized resource exists, it is only a lightweight relay to connect people.
- English only UI at launch. Designed for elderly family and non English speakers to use with one button.

## Audience

Family and close friends across the globe, with varying device quality. Best device and connection should be host. Delay in receiving video, avatar data, or sending audio back is okay.

## Roles

### Host

- First capable device to Join a Room plus Entry Code becomes host.
- Host must be Android, PC, Linux, or Mac.
- Host shares one plain 2D video stream.
- Host can hide someone so nobody else can see them and to save bandwidth. New block list every time a room is hosted new.
- Host can set Quality: 360p, 480p, 720p, Auto.
- Host always streams both 240p and the chosen High quality.

### Guest

- Anyone who Joins after host exists is a guest, even if their device could host.
- Guest watches video, sends audio back, has avatar.
- Guest can mute self per session.
- iPhone and iPad are guest only. They can never create a room.

## Rooms

- No list of rooms is visible to the Internet. There is no browse, no search, no directory endpoint.
- Join requires an active Room Name plus Entry Code. Server checks the exact key `Room:Code` in an in-memory map.
- If room does not exist and you are on a capable device, you go through the host test flow and can become host.
- If room does not exist and you are on iPhone, you get `No room`. No room is created for you.
- If room exists, you join as guest and connect to that host as client only.
- When host leaves, whole room closes. No one is elevated to host. Everyone is kicked back to title.
- Host is whoever joins first, always. User only sees Join and finds out they are host if they are first in.

## Join and host flows

### To become host

1. User enters Name, Room, Code, taps Join.
2. Server confirms no room.
3. User is prompted to test hosting capabilities locally. Prompt: `Test hosting?` Button: `Test`.
4. Test runs locally with `getDisplayMedia`. If it returns a screen track, test passes and that track becomes the live share, no second prompt. If it fails, user denied, or browser cannot do full screen casting, test fails.
5. If test fails: show `Cannot host on this device. Join an active room.` No room is created. Return to title with Name, Room, Code still filled.
6. If test passes: client tells server `Create room, I am host`. Server creates room, user is host.

Race: two people Join an empty room at the same time. Both get `No room`, both test. First to finish test and send Create wins and is host. Second becomes guest.

### To join for anyone

1. User enters Name, Room, Code, taps Join.
2. Server confirms room exists and returns host info, IP and signaling ID.
3. User connects to that host as client only via WebRTC.
4. Username check: if Name is already taken in that room, server appends `(1)`, `(2)`, `(3)` automatically. Example: first `Daven` shows as `Daven`, second shows as `Daven (1)`, third as `Daven (2)`. User only types base name.

## Identity

- Username: 1 to 24 chars, ASCII alphanumeric only. System suffix `(1)` is added for display only, not typed.
- Username is displayed above the user's head in all modes. In 2D only, above the static avatar image. In immersive and VR, above the 3D avatar head.
- No identity validation. Username plus seat number is the session identity.
- Host is obvious because their video is on the screen. No extra badge required, username only.

## Modes

### Always landscape

Phone, PC, everything is landscape. Title, 2D only, immersive, VR, all landscape. If phone is held portrait, show `Rotate to landscape` and nothing else.

### Flat: 2D only

Default for phone flat and for anyone who wants simplest.

- Video in a fixed panel, large, does not move.
- Below or beside it, a row of avatars as static images.
- Avatar highlights when that person speaks, border glow, nothing else moves.
- For immersive users, a 2D only user looks like they are sat perfectly still in a free seat in front of the screen. No head move, no hand move, no sway.

### Flat: Immersive mode

Same room, but a 3D space. You are in the seating area in front of the same flat screen.

- Look around and move around the seating area.
- Touchscreen: left side is move, right side is look. Touch left half and drag, virtual joystick appears under thumb, drag to walk. Touch right half and drag to look.
- Gyro, if device supports it: optional head look from gyro. Drag to look still overrides when dragging.
- PC: WASD to move, mouse drag to look.

In this mode you see other immersive users moving and looking. You also see 2D only users as still figures in seats.

### VR: Always immersive

VR is always the immersive 3D space, never 2D only.

- Stereo view of the same cinema flat screen, same room.
- Look around with your head to see people around you. Cardboard is 3DOF head angle for look. WebXR headsets use head tracking for look.
- Screen stays fixed to front wall. If you move to the side, you see it at an angle.

### Cardboard VR with gamepad

- Teleport: One button on the Bluetooth gamepad is teleport. Look where you want to go in the seating area, press button, you teleport there facing the direction you were looking. No smooth walking in Cardboard.
- Hand cubes: If gamepad has thumbsticks, they control hand cubes. Left stick moves left hand cube, right stick moves right hand cube. Each cube moves on a mime style invisible wall in front of you, a flat plane about arm length ahead. Stick up moves cube up, stick left moves cube left, same for right. For waving, pointing at screen, simple gestures.
- When sticks are at rest for a few seconds, both cubes ease back to rest beside the character, at the sides, like sitting with hands down. Smooth return over about one second, no snap.
- If no thumbstick, or not in Cardboard, hands stay at rest beside character. In WebXR with controllers, hand cubes follow controllers when present, otherwise same rest behavior.

## Video

- One plain 2D video stream on a flat cinema screen. No chat, no file sharing, no advanced 3D movie format support.
- Formats: SD 360p, 480p, HD 720p as High. Host always also streams 240p Low.
- Client can drop to 240p if Internet is slow, for example South America or Europe.
- Host Quality button cycles 360p, 480p, 720p, Auto. Guest Auto picks High or Low.
- No sync. Everyone receives at whatever time they get it.

## Peer relay for 240p only

- High stream is always direct from host, never relayed.
- Low 240p can be relayed through peers to save host upload.
- Host coordinates. Host picks parent for each Low guest: peer with lowest RTT to that guest, who has a free slot, who is on High, and who has good stats.
- Max 2 children per parent. Max depth 2 hops from host: host to parent to child.
- Relay is automatic and invisible. No relay button.
- Failover: if parent leaves, child requests new parent, host temporarily sends Low direct until new parent assigned.
- Simple version for v1.5: one relay peer. Host picks strongest guest as Low relay for all Low guests. Host sends Low once to relay, relay forwards to all Low guests. If relay leaves, host falls back to direct Low.
- Forwarding via normal WebRTC re-encode adds about 100 to 200ms per hop and loses a little quality per hop. That is acceptable for 240p. Encoded forwarding without re-encode is out of scope for v1.

## Avatars

- Simple 2D graphics chosen from body parts, like Mr Potato Head, Dress-Up, Wii Mii in 2D flat.
- Builder parts: head shape, skin color, eye color, eye shape, eyebrow and hair shape and colors, mouth shape, nose shape.
- XR avatars: 2D character attached to HMD position. Simple cube block hands with no fingers, same skin color as face.
- In 2D only, avatar is static image.
- In immersive and VR, avatar is in 3D space with username above head.

## Audio and moderation

- Guest audio: each person has simple per-session mute option for self.
- Host hide: host can hide someone so nobody else can see them and to prevent stream sharing with that person to save bandwidth. Hide is public, everyone sees that person disappear. No silent removal.
- No text chat, no file sharing.

## Platforms

- PC flat: v1.
- Phone flat: iPhone and Android, v1.
- Host: Android, PC, Linux, Mac only. iPhone guest only.
- Cardboard VR: iPhone and Android with gamepad support, v2.
- PCVR via WebXR, Meta Quest, Pico 4 Ultra, Steam Frame via WebXR, v2.

## Out of scope

- No accounts, no logging of user activity, no user database.
- No text chat, no file sharing, no 3D movie formats.
- No room list, no discovery, no persistent rooms.
- No host promotion, no host recovery.
- No extra security layer, no E2EE, no consent UI beyond browser prompts. Browser forces HTTPS, WSS, and DTLS-SRTP for WebRTC. That is kept because browser requires it, not as a security feature.
- No content moderation beyond host hide and self mute. Users are assumed responsible for legality of own streams, and everyone is assumed aware they are participating in a legal content sharing session.
