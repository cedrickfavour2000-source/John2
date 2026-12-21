import assert from 'node:assert/strict';
import { browse, resolve, clearProviderCache, clearProviderSession, diagnoseBridge, bridgeStatus } from './john.js';

const calls = [];
let homeToken = 'guest-A';
let rotateOnDomain = false;
let rejectFirstDomain = false;
let domainRejected = false;
globalThis.host = { http: { json: async (request) => {
  calls.push(request);
  const url = request.url;
  if (url.includes('/home?')) {
    return { status: 200, headers: { 'x-user': JSON.stringify({ token: homeToken }) }, data: { sections: [] } };
  }
  if (url.includes('/media-player/get-domain')) {
    if (rejectFirstDomain && !domainRejected) {
      domainRejected = true;
      return { status: 400, headers: {}, data: { code: 400, message: 'invalid token' } };
    }
    if (rotateOnDomain) return { status: 200, headers: { 'x-user': JSON.stringify({ token: 'guest-B' }) }, data: 'https://player.example.test' };
    return { status: 200, headers: {}, data: 'https://player.example.test' };
  }
  if (url.includes('/subject/play?')) {
    return { status: 200, headers: {}, data: { streams: [{ url: 'https://cdn.example.test/video.mp4', quality: '1080P' }] } };
  }
  return { status: 200, headers: {}, data: {} };
} } };

// Normal guest bootstrap -> bearer auth -> dynamic player referer.
clearProviderCache(); clearProviderSession(); calls.length = 0;
await browse({ sourceInstanceId: 'john-test', parent: null });
const result = await resolve({ itemId: 'john:123:sample-title' });
assert.equal(result.url, 'https://cdn.example.test/video.mp4');
const domainCall = calls.find(x => x.url.includes('/media-player/get-domain'));
const playCall = calls.find(x => x.url.includes('/subject/play?'));
assert.equal(domainCall.headers.Authorization, 'Bearer guest-A');
assert.equal(playCall.headers.Authorization, 'Bearer guest-A');
assert.match(playCall.headers.Referer, /^https:\/\/player\.example\.test\/spa\/videoPlayPage/);

// Rotated x-user token is used by the next request.
clearProviderCache(); clearProviderSession(); calls.length = 0; homeToken = 'guest-A'; rotateOnDomain = true;
await browse({ sourceInstanceId: 'john-test', parent: null });
await resolve({ itemId: 'john:123:sample-title' });
const rotatedPlay = calls.find(x => x.url.includes('/subject/play?'));
assert.equal(rotatedPlay.headers.Authorization, 'Bearer guest-B');

// Explicit invalid-token response triggers one clean guest bootstrap and retry.
clearProviderCache(); clearProviderSession(); calls.length = 0; rotateOnDomain = false; rejectFirstDomain = true; domainRejected = false; homeToken = 'guest-C';
await browse({ sourceInstanceId: 'john-test', parent: null });
await resolve({ itemId: 'john:123:sample-title' });
assert.equal(calls.filter(x => x.url.includes('/home?')).length, 2, 'guest session re-bootstrapped once');
assert.equal(calls.filter(x => x.url.includes('/media-player/get-domain')).length, 2, 'failed request retried once');
assert.equal(calls.find(x => x.url.includes('/media-player/get-domain') && x.headers.Authorization).headers.Authorization, 'Bearer guest-C');

console.log('John Bearer guest-session tests passed.');

// Bridge status before any request: not probed, no headers assumed.
clearProviderCache(); clearProviderSession(); calls.length = 0;
const initial = bridgeStatus();
assert.equal(initial.probed, false);
assert.equal(initial.headersAvailable, false);
assert.equal(initial.responseShape, 'unknown');
assert.equal(initial.hasBearer, false);

// diagnoseBridge with headers available (full response shape).
clearProviderCache(); clearProviderSession(); calls.length = 0; homeToken = 'guest-D';
const diagFull = await diagnoseBridge();
assert.equal(diagFull.bridge.probed, true);
assert.equal(diagFull.bridge.headersAvailable, true);
assert.equal(diagFull.bridge.responseShape, 'full');
assert.equal(diagFull.bootstrap.ok, true);
assert.equal(diagFull.bootstrap.hasXUser, true);
assert.equal(diagFull.bootstrap.tokenLength, 'guest-D'.length);
assert.equal(diagFull.playerDomain.ok, true);
assert.equal(diagFull.play.ok, true);
assert.equal(diagFull.play.streamCount, 1);

// diagnoseBridge with body-only response (headers stripped).
clearProviderCache(); clearProviderSession(); calls.length = 0; homeToken = 'guest-E';
const originalJson = globalThis.host.http.json;
globalThis.host.http.json = async (request) => {
  calls.push(request);
  const url = request.url;
  if (url.includes('/home?')) {
    return { sections: [] }; // no status, no headers — body only
  }
  if (url.includes('/media-player/get-domain')) {
    return 'https://player.example.test';
  }
  if (url.includes('/subject/play?')) {
    return { streams: [{ url: 'https://cdn.example.test/video.mp4', quality: '1080P' }] };
  }
  return {};
};
const diagBody = await diagnoseBridge();
assert.equal(diagBody.bridge.probed, true);
assert.equal(diagBody.bridge.headersAvailable, false);
assert.equal(diagBody.bridge.responseShape, 'body-only');
assert.equal(diagBody.bootstrap.ok, false, 'no x-user in body-only response');
assert.equal(diagBody.bootstrap.hasXUser, false);
assert.equal(diagBody.playerDomain.ok, false, 'domain step skipped without bearer token');
assert.equal(diagBody.play.ok, false, 'play skipped without bearer token');
globalThis.host.http.json = originalJson;

// clearProviderSession resets bridge state.
clearProviderCache(); clearProviderSession(); calls.length = 0;
await diagnoseBridge();
assert.equal(bridgeStatus().probed, true);
clearProviderSession();
assert.equal(bridgeStatus().probed, false);
assert.equal(bridgeStatus().headersAvailable, false);

console.log('John bridge compatibility and diagnostic tests passed.');
