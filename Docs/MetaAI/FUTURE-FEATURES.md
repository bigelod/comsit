# FUTURE_FEATURES.md

## In scope for future, not in v1

These are ideas for after v1, v1.5, and v2 are stable. Do not build them in v1 unless user explicitly asks.

### Immersive and VR

- Spatial audio: voice volume based on distance in seating area, for immersive and VR only. 2D only stays flat audio.
- WebXR controller hand cubes in full 3D, not just mime wall, for Quest, Pico, Steam Frame.
- More seating layouts: small living room, large cinema, outdoor screen. Same flat screen, different seating area.
- Avatar animation: subtle breathing, blinking, head tilt when speaking, for immersive only. 2D only stays static by design.
- Teleport to specific seat: in Cardboard, look at a seat, see highlight, press button to teleport to that seat. Current is teleport to any floor point in seating area.

### Video and quality

- Auto quality that uses real RTT and loss, not just bandwidth estimate.
- Host Quality Auto that also considers guest feedback.
- 1080p High as an option for strong hosts, still with 240p Low always. Not in v1, v1 is 360p, 480p, 720p only.
- Encoded forwarding for 240p relay without re-encode, to cut per hop delay and quality loss. Requires WebRTC Encoded Transform, browser support check, out of scope for v1.

### Avatars

- More builder parts: glasses, hats, facial hair, earrings, shirt colors. Keep flat 2D style.
- Saved avatar locally in browser, so user does not rebuild each time. Still no account, just local storage per device.

### Controls

- Push to talk as an option for guest mute, in addition to toggle mute.
- Host volume per guest: host can lower one guest volume without hiding them.
- Gamepad: double button press for teleport to host seat area, or to center seat. Keep single button teleport as default.

### Rooms

- Invite link that pre-fills Name, Room, Code in title. Still no room list, still exact Room plus Code.
- Rejoin after host recreates same Room plus Code: one tap Join again, already works in v1, keep it.

## Explicitly not planned

- No text chat.
- No file sharing.
- No 3D movie format support.
- No accounts, no friends list, no persistent rooms.
- No recording, no screenshots by app.
- No moderation beyond host hide and self mute.
- No E2EE, no extra security layer.
- No monetization, no ads.

If user asks for any of these, treat as new request, do not add silently.
