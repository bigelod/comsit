# KNOWN_LIMITATIONS.md

## By design

- No room list. You cannot browse rooms. You must know Room Name and Entry Code.
- No host recovery. If host leaves, room closes, everyone goes to title. No elevation, no backup host, no grace period.
- No host promotion. Second joiner is always guest, even if capable.
- iPhone and iPad cannot host. They can only join an existing room. If room does not exist, they get `No room`, no room is created.
- No accounts. No friends list. No history. Every Join is a new session.
- No logging. Server does not log user activity.
- No text chat. No file sharing. No 3D movie formats. One plain 2D video stream only.
- No sync. Everyone receives video at whatever time they get it. Guests can be seconds apart.
- No recording. App does not record video, audio, or poses.
- English only UI at launch.

## Technical

- Browser forces HTTPS, WSS, and DTLS-SRTP for WebRTC. Cannot turn off. This is browser requirement, not app security feature. Performance impact is minimal, hardware accelerated.
- `getDisplayMedia` prompt cannot be bypassed. Host must pick screen, app, or tab in browser picker.
- iPhone `getDisplayMedia` is tab only, not full screen. That is why iPhone cannot host. Test fails for full screen casting.
- WebRTC forwarding for 240p relay re-encodes. Each hop adds about 100 to 200ms and loses a little quality. Max depth 2 keeps it watchable, but 240p relayed twice is softer than direct 240p.
- Peer relay uses RTT to pick closest peer. RTT can be noisy on mobile. Host may pick suboptimal parent, failover will reassign.
- Pose channel is best effort. If DataChannel drops packets, avatar may jump. No interpolation beyond simple smoothing in immersive mode.
- Gyro on some Android and iPhone browsers requires permission. If permission denied, gyro look is off, touchscreen look still works.
- Cardboard is 3DOF only. No positional head tracking in Cardboard. You look around, but leaning does not move camera. WebXR headsets have positional tracking.
- Cardboard teleport is head based only. No smooth walking in Cardboard. This is intentional to avoid motion sickness and keep controls simple.
- Hand cubes on mime wall are 2D plane only, not full 3D. They cannot go behind player or far away. They return to rest after 3 seconds idle.
- Always landscape. Portrait shows `Rotate to landscape` and nothing else. This is intentional.
- Username input is ASCII alphanumeric only, 1 to 24 chars. System suffix `(1)`, `(2)` adds non alphanumeric for display, but user cannot type it.
- Host upload is bottleneck. If host is on slow upload, all guests suffer. Best device should be host. Relay helps for 240p, but High is still direct from host.
- No TURN TCP fallback. If UDP is blocked on a network, WebRTC may fail. This is intentional, UDP only per spec.
- No support for very old browsers without WebRTC, `getDisplayMedia`, or WebSocket. Modern Chrome, Edge, Firefox, Safari required.

## UX

- Elderly or non English speakers may still find browser screen picker confusing. App cannot simplify browser picker, it is browser UI.
- 2D only users appear still in immersive view. This can look like they are frozen. That is intentional, it signals they are in 2D only.
- Hide is public. Everyone sees hidden user disappear. No private hide.
- Mute is per session only. Mute does not persist across rooms.
