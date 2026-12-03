import { convert } from 'html-to-text';
import { createLastfmRequest } from './lastfm-request.js';
import { cleanTag } from './lastfm-tags.js';
import { matchArtist } from './recommendations.js';
import { matchSongOnSpotify } from './top-tracks.js';

const SIX_HOURS = 6 * 3600000;
const ONE_DAY = 24 * 3600000;

// Turns Last.fm's HTML tag summary into plain text, drops the "Read more on Last.fm" link,
// and keeps at most the first two sentences (about 300 characters).
export function shortSummary(html) {
  if (typeof html !== 'string' || !html.trim()) return '';
  const text = convert(html.slice(0, 5000), {
    wordwrap: false,
    selectors: [{ selector: 'a', format: 'skip' }, { selector: 'img', format: 'skip' }],
  }).replace(/\s+/g, ' ').trim();
  const parts = text.split(/([.!?]+)/);
  const sentences = [];
  for (let i = 0; i + 1 < parts.length && sentences.length < 2; i += 2) {
    if (parts[i]) sentences.push(parts[i] + parts[i + 1]);
  }
  if (!sentences.length) sentences.push(text);
  let summary = sentences.slice(0, 2).join('').trim();
  if (summary.length > 300) summary = `${summary.slice(0, 297).trimEnd()}…`;
  // An empty Last.fm wiki leaves only punctuation behind.
  return /\p{L}{3}/u.test(summary) && summary.length >= 20 ? summary : '';
}

// Broad genres are too general to be microgenres. Anything more specific
// (digicore, shoegaze, midwest emo, cloud rap...) counts as a microgenre.
const BROAD = new Set([
  'pop', 'rock', 'hip hop', 'hip-hop', 'hiphop', 'rap', 'rb', 'rnb', 'soul', 'electronic', 'electronica', 'edm',
  'dance', 'house', 'techno', 'indie', 'alternative', 'indie rock', 'indie pop', 'alternative rock', 'pop rock',
  'hard rock', 'classic rock', 'punk', 'punk rock', 'metal', 'heavy metal', 'jazz', 'folk', 'country', 'blues',
  'classical', 'reggae', 'latin', 'kpop', 'k-pop', 'jpop', 'j-pop', 'singer-songwriter', 'singer songwriter',
  'acoustic', 'instrumental', 'experimental', 'soundtrack', 'trap', 'underground', 'underground hip-hop',
  'underground hip hop', 'alternative hip-hop', 'alternative hip hop', 'funk', 'disco', 'gospel', 'world',
]);

// Tags about places, people or opinions rather than sound.
const NOT_GENRES = new Set([
  'american', 'british', 'english', 'uk', 'usa', 'us', 'canadian', 'australian', 'irish', 'scottish', 'welsh',
  'german', 'french', 'swedish', 'norwegian', 'danish', 'finnish', 'icelandic', 'dutch', 'belgian', 'spanish',
  'italian', 'portuguese', 'brazilian', 'mexican', 'argentinian', 'colombian', 'chilean', 'russian', 'polish',
  'ukrainian', 'japanese', 'korean', 'south korean', 'chinese', 'taiwanese', 'filipino', 'indian', 'nigerian',
  'ghanaian', 'south african', 'jamaican', 'new zealand', 'atlanta', 'chicago', 'london', 'los angeles',
  'new york', 'detroit', 'philadelphia', 'toronto', 'spotify', 'under 2000 listeners', 'love', 'awesome',
  'beautiful', 'cool', 'best', 'amazing', 'favorite', 'favourites', 'my favorite', 'female', 'male',
  'female vocalist', 'male vocalist', 'vocalists', 'producer', 'rapper', 'singer', 'band', 'chill', 'sad', 'happy',
]);

// Shown when someone has no saved artists yet (or is logged out).
export const STARTER_MICROGENRES = ['digicore', 'hyperpop', 'shoegaze', 'midwest emo', 'bedroom pop', 'cloud rap', 'dream pop', 'plugg'];

// Expects a cleaned tag; junk tags like "seen live" are never microgenres.
export function isMicrogenre(tag) {
  return Boolean(tag) && cleanTag(tag) === tag && tag.length >= 3 && tag.length <= 40 && !BROAD.has(tag) && !NOT_GENRES.has(tag) && !/^\d+$/.test(tag);
}

// artistTags: [{ artist: 'Lucy Bedroque', tags: [{ name: 'digicore', weight: 100 }, ...] }, ...]
// Ranks microgenres by how many of the artists have them, then by total tag weight.
export function pickMicrogenres(artistTags, limit = 8) {
  const totals = new Map();
  for (const { artist, tags } of artistTags) {
    const seen = new Set();
    for (const { name, weight } of tags) {
      const tag = cleanTag(name);
      if (!isMicrogenre(tag) || seen.has(tag)) continue;
      seen.add(tag);
      const entry = totals.get(tag) || { tag, count: 0, weight: 0, artists: [] };
      entry.count++;
      entry.weight += Number(weight) || 0;
      if (entry.artists.length < 3) entry.artists.push(artist);
      totals.set(tag, entry);
    }
  }
  return [...totals.values()]
    .sort((a, b) => b.count - a.count || b.weight - a.weight || a.tag.localeCompare(b.tag))
    .slice(0, limit)
    .map(({ tag, count, artists }) => ({ tag, count, artists }));
}

// Runs `task` on each item with at most `limit` running at once, keeping input order.
async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    if (next >= items.length) return;
    const index = next++;
    results[index] = await task(items[index], index);
    return run();
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

// Matches items three at a time, in order, and stops once `max` different results (by id) are found.
// This avoids extra Spotify searches (and Spotify's rate limit) once the page has enough results.
async function matchUntil(names, max, match) {
  const found = new Map();
  async function nextBatch(start) {
    if (start >= names.length || found.size >= max) return;
    const batch = await Promise.all(names.slice(start, start + 3).map(match));
    for (const artist of batch) {
      if (artist && !found.has(artist.id) && found.size < max) found.set(artist.id, artist);
    }
    return nextBatch(start + 3);
  }
  await nextBatch(0);
  return [...found.values()];
}

function cached(cache, key, ttl, load, now = Date.now) {
  const entry = cache.get(key);
  if (entry && entry.until > now()) return entry.promise;
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  const record = { promise: load(), until: now() + ttl };
  cache.set(key, record);
  return record.promise.catch(error => {
    if (cache.get(key) === record) cache.delete(key);
    throw error;
  });
}

export function createMicrogenres({ spotify, apiKey = '', fetchImpl = fetch, now = Date.now }) {
  const tagCache = new Map(), artistCache = new Map(), infoCache = new Map(), songCache = new Map();
  const request = createLastfmRequest({ fetchImpl });

  // Caches a list result for six hours, or one minute when the list is empty so it can recover.
  // The expiry is set once when loading completes; cache reads must not extend an empty result.
  function cachedList(cache, key, field, load) {
    return cached(cache, key, SIX_HOURS, async () => {
      const result = await load();
      const entry = cache.get(key);
      if (entry) entry.until = now() + (result[field].length ? SIX_HOURS : 60000);
      return result;
    }, now);
  }

  async function lastfm(params) {
    const query = new URLSearchParams({ ...params, api_key: apiKey, format: 'json', autocorrect: '0' });
    return request(query);
  }

  // An artist's strongest Last.fm tags (weight 10+ out of 100), at most 10.
  function topTags(name) {
    return cached(tagCache, name.toLowerCase(), SIX_HOURS, async () => {
      try {
        const data = await lastfm({ method: 'artist.getTopTags', artist: name });
        const tags = Array.isArray(data.toptags?.tag) ? data.toptags.tag : [];
        return tags.filter(t => Number(t?.count) >= 10).slice(0, 10).map(t => ({ name: t.name, weight: Number(t.count) }));
      } catch {
        return [];
      }
    });
  }

  const starters = () => ({ basis: 'starter', microgenres: STARTER_MICROGENRES.map(tag => ({ tag, count: 0, artists: [] })) });

  // Microgenres from a user's saved artist names; popular starters when there is nothing to go on.
  async function forArtists(names) {
    const unique = [...new Set(names.map(n => n.trim()).filter(Boolean))].slice(0, 15);
    if (!apiKey || !unique.length) return starters();
    const artistTags = await mapLimit(unique, 3, async artist => ({ artist, tags: await topTags(artist) }));
    const microgenres = pickMicrogenres(artistTags);
    return microgenres.length ? { basis: 'saved', microgenres } : starters();
  }

  // Use tag-curated names first; genre search is a fallback, never a name search for the tag.
  async function loadTagArtists(tag, country, limit) {
    let names = [];
    if (apiKey) {
      try {
        const data = await lastfm({ method: 'tag.getTopArtists', tag, limit: '20' });
        names = (Array.isArray(data.topartists?.artist) ? data.topartists.artist : [])
          .map(a => a?.name).filter(n => typeof n === 'string' && n.trim());
      } catch {
        // Spotify can still supply genre results when the tag provider is unavailable.
      }
    }
    const matched = await matchUntil([...new Set(names)], limit,
      name => matchArtist({ name, score: 0 }, spotify, country, true));
    if (matched.length) return {
      artists: matched.map(artist => ({ ...artist, tags: [tag] })),
      sourceUrl: `https://www.last.fm/tag/${encodeURIComponent(tag)}/artists`,
      sourceLabel: `Last.fm top ${tag} artists`,
    };
    const query = `genre:"${tag}"`;
    const artists = await spotify.search(query, country);
    return {
      artists: [...new Map(artists.map(artist => [artist.id, artist])).values()].slice(0, limit),
      sourceUrl: `https://open.spotify.com/search/${encodeURIComponent(query)}`,
      sourceLabel: 'Spotify genre search',
    };
  }

  function artistsForTag(tag, country, limit = 12) {
    if (!spotify.configured) return Promise.reject(Object.assign(
      new Error('Microgenre artists are temporarily unavailable. Please try again later.'), { status: 503 }));
    return cachedList(artistCache, `${tag}:${country}:${limit}`, 'artists', async () => ({ tag, ...await loadTagArtists(tag, country, limit) }));
  }

  // A short description of a microgenre from Last.fm's tag wiki: the first two sentences, links removed.
  function describe(tag) {
    return cached(infoCache, tag, ONE_DAY, async () => {
      const none = { tag, summary: '', sourceUrl: '' };
      if (!apiKey) return none;
      try {
        const data = await lastfm({ method: 'tag.getInfo', tag });
        const summary = shortSummary(data.tag?.wiki?.summary);
        return summary ? { tag, summary, sourceUrl: `https://www.last.fm/tag/${encodeURIComponent(tag)}/wiki` } : none;
      } catch {
        return none;
      }
    }, now);
  }

  // Last.fm's top songs for a tag, matched to Spotify (title and artist must match) so they can be previewed.
  async function loadTagSongs(tag, country, limit) {
    let candidates = [];
    if (apiKey) {
      try {
        const data = await lastfm({ method: 'tag.getTopTracks', tag, limit: '25' });
        const seen = new Set();
        for (const item of Array.isArray(data.tracks?.track) ? data.tracks.track : []) {
          const title = item?.name, artist = item?.artist?.name;
          if (typeof title !== 'string' || typeof artist !== 'string' || !title.trim() || !artist.trim()) continue;
          const key = `${title}\n${artist}`.toLowerCase();
          if (!seen.has(key)) { seen.add(key); candidates.push({ title, artist }); }
        }
      } catch {
        // Spotify can still supply genre results when the tag provider is unavailable.
      }
    }
    const matched = await matchUntil(candidates, limit, c => matchSongOnSpotify(spotify, c.title, c.artist, country));
    if (matched.length) return { songs: matched, sourceUrl: `https://www.last.fm/tag/${encodeURIComponent(tag)}/tracks`, sourceLabel: `Last.fm top ${tag} songs` };
    const query = `genre:"${tag}"`;
    const songs = await spotify.songs(query, country);
    return { songs: songs.slice(0, limit), sourceUrl: `https://open.spotify.com/search/${encodeURIComponent(query)}`, sourceLabel: 'Spotify genre search' };
  }

  function songsForTag(tag, country, limit = 10) {
    if (!spotify.configured) return Promise.reject(Object.assign(
      new Error('Microgenre songs are temporarily unavailable. Please try again later.'), { status: 503 }));
    return cachedList(songCache, `${tag}:${country}:${limit}`, 'songs', async () => ({ tag, ...await loadTagSongs(tag, country, limit) }));
  }

  return { forArtists, artistsForTag, describe, songsForTag };
}


