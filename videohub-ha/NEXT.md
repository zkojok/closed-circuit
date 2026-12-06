# Where we stopped (2026-12-06) / نقطة التوقف

## Kiloview DC230 decoder - API probe (in progress)
- Device 192.168.0.201 (DC230). It has an HTTP API (legacy `.json` style), not the Dxx `/api/users/login` one.
- Real endpoints seen in the browser: `GET /api/source/get.json`, `/api/output/get.json?output=N`, `/api/icon.json?output=N`.
  Without a session they answer `{"result":"error","msg":"sessionError"}`.
- Login endpoint exists: `POST|GET /api/users/login.json` -> answers `loginError` with the credentials from `windows\config.bat` (KV_USER / KV_PASS).
- NEXT STEP: capture the real login request from the device web page (F12 > Network > logout/login > `login.json` > Request/Payload),
  covering the password value, to learn the field names and whether the password is hashed. Then fix `kiloview/kv_probe.py`,
  read the full state (sources, outputs, stream status), then build a bridge (MQTT discovery like the Videohub one).
- Other Kiloview devices: encoders P1 and E3; decoders D260 / D350 (documented API: Dxx Decoder API v2.2, `/api/users/login`, header `app`).
- Docs hosts allowed in the cloud env: www.kiloview.com, kiloview.com, enstatic.kiloview.com (Dxx PDF was downloaded from there).

## Pending install on the user's PC (Home Assistant)
- `www/atem-panel-card.js` <- ATEM-card v1.11.0 (router macros PLAYER 1/2 LOGO next to DSK tabs). Resource version bumped to ?v=12.
- `www/videohub-xy-card.js` <- ROUTER-card v1.14.1 (calmer text, 3D keys, matrix LEDs). Bump resource version.
- Dashboard YAML already has `router_macros` (out 4/in 20|21, out 2/in 37|22) - NOT yet tested on air (logo is on air).

## Other open items
- HA on VirtualBox disconnected twice: check VM state (Running/Saved/Paused) when it happens; mini PC (N100/N150) planned.
- Playout (DeckLink, in-house) control: needs an API from the developers.
- Power sources, IRD readout, signal-loss alerts, Browser Mod popups, stream monitor (ffmpeg).
- Done: Videohub + ATEM bridges (autostart tasks), ATEM control enabled (no locks), hot punch on, Tailscale on HA (100.119.121.119, other phone test pending).
