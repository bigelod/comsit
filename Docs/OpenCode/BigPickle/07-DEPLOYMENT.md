# 07 — Deployment (generic)

Status: the deployment leg is verified — DNS, TLS, reverse proxy, WebSocket upgrade, and
process supervision all work. The site currently runs Meta AI's **sample mesh voice prototype**,
which proves that leg. It is not the product and its signaling is not adopted.

> **Real host details are kept out of git** in `07-DEPLOYMENT.local.md`, which is ignored by
> `.gitignore` (`*.local.md`). Do not paste its contents into tracked files, issues, pull
> requests, or chat. If that file is missing, reconstruct the facts from the hosting control
> panel and the live config; do not guess or commit them.

## Shape

```
Browser
  │  HTTPS / WSS
  ▼
TLS reverse proxy
  ├─ /ws  → loopback app (WebSocket upgrade)
  └─ /    → loopback app (static client + health)
               │
               ▼
        Process manager → Node process
        serves `public/` + signaling
```

- **One origin, one process.** The app serves the client and the WebSocket endpoint; there is no
  separate static host.
- **The app is never public.** It binds to loopback; only the reverse proxy listens publicly.
- **TLS terminates at the proxy**, not in Node.
- **Media stays P2P.** The server routes signaling only; it never carries audio or video.

## Build output and manual deploy

Deployment is **manual** and repo-driven. Do not edit the live directory and call it the source.

1. Build each candidate as a self-contained bundle in a **versioned, tracked** folder:
   `Deploy/comsit_v01/`, `Deploy/comsit_v02/`, and so on. A bundle contains only what the
   process needs: the entry file, `package.json`/lockfile, `shared/`, and `public/`.
2. Keep `node_modules`, logs, env files, docs, and private notes out of the bundle. Install
   dependencies on the server after upload, using the production package manager's supported
   production-only mode.
3. Upload the bundle's **contents** to the live app directory with an SFTP client (WinSCP is
   fine). Overwrite in place, but keep one previous bundle for rollback.
4. Restart the supervised process and verify `GET /health` locally, then verify the public HTTPS
   origin and that unrelated sites on the shared host are unchanged.
5. Commit the bundle folder after it is verified, so what is live is reproducible from the repo.
   Archives of the live directory under `Deploy/opt/` are **ignored** and must never be committed.

A local mirror of the live directory may exist outside the repo for inspection. Treat it as
read-only evidence; make changes in the versioned bundle and redeploy.

## Safe deployment rules

- Scope redirects, certificates, and vhosts to the app host only.
- Leave any other site on the shared parent domain exactly as it is: no new redirects, no
  certificate changes, no default/catch-all vhost.
- No wildcard certificate for a shared parent domain.
- No global HSTS, and never `includeSubDomains` or `preload` on a shared parent domain.
- No catch-all HTTPS redirect that could capture another host.
- Serve only the public client directory. Never expose the repo root, env files, source, docs, or
  `node_modules`.
- Deploy from the repo; treat the server directory as a build target, not the source of truth.
- Keep a known-good copy of the working prototype before replacing it.
- No secrets, hostnames, IPs, paths, or account data in tracked files or logs.

## Compatibility

- The production runtime is a **fixed older stack** and cannot be upgraded in this project's
  scope. Code, dependencies, and tooling must target its pinned Node/`ws`/Express versions.
  Exact versions and constraints are in the local file.
- Prefer a **no-build ES2019 client** served from `public/`. If a bundler is used, build on the
  dev machine or CI and deploy only the output.
- Run tests on a newer Node on dev/CI. Do not assume the production runtime has the same test
  runner or modern APIs.
- Keep the app on loopback behind the proxy; do not expose the Node process directly.

## Open items

| ID | Item | Default |
| --- | --- | --- |
| Q-011a | Deploy access and who runs commands on the host | **Need explicit access; do not touch the remote host without it.** |
| Q-011b | When to replace the sample prototype with the product server | Only after the product passes its M0/M1 checks; keep the prototype as the fallback. |
| Q-011c | TURN timing | The prototype is STUN-only; the product still wants coturn UDP before public release (Q-010). |
| Q-011d | HSTS policy | None. If ever added, scope it to the app host only, without `includeSubDomains`. |
| Q-011e | Deploy method | **Manual SFTP upload of a versioned `Deploy/comsit_vNN/` bundle, then restart and verify.** No auto-deploy and no editing the live directory as source. |
