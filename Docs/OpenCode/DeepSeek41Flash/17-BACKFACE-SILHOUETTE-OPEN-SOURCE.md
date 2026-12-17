# 17 — Avatar backface alpha silhouette + open-source title link / README (2026-12-16)

## Remote avatar backface transparency (`immersive.js`)

- Replaced the shared solid-gray backface material with per-actor alpha-masked
  gray silhouettes so the back of a remote avatar has the same transparent outline
  as the front image (no solid square corners around the character).
- In `createRemoteActor` each actor gets a `backfaceCanvas` (128×160),
  `backfaceTexture` (LinearFilter) and `backfaceMaterial`
  (`MeshBasicMaterial({ map, transparent: true, depthWrite: false, side:
  THREE.BackSide })`); the five stacked offset backface quads share that material.
- `drawRemoteAvatar` draws the normal front avatar to `avatarCanvas`, then copies
  that canvas onto `backfaceCanvas`, applies `globalCompositeOperation =
  'source-in'`, fills with gray `#747b86`, resets to `source-over`, and marks the
  texture for update. Because it copies the current front canvas, the backface
  silhouette stays identical when avatars change and when static drawn hands are
  hidden for emotes/VR.
- Debug fields `backfaceTransparentCorner` (corner alpha 0) and
  `backfaceCenterOpaque` (center torso alpha > 0) stored for tests. Browser smoke
  asserts both true on the host's remote guest actor. Removal disposes the
  per-actor backface material and texture.

## Open-source title link (`copy.js`, `index.html`, `ui.js`, `styles.css`)

- Title screen now has a visible `.open-source` line:
  - text: `comsit is open source.`
  - link text: `View the code on GitHub`
  - `href="https://github.com/bigelod/comsit"`, `target="_blank"`,
    `rel="noopener noreferrer"`, accessible aria-label noting a new tab.
- Copy fields `openSourceNotice`, `openSourceLink`, `repoUrl`; `ui.js` populates
  text/href/ARIA at init. CSS adds centered muted notice with accent link.
- Browser smoke checks the title contains the notice/link with exact href and
  visible display.

## Project README modernization (`README.md`)

- Replaced the short two-line root README with a full modern self-hosting guide:
  - project overview/features/architecture (`app/` server + client + shared);
  - local run/test commands using Node.js 20 LTS or newer;
  - production setup with Linux service user, `npm ci --omit=dev`, environment
    file (`HOST`, `PORT`, limits, STUN/TURN variables), systemd unit example,
    `/health` checks;
  - HTTPS reverse proxy examples: Caddy automatic TLS and Nginx + Certbot with
    WebSocket upgrade headers, using placeholder `comsit.example.com`;
  - optional modern coturn/TURN setup with placeholder `turn.example.com`,
    firewall ports, UDP/TCP/TLS URLs, and secret matching;
  - verification/update/logs commands, security/privacy notes, MIT license link.
- No private host/domain details, legacy production runtime notes, or private
  deployment workflow specifics appear in the public README; only placeholder
  example domains are used.

## Verification

- `npm test` in `app/`: **94/94 pass**.
- Browser smoke passes all checks, including the new open-source title link
  assertion and remote backface transparency silhouette assertion.
- Local deploy bundle `Deploy/comsit_v02/` and target
  `D:\Daven Bigelow\Documents\toni16\opt\comsit` synced (30 runtime files).
