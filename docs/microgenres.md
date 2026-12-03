# Discover microgenres

The **Microgenres** tab (next to Artists and Songs) suggests specific microgenres, like digicore, shoegaze or midwest emo, and shows artists in each one.

## Where the microgenres come from

1. The page sends the names of up to 15 of your most recently saved Ripple artists to `POST /api/microgenres`. The server does not read anyone's library itself; it only uses the names the page sends.
2. For each artist, Ripple gets their top Last.fm tags (`artist.getTopTags`) and keeps the strongest ones (weight 10 or more out of 100, at most 10 per artist).
3. Tags are cleaned the same way as for the Ripple Score (`server/lastfm-tags.js`): lowercase, no symbols, and no junk or decade tags.
4. Only **microgenres** are kept. Broad genres like pop, rock, hip-hop, rap, indie or electronic are skipped, as are tags about places, nationalities or opinions ("american", "london", "love"). The lists are in `server/microgenres.js`.
5. Microgenres are ranked by **how many of your saved artists share them**, then by total tag weight. The top 8 are shown, each with "N of your artists", and the selected one says which of your artists it came from.

If you are logged out, have no saved artists, or Last.fm returns nothing usable, the page shows **starter microgenres** instead: digicore, hyperpop, shoegaze, midwest emo, bedroom pop, cloud rap, dream pop and plugg.

## Artists in a microgenre

Selecting a microgenre calls `GET /api/microgenre-artists?tag=…&country=…`. Ripple gets Last.fm's top 20 artists for that tag (`tag.getTopArtists`) and matches them to Spotify in order, three at a time, with the same exact-name matching as the Ripple Score. It stops as soon as 12 artists are found, so it doesn't make extra Spotify searches that could hit Spotify's rate limit. Clicking one opens its full Ripple artist page.

## Choosing a microgenre

Microgenres are listed in a dropdown, with "N of your artists" when they come from your saves. Below it, **Artists / Songs** switches what is shown for the selected microgenre. Only the view that is showing is loaded, to keep Spotify requests down.

## Microgenre description

`GET /api/microgenre-info?tag=…` gets the microgenre's Last.fm wiki summary (`tag.getInfo`), removes links and HTML, and keeps the first two sentences (about 300 characters at most), with a "Read more on Last.fm" link. Many small tags have no wiki; then no description is shown. Descriptions are cached for 24 hours.

## Songs in a microgenre

`GET /api/microgenre-songs?tag=…&country=…` gets Last.fm's top 25 songs for the tag (`tag.getTopTracks`) and matches them to Spotify three at a time, in order. A match counts only when the title is the same and Spotify lists that artist, so covers are skipped (the same rule as all-time top songs, `matchSongOnSpotify` in `server/top-tracks.js`). It stops at 10 songs. If Last.fm has none, it falls back to a Spotify genre search. Each song can be previewed with the Spotify player and saved to Ripple.

## Limits and caching

- Feature workers use batches of up to three. Actual Spotify catalog calls pass through the shared serial request queue.
- Artist tags are cached for six hours, including empty tag responses. Microgenre artist lists are cached for six hours, shortened to one minute when empty; each cache holds up to 300 entries.
- Last.fm requests time out after four seconds. If Last.fm or Spotify is unavailable, the page can show starter genres or an empty artist list. Request-level failures show retry feedback.

## Tests

`server/microgenres.test.js` covers what counts as a microgenre, descriptions (two-sentence summary, empty and failing wikis), microgenre songs (exact matching, the 10-song limit and the Spotify fallback), ranking by shared artists, per-artist tag caching, the starter fallback (no saves, no key, Last.fm failure), exact Spotify matching for microgenre artists, and empty results when providers are unavailable.
