# comsit

Virtually sit together with friends or family online. comsit is a simple, no-account watch-together web app: one person shares a screen, tab, or mobile camera, and everyone else joins a private room with a Room name and shared Code.

Created with OpenCode GO DeepSeek V4.1 Flash

comsit is open source under the MIT License: **https://github.com/bigelod/comsit**

## Features

- **Private rooms with no accounts:** share a Room + Code; no room list, search, or persistent database.
- **Host screen or mobile camera sharing:** WebRTC video with host quality controls (360p / 480p / 720p / Auto).
- **Voice chat:** guest and host mics with in-session mute, host-side mixing, and speaking indicators.
- **Avatars and local preferences:** 2D avatar builder, optional remembered username/avatar, saved controller deadzones.
- **Flat 2D room:** video stage, roster, mic/privacy/quality controls, and host moderation (hide, leave, stop sharing with confirmations).
- **Immersive drive-in theater:** 3D drive-in screen, two rows of five seats, first-person movement, emotes, gamepad support, HUD/options, and a multiplayer spectator row for players remaining in flat 2D.
- **VR support:** mobile opt-in 3DOF stereo/gyro mode, WebXR `immersive-vr` on headsets and PC VR, controller laser menu, and a desktop `Try PC VR` opt-in with fallback to regular immersive mode.
- **Single-origin, self-hostable:** one small Node.js server serves the static client and handles WebSocket signaling; media flows directly peer-to-peer via WebRTC (or through TURN when needed).

## How it is built

```text
app/
  server.js              # entry point
  server/                # Express + ws signaling/room server
  public/                # static browser client (vendored Three.js included)
  shared/                # protocol/schema/avatar helpers shared by server and client
  test/                  # Node unit/integration tests
  test-support/          # optional local browser smoke test
```

- The server is stateless: rooms live in memory and disappear on restart.
- WebRTC media is peer-to-peer; the server only handles room/signaling traffic and issues TURN credentials inside authenticated WebSocket room replies.
- The app needs a secure context (**HTTPS** or localhost) for camera/mic/screen capture, WebXR, and device orientation.

## Run locally

Requirements:

- Node.js 20 LTS or newer (with npm)
- A desktop Chrome/Edge installation if you want to run the optional browser smoke test

```bash
git clone https://github.com/bigelod/comsit.git
cd comsit/app
npm ci
npm test
npm start
```

Open `http://localhost:3000` in two browser tabs or devices.

Optional browser smoke test (needs Chrome or Edge; set `CHROME_PATH` if it is not found automatically):

```bash
npm run test:browser
```

Configuration is read from **process environment variables**; `.env` files are not loaded automatically. `app/.env.example` documents all supported variables.

## Deploy your own comsit server

Below is a modern production setup using Node.js LTS, systemd, Caddy (or Nginx) with HTTPS, and an optional coturn TURN server. Replace `comsit.example.com` and `turn.example.com` with your own domains.

### 1. Prerequisites

- A Linux server with a public IPv4/IPv6 address
- A domain name whose DNS `A`/`AAAA` record points to the server
- Node.js 20 LTS or newer
- Caddy (automatic HTTPS) **or** Nginx with Certbot/another ACME client
- Optional: a second domain name for TURN, or a `turn.` subdomain, if you want TLS TURN

### 2. Create a service user and install the app

```bash
sudo useradd --system --create-home --home-dir /opt/comsit --shell /usr/sbin/nologin comsit
sudo git clone https://github.com/bigelod/comsit.git /opt/comsit
sudo chown -R comsit:comsit /opt/comsit
cd /opt/comsit/app
sudo -u comsit npm ci --omit=dev
```

### 3. Configure environment variables

Create `/etc/comsit/comsit.env`, readable only by root and the service group:

```bash
sudo install -d -m 750 -o root -g comsit /etc/comsit
sudo editor /etc/comsit/comsit.env
```

Example:

```ini
HOST=127.0.0.1
PORT=3000
LOG_LEVEL=info

# Availability limits
MAX_ROOMS=500
MAX_CONNECTIONS=2000
MAX_CONNECTIONS_PER_IP=20
MAX_ROOMS_PER_IP=5
MAX_GUESTS=10

# STUN
STUN_URLS=stun:stun.l.google.com:19302

# Optional TURN (recommended for restrictive networks)
# TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp
# TURN_SECRET=replace-with-your-coturn-static-auth-secret
# TURN_TTL=3600
```

Notes:

- Keep `HOST=127.0.0.1` behind the reverse proxy.
- `MAX_GUESTS` is capped at 10 in the application.
- TURN credentials are short-lived HMAC credentials derived from `TURN_SECRET` and issued only inside WebSocket room replies; no public `/ice` endpoint is exposed.
- `TURN_USERNAME` / `TURN_CREDENTIAL` remain available as a static fallback if you are not using a shared secret.

### 4. Run comsit with systemd

Create `/etc/systemd/system/comsit.service`:

```ini
[Unit]
Description=comsit
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=comsit
Group=comsit
WorkingDirectory=/opt/comsit/app
EnvironmentFile=/etc/comsit/comsit.env
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

If Node is installed elsewhere, replace `/usr/bin/node` with the output of `command -v node`.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now comsit
curl -fsS http://127.0.0.1:3000/health
```

### 5. Put HTTPS in front with Caddy or Nginx

WebRTC, screen sharing, microphone, WebXR, and gyroscope all require a secure context, so serve comsit over HTTPS. The proxy must forward WebSocket upgrades for `/ws`.

#### Caddy (simplest, automatic TLS)

`/etc/caddy/Caddyfile`:

```caddy
comsit.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

Caddy handles WebSocket upgrades and certificates automatically. Allow TCP 80/443 in your firewall.

#### Nginx + Certbot (alternative)

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name comsit.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name comsit.example.com;

    ssl_certificate /etc/letsencrypt/live/comsit.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/comsit.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
}
```

Obtain certificates with Certbot (or your preferred ACME client), reload Nginx, and open TCP 80/443.

### 6. Optional: add coturn for TURN over restrictive networks

Direct WebRTC works on many home networks, but guests behind CGNAT, strict firewalls, or VPNs may need a TURN relay. Install coturn from your distribution's package manager.

Example `/etc/turnserver.conf`:

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
realm=turn.example.com
server-name=turn.example.com
use-auth-secret
static-auth-secret=replace-with-a-long-random-secret
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem
min-port=49160
max-port=49200
no-cli
no-multicast-peers
no-tlsv1
no-tlsv1_1
```

- Use the same secret for `static-auth-secret` and comsit's `TURN_SECRET`.
- Put the TURN URLs you want in `TURN_URLS`, for example:

  ```ini
  TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp
  ```

- Open firewall/security-group ports: `3478/udp`, `3478/tcp`, `5349/tcp`, and the UDP relay range `49160-49200`.
- If you are not using TLS TURN, omit the TLS URL/certificate lines and only open the ports you use.
- Ensure the coturn service is enabled, then restart comsit:

  ```bash
  sudo systemctl restart comsit
  ```

### 7. Verify and operate

```bash
# Local health check
curl -fsS http://127.0.0.1:3000/health

# Public HTTPS health check
curl -fsS https://comsit.example.com/health
```

Then:

1. Open `https://comsit.example.com` in two browsers/devices.
2. Create a room and join from the second client; verify video, audio/mic, and roster updates.
3. Test a phone on cellular data or another network to validate TURN/NAT traversal if you enabled coturn.
4. Check browser developer tools for mixed-content or WebSocket errors.

Logs and updates:

```bash
journalctl -u comsit -f
# update an existing install
sudo -u comsit git -C /opt/comsit pull
cd /opt/comsit/app && sudo -u comsit npm ci --omit=dev
sudo systemctl restart comsit
```

## Security and privacy notes

- Room name + Code is a private shared secret, not strong authentication; do not share codes publicly.
- Media is encrypted in transit with WebRTC DTLS-SRTP, and signaling uses HTTPS/WSS.
- Peer-to-peer WebRTC/TURN connections can expose participants' IP addresses to each other.
- comsit has no accounts, no persistent room storage, no analytics, and no chat/file uploads. Rooms exist only in server memory and end on restart.
- Only share content you have the right to share. See the in-app Terms & privacy page for the app's usage/abuse contact.
- Tune `MAX_ROOMS`, `MAX_CONNECTIONS`, `MAX_CONNECTIONS_PER_IP`, and `MAX_ROOMS_PER_IP` for your expected load.

## License

MIT — Copyright (c) 2026 Daven Bigelow. See [LICENSE](LICENSE).

Project home: **https://github.com/bigelod/comsit**
