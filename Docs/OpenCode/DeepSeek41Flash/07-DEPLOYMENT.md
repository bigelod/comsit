# 07 — Deployment notes (generic)

Baseline deployment design is BigPickle `07-DEPLOYMENT.md`; it remains valid. **Private host
details are kept only in the gitignored `07-DEPLOYMENT.local.md` in this folder** (carried forward
from the BigPickle archive). Never copy those details into tracked files, issues, PRs, or chat.

## Current status

- The live site still runs Meta AI's **sample mesh voice prototype**, which proves DNS/TLS/reverse
  proxy/WebSocket upgrade/process supervision only. It is not the product and its signaling is not
  adopted.
- `Deploy/comsit_v01/` (untracked) is the earlier prototype, blocked in the browser by R-22; keep
  it as reference/rollback, do not deploy.
- Active source is now `app/` (v0.2.0, untracked): fixed R-22/R-23/R-24/R-27/R-28, added core M1
  one-to-one video, quality controls, roster sync, host hide UI, and removed invite prefill/copy
  per Q-022/D-032. Verified only with unit tests + dev headless Chrome smoke; **not** verified on
  real devices/Firefox/Safari and **not deployed**. A clean runtime-only `Deploy/comsit_v02/`
  snapshot has been cut from `app/` and copied into the local deployment target folder
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` (server install/restart/verification pending);
  `Deploy/comsit_v01/` remains the earlier prototype reference. Active source has no TURN
  credentials yet.
- **TURN/coturn is required (D-033):** product must work over public Internet including VPNs and
  guest-isolated networks, so TURN is always allowed. ICE config comes from env (`STUN_URLS`,
  `TURN_URLS`, `TURN_SECRET`, `TURN_TTL`, optional static fallback) and is delivered only inside
  authenticated WebSocket room replies (no public `/ice`). The server must have coturn running
  with matching shared secret and `TURN_URLS` covering UDP/TCP/TLS
  (`turn:...?transport=udp,turn:...?transport=tcp,turns:...:5349?transport=tcp`); until configured
  the replies fall back to STUN only. Per-IP caps `MAX_CONNECTIONS_PER_IP` (default 20) and
  `MAX_ROOMS_PER_IP` (default 5) are enforced when a proxy-forwarded or non-loopback client IP is
  available; the reverse proxy should pass `X-Forwarded-For` for `/ws` to make this effective.

## Shape (unchanged)

- One origin, one Node process: serves `public/` + `/ws` + `/health`, bound to loopback behind the
  host TLS reverse proxy; media stays P2P/TURN.
- Reverse proxy routes `/ws` upgrade to loopback app before catch-all `/`.
- App has no database; restart ends all rooms; logs only allowlisted fields (no room/code/name/ID/
  IP/SDP/content).

## Safe deployment rules (unchanged)

- Scope redirects, certificates, and vhosts to the app host only.
- Leave the unrelated site on the shared parent domain untouched: no new redirects, cert changes,
  wildcard cert, catch-all/default HTTPS vhost, global HSTS, or `includeSubDomains`/`preload`.
- No catch-all HTTPS redirect; no wildcard certificate for the shared parent domain.
- Serve only the public client directory; never expose repo root, env, docs, source,
  `node_modules`.
- Deploy from the repo; the server directory is a target, not the source of truth.
- Keep a known-good rollback copy of the working prototype until the product passes checks.
- No secrets/hostnames/IPs/paths in tracked files or logs.
- Remote commands need explicit access; do not touch the remote host without it.

## Manual bundle workflow

1. Build a clean, self-contained bundle in a **versioned local (gitignored)** folder
   `Deploy/comsit_vNN/` containing only runtime files (`server.js`, `package.json`, lockfile,
   `server/`, `public/`, `shared/`, optional `deploy.sh`). Exclude `node_modules`, logs, env
   files, docs, tests, test support, private notes. Deploy bundles are excluded from git
   (`.gitignore` ignores all of `Deploy/` except `Deploy/README.md`).
2. Upload the bundle contents manually via SFTP (WinSCP is fine), overwriting live files; keep one
   previous bundle for rollback.
3. Install production dependencies on the server with the production package manager's
   production-only mode.
4. Restart the supervised process; verify loopback `/health`, then public HTTPS origin + WS
   connection; verify two tabs can create/join a room; verify the unrelated site on the shared host
   is unchanged.
5. If verification fails, roll back the previous bundle, restart, and re-check.
6. Commit the active source in `app/` (deploy bundles themselves are not committed; excluded).

## Open deployment items

| ID | Item | Default |
| --- | --- | --- |
| Q-011a | Deploy access / who runs commands on host | Need explicit access; don't touch remote without it. |
| Q-011b | When to replace sample prototype with product server | Only after product passes updated M0/M1 checks in a real browser; keep prototype as fallback. |
| Q-011c | TURN timing | Product wants coturn UDP + short-lived creds before public release (Q-010). |
| Q-011d | HSTS policy | None; if ever added, app host only, no `includeSubDomains`/`preload`. |
| Q-011e | Deploy method | Manual SFTP of versioned `Deploy/comsit_vNN/` bundle, restart + verify; no auto-deploy, no editing live as source. |
| Q-011f | Source vs bundle folder | Resolved D-031: active source is `app/`; `Deploy/comsit_vNN/` clean snapshots only. |

## Pre-deploy checklist for the first product bundle (v02+)

- [x] Dev browser smoke passes on headless Chrome/Edge (host create, guest video, quality cycle,
      multi-guest roster sync, hide, room close).
- [ ] Real-browser/device pass (Firefox/Safari/Android/iOS landscape, real screen picker, real
      network; v02 audio still absent — consider waiting for M2 before public release).
- [ ] Clean bundle cut from `app/` runtime files only (`server.js`, `package.json`,
      `package-lock.json`, `server/`, `public/`, `shared/` — no `test/`, `test-support/`,
      `.env.example`, `node_modules/`, docs). `Deploy/comsit_v02/` has been cut and copied to the
      local deployment target `D:\Daven Bigelow\Documents\toni16\opt\comsit`.
- [ ] `package-lock.json` compatible with production npm (v1 lockfile currently present).
- [ ] No `node --test`, `test:browser`, or modern-only syntax in runtime/server startup path.
- [ ] `/health` returns counts only; logs contain no PII.
- [ ] Reverse proxy `/ws` upgrade works; public page uses `wss://` on HTTPS.
- [ ] Shared-host rules above checked; unrelated site unchanged.
- [ ] Rollback bundle retained (keep the sample prototype until product checks pass).
