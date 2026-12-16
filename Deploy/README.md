# Deploy bundles

Deployment is manual and repo-driven. Active product source lives in `app/`. Build a
**versioned, self-contained deploy bundle** here locally, upload its contents to the live app
directory with WinSCP (SFTP), then restart and verify.

**Deploy bundle folders (`Deploy/comsit_vNN/`) are excluded from git.** They are local staging
copies only; the tracked source of truth is `app/` (plus this README). Keep local bundles for
rollback/upload convenience but never commit them.

## Layout

```
app/               # active product source: package.json, server.js, server/, public/, shared/,
                   # test/, test-support/ (tracked; not a deploy bundle)
Deploy/
  README.md        # this file (tracked)
  comsit_vNN/      # LOCAL ONLY deploy snapshot cut from app/ (gitignored; e.g. comsit_v01/v02)
  opt/             # gitignored read-only archives of the live server — never commit
```

- Everything under `Deploy/` except `README.md` is ignored by git.
- Develop and test in `app/`; do not edit a bundle folder as the source of truth.

## What goes in a bundle

Only what the running process needs:

```
comsit_vNN/
  server.js
  package.json
  package-lock.json   # if present
  server/             # server modules required by server.js
  public/             # static client
  shared/             # required if the server imports it at runtime
  deploy.sh           # optional ops helper: install, restart PM2, health check
```

Do **not** include:

- `node_modules/` — install on the server.
- `.env.example`, `.env`, certificates, keys, logs, or any real host details.
- `Docs/`, local notes (`*.local.md`), `test/`, `test-support/`, or repo metadata.

## Build, upload, and verify

1. From `app/`, run the unit tests (`npm test`) and browser smoke (`npm run test:browser` where
   Chrome/Edge is available) on a successful candidate.
2. Create a local `Deploy/comsit_vNN/` folder and copy only the runtime files listed above from
   `app/`. It remains gitignored/local-only.
3. Copy the bundle contents into the live app directory, overwriting. Keep the previous bundle or
   a backup for rollback.
4. Install production dependencies on the server with the production package manager's supported
   production-only mode.
5. Restart the supervised process. If you uploaded `deploy.sh`, run once from the live app
   directory: `cd /opt/comsit && bash deploy.sh` — it runs `npm install --production`, reads TURN
   settings from `/etc/turnserver.conf`, restarts PM2 with the environment, saves PM2 state, and
   checks `/health`.
6. Verify, in order:
   - `GET /health` from the server itself (loopback).
   - The public HTTPS origin loads and the WebSocket connects.
   - A room can be created/joined in two browser tabs, guest sees host video, and room close
     works.
   - Any other site on the shared host still loads unchanged.
7. If verification fails, roll back to the previous bundle, restart, and re-check.

Do not edit the live directory and treat it as the source of truth. Server-specific paths,
addresses, versions, and commands live in the gitignored local deployment notes.
