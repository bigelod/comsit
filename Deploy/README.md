# Deploy bundles

Deployment is manual and repo-driven. Build each candidate here as a **versioned, self-contained
folder**; upload its contents to the live app directory with WinSCP (SFTP), then restart and
verify.

## Layout

```
Deploy/
  README.md        # this file (tracked)
  comsit_v01/      # tracked bundle — upload the CONTENTS of this folder
  comsit_v02/
  opt/             # gitignored read-only archives of the live server — never commit
```

- `Deploy/comsit_vNN/` is tracked.
- `Deploy/opt/` and any other file directly under `Deploy/` are ignored.

## What goes in a bundle

Only what the running process needs:

```
comsit_vNN/
  server.js
  package.json
  package-lock.json   # if present
  public/             # static client
  shared/             # required if the server imports it at runtime
```

Do **not** include:

- `node_modules/` — install on the server.
- `.env`, certificates, keys, logs, or any real host details.
- `Docs/`, local notes (`*.local.md`), tests, or repo metadata.

## Upload and verify

1. Copy the bundle contents into the live app directory, overwriting. Keep the previous bundle or
   a backup for rollback.
2. Install production dependencies on the server with the production package manager's supported
   production-only mode.
3. Restart the supervised process.
4. Verify, in order:
   - `GET /health` from the server itself (loopback).
   - The public HTTPS origin loads and the WebSocket connects.
   - A room can be created/joined in two tabs.
   - Any other site on the shared host still loads unchanged.
5. If verification fails, roll back to the previous bundle, restart, and re-check.
6. Commit the verified bundle so the live state is reproducible.

Do not edit the live directory and treat it as the source of truth. Server-specific paths,
addresses, versions, and commands live in the gitignored `Docs/OpenCode/BigPickle/07-DEPLOYMENT.local.md`.
