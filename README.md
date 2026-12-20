# UniFiles John — v1.0.1

John is a separate UniFiles Media Provider **API v2** adapter for MovieBox/AOneRoom. Its provider ID is `john`; it does not replace or modify the Internet Archive provider (`movies`).

## Included

- MovieBox home feed using `GET /home?host=moviebox.ph`.
- Home shelf rendering from the upstream `sections` structure.
- Movies, TV, animation, short-drama, sports and **Midnight** browse folders.
- Search using `POST /subject/search` with a JSON body containing `keyword`, `page`, and `perPage`.
- Details using `GET /detail?detailPath=...`.
- Season/episode browsing from the detail response.
- Playback resolution using `GET /subject/play?subjectId=...&se=...&ep=...&detailPath=...`, with the title-page Referer expected by the upstream player API.
- Playback quality selection, direct-file download eligibility and subtitle tracks when returned by playback.
- Related titles based on a normalized genre string (never an object-to-string coercion).
- Bounded cache and in-flight request de-duplication.

Trailers are not requested, exposed, or played.

## Midnight

Midnight is included as a visible category. If MovieBox includes a Midnight shelf in its regional home response, John renders that actual shelf. If the shelf is not present in the home response, the category remains available and uses MovieBox's real `POST /subject/search` endpoint with the keyword `Midnight`. This fallback is a search, not a claim that it reproduces a hidden or region-specific curated shelf.

## Upstream/API notes

The adapter calls the MovieBox H5 BFF directly at:

`https://h5-api.aoneroom.com/wefeed-h5api-bff`

The route/method mapping is based on publicly documented MovieBox H5 API observations and independent API references: home (`GET /home?host=moviebox.ph`), search (`POST /subject/search`), detail (`GET /detail?detailPath=...`), and play (`GET /subject/play` with `subjectId`, `se`, `ep`, and `detailPath` query parameters). The playback request also supplies the player-page Referer required by published API observations. These are private upstream web API interfaces, not a supported public developer API; MovieBox can change them or require a session. John does not scrape guest tokens, spoof browser fingerprints, evade bot checks, bypass authentication, defeat DRM, or proxy protected content. A required session or upstream denial is surfaced as an error.

The UniFiles host HTTP bridge must support `host.http.json({url, method, headers, body})` for the JSON POST search request. The playback operation is a GET request. If the installed UniFiles runtime uses a different POST body property, adapt that bridge contract rather than changing the upstream route semantics.

## Test

Run with Node.js 20+:

```sh
npm test
npm run check
sha256sum john.js
```

`test.js` executes the provider functions against fixture responses and verifies home shelves, Midnight, search request shape, details, duration units, playback request parameters and Referer, subtitles, episodes, related results and category browsing. It is an offline integration test; it does not certify that MovieBox will accept requests from every network or region.

## Release

- Provider ID: `john`
- Display name: `John`
- Version: `1.0.1`
- UniFiles API: `2`
- Release asset target: `v1.0.1/john.js`

Install in UniFiles: Media → Media sources → + → Install plugin:

```
https://github.com/cedrickfavour2000-source/John2/releases/latest/download/manifest.json
```
