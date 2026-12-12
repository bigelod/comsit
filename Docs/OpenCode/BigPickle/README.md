# comsit — Big Pickle working notes

Living planning notes for **comsit**, maintained by OpenCode (Big Pickle).

- **Created:** 2026-12-11
- **Status:** product pre-implementation; deployment leg verified with a sample prototype
- **Owner:** Daven Bigelow
- **Authority:** These notes are the working set. `Docs/MetaAI/` is an archive and will not be updated.

If these notes and the Meta AI archive disagree, **these notes win**. Every intentional
departure from the archive is recorded as a decision (`D-xxx`) in
[02-ARCHITECTURE.md](02-ARCHITECTURE.md) or an open question (`Q-xxx`) in
[06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md).

---

## What I read first

All six files in `Docs/MetaAI/`, in full:

| File | What it covers |
| --- | --- |
| `PROJECT-OVERVIEW.md` | Product vision, roles, rooms, modes, video, relay, avatars, moderation |
| `DEVELOPMENT-PLAN.md` | Stack, repo layout, signaling messages, phases, UI copy |
| `DEPLOYMENT-REQUIREMENTS.md` | Static hosting, relay server, network, TURN, monitoring |
| `TESTING-PLAN.md` | Device matrix, manual tests T1–T39, performance, edge cases |
| `KNOWN-LIMITATIONS.md` | Intentional limits and browser/technical constraints |
| `FUTURE-FEATURES.md` | Post-v1 ideas and explicit non-goals |

## Current repo state (2026-12-11)

- This working repo: `README.md`, `LICENSE` (MIT), `.gitignore`, and the two docs folders.
- **No** product `package.json`, client, server, or tests yet.
- A Meta AI **sample mesh voice prototype** is deployed to a private portfolio host. It proves
  DNS/TLS/reverse-proxy/WebSocket only; it is **not** the product and its signaling is not
  adopted. Real host details are kept in a gitignored local file; see
  [07-DEPLOYMENT.md](07-DEPLOYMENT.md).
- Nothing is committed unless Daven asks.

## My read in one paragraph

The product concept is clear and unusually well-disciplined: a landscape-only, no-account,
host-centric cinema room with a deliberately small feature set. The archive is strong on
*product* behaviour and weak on *protocol and media* details. The two biggest omissions are
**(1) the audio of the thing being watched** (a movie/app/game has sound, but the docs only
describe guest microphones) and **(2) the media topology** (audio/pose "always through host"
implies a host-hub star, while "peer relay" implies guest-to-guest links; this must be made
explicit before coding). There are also several smaller contradictions, listed with severity
and a recommendation in [01-PLAN-REVIEW.md](01-PLAN-REVIEW.md).

**Verdict:** buildable as scoped, but lock the decisions in
[06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md) before writing the signaling server
and WebRTC layer. The UI/title work can start immediately.

## Note set

| File | Purpose |
| --- | --- |
| [01-PLAN-REVIEW.md](01-PLAN-REVIEW.md) | Critique of the Meta AI archive: strengths, contradictions, gaps, scope matrix |
| [02-ARCHITECTURE.md](02-ARCHITECTURE.md) | Decisions and concrete design: topology, media, rooms, quality, relay, repo layout |
| [03-PROTOCOL.md](03-PROTOCOL.md) | Signaling envelope, message schemas, state format, sequences, error copy |
| [04-ROADMAP.md](04-ROADMAP.md) | Milestones M0–M8, tasks, exit criteria, v1/v1.5/v2 cut line |
| [05-TESTING.md](05-TESTING.md) | Test layers, automation approach, mapping to T1–T39, new tests, CI |
| [06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md) | Risk register and decisions needed from Daven (with defaults) |
| [07-DEPLOYMENT.md](07-DEPLOYMENT.md) | Generic deployment guide, safe shared-host rules, and the versioned `Deploy/comsit_vNN/` → manual SFTP workflow. Real host details live in the gitignored `07-DEPLOYMENT.local.md` |

## Conventions

- `D-xxx` — decision, recorded in [02-ARCHITECTURE.md](02-ARCHITECTURE.md).
- `Q-xxx` — open question, in [06-RISKS-AND-QUESTIONS.md](06-RISKS-AND-QUESTIONS.md).
- `Mx` — milestone, in [04-ROADMAP.md](04-ROADMAP.md).
- `R-xxx` — review finding, in [01-PLAN-REVIEW.md](01-PLAN-REVIEW.md).
- `Txx` / `Px` / `Ex` — the Meta AI test, performance, and edge-case IDs (kept for traceability).
- Product versions: **v1** = flat 2D, host/guest, audio, mute, hide, avatars.
  **v1.5** = 240p peer relay. **v2** = immersive, Cardboard, WebXR.

## Change log

| Date | Change |
| --- | --- |
| 2026-12-11 | Initial note set created after reading all Meta AI docs. No app code exists yet. |
| 2026-12-11 | Daven accepted the review fixes/defaults. Added D-021: a host that cannot actually cast self-checks before `create` and auto-releases (`host-failed`) after, freeing the room key with no auto-promotion. Added R-21, RK-21/RK-22, E2E-17/18. |
| 2026-12-11 | Reviewed Meta AI's `MetaAIExampleRelay` steps. Added D-022 (single-origin deployment: one process serves `public/` + `/ws` behind a TLS reverse proxy) and `07-DEPLOYMENT.md`. Adopted the deployment shape only; the example's mesh/audio-only signaling is explicitly not adopted. |
| 2026-12-11 | Recorded the shared-host constraint: the app host gets HTTPS; the other site on the shared parent domain stays HTTP. No catch-all redirect, no wildcard cert, no global HSTS; the app is an additional vhost only. |
| 2026-12-11 | Clarified that Meta AI's "final working state" is the **sample prototype**, not the product. Added D-023 (fixed legacy production stack), RK-23/24/25, and runtime-compatibility constraints. Host-hub product design unchanged. |
| 2026-12-11 | Moved all real host details (address, OS, proxy, runtime versions, paths, certificates, commands) out of tracked docs into gitignored `07-DEPLOYMENT.local.md`. `07-DEPLOYMENT.md` is now generic; `*.local.md` is ignored. |
| 2026-12-11 | Recorded the deploy workflow: tracked, self-contained bundles in `Deploy/comsit_vNN/`, uploaded manually via WinSCP and verified; local live mirror and read-only archives under `Deploy/opt/` stay out of git. |
