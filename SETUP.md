# Setup

Default mode uses Spotify Web Playback SDK in your browser with OAuth PKCE. See README.md for running locally and deploying to Cloudflare. Use http://127.0.0.1:5173/callback (exact match) or the actual deployed HTTPS callback.

No client secret is required. Do not paste or commit client secrets, cookies or access tokens. The Spotify account must have Premium and be authorized for this development-mode app.

Legacy code under server/ and requirements.txt is retained for reference only. It is not required for the new browser app and has not been verified; do not expose that legacy service publicly.

Mobile browser support depends on Spotify SDK, DRM and browser autoplay restrictions. If playback does not begin, tap a track or Play to activate audio and use the connection page to transfer playback. The current UI provides a browser-session collection, not a synchronized Spotify library. Listening analytics and PWA install support are pending.
