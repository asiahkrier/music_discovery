import React, { useEffect, useMemo, useState } from 'react';
import { SaveButton, useAccount } from './AccountContext.jsx';
import { DiscoveryCard } from './Discovery.jsx';

async function readJson(response, fallback) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

// Artist cards open the full artist page through the existing ?artist= link.
const openArtist = artist => window.location.assign(`/?artist=${encodeURIComponent(artist.id)}`);

const duration = ms => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

// Loads one microgenre resource and cancels it when the selection changes.
function useMicrogenreData(path, params, enabled, retry) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = new URLSearchParams(params).toString();
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setData(null); setError('');
    fetch(`${path}?${key}`, { signal: controller.signal })
      .then(response => readJson(response, 'This microgenre is unavailable right now.'))
      .then(setData)
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, [path, key, enabled, retry]);
  return [data, error];
}

function MicrogenreSongs({ songs, playing, setPlaying }) {
  return <ol className="microgenre-songs">
    {songs.map((song, index) => <li key={song.id}>
      <div className="microgenre-song">
        <span className="microgenre-song-rank">{index + 1}</span>
        {song.image ? <img src={song.image} alt="" loading="lazy"/> : <span className="microgenre-song-art" aria-hidden="true">♫</span>}
        <div className="microgenre-song-text"><strong>{song.title}</strong><span>{song.artist}</span></div>
        {song.durationMs > 0 && <span className="microgenre-song-time">{duration(song.durationMs)}</span>}
        <button type="button" className="account-button" aria-expanded={playing === song.id} onClick={() => setPlaying(playing === song.id ? '' : song.id)}>{playing === song.id ? 'Close preview' : 'Preview'}</button>
        <SaveButton item={{ kind: 'song', spotify_id: song.id, name: song.title, subtitle: song.artist, image: song.image || '' }}/>
      </div>
      {playing === song.id && <iframe title={`${song.title} Spotify preview`} src={`https://open.spotify.com/embed/track/${encodeURIComponent(song.id)}`} width="100%" height="152" style={{ border: 0, borderRadius: 12 }} allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"/>}
    </li>)}
  </ol>;
}

export default function Microgenres({ country = 'US' }) {
  const { user, library, loading } = useAccount();
  const savedKey = useMemo(() => library.filter(i => i.kind === 'artist').slice(0, 15).map(i => i.name).join('\n'), [library]);
  const [genres, setGenres] = useState(null);
  const [genresError, setGenresError] = useState('');
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState('artists');
  const [expanded, setExpanded] = useState('');
  const [playing, setPlaying] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (loading) return undefined;
    const controller = new AbortController();
    setGenres(null); setGenresError('');
    fetch('/api/microgenres', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ artists: savedKey ? savedKey.split('\n') : [] }),
    })
      .then(response => readJson(response, 'Microgenres are unavailable right now.'))
      .then(data => {
        setGenres(data);
        setSelected(current => (data.microgenres.some(g => g.tag === current) ? current : data.microgenres[0]?.tag || ''));
      })
      .catch(e => { if (e.name !== 'AbortError') setGenresError(e.message); });
    return () => controller.abort();
  }, [savedKey, loading, retry]);

  // Only the view that is showing is loaded, to keep Spotify requests down.
  const [info] = useMicrogenreData('/api/microgenre-info', { tag: selected }, Boolean(selected), retry);
  const [artists, artistsError] = useMicrogenreData('/api/microgenre-artists',
    { tag: selected, country, limit: expanded === selected ? '12' : '6' }, Boolean(selected) && mode === 'artists', retry);
  const [songs, songsError] = useMicrogenreData('/api/microgenre-songs', { tag: selected, country }, Boolean(selected) && mode === 'songs', retry);

  function choose(tag) { setSelected(tag); setPlaying(''); }

  const personal = genres?.basis === 'saved';
  const current = genres?.microgenres.find(g => g.tag === selected);
  let intro = 'Popular microgenres to explore. Save artists to Ripple to get microgenres picked from your own taste.';
  if (personal) intro = 'Picked from the Last.fm tags of artists you saved in Ripple. The more of your artists share a microgenre, the higher it ranks.';
  else if (!user) intro = 'Popular microgenres to explore. Log in and save artists to get microgenres picked from your own taste.';
  const retryButton = <button className="back-results" onClick={() => setRetry(n => n + 1)}>Try again</button>;

  return <section className="microgenres" aria-label="Discover microgenres">
    <div className="intro"><div><p className="eyebrow">GO DEEPER THAN GENRE</p><h1>Discover microgenres<span>.</span></h1><p>{intro}</p></div><span className="mode">{personal ? 'Based on your saves' : 'Starter picks'}</span></div>
    {!genres && !genresError && <output className="status">Finding microgenres…</output>}
    {genresError && <output className="notice">{genresError} {retryButton}</output>}
    {genres && <div className="microgenre-controls">
      <label className="microgenre-select">Microgenre{' '}
        <select value={selected} onChange={e => choose(e.target.value)}>
          {genres.microgenres.map(g => <option key={g.tag} value={g.tag}>{g.tag}{personal ? ` (${g.count} of your artists)` : ''}</option>)}
        </select>
      </label>
      <fieldset className="search-tabs microgenre-mode">
        <legend className="sr-only">Show artists or songs</legend>
        <button type="button" aria-pressed={mode === 'artists'} onClick={() => setMode('artists')}>Artists</button>
        <button type="button" aria-pressed={mode === 'songs'} onClick={() => setMode('songs')}>Songs</button>
      </fieldset>
    </div>}
    {selected && <>
      {info?.summary && <p className="microgenre-description">{info.summary} <a className="photo-credit" href={info.sourceUrl} target="_blank" rel="noreferrer">Read more on Last.fm ↗</a></p>}
      <div className="section-title"><div><h2>{mode === 'songs' ? 'Songs' : 'Artists'} in {selected}</h2></div></div>
      {personal && current?.artists.length > 0 && <p className="fine-print microgenre-reason">Because you saved {current.artists.join(', ')}.</p>}
      {mode === 'artists' && <>
        {!artists && !artistsError && <output>Finding {selected} artists…</output>}
        {artistsError && <output>{artistsError} {retryButton}</output>}
        {artists && <>
          {!artists.artists.length && <p className="fine-print">No artists were found for {selected}. Try another microgenre.</p>}
          <div className="discovery-cards">{artists.artists.map((a, index) => <DiscoveryCard key={a.id} artist={a} index={index} onSelect={openArtist}/>)}</div>
          {artists.artists.length >= 6 && expanded !== selected && <button type="button" className="back-results" onClick={() => setExpanded(selected)}>Show more artists</button>}
          <p className="fine-print"><a className="photo-credit" href={artists.sourceUrl} target="_blank" rel="noreferrer">Source: {artists.sourceLabel || `Last.fm top ${selected} artists`} ↗</a></p>
        </>}
      </>}
      {mode === 'songs' && <>
        {!songs && !songsError && <output>Finding {selected} songs…</output>}
        {songsError && <output>{songsError} {retryButton}</output>}
        {songs && <>
          {!songs.songs.length && <p className="fine-print">No songs were found for {selected}. Try another microgenre.</p>}
          <MicrogenreSongs songs={songs.songs} playing={playing} setPlaying={setPlaying}/>
          <p className="fine-print"><a className="photo-credit" href={songs.sourceUrl} target="_blank" rel="noreferrer">Source: {songs.sourceLabel || `Last.fm top ${selected} songs`} ↗</a></p>
        </>}
      </>}
    </>}
  </section>;
}

