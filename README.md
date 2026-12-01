# PLAY ME

Analog-inspired Spotify Premium browser player. React / Vite + official Spotify Web Playback SDK + OAuth PKCE. The earlier FastAPI/SpotAPI local controller is retained in server/ as legacy optional code; the default web application no longer requires Python or cookies.

## Local
```sh
npm install
npm run dev
```
Register exactly http://127.0.0.1:5173/callback in Spotify Developer Dashboard. Open http://127.0.0.1:5173, click Connect, authorize, then search and play a track. Supported browser, Premium, registered user access, and working DRM are required. On mobile, tap play to activate audio.

## Cloudflare
```sh
npm run build
npx wrangler deploy
```
Register the exact deployed HTTPS origin plus /callback in Spotify Developer Dashboard before logging in there. The Worker assets configuration serves the SPA callback. No client secret or session cookies are needed. Client ID is a public app identifier.

Tokens live in sessionStorage for the current tab, never in the repository. Disconnect clears the browser session. No raw audio is downloaded or processed; the official SDK handles playback. Follow Spotify's Developer Terms and Design Guidelines. This is a personal development-mode app. No live playback or build verification has been completed yet.
