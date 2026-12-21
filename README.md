# UniFiles John — v1.0.4 (bridge diagnostics build)

John is a separate UniFiles Media Provider API v2 plugin (`id: john`) for MovieBox/AOneRoom. The existing Internet Archive provider (`movies`) remains separate. Midnight remains included; trailers remain excluded.

## MovieBox guest-session engine

The H5 BFF uses an upstream-issued Bearer JWT. John now:

- Calls the ordinary `/home?host=moviebox.ph` endpoint to bootstrap the guest session.
- Reads the upstream-issued token from the `x-user` response header (JSON object containing `token`).
- Sends `Authorization: Bearer <token>` on subsequent API requests.
- Accepts token rotation from later `x-user` response headers.
- On HTTP 401 or HTTP 400 with an `invalid token` response, clears the token, bootstraps once, and retries the original request once.
- Discovers the player referer origin from `/media-player/get-domain` and uses that origin for `/subject/play`.
- Retains optional cookies only when exposed by the HTTP bridge; cookies are not the primary authentication mechanism.

## Bridge diagnostics (v1.0.4)

The `diagnoseBridge()` export probes response-header exposure and reports bootstrap, player-domain, and stream-resolution outcomes without returning token or cookie values. `bridgeStatus()` reports the current in-memory capability state. The diagnostic is a best-effort probe; it has not been verified inside the actual UniFiles runtime. Mock tests are not evidence of live bridge compatibility or MovieBox playback.

## UniFiles runtime requirement

The host HTTP bridge must expose response headers through the result of `host.http.json()`, especially `x-user`. If the bridge returns parsed JSON only and strips response headers, John cannot obtain the upstream-issued guest JWT. In that case the UniFiles bridge needs a documented response-header facility. John does not synthesize tokens, copy another user's browser token, scrape credentials, or bypass bot challenges.

## Verification

`node --check john.js`
`node --max-old-space-size=128 test-session.mjs`

The fixture tests cover guest bootstrap, Bearer forwarding, token rotation, invalid-token refresh/retry, and dynamic player Referer. These are offline tests; live playback inside UniFiles has not yet been verified.

## Release target

- Provider ID: `john`
- Version: `1.0.4` (repository files only; release asset has not been published)
- UniFiles API: `2`
- SHA-256 (`john.js`): `be4cabac36e7c7f6ff12dabcccdb092a3e0da4dc41cbedaadcef8aa068599f9b`
- Planned release asset target: `https://github.com/cedrickfavour2000-source/John2/releases/download/v1.0.4/john.js` (not yet published).
