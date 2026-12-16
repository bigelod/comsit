# 06 — Risks and open questions (active addendum)

## Inherited baseline

BigPickle `06-RISKS-AND-QUESTIONS.md` accepted decisions Q-001…Q-020 and risks RK-01…RK-25 remain
the baseline. Summary of the big ones to keep in mind while building:

- Content audio carry + per-recipient mixing (D-004) is mandatory for a cinema feel but
  browser/surface inconsistent; feedback risk RK-03.
- Host upload/CPU is the bottleneck; per-peer encoding scales with guest count (RK-01/02).
- No host recovery/grace period (T8/Q-016); host blip closes room.
- Hide is a speed bump, not identity; P2P exposes IPs; room key is not a password.
- Fixed older production runtime (D-023/RK-23); tests on newer Node dev/CI.
- Live sample prototype is deployment proof only (RK-24); product replaces it after checks.
- TURN is STUN-only today; coturn UDP with short-lived creds still pending before public release
  (Q-010/RK-08).

## New open questions

| ID | Question | Recommendation / default |
| --- | --- | --- |
| **Q-021** | Where does active product source live? | **Resolved by Daven 2026-12-15 (D-031):** separate `app/` folder holds active source; `Deploy/comsit_vNN/` are clean runtime-only deploy snapshots cut from `app/` when deploying; `Deploy/comsit_v01/` kept as earlier prototype reference. |
| **Q-022** | Keep invite-link query prefill + `Copy invite` in v1? | **Resolved by Daven 2026-12-15 (D-032):** defer to post-v1; button/query prefill removed from active `app/` client. Revisit post-v1 (note room/code would be in copied URL; `Referrer-Policy: no-referrer`). |
| **Q-023** | Config file support: process-manager env vars only, or add `.env` loading? | **Resolved default in v02:** process-manager env only; `.env.example` wording corrected to say it is not auto-loaded. Add an env loader only if Daven wants `.env` files. |

## New findings tracked

See [01-STATE-REVIEW.md](01-STATE-REVIEW.md) for evidence and fixes.

| ID | Sev | Summary | v02 status |
| --- | --- | --- | --- |
| R-22 | Blocker | Browser client cannot decode server→client messages (directional parser bug). | Fixed |
| R-23 | High | Host self-check requires content audio with no video-only fallback. | Fixed |
| R-24 | Medium | `waitForFrame` diverges from RK-21 fallback when rVFC unavailable. | Fixed |
| R-25 | Low | Invite link/copy invite scope (see Q-022). | Deferred and removed from active client (D-032) |
| R-26 | Low | Bundle includes tests/dev files and is untracked; source/bundle roles blurred (see Q-021). | Resolved by separate `app/` source + updated Deploy README (D-031) |
| R-27 | Low | `.env.example` implies loading not present (see Q-023). | Fixed wording |
| R-28 | Low | Guest roster stale for later joins/leaves until roster fan-out. | Fixed via control roster |

## New risk register entries

| ID | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| RK-26 | Client/server protocol drift goes unnoticed because tests only cover server and shared outbound encoding; browser path can break silently (R-22 is an instance). | High | High | Add client-decoder tests + a browser smoke/E2E from M0 exit onward; CI runs both; keep server/client message types in one shared test matrix. |
| RK-27 | Host self-check false negative from mandatory `audio: true` or from frame-wait timeout on capable browsers. | Medium | High | Video-only fallback for capture request; RK-21 fallback when rVFC unavailable; manual browser matrix; E2E-17 with fake streams. |
| RK-28 | Mixing source, tests, and deploy output could cause dev files or drift in uploads. | Medium | Medium | Mitigated by D-031: active source lives in `app/`; build clean runtime-only `Deploy/comsit_vNN/` snapshots only when deploying; never upload `test/`, `test-support/`, `node_modules/`, `.env`; commit only verified bundles when Daven asks. |
| RK-29 | Invite-link URL prefill could expose room/code in copied URLs/history/logs of messaging apps if added later. | Low | Low | Deferred feature removed from v1 (D-032); if revisited post-v1, keep `Referrer-Policy: no-referrer` and treat as convenience, not secrecy. |
| RK-30 | Production runtime lacks `node:test` and modern APIs; v01/v02 package `test` script uses `node --test`. | Medium | Medium | Keep tests on dev/CI only; if server-side verification needed use external HTTP/WS checks or a compatible runner; don't add `node --test` to PM2 startup. |
| RK-31 | Browser smoke (`test-support/browserSmoke.js`) runs only on dev headless Chrome/Edge with fake media; Firefox/Safari/iOS/Android, real screen picker, real NAT/TURN, and audio capture remain unverified. | High | Medium | Treat v02 as validated on Chromium fake media only; manually test Firefox/Safari/real devices before any deploy/release; keep the smoke script in dev only. |
| RK-32 | v02 quality control applies `scaleResolutionDownBy` dynamically with only a no-scale retry fallback; Low 240p actual resolution may not be enforced on browsers that reject downscaling, and Auto relies on `availableOutgoingBitrate` headroom. | Medium | Medium | Manual quality check on target browsers; add canvas downscale fallback if needed; measure P1/P4 before v1 sign-off. |
