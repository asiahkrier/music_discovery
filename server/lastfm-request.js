// Only allowlisted categories and numeric statuses enter logs, never URLs, keys,
// artist names, response bodies, or raw exceptions. Repeated events are throttled.
const METHODS = new Set(['artist.getInfo', 'artist.getSimilar', 'artist.getTopTracks', 'artist.getTopTags', 'tag.getTopArtists', 'tag.getTopTracks', 'tag.getInfo']);
const API_ERRORS = new Map([[10, 'invalid_key'], [26, 'suspended_key'], [29, 'rate_limited'], [11, 'service_unavailable'], [16, 'temporary_service_error']]);

export function createLastfmRequest({ fetchImpl = fetch, log = console.warn, now = Date.now } = {}) {
  const logged = new Map();
  function report(event) {
    const key = JSON.stringify(event);
    if (logged.has(key) && now() - logged.get(key) < 60000) return;
    if (logged.size >= 100) logged.delete(logged.keys().next().value);
    logged.set(key, now());
    log('[lastfm] ' + key);
  }
  return async function request(params) {
    const method = METHODS.has(params.get('method')) ? params.get('method') : 'unknown';
    let httpStatus = 0, apiCode = 0, outcome = 'network_error';
    try {
      const response = await fetchImpl('https://ws.audioscrobbler.com/2.0/?' + params,
        { signal: AbortSignal.timeout(4000) });
      httpStatus = Number.isInteger(response.status) ? response.status : 0;
      outcome = 'invalid_json';
      const data = await response.json().catch(() => {
        if (!response.ok) outcome = httpStatus === 429 ? 'rate_limited' : 'http_error';
        throw new Error('Last.fm returned unreadable data.');
      });
      apiCode = Number.isInteger(Number(data?.error)) ? Number(data.error) : 0;
      if (apiCode || !response.ok) {
        outcome = API_ERRORS.get(apiCode) || (apiCode ? 'api_error' : 'http_error');
        if (httpStatus === 429) outcome = 'rate_limited';
        throw new Error('Last.fm request failed.');
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid Last.fm response.');
      report({ method, outcome: 'success', httpStatus, apiCode });
      return data;
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') outcome = 'timeout';
      report({ method, outcome, httpStatus, apiCode });
      // A new, safe error prevents a raw fetch error from leaking a credential URL.
      throw Object.assign(new Error('Artist information is temporarily unavailable. Please try again later.'), { status: 502 });
    }
  };
}

