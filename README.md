# UniFiles John — v1.0.6 (live MovieBox H5 integration)

John is a separate UniFiles Media Provider API v2 plugin (`id: john`) for MovieBox/AOneRoom. The existing Internet Archive provider (`movies`) remains separate. Midnight remains included; trailers are not exposed or played. The live site resolved to `movieboxhd.net`. A title page navigation in the public site redirected to an unrelated external sports domain during inspection; John never opens site pages or follows that redirect, and only permits the H5 BFF and manifest-declared media hosts.

## MovieBox guest-session engine

The H5 BFF uses an upstream-issued Bearer JWT. John now:

- Calls `/home-v2?host=movieboxhd.net` to bootstrap the guest session and load the smaller current home response.
- Reads the upstream-issued token from the `x-user` response header (JSON object containing `token`).
- Sends `Authorization: Bearer <token>` on subsequent API requests.
- Accepts token rotation from later `x-user` response headers.
- On HTTP 401 or HTTP 400 with an `invalid token` response, clears the token, bootstraps once, and retries the original request once.
- Discovers the player referer origin from `/media-player/get-domain` and uses that origin for `/subject/play`.
- Retains optional cookies only when exposed by the HTTP bridge; cookies are not the primary authentication mechanism.

## Verified endpoint map

The current site bundle and live H5 requests established these paths (MovieBox may change its private API at any time):

- `GET /home-v2?host=movieboxhd.net` — compact guest bootstrap (`x-user`) and current `data.operatingList` shelves. John uses this instead of the larger `/home` response.
- `GET /filter?channelId=1|2` — filter metadata for Movie and Series.
- `POST /subject/filter` — channel catalogue, using page/perPage, channelId, genre/country/year/classify/sort fields.
- `POST /subject/search` — keyword/page/perPage search.
- `POST /subject/search-suggest` — website autocomplete endpoint (observed; not called by the UniFiles v2 provider contract).
- `GET /detail?detailPath=...` — subject metadata; series season counts are under `data.resource.seasons`.
- `GET /media-player/get-domain` — dynamic player Referer origin.
- `GET /subject/play?subjectId=...&se=...&ep=...&detailPath=...&host=movieboxhd.net` — returns stream variants and flags.
- `GET /subject/caption?format=...&id=...&subjectId=...&detailPath=...` — captions for a selected stream.
- `GET /tab-operating?tabId=ONEROOM_MIDNIGHT&host=movieboxhd.net` — actual Midnight tab shelves. Banner/custom promo blocks are excluded.
- Website-only discoveries: `/subject/trending`, `/subject/recently-updated` (time parameters are Unix seconds), `/rec-ranking-list/content`, `/collections`, `/pool-content`, and `/home-v2`. They were probed; endpoints returning 200 does not mean every path is part of John's provider surface. No account/history endpoints are added without an authorized, documented UniFiles capability.

Current category routing: Movies and TV use channel 1/2 filters; Animation, Short Dramas and Sports use live genre metadata from both channels; Midnight uses the dedicated operating tab. The website's separate Sports live surface is not treated as MovieBox video playback, so John's Sports folder is limited to MovieBox catalogue items tagged with the Sport genre.

## Live verification performed

Against the public H5 BFF via a local fetch-backed host adapter (not inside UniFiles): home returned shelves; search/suggestions, filter metadata, category results, details, series episodes, player-domain discovery, movie/episode playback, stream qualities, and captions returned success. Sample movie had 3 MP4 variants and 12 captions; sample series had 2 episodes and resolved episode 1. This proves current direct API behavior from this sandbox, not the UniFiles bridge behavior or actual UniFiles player compatibility. No actual player render, external playback, resume state, downloads, HLS/DASH playback, watchlist, or persistent history was verified.

## Bridge diagnostics (v1.0.6)

`diagnoseBridge({itemId:"john:<subjectId>:<detailPath>"})` probes header exposure and uses the supplied real title reference for playback resolution. It returns no token/cookie value. Do not run playback diagnostics with a fabricated title. `bridgeStatus()` reports current in-memory capability state. The diagnostic's response envelope still needs an actual UniFiles runtime check.

## UniFiles runtime requirement

The host HTTP bridge must expose response headers through the result of `host.http.json()`, especially `x-user`. If the bridge returns parsed JSON only and strips response headers, John cannot obtain the upstream-issued guest JWT. In that case the bridge needs a documented response-header facility. John does not synthesize tokens, copy another user's browser token, scrape credentials, or bypass bot challenges.

## Verification

`node --check john.js`
`node --max-old-space-size=128 test.js`

The offline suite covers catalogue, categories, Midnight, search, detail metadata, real season schema, playback Referer, stream selection, captions, header shapes, token rotation and failure diagnostics. `live-integration.mjs` exercises public MovieBox requests through a fetch-backed host adapter; it is useful for API regressions but does not certify the installed UniFiles bridge/player.

## Release

- Provider ID: `john`
- Version: `1.0.6`
- UniFiles API: `2`
- SHA-256 (`john.js`): `29a5194f30a7799c36cb6f9e1204fc0c1512d53a29f8982f7e6c9f2226aa7272`
- Install manifest: `https://github.com/cedrickfavour2000-source/John2/releases/download/v1.0.6/manifest.json`
