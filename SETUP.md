# Run locally

Play Me is a single-user local controller, not a hosted multi-user service. Requires Python 3.11+ and Node.js 20+.

```sh
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
npm install
npm run build
python -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. Public catalogue search uses SpotAPI, which relies on unofficial Spotify interfaces and may stop working. For development, run npm run dev alongside the Python service and use http://127.0.0.1:5173.

## Existing Spotify device

Open the Spotify app or web player, sign in and start or pause playback. SpotAPI's documented authenticated connection accepts your own authorized session through SPOTIFY_COOKIE in a local .env file (copy .env.example). Follow the upstream account and player guides: https://the-open-odyssey.pages.dev/docs/spotapi/player/ . Never share account cookies in chat, commit them, or enter someone else's credentials. The server does not return them to the browser.

Restart the Python service after setting local configuration. The connection indicator must show connected before commands become available. If not, verify the device is available and the session remains valid.

No audio is decoded, downloaded or streamed by Play Me. Commands operate an existing Spotify device subject to account entitlements and service restrictions. No Premium bypass is supported or promised. SpotAPI is unofficial, GPL-3.0, and its use may be subject to Spotify's terms. Review upstream licensing and service terms before distribution.

## Architecture

React + Vite, FastAPI, pinned SpotAPI adapter, browser-local collection. A production deployment would require real per-user authentication, consent, secure session storage and supported playback integration. Do not expose this local service to the internet, a tunnel, or a shared LAN. Mobile layouts are responsive; phone access to the backend requires an authenticated deployment design, not public exposure of this personal session.

## Verification

npm run build validates the frontend bundle; python -m compileall server validates backend syntax. Live account/device testing requires your own locally configured session and an active Spotify device. Volume is a requested level rather than a verified device readback. Animations are decorative and based on playback state, not raw audio.
