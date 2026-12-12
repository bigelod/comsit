# 01 — Review of the Meta AI archive

Reviewed 2026-12-11 against all six files in `Docs/MetaAI/`.
This is a critique, not a rewrite; the replacement design is in
[02-ARCHITECTURE.md](02-ARCHITECTURE.md).

## What the archive gets right

- **Sharp product identity.** No accounts, no room list, no logging, no chat, no sync,
  no host promotion. The non-goals are as clear as the goals.
- **Host test is the right idea.** Reusing the successful `getDisplayMedia` track as the live
  share (no second prompt) is a genuinely good UX decision.
- **First-to-create wins** is a simple, fair race rule. No election protocol needed.
- **Public hide** and **per-session self-mute** are enough moderation for the stated audience.
- **Dual rendition** (High + always-available 240p) is the right lever for weak links.
- **The device/platform split** (iPhone guest-only, everything landscape) is opinionated in a
  useful way.
- **Operational footprint is tiny** and honestly documented: one process, in-memory, no DB.

## Findings

Severity: **Blocker** = must decide before protocol code; **High** = affects a shipping v1
feature; **Medium** = should settle during build; **Low** = documentation/polish.

| ID | Sev | Where | Finding | Recommendation |
| --- | --- | --- | --- | --- |
| R-01 | **Blocker** | `PROJECT-OVERVIEW.md` video/audio; `DEVELOPMENT-PLAN.md` audio | **Sound of the shared content is missing.** Docs describe `getDisplayMedia` video and *guest* mics, but a cinema app must carry the movie/app/game audio. Nothing says how. | Capture audio with `getDisplayMedia({ video, audio: true })`; mix host content audio + guest mics per recipient. See D-004. |
| R-02 | **Blocker** | `DEVELOPMENT-PLAN.md:84` vs `:80-82`, `PROJECT-OVERVIEW.md:126-135` | **Topology is never stated.** "Audio and pose are never relayed, always through host" and "media is P2P between host and guests" imply a host-hub star; the 240p relay implies guest-to-guest links. Implementers will guess differently. | Adopt explicit **star** for audio/state/High video; guest→guest only for host-assigned Low relay edges. See D-001. |
| R-03 | High | `DEVELOPMENT-PLAN.md:29,39` vs `:57-59` | `canCast` is sent in `join`, but capability can only be known *after* the user runs the Test and picks a screen. Server "uses canCast to decide if room can be created" makes the server trust a client claim it cannot verify. | Drop `canCast` from `join`. Capability stays entirely client-side; server only arbitrates who wins `create`. See D-008. |
| R-04 | High | `PROJECT-OVERVIEW.md:29,47`; `DEVELOPMENT-PLAN.md:73` | **Hide semantics are undefined.** Is a hidden guest kicked, or invisible-but-connected and receiving nothing? Is the block list by name, IP, or peer token? Can they immediately rejoin under a new name? | Hide = disconnect + block normalized name for the room's lifetime; public; rejoin with a different name is possible and documented as evasion. See D-010. |
| R-05 | High | `DEVELOPMENT-PLAN.md:65` | "Two outgoing video tracks **or** two PeerConnections" is unresolved. Two PCs doubles ICE/signaling; two source tracks need a second encode pipeline. | One PC per pair, one display track, per-sender `setParameters` for High/Low, `replaceTrack` for switching. See D-002/D-003. |
| R-06 | High | `DEVELOPMENT-PLAN.md:66-67`; `PROJECT-OVERVIEW.md:30,123` | **Three owners of quality.** Host picker, host Auto, and guest Auto all claim to choose. Oscillation and ambiguity follow. | Host owns the sender; guest Auto is a *stats report*; host applies with hysteresis. See D-009. |
| R-07 | Medium | `KNOWN-LIMITATIONS.md:20` | The iPhone rationale ("`getDisplayMedia` is tab only, not full screen") is unreliable and browser-version-dependent. Feature-detecting by `displaySurface` also blocks legitimate tab sharing on desktop. | Capability = attempt the Test; enforce iPhone/iPad guest-only as a product policy (platform detection), not by guessing capture surface. See D-008. |
| R-08 | Medium | `DEVELOPMENT-PLAN.md:95,122-124` | Avatar and pose transport is unspecified: no DataChannel definitions, no rates/sizes, no ordering, no answer to *when* avatar is sent (the join race). | Define two DCs: reliable `control`, unreliable `state`; host is the authoritative roster/seat/avatar fan-out. See D-011 and `03-PROTOCOL.md`. |
| R-09 | Medium | `DEVELOPMENT-PLAN.md:27-37` | Signaling messages have no envelope, no `to`/`from` routing IDs, no host-info schema, no protocol version. Relay cannot be built from this. | Use versioned envelope with request IDs and server-added `from`; allow only host↔guest plus granted relay edges. See `03-PROTOCOL.md`. |
| R-10 | Medium | `DEVELOPMENT-PLAN.md:61` | Create race: the loser already holds a live screen track and may keep the browser "sharing" indicator on. No `pending` room state is defined for joiners arriving mid-create. | Server serializes per room key; loser gets `became-guest` and must call `track.stop()`; a room in creation is treated as existing/pending. See D-007. |
| R-11 | Medium | `PROJECT-OVERVIEW.md:72-74`; `DEVELOPMENT-PLAN.md:23` | Case sensitivity is undefined for Room, Code, and duplicate Name. "Exact key `Room:Code`" vs elderly users typing different case is a real conflict. | Room/Code case-insensitive after trim; duplicate names case-insensitive. Display keeps typed casing. See D-011. |
| R-12 | Medium | none | **Host ending the share is unhandled.** The browser's "Stop sharing" bar is the most likely way a room dies; docs only cover host network/leave. | Treat `track.onended` as host leaving: close room, notify guests, return to title. See D-007. |
| R-13 | Medium | none | Autoplay/audio-unlock and echo are unaddressed. Safari/iOS can block audio until a gesture; open mics plus content audio can echo. | Join/Test gesture unlocks audio; recommend headphones in copy; optional host mic default off. See D-004 and Q-006. |
| R-14 | Medium | `TESTING-PLAN.md` | Manual-only testing, no unit/contract/e2e plan, no CI. The server race/username/hide logic is exactly what unit tests protect. | Add `node:test` unit + protocol tests (on a newer Node dev/CI; production is older) + Playwright-Chromium e2e with fake media. See `05-TESTING.md`. |
| R-15 | Medium | `DEPLOYMENT-REQUIREMENTS.md:29` | Static/open TURN credentials are recommended "since security is not a priority". Open TURN is a bandwidth/cost abuse vector even for a tiny app. | Short-lived TURN credentials issued by the relay, UDP-only, plus connection caps. See D-016. |
| R-16 | Low | `DEPLOYMENT-REQUIREMENTS.md:20` vs `:62` | "No logging" and "log server errors and startup" coexist; the allowed fields are not specified. | Allowlist: timestamp, level, error class/message (scrubbed), counts. Never room/code/name/id/IP/content. See D-014. |
| R-17 | Low | `TESTING-PLAN.md:24` (T8) | Closing the room on any host WebSocket blip is harsh; Wi-Fi hiccups will kill rooms. It is intentional, but the UX cost should be conscious. | Keep v1 rule; add a single short reconnect window later only if Daven asks. Document as known behaviour. |
| R-18 | Low | `DEPLOYMENT-REQUIREMENTS.md:33` | "No horizontal scaling" is right, but capacity (2–10) appears only there, not in the product docs. | State capacity target explicitly in architecture and load tests. See D-017. |
| R-19 | Low | all UI copy | Audience includes elderly and non-English speakers, but only wording is addressed (target size, contrast, focus, icons, audio cues are not). | Add a small accessibility pass to M4: large hit areas, high contrast, visible focus, no hover-only actions. |
| R-20 | Low | `DEVELOPMENT-PLAN.md:128-133` | Copy is good but incomplete: no text for mic denial, share ended, hidden, reconnect, or network failure. | Centralize copy in `shared/copy.js`; map every `error.code` to text in `03-PROTOCOL.md`. |
| R-21 | Medium | `DEVELOPMENT-PLAN.md:57-61` | **No post-create cast verification.** The room is created after the test track, but nothing re-checks that the track is live and delivering frames, and nothing releases the room if capture dies immediately. A dead key occupies the race winner's spot. | Host self-check before `create`; auto-release with `leave {reason:"host-failed"}` after; server frees the key, no promotion. See D-021. |

## Scope matrix (clarifies the archive's overloaded "Phase" numbers)

The archive uses "Phase 2" for immersive, but its own acceptance section calls immersive **v2**.
Use product versions, not phase numbers.

| Capability | v1 | v1.5 | v2 |
| --- | --- | --- | --- |
| Server: rooms, join/create race, username suffix, room close | ✅ | ✅ | ✅ |
| Flat 2D: title, host test, join, video, audio, mute, hide, avatars | ✅ | ✅ | ✅ |
| Landscape enforcement, English copy | ✅ | ✅ | ✅ |
| Peer relay for 240p | — | ✅ | ✅ |
| Flat immersive (Three.js, move/look, gyro) | — | — | ✅ |
| Cardboard (stereo, teleport, hand cubes) | — | — | ✅ |
| WebXR (Quest/Pico/Steam Frame) | — | — | ✅ |
| Avatar builder | ✅ (2D static) | ✅ | ✅ (3D billboard) |
| Spatial audio, 1080p, saved avatars, invite links | — | — | future |

## Archive inconsistencies worth fixing in the living docs

1. **"One plain video stream" vs "always streams both 240p and High".** Reconcile: one *source*
   (the captured screen), up to two *renditions* per sender. See D-003.
2. **"Performance over security" vs mandatory DTLS-SRTP.** The archive already explains this
   correctly in KNOWN-LIMITATIONS; keep that wording, don't imply the app can disable it.
3. **"Hide … stop forwarding to them" vs "media is P2P between host and guests."** Both are
   true only under a star topology. Once R-02 is resolved, hide is simply closing the target's
   host PC; there is nothing to "forward" in a mesh.
4. **`canCast` as a server input.** The server cannot see the browser picker. Remove it (R-03).
5. **"No room is created for iPhone" vs server logic.** Only the client knows the platform;
   the server never needs to. The client simply never sends `create` (R-07).
6. **Test T8 "host network blip closes room"** conflicts with ordinary mobile network
   behaviour; keep it but call it out in `KNOWN-LIMITATIONS` as a deliberate tradeoff.
