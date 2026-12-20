import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { browse, details, resolve, related, clearProviderCache } from './john.js';
const calls = [];
const homeFixture = { code: 0, data: { operatingList: [
  { title: 'Trending', subjects: [{ subject: { subjectId: '10001', detailPath: 'sample-film-abc123', title: 'Sample Film', subjectType: 1, cover: { url: 'https://img.aoneroom.com/sample.jpg' }, durationSeconds: 5400, releaseDate: '2024-01-01', genre: [{ name: 'Drama' }, { name: 'Mystery' }] } }] },
  { title: 'Midnight', subjects: [{ subjectId: '10002', detailPath: 'midnight-title-xyz987', title: 'Midnight Title', subjectType: 1, cover: { url: 'https://img.aoneroom.com/midnight.jpg' } }] }
] } };
const detailFixture = { code: 0, data: { subjectId: '10001', detailPath: 'sample-film-abc123', title: 'Sample Film', subjectType: 1, description: 'Fixture synopsis', releaseDate: '2024-01-01', genre: [{ name: 'Drama' }, { name: 'Mystery' }], imdbRatingValue: '7.8', durationSeconds: 5400, staffList: [{ name: 'Actor One' }] } };
const seriesFixture = { code: 0, data: { subjectId: '20001', detailPath: 'sample-series-def456', title: 'Sample Series', subjectType: 2, seasons: [{ se: 1, episodes: [{ ep: 1, title: 'Pilot' }, { ep: 2, title: 'Second' }] }] } };
const searchFixture = { code: 0, data: { items: [{ subjectId: '30001', detailPath: 'search-result-ghi789', title: 'Search Result', subjectType: 1 }], pager: { page: 1, hasMore: false, totalCount: 1 } } };
const playFixture = { code: 0, data: { streams: [
  { resolution: '720p', format: 'mp4', url: 'https://cdn.aoneroom.com/video-720.mp4' },
  { resolution: '1080p', format: 'mp4', url: 'https://cdn.aoneroom.com/video-1080.mp4' }
], captions: [{ lanName: 'English', lan: 'en', url: 'https://cdn.aoneroom.com/en.srt' }] } };
globalThis.host = { http: { json: async args => {
  calls.push(args);
  if (args.url.includes('/home?')) return homeFixture;
  if (args.url.includes('/subject/search')) return searchFixture;
  if (args.url.includes('/detail?')) return args.url.includes('sample-series') ? seriesFixture : detailFixture;
  if (args.url.includes('/subject/play?')) return playFixture;
  throw new Error('Unexpected fixture request: ' + args.url);
} } };
clearProviderCache();
const home = await browse({ sourceInstanceId: 'john-instance' });
assert.ok(home.sections.some(s => s.title === 'Trending'));
assert.ok(home.sections.some(s => s.title === 'Midnight'));
assert.ok(home.items.some(x => x.title === 'Midnight Title'));
assert.ok(home.items.some(x => x.title === 'Midnight'));
const card = home.items.find(x => x.title === 'Sample Film');
assert.equal(card.durationMs, 5400000, '5400 seconds must become 90 minutes');
assert.equal(card.kind, 'video');
const search = await browse({ sourceInstanceId: 'john-instance', query: 'Search Result' });
assert.equal(search.items[0].title, 'Search Result');
const searchCall = calls.find(x => x.url.includes('/subject/search'));
assert.equal(searchCall.method, 'POST');
assert.deepEqual(JSON.parse(searchCall.body), { keyword: 'Search Result', page: 1, perPage: 20 });
const info = await details({ itemId: card.id });
assert.equal(info.title, 'Sample Film');
assert.match(info.summary, /Fixture synopsis/);
assert.equal(info.durationMs, 5400000);
assert.equal(info.versions.length, 2);
const resolved = await resolve({ itemId: card.id });
assert.equal(resolved.url, 'https://cdn.aoneroom.com/video-1080.mp4');
assert.equal(resolved.canDownload, true);
assert.equal(resolved.subtitles[0].language, 'en');
const playCall = calls.find(x => x.url.includes('/subject/play?'));
assert.equal(playCall.method, 'GET');
assert.match(playCall.url, /subjectId=10001/);
assert.match(playCall.url, /se=0/);
assert.match(playCall.url, /ep=0/);
assert.match(playCall.url, /streamSignType=1/);
assert.match(playCall.headers.Referer, /sample-film-abc123/);
const episodes = await browse({ sourceInstanceId: 'john-instance', parent: 'john:20001:sample-series-def456' });
assert.equal(episodes.items.length, 2);
assert.match(episodes.items[0].title, /Pilot/);
const rel = await related({ sourceInstanceId: 'john-instance', itemId: card.id });
assert.ok(!rel.items.some(x => x.reference.itemId === card.id));
const relatedSearchCall = calls.filter(x => x.url.includes('/subject/search')).at(-1);
assert.equal(JSON.parse(relatedSearchCall.body).keyword, 'Drama');
const midnight = await browse({ sourceInstanceId: 'john-instance', parent: 'category:midnight' });
assert.equal(midnight.items[0].title, 'Search Result');
const source = fs.readFileSync(new URL('./john.js', import.meta.url), 'utf8');
assert.doesNotMatch(source, /new URL\s*\(|URLSearchParams|setTimeout/);
const manifest = JSON.parse(fs.readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'));
const plugin = JSON.parse(fs.readFileSync(new URL('./plugin.json', import.meta.url), 'utf8'));
assert.equal(manifest.id, 'john'); assert.equal(manifest.apiVersion, 2); assert.equal(manifest.version, '1.0.2');
assert.equal(plugin.id, manifest.id); assert.equal(plugin.apiVersion, manifest.apiVersion); assert.equal(plugin.version, manifest.version);
assert.deepEqual(plugin.playbackHosts, manifest.playbackHosts);
assert.equal(manifest.sha256, createHash('sha256').update(source).digest('hex'));
assert.equal(fs.readFileSync(new URL('./dist/john.js', import.meta.url), 'utf8'), source);
assert.deepEqual(JSON.parse(fs.readFileSync(new URL('./dist/manifest.json', import.meta.url), 'utf8')), manifest);
console.log('John v1.0.2 fixture integration tests passed.');
