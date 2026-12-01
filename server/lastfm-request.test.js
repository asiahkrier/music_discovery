import test from 'node:test';
import assert from 'node:assert/strict';
import { createLastfmRequest } from './lastfm-request.js';

const params = new URLSearchParams({ method: 'artist.getInfo', api_key: 'PRIVATE_SECRET', artist: 'PRIVATE_NAME' });
test('classifies Last.fm API and HTTP errors without leaking upstream content', async () => {
  for (const [code, status, expected] of [[10,200,'invalid_key'],[26,200,'suspended_key'],[29,200,'rate_limited'],[0,429,'rate_limited'],[0,503,'http_error']]) {
    const logs = [];
    const request = createLastfmRequest({ log: v => logs.push(v), fetchImpl: async () => ({
      ok: status === 200, status, json: async () => ({ error: code, message: 'PRIVATE_SECRET' }),
    }) });
    await assert.rejects(request(params), { status: 502 });
    assert.ok(logs[0].includes(expected));
    assert.ok(!logs.join('').includes('PRIVATE'));
  }
});
test('distinguishes timeouts, network errors and invalid JSON', async () => {
  for (const [kind, expected] of [['TimeoutError','timeout'],['TypeError','network_error'],['json','invalid_json']]) {
    const logs = [];
    const fail = () => { throw Object.assign(new Error('PRIVATE_SECRET'), { name: kind }); };
    const request = createLastfmRequest({ log: v => logs.push(v), fetchImpl: kind === 'json' ? async () => ({ok:true,status:200,json:fail}) : fail });
    await assert.rejects(request(params), error => !error.message.includes('PRIVATE'));
    assert.ok(logs[0].includes(expected));
    assert.ok(!logs[0].includes('PRIVATE'));
  }
});
test('successful data is preserved and repeated log events are throttled', async () => {
  let time = 0;
  const logs = [], data = { artist: { name: 'SZA' } };
  const request = createLastfmRequest({ now: () => time, log: v => logs.push(v),
    fetchImpl: async () => ({ok:true,status:200,json:async () => data}) });
  assert.deepEqual(await request(params), data);
  await request(params);
  assert.equal(logs.length, 1);
  time = 60001;
  await request(params);
  assert.equal(logs.length, 2);
  assert.ok(logs[0].includes('success'));
});

