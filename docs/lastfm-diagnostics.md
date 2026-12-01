# Last.fm diagnostics

After deploying, open Render → Logs and search for `[lastfm]`.
Open an artist profile and click **Load all-time top songs** to exercise the requests.
Logs are limited to one identical event per minute per requester.

- `configuration=missing`: the deployed service has no LASTFM_API_KEY value.
- `invalid_key` / `suspended_key`: Last.fm rejected the key (API code 10 / 26).
- `rate_limited`: Last.fm API code 29 or HTTP 429; avoid repeated retries.
- `timeout`: the request exceeded the existing four-second timeout.
- `network_error`: the service could not complete the connection.
- `http_error`, `api_error`, `service_unavailable`, `temporary_service_error`: inspect the numeric HTTP/API code.
- `invalid_json`: the provider response could not be read as JSON.
- `success`: Last.fm returned JSON without an API error. This does not guarantee a biography or matching Spotify results.

The method identifies biographies (`artist.getInfo`), similar artists (`artist.getSimilar`), all-time songs (`artist.getTopTracks`), or microgenres (`artist.getTopTags` / `tag.getTopArtists`).
No keys, URLs, artist names, upstream messages, or response bodies are logged.

Microgenres also use Spotify genre search if tag results are unavailable or have no exact artist matches. Spotify may return no results for some genre filters. Empty results expire after one minute without extending on reads; failures are evicted. This update diagnoses provider failures; it does not guarantee that an upstream outage or access restriction is resolved.

