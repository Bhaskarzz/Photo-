# Retro Booth

Retro Booth is a private, mobile-first couple photobooth that runs from your own laptop and is opened by phones on the same Wi-Fi network. It uses a local Node/Express server, Socket.IO realtime rooms, temporary filesystem sessions, browser camera APIs, uploads, Canvas composition, and local QR generation.

## Run

```bash
npm install
npm run booth
```

Open the printed LAN URL on both phones, or scan the QR code shown on the home screen. No paid hosting, accounts, analytics, remote fonts, external image APIs, or cloud storage are required after installation.

## Configuration

```bash
PORT=3000
SESSION_TIMEOUT=3600
MAX_UPLOAD_MB=15
MAX_PHOTO_RESOLUTION=2200
```

Temporary photos are saved under `sessions/<ROOM_CODE>/` and are deleted with **Delete Session** or by abandoned-session cleanup after the configured timeout.
