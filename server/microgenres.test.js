import test from 'node:test';
import assert from 'node:assert/strict';
import { createMicrogenres, pickMicrogenres, isMicrogenre, shortSummary, STARTER_MICROGENRES } from './microgenres.js';

const json = data => ({ ok: true, json: async () => data });
const topTags = tags => json({ toptags: { tag: tags.map(([name, count]) => ({ name, count })) } });

test('only specific genres count as microgenres', () => {
  for (const tag of ['digicore', 'shoegaze', 'midwest emo', 'cloud rap', 'dream pop']) assert.ok(isMicrogenre(tag), tag);
  for (const tag of ['pop', 'rock', 'hip-hop', 'rap', 'indie', 'electronic', 'american', 'seen live', '2020', '']) assert.ok(!isMicrogenre(tag), tag);
});

test('microgenres are ranked by how many saved artists share them', () => {
  const result = pickMicrogenres([
    { artist: 'Lucy Bedroque', tags: [{ name: 'Digicore', weight: 100 }, { name: 'rage', weight: 60 }, { name: 'Hip-Hop', weight: 90 }] },
    { artist: 'Jane Remover', tags: [{ name: 'digicore', weight: 80 }, { name: 'shoegaze', weight: 100 }, { name: 'seen live', weight: 50 }] },
    { artist: 'Fleshwater', tags: [{ name: 'shoegaze', weight: 100 }, { name: 'Shoegaze', weight: 100 }, { name: 'american', weight: 40 }] },
  ]);
  assert.deepEqual(result.map(r => [r.tag, r.count]), [['shoegaze', 2], ['digicore', 2], ['rage', 1]]);
  assert.deepEqual(result.find(r => r.tag === 'digicore').artists, ['Lucy Bedroque', 'Jane Remover']);
});

test('saved artists produce personal microgenres, with tags fetched once per artist', async () => {
  const requested = [];
  const genres = createMicrogenres({ spotify: { configured: true }, apiKey: 'secret', fetchImpl: async url => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('method'), 'artist.getTopTags');
    assert.equal(params.get('autocorrect'), '0');
    requested.push(params.get('artist'));
    return params.get('artist') === 'Lucy Bedroque'
      ? topTags([['digicore', 100], ['cloud rap', 70], ['pop', 50], ['rage', 5]])
      : topTags([['digicore', 100], ['hyperpop', 80]]);
  } });
  const result = await genres.forArtists(['Lucy Bedroque', 'Jane Remover', 'Lucy Bedroque']);
  assert.equal(result.basis, 'saved');
  assert.deepEqual(result.microgenres.map(r => r.tag), ['digicore', 'hyperpop', 'cloud rap']);
  await genres.forArtists(['Jane Remover']);
  assert.deepEqual(requested.sort(), ['Jane Remover', 'Lucy Bedroque']);
  assert.ok(!JSON.stringify(result).includes('secret'));
});

test('no saved artists, no key, or failing Last.fm falls back to starter microgenres', async () => {
  const starter = STARTER_MICROGENRES;
  const failing = createMicrogenres({ spotify: { configured: true }, apiKey: 'key', fetchImpl: async () => { throw new Error('Timeout'); } });
  const cases = [
    await createMicrogenres({ spotify: { configured: true }, apiKey: 'key', fetchImpl: () => assert.fail('No request') }).forArtists([]),
    await createMicrogenres({ spotify: { configured: true }, fetchImpl: () => assert.fail('No request') }).forArtists(['Lucy Bedroque']),
    await failing.forArtists(['Lucy Bedroque']),
  ];
  for (const result of cases) {
    assert.equal(result.basis, 'starter');
    assert.deepEqual(result.microgenres.map(r => r.tag), starter);
  }
});

test('selecting a microgenre returns its artists matched exactly on Spotify', async () => {
  let lastfmCalls = 0;
  const spotify = { configured: true, search: async name => {
    if (name === 'Missing') return [{ id: 'other', name: 'Someone else', tags: [] }];
    return [{ id: `id-${name}`, name, image: 'photo.jpg', tags: [] }];
  } };
  const genres = createMicrogenres({ spotify, apiKey: 'key', fetchImpl: async url => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('method'), 'tag.getTopArtists');
    assert.equal(params.get('tag'), 'digicore');
    lastfmCalls++;
    return json({ topartists: { artist: [{ name: 'Jane Remover' }, { name: 'Missing' }, { name: 'Jane Remover' }, { name: 'Ecco2K' }] } });
  } });
  const result = await genres.artistsForTag('digicore', 'US');
  assert.deepEqual(result.artists.map(a => a.name), ['Jane Remover', 'Ecco2K']);
  assert.deepEqual(result.artists[0].tags, ['digicore']);
  assert.equal(result.sourceUrl, 'https://www.last.fm/tag/digicore/artists');
  await genres.artistsForTag('digicore', 'US');
  assert.equal(lastfmCalls, 1);
});

test('missing Spotify configuration produces a retryable error', async () => {
  const genres = createMicrogenres({ spotify: { configured: false } });
  await assert.rejects(genres.artistsForTag('digicore', 'US'), { status: 503 });
});

test('tag provider failure falls back to a genre-filtered Spotify search', async () => {
  const queries = [];
  const genres = createMicrogenres({
    spotify: { configured: true, search: async q => { queries.push(q); return [{ id: 'a', name: 'Slowdive' }]; } },
    apiKey: 'key', fetchImpl: async () => ({ ok: false }),
  });
  const result = await genres.artistsForTag('shoegaze', 'US');
  assert.deepEqual(queries, ['genre:"shoegaze"']);
  assert.equal(result.artists[0].name, 'Slowdive');
  assert.equal(result.sourceLabel, 'Spotify genre search');
});

test('Spotify failures are not cached as empty matches and can recover', async () => {
  let fail = true, calls = 0;
  const genres = createMicrogenres({
    spotify: { configured: true, resolveArtist: async name => {
      calls++;
      if (fail) throw Object.assign(new Error('Catalog busy'), { status: 429 });
      return { id: name, name };
    } },
    apiKey: 'key', fetchImpl: async () => json({ topartists: { artist: [{ name: 'Slowdive' }] } }),
  });
  await assert.rejects(genres.artistsForTag('shoegaze', 'US'), { status: 429 });
  fail = false;
  assert.equal((await genres.artistsForTag('shoegaze', 'US')).artists.length, 1);
  assert.equal(calls, 2);
});

test('reading empty results does not extend their expiry', async () => {
  let time = 0, calls = 0;
  const genres = createMicrogenres({ now: () => time,
    spotify: { configured: true, search: async () => { calls++; return []; } },
  });
  await genres.artistsForTag('shoegaze', 'US');
  time = 59000;
  await genres.artistsForTag('shoegaze', 'US');
  assert.equal(calls, 1);
  time = 61000;
  await genres.artistsForTag('shoegaze', 'US');
  assert.equal(calls, 2);
});

test('microgenre artist lookups stop searching Spotify once 12 artists are found', async () => {
  let searches = 0;
  const spotify = { configured: true, search: async name => { searches++; return [{ id: `id-${name}`, name, tags: [] }]; } };
  const genres = createMicrogenres({ spotify, apiKey: 'key', fetchImpl: async () => json({
    topartists: { artist: Array.from({ length: 20 }, (_, n) => ({ name: `Artist ${n}` })) },
  }) });
  const result = await genres.artistsForTag('shoegaze', 'US');
  assert.equal(result.artists.length, 12);
  assert.deepEqual(result.artists.map(a => a.name), Array.from({ length: 12 }, (_, n) => `Artist ${n}`));
  assert.equal(searches, 12);
});

test('microgenre initial batch matches only six artists', async () => {
  let calls = 0;
  const spotify = { configured: true, search: async name => { calls++; return [{ id: name, name }]; } };
  const genres = createMicrogenres({ spotify, apiKey: 'key', fetchImpl: async () => json({ topartists: { artist: Array.from({ length: 20 }, (_, n) => ({ name: `Artist ${n}` })) } }) });
  assert.equal((await genres.artistsForTag('shoegaze', 'US', 6)).artists.length, 6);
  assert.equal(calls, 6);
});


test('microgenre descriptions keep the first two sentences of the Last.fm summary without links', async () => {
  let calls = 0;
  const genres = createMicrogenres({ spotify: { configured: true }, apiKey: 'key', fetchImpl: async url => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('method'), 'tag.getInfo');
    assert.equal(params.get('tag'), 'digicore');
    calls++;
    return json({ tag: { wiki: { summary: 'Digicore is a <b>microgenre</b> of internet rap. It grew on Discord servers. It mixes rage and hyperpop. <a href="https://www.last.fm/tag/digicore">Read more on Last.fm</a>.' } } });
  } });
  const result = await genres.describe('digicore');
  assert.equal(result.summary, 'Digicore is a microgenre of internet rap. It grew on Discord servers.');
  assert.equal(result.sourceUrl, 'https://www.last.fm/tag/digicore/wiki');
  await genres.describe('digicore');
  assert.equal(calls, 1);
});

test('empty, linked-only or failing tag wikis give no description', async () => {
  assert.equal(shortSummary(' <a href="https://www.last.fm/tag/plugg">Read more on Last.fm</a>.'), '');
  assert.equal(shortSummary(''), '');
  const failing = createMicrogenres({ spotify: { configured: true }, apiKey: 'key', fetchImpl: async () => { throw new Error('Timeout'); } });
  assert.deepEqual(await failing.describe('plugg'), { tag: 'plugg', summary: '', sourceUrl: '' });
  const noKey = createMicrogenres({ spotify: { configured: true }, fetchImpl: () => assert.fail('No request') });
  assert.equal((await noKey.describe('plugg')).summary, '');
});

test('microgenre songs come from Last.fm top tracks, matched exactly on Spotify, and stop at the limit', async () => {
  const searches = [];
  const spotify = { configured: true, songs: async q => {
    searches.push(q);
    const [, title, artist] = q.match(/track:"(.*)" artist:"(.*)"/);
    if (title === 'Cover Song') return [{ id: 'x'.repeat(22), title, artist: 'Someone Else' }];
    return [{ id: `${title}-${artist}`.replaceAll(/\W/g, '').padEnd(22, 'a').slice(0, 22), title, artist, image: 'art.jpg', durationMs: 150000 }];
  } };
  const tracks = [{ name: 'Cover Song', artist: { name: 'Jane Remover' } }, ...Array.from({ length: 14 }, (_, n) => ({ name: `Song ${n}`, artist: { name: 'Lucy Bedroque' } }))];
  const genres = createMicrogenres({ spotify, apiKey: 'key', fetchImpl: async url => {
    assert.equal(new URL(url).searchParams.get('method'), 'tag.getTopTracks');
    return json({ tracks: { track: [...tracks, tracks[1]] } });
  } });
  const result = await genres.songsForTag('digicore', 'US');
  assert.equal(result.songs.length, 10);
  assert.equal(result.songs[0].title, 'Song 0');
  assert.ok(result.songs.every(song => song.artist === 'Lucy Bedroque'));
  assert.equal(searches.length, 12);
  assert.equal(result.sourceUrl, 'https://www.last.fm/tag/digicore/tracks');
});

test('microgenre songs fall back to Spotify genre search when Last.fm has none', async () => {
  const spotify = { configured: true, songs: async q => (q === 'genre:"plugg"' ? [{ id: 'a'.repeat(22), title: 'Plugg Song', artist: 'Someone' }] : []) };
  const genres = createMicrogenres({ spotify, apiKey: 'key', fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const result = await genres.songsForTag('plugg', 'US');
  assert.deepEqual(result.songs.map(s => s.title), ['Plugg Song']);
  assert.equal(result.sourceLabel, 'Spotify genre search');
  const offline = createMicrogenres({ spotify: { configured: false }, apiKey: 'key' });
  await assert.rejects(offline.songsForTag('plugg', 'US'), { status: 503 });
});

test('summary handles long unpunctuated text and sentence punctuation', () => {
  const text = 'a'.repeat(5000);
  assert.equal(shortSummary(text), 'a'.repeat(297) + '…');
  assert.equal(shortSummary('...First complete sentence!! Second complete sentence? Third sentence.'), 'First complete sentence!! Second complete sentence?');
  assert.equal(shortSummary('First complete sentence. This ending is unfinished'), 'First complete sentence.');
});

