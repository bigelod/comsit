# 06 — Risks and open questions

## Status (2026-12-11)

Daven accepted the review fixes and the defaults below. They are now the working baseline.
Deployment is **verified** in [07-DEPLOYMENT.md](07-DEPLOYMENT.md); the real host details are
kept in a gitignored local file, not in this repo. The live app is Meta AI's **sample mesh voice
prototype** — a deployment/connectivity proof, not the product design in this note set.
**D-021** was added from Daven's suggestion: a host that cannot actually cast releases the room
automatically so the key is free for someone else to host.

## Decisions needed before M0

These were the blocking questions. Each default is now accepted unless Daven reopens it.

| ID | Question | Recommendation / default |
| --- | --- | --- |
| **Q-001** | Does the host's shared content carry **audio** (movie/app/game sound), and is it mixed with guest mics? | **Yes.** Capture `getDisplayMedia({audio:true})` best-effort; mix content + other guests per recipient. Without this, "cinema" has no movie sound. See D-004. |
| **Q-002** | Confirm the **host-hub star** topology (guests never connect to each other except granted 240p relay edges). | **Yes.** Simplifies hide/mute/speaking/roster and matches "audio and pose always through host". See D-001. |
| **Q-003** | What exactly does **Hide** do? | **Kick + block normalized name for the room instance**, public notice, PC closed. Different-name evasion accepted and documented. See D-010. |
| **Q-004** | Are Room / Code / duplicate Name **case-sensitive**? | **No.** Compare lowercased after trim; display typed casing. Elderly users mistype case. See D-011. |
| **Q-005** | How strictly is **iPhone/iPad guest-only** enforced? | **Hard block** on the client: never run the host test / never send `create` on iOS/iPadOS. The server needs no platform knowledge. See D-008. |

Second wave (needed before M2):

| ID | Question | Recommendation / default |
| --- | --- | --- |
| **Q-006** | Does the **host have a microphone**? | **Yes, with its own Mute me**, echo cancellation on, warning to use headphones. If we want the absolute minimum, defer host mic to v1.1. |
| **Q-007** | Is **v1 flat 2D only**, with immersive/Cardboard/WebXR strictly v2? | **Yes.** The archive's own acceptance section says immersive is v2. |
| **Q-008** | Build tooling: plain no-build ES modules, or Vite? | **Plain no-build ES2019 served from `public/`.** The production runtime is older and may not support current build tooling. If a build is ever needed, build on dev/CI and deploy only `public/`. |
| **Q-009** | Maximum room size? | **1 host + 10 guests**, optimize for 2–6. Matches deployment doc's 2–10. |
| **Q-010** | TURN approach? | **Self-hosted coturn, UDP only, short-lived credentials** issued by the relay. No open/static TURN; abuse costs real money. The live prototype is STUN-only, so this is still pending before public release. |
| **Q-011** | Deployment target, domain(s), and who runs it? | **Verified:** single origin on a private shared portfolio host. The exact domain, address, OS, proxy, runtime versions, paths, and certificate details are kept in the gitignored local deployment file, not here. Guiding rules: the app host gets its own scoped vhost/cert; the other site on the shared parent domain stays untouched; no catch-all redirect, no wildcard cert, no global HSTS. Remote commands still need explicit access. See [07-DEPLOYMENT.md](07-DEPLOYMENT.md). |
| **Q-012** | Who controls quality: host picker, host Auto, or guest Auto? | **Host owns the sender.** Host picker is the ceiling; guest Auto is a stats report; host applies High↔Low with hysteresis. See D-009. |
| **Q-013** | Avatar builder in v1? | **Yes.** 2D static parts are needed for flat mode; 3D billboard/hand cubes are v2. |
| **Q-014** | Where does pose/state travel? | **P2P DataChannel** (`control` reliable, `state` unreliable); WebSocket is signaling only. See D-019. |
| **Q-015** | Logging policy details? | **Allowlist only:** timestamp, level, error class, scrubbed message, counts. Never room/code/name/ID/IP/SDP/content. See D-014. |
| **Q-016** | Host WebSocket blip closes the room immediately (T8). Keep? | **Keep for v1** as specified; it is a conscious tradeoff. Revisit only if Daven wants a short reconnect. |
| **Q-017** | Which captured surfaces are allowed for hosting? | **Any surface that yields a video track** on a capable platform; content audio is best-effort (tab capture is most reliable). No `displaySurface` gate. |
| **Q-018** | Browser baseline? | Use the archive's Chrome/Edge/Firefox 90+, Safari 15+; test current evergreen. Revisit if Safari 15 proves impossible. |
| **Q-019** | Repo layout / single root `package.json`? | **Yes**, as proposed in `02-ARCHITECTURE.md`; `shared/` imported by client and server. |
| **Q-020** | Should I commit these notes (and the uncommitted `Docs/`)? | **No by default.** I will leave commits to Daven unless asked. |

## Risk register

| ID | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| RK-01 | Host upload/CPU is the bottleneck; 10 guests on High overwhelm a laptop | High | High | Cap at 10; default 480p; Auto downgrade; measure P1 early (M1/M3). |
| RK-02 | Per-peer encoding means host CPU scales with guests, not just bitrate | High | Medium | 30 fps cap; quality ceiling; load test; document "best device hosts". |
| RK-03 | Content-audio capture is inconsistent (macOS screen/window, Windows loopback) and can **feedback** guest voices into the content track | High | High | Prefer tab capture; headphones guidance; avoid host playing guests on speakers while loopback is active; expose "Content audio" state; test on real devices. |
| RK-04 | Relay re-encode adds latency/quality and is complex to fail over | Medium | High | Simple one-relay version first; max 2 children/depth 2; overlap during switch; M5 only after v1. |
| RK-05 | iOS/Safari quirks: no host capture, autoplay lock, gyro permission, PiP/fullscreen behaviour | High | Medium | Guest-only policy; unlock audio on gesture; manual iPhone testing every release. |
| RK-06 | Browser screen picker confuses the elderly audience | High | Medium | Keep one `Test` button; clear failure copy; no second prompt; short help text outside v1 scope. |
| RK-07 | Hidden user rejoins with a new name | Medium | Low | Accepted; hide is a speed bump, not identity. Document in KNOWN-LIMITATIONS. |
| RK-08 | TURN bandwidth abuse/cost | Medium | Medium | Short-lived creds, UDP-only, per-IP caps, monitor bytes; no open relay. |
| RK-09 | Any host WS blip closes the room (T8) | Medium | Medium | Conscious v1 tradeoff; heartbeat detects dead TCP; revisit reconnect later. |
| RK-10 | Room key is the only auth; brute force/enumeration is possible | Medium | Low | Accepted by product; add per-IP connection/room caps for availability, not secrecy. |
| RK-11 | P2P exposes host/guest IPs to each other | Certain | Low | Inherent to P2P; disclose plainly; no fake privacy claims. |
| RK-12 | single process restart kills all rooms | Low | Medium | Accepted; deploy restarts outside family use; rooms are ephemeral. |
| RK-13 | 3D/VR scope creep destabilizes v1 | Medium | High | Hard v1 cut line; mode files are stubs; no Three.js until M6. |
| RK-14 | Accessibility misses (small buttons, low contrast, hover-only) | Medium | Medium | M4 pass: large hit areas, contrast, focus, keyboard, no hover-only. |
| RK-15 | Guest-to-guest relay connections fail behind NAT even when host works | Medium | Medium | Relay is optional; direct Low fallback; TURN UDP applies to relay edges too. |
| RK-16 | Audio autoplay blocked on iOS/Safari | Medium | High | Unlock `AudioContext`/media on Join/Test gesture; keep a visible unmute affordance. |
| RK-17 | Firefox differences in `getDisplayMedia` audio and `setParameters` downscale | Medium | Medium | Feature-detect; canvas fallback for Low; test Firefox in M1/M4. |
| RK-18 | Unreliable state channel causes avatar jump | Medium | Low | Snapshot-per-tick self-heals; simple smoothing in immersive only. |
| RK-19 | Room leaks (listeners, PCs, AudioContexts, maps) over long sessions | Medium | Medium | Close/stop everything on leave/hide/close; P6 two-hour leak test. |
| RK-20 | Server memory DoS via many empty rooms/connections | Low | Medium | Connection/room caps, heartbeat cleanup, idle room timeout. |
| RK-21 | Host self-check false negative: a valid static/slow screen or a browser that never fires `requestVideoFrameCallback` blocks a capable host | Medium | Medium | 2 s timeout; fall back to live track + non-zero dimensions when rVFC is unavailable; never use "no new frames" as a post-create failure; manual browser matrix. |
| RK-22 | Auto-release race: host track dies while a guest is mid-offer or mid-hide | Low | Medium | Server close is idempotent; guests tolerate `room-closed` at any point; E2E-18 covers mid-room failure. |
| RK-23 | Production runtime is fixed and cannot be upgraded in scope; dependency/tooling compatibility and missing upstream fixes are accepted risks | High | Medium | Pin code and dependencies to majors supported by that runtime; keep the app on loopback behind the proxy; minimize/pin dependencies; test on a newer Node dev/CI; document the acceptance. Exact versions are in the local deployment file. |
| RK-24 | The live sample prototype is mistaken for the product and its mesh/room-only model leaks into the build | Medium | High | Label it as a deployment proof in `02`/`06`/`07`; do not copy its signaling; replace it only after the product server passes M0/M1 checks. |
| RK-25 | Legacy reverse-proxy WebSocket handling drops long-lived `/ws` connections or misroutes `/` first | Medium | Medium | Ensure the proxy's WebSocket module is enabled; route `/ws` before `/`; preserve the host header; heartbeat + clean reconnect; verify in devtools and the proxy's config dump. |

## Assumptions I am working under

1. The **product** is greenfield: no product application code exists outside `Docs/`. A small
   Meta AI **sample prototype** is deployed to a private portfolio host; it proves DNS, TLS,
   the reverse proxy, process supervision, and WSS, but it is not the product and its signaling
   is not adopted.
2. The host is the only media source. There is no file upload, no media library, no chat.
3. Room + Code are shared out-of-band; the app never displays a room list.
4. Everyone has a modern WebRTC browser and can reach STUN/TURN over UDP. UDP-blocked
   networks fail visibly by design.
5. "No sync" is intentional: guests may be seconds apart; no timing protocol will be added.
6. English-only UI at launch; all visible strings live in `shared/copy.js`.
7. Host name, room, and code are not shown to guests anywhere in the room UI.
8. No accounts, persistence, analytics, or recording will be added without an explicit request.
9. Auto-release is **client-initiated**: the server cannot see media, so the host client must
   report capture failure (`leave host-failed`). A host that lies or hangs still falls back to
   normal socket-close cleanup.
10. A failed host frees the key; nobody is auto-promoted. A guest must tap Join again to host.
11. The app shares a host with another, unrelated site on the same parent domain; the app is an
    additional vhost only. The other site's routing, certificates, and redirects must not change.
12. The production runtime is a fixed legacy stack. Code, dependencies, and build tooling must
    stay compatible; tests run on a newer Node on dev/CI. Exact versions are in the local file.
13. The production directory is a deploy target. The repo is the source of truth. Product builds
    are tracked as `Deploy/comsit_vNN/` bundles and uploaded manually; the deployed sample
    prototype is preserved in the ignored `Deploy/opt/` archive and a local mirror, not committed.

## First build step

**M0**: scaffold `shared/` + `server/` + title client, with unit tests for validation, the
create race, username suffixes, room close, and `host-failed` auto-release. No WebRTC yet. That
is the smallest slice that proves the protocol decisions and gives Daven something clickable.
