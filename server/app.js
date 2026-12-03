import { createCatalogStore } from './catalog-store.js';
import { libraryMixRouter } from './library-mix.js';
import { signupAvailabilityRouter } from './signup-availability.js';
import express from 'express';
import { accountSettingsRouter } from './account-settings.js';
import { createRecommendations } from './recommendations.js';
import { createLastfm } from './lastfm.js';
import { createTopTracks } from './top-tracks.js';
import { createMicrogenres } from './microgenres.js';
import { cleanTag } from './lastfm-tags.js';
import { fileURLToPath } from 'node:url';
import { createSpotify, validId } from './spotify.js';
export function createApp({ fetchImpl = fetch, songOptions = {}, lastfmApiKey = '', accountOptions = {} } = {}) {
  const app = express();
  const biography = createLastfm({ apiKey: lastfmApiKey, fetchImpl });
  const spotify = createSpotify({ store: createCatalogStore(accountOptions), ...songOptions, fetchImpl });
  const related = createRecommendations({ spotify, apiKey: lastfmApiKey, fetchImpl });
  const topTracks = createTopTracks({ spotify, apiKey: lastfmApiKey, fetchImpl });
  const microgenres = createMicrogenres({ spotify, apiKey: lastfmApiKey, fetchImpl });
  app.disable('x-powered-by');
  app.use('/api/signup-availability', signupAvailabilityRouter(accountOptions));
  app.use('/api/account', accountSettingsRouter(accountOptions));
  app.use('/api/mix', libraryMixRouter({ ...accountOptions, api: spotify.catalog, related }));
  const route = (path, handler) => app.get(path, async (req, res) => {
    const country = req.query.country || 'US';
    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return res.status(400).json({ error: 'Use a two-letter country code.' });
    if (req.query.id !== undefined && !validId(req.query.id)) return res.status(400).json({ error: 'Use a valid Spotify artist ID.' });
    if (req.query.q !== undefined && (typeof req.query.q !== 'string' || !req.query.q.trim() || req.query.q.length > 200)) return res.status(400).json({ error: 'Enter a search between 1 and 200 characters.' });
    try { res.json(await handler(req.query, country)); } catch (e) { res.status(e.status || 502).json({ error: e.status ? e.message : 'Spotify is temporarily unavailable. Please try again.' }); }
  });
  route('/api/song-providers', () => ({ providers: [{ id: 'spotify', name: 'Spotify', enabled: spotify.configured }] }));
  route('/api/artists', async ({ q }, country) => {
    if (!q) throw Object.assign(new Error('Enter an artist name or Spotify artist link.'), { status: 400 });
    const match = q.match(/^https:\/\/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})(?:\?.*)?$/);
    return { artists: match ? [await spotify.profile(match[1])] : await spotify.search(q, country), country };
  });
  route('/api/artist', async ({ id }, country) => {
    if (!validId(id)) throw Object.assign(new Error('Choose a Spotify artist.'), { status: 400 });
    return { artist: await spotify.profile(id), country, source: 'Spotify' };
  });
  route('/api/top-tracks', async ({ id }, country) => {
    if (!validId(id)) throw Object.assign(new Error('Choose a Spotify artist.'), { status: 400 });
    return topTracks(id, country);
  });
  route('/api/artist-biography', async ({ id }) => {
    if (!validId(id)) throw Object.assign(new Error('Choose a Spotify artist.'), { status: 400 });
    if (!lastfmApiKey) return { text: '', sourceUrl: '' };
    const artist = await spotify.profile(id);
    return biography(artist.name);
  });
  route('/api/discover', async (_, country) => ({ artists: await spotify.discover(country), country, notice: 'Shuffled suggestions from recently loaded genre searches. This is not a popularity ranking.' }));
  route('/api/related-artists', async ({ id }, country) => {
    if (!validId(id)) throw Object.assign(new Error('Choose a Spotify artist.'), { status: 400 });
    return related(id, country);
  });
  // Microgenres from the saved artist names the browser sends (no account data is read on the server).
  app.post('/api/microgenres', express.json({ limit: '8kb' }), async (req, res) => {
    const artists = req.body?.artists;
    if (!Array.isArray(artists) || artists.length > 50 || artists.some(a => typeof a !== 'string' || a.length > 200)) {
      return res.status(400).json({ error: 'Send a list of artist names.' });
    }
    try { res.json(await microgenres.forArtists(artists)); } catch { res.status(502).json({ error: 'Microgenres are temporarily unavailable. Please try again.' }); }
  });
  // Microgenre names must already be cleaned tags (lowercase, no symbols), at most 40 characters.
  const checkTag = tag => {
    if (typeof tag !== 'string' || tag.length > 40 || !cleanTag(tag) || cleanTag(tag) !== tag) throw Object.assign(new Error('Choose a microgenre.'), { status: 400 });
  };
  route('/api/microgenre-info', async ({ tag }) => {
    checkTag(tag);
    return microgenres.describe(tag);
  });
  route('/api/microgenre-songs', async ({ tag }, country) => {
    checkTag(tag);
    return microgenres.songsForTag(tag, country);
  });
  route('/api/microgenre-artists', async ({ tag, limit = '6' }, country) => {
    checkTag(tag);
    if (!['6', '12'].includes(limit)) throw Object.assign(new Error('Choose six or twelve artists.'), { status: 400 });
    return microgenres.artistsForTag(tag, country, Number(limit));
  });
  route('/api/songs', async ({ q }, country) => {
    if (!q) throw Object.assign(new Error('Enter a song or artist.'), { status: 400 });
    return { songs: await spotify.songs(q, country), country, providers: [{ name: 'Spotify', status: 'ok' }] };
  });
  route('/api/song-artwork', async ({ id }) => {
    if (!validId(id)) throw Object.assign(new Error('Choose a Spotify song.'), { status: 400 });
    return spotify.songArtwork(id);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use(express.static(fileURLToPath(new URL('../client/dist/', import.meta.url))));
  return app;
}
