# UniFiles John — v1.0.8 (MovieBox catalogue + playback diagnostics)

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

## Catalogue and poster fidelity

Home parsing follows the current `operatingList` order rather than prepending plugin-only folders. For `MIX_LIST_MULTI_TAB` shelves it renders the active `All` tab (the UniFiles API v2 page model has sections and cards, not MovieBox's in-row tab control). It includes `customData.items` category tiles and routes `TV_FILTER` tiles to `/subject/filter`. Artwork aspect is inferred from the actual cover/image dimensions; the manifest explicitly allows the observed `pbcdnw.aoneroom.com` poster CDN. The plugin can map MovieBox's content and shelves, but it cannot reproduce MovieBox's exact screen chrome, animations, or tab controls because UniFiles owns that UI.

## Access gates — no VIP bypass

The public detail response can set `adUnlockRequired`, `unlockEpisodeCount`, `watchTimeLimit`, and `accessStrategy.requiredVipLevel`. John surfaces those flags in details and refuses to present a stream that is the same URL as the subject's trailer. It also refuses responses marked `vipLocked`. No VIP status is fabricated or activated; restricted playback needs MovieBox's official account/ad-unlock entitlement. Current live test samples were marked as requiring an ad unlock and `/subject/play` returned the promotional preview URL, so those are deliberately blocked instead of being misreported as full playback.

## Live verification performed

Live checks in this sandbox returned MovieBox home shelves, search results, filters, details, player-domain metadata, category pages, and a 24-item custom category page. A direct-fetch test against the public BFF captured `x-user` and proved the request path through `/subject/play` can return stream metadata, but the latest tested titles were gated and returned trailer previews. This does **not** prove the installed UniFiles player can play real feature content. Actual UniFiles host/runtime and native media playback remain unverified.

## Bridge diagnostics (v1.0.8)

`diagnoseBridge({itemId:"john:<subjectId>:<detailPath>"})` probes the available transport and uses only a supplied real title reference when checking playback. It returns no token/cookie value. `bridgeStatus()` reports in-memory capability state. The attached UniFiles screenshot shows `host.http.json()` is body-only and does not expose `x-user`; if the runtime also lacks a usable global `fetch`, the guest token cannot be captured, so search and playback cannot authenticate. The new fetch path has an offline fixture test, not an in-app UniFiles runtime test.

## UniFiles runtime requirement

The plugin tries direct global `fetch` first when the runtime exposes it, then falls back to `host.http.json`. Direct fetch can capture `x-user` only if that runtime grants network access and the response header is CORS-exposed. The documented UniFiles provider surface only guarantees `host.http.json`, and the user's installed bridge reports body-only. A host-level response-header facility (or a documented authorized token/session API) is still needed if global fetch is absent or blocked. There is no token in MovieBox's JSON response body, and placing the header name/value into the request JSON body does not make the server return it there. John does not synthesize tokens, copy another user's browser token, or bypass VIP/ad gates.

## Verification

`node --check john.js`
`node --max-old-space-size=128 test.js` (includes `test-session.mjs`)
`node --max-old-space-size=128 test-fetch.mjs`

The offline suite covers catalogue, active homepage tabs, custom category tiles, poster aspect, Midnight, search, detail metadata, series seasons, playback Referer, stream selection, captions, token rotation, header shapes, promo blocking, and failure diagnostics. `test-fetch.mjs` tests a mocked `fetch` response with `x-user`; it does not establish that the installed UniFiles runtime exposes `fetch`. `live-integration.mjs` exercises current public API behavior and correctly reports gated trailer previews as non-playable.

## Release

- Provider ID: `john`
- Version: `1.0.8`
- UniFiles API: `2`
- SHA-256 (`john.js`): `8dd813db08676c0e6774e5b9f96beca8101239dc22efb01295296e39194a7a85`
- Install manifest: `https://github.com/cedrickfavour2000-source/John2/releases/download/v1.0.8/manifest.json`
