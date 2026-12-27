import assert from 'node:assert/strict';
import { browse, resolve, clearProviderCache, clearProviderSession, diagnoseBridge } from './john.js';

const homeFixture = { code: 0, data: { operatingList: [
  { title: 'Trending', subjects: [{ subjectId: '10001', detailPath: 'sample-film-abc123', title: 'Sample Film', subjectType: 1, cover: { url: 'https://img.aoneroom.com/sample.jpg' }, durationSeconds: 5400, releaseDate: '2024-01-01', genre: 'Drama,Mystery' }] }
] } };
const detailFixture = { code: 0, data: { subject: { subjectId: '10001', detailPath: 'sample-film-abc123', title: 'Sample Film', subjectType: 1, description: 'Fixture synopsis', releaseDate: '2024-01-01', genre: 'Drama,Mystery', imdbRatingValue: '7.8', durationSeconds: 5400, staffList: [{ name: 'Actor One' }] } } };
const playFixture = { code: 0, data: { streams: [
  { id: 's720', resolution: '720p', format: 'MP4', url: 'https://cdn.aoneroom.com/video-720.mp4' },
  { id: 's1080', resolution: '1080p', format: 'MP4', url: 'https://cdn.aoneroom.com/video-1080.mp4' }
] } };

const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || 'GET', auth: opts.headers && opts.headers.get ? opts.headers.get('authorization') : (opts.headers && opts.headers.authorization) || null });
  const u = new URL(String(url));
  if (u.pathname.includes('/home-v2')) return new Response(JSON.stringify(homeFixture), { status: 200, headers: { 'x-user': JSON.stringify({ token: 'fetch-token' }) } });
  if (u.pathname.includes('/media-player/get-domain')) return new Response(JSON.stringify('https://player.example.test'), { status: 200 });
  if (u.pathname.includes('/subject/play')) return new Response(JSON.stringify(playFixture), { status: 200 });
  if (u.pathname.includes('/detail')) return new Response(JSON.stringify(detailFixture), { status: 200 });
  if (u.pathname.includes('/subject/caption')) return new Response(JSON.stringify({ code: 0, data: { captions: [] } }), { status: 200 });
  throw new Error('Unexpected fetch ' + url);
};
globalThis.host = undefined;

clearProviderCache();
const home = await browse({ sourceInstanceId: 'john-fetch' });
assert.ok(home.items.some(x => x.title === 'Sample Film'), 'home card rendered via fetch transport');
const card = home.items.find(x => x.title === 'Sample Film');
const resolved = await resolve({ itemId: card.id });
assert.equal(resolved.url, 'https://cdn.aoneroom.com/video-1080.mp4');
assert.equal(resolved.mimeType, 'video/mp4');
assert.equal(resolved.canDownload, true);
const playCall = calls.find(c => c.url.includes('/subject/play'));
assert.ok(playCall, 'play request was made');
assert.equal(playCall.auth, 'Bearer fetch-token', 'play request carried the guest token');
const bootstrapCall = calls.find(c => c.url.includes('/home-v2'));
assert.ok(bootstrapCall, 'bootstrap request was made');
clearProviderSession();
const diag = await diagnoseBridge();
assert.equal(diag.bridge.headersAvailable, true, 'fetch exposes x-user');
assert.equal(diag.bridge.responseShape, 'fetch-with-x-user');
assert.equal(diag.bootstrap.ok, true);
console.log('John fetch-transport test passed.');
