import assert from 'node:assert/strict';
import { browse, resolve, clearProviderCache, clearProviderSession, diagnoseBridge, bridgeStatus } from './john.js';
globalThis.fetch = undefined;

const calls = [];
let homeToken = 'guest-A';
let rotateOnDomain = false;
let rejectFirstDomain = false;
let domainRejected = false;
globalThis.host = { http: { json: async (request) => {
  calls.push(request);
  const url = request.url;
  if (url.includes('/home?') || url.includes('/home-v2?')) {
    return { status: 200, headers: { 'x-user': JSON.stringify({ token: homeToken }) }, data: { sections: [] } };
  }
  if (url.includes('/filter?')) return {status:200,headers:{},data:{code:0,data:{filterItemsData:{typeList:[{items:[{filterType:'genre',filterVals:[{id:'All',name:'All'},{id:'Animation',name:'Animation'}]}]}]}}}};
  if (url.includes('/subject/filter')) return {status:200,headers:{},data:{code:0,data:{items:[{subjectId:'92001',detailPath:'animation-fixture',title:'Animation Fixture',subjectType:1}],pager:{hasMore:false}}}};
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
assert.equal(calls.filter(x => x.url.includes('/home?') || x.url.includes('/home-v2?')).length, 2, 'guest session re-bootstrapped once');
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
const diagFull = await diagnoseBridge({itemId:'john:123:sample-title'});
assert.equal(diagFull.bridge.probed, true);
assert.equal(diagFull.bridge.headersAvailable, true);
assert.equal(diagFull.bridge.responseShape, 'bridge-with-x-user');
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
  if (url.includes('/home?') || url.includes('/home-v2?')) {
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
await assert.rejects(()=>browse({sourceInstanceId:'john-test',query:'Doomsday'}),/did not expose its upstream x-user guest token/);
globalThis.host.http.json = originalJson;

// clearProviderSession resets bridge state.
clearProviderCache(); clearProviderSession(); calls.length = 0;
await diagnoseBridge();
assert.equal(bridgeStatus().probed, true);
clearProviderSession();
assert.equal(bridgeStatus().probed, false);
assert.equal(bridgeStatus().headersAvailable, false);

// Current MovieBox H5 /home schema uses data.operatingList with direct subjects.
clearProviderCache(); clearProviderSession(); calls.length = 0;
globalThis.host.http.json = async request => {
  calls.push(request);
  if(request.url.includes('/home?')||request.url.includes('/home-v2?')) return {status:200,headers:{'x-user':JSON.stringify({token:'guest-F'})},data:{code:0,message:'ok',data:{operatingList:[{type:'SUBJECTS_MOVIE',title:'Popular Movie',subjects:[{subjectId:'90001',detailPath:'sample-home-title',title:'Home Fixture',subjectType:1,cover:{url:'https://img.aoneroom.com/poster.jpg'},releaseDate:'2026-01-01'}]}]}}};
  if (request.url.includes('/filter?')) return {status:200,headers:{},data:{code:0,data:{filterItemsData:{typeList:[{items:[{filterType:'genre',filterVals:[{id:'Animation',name:'Animation'}]}]}]}}}};
  if (request.url.includes('/subject/filter')) return {status:200,headers:{},data:{code:0,data:{items:[{subjectId:'92001',detailPath:'animation-fixture',title:'Animation Fixture',subjectType:1}],pager:{hasMore:false}}}};
  if(request.url.includes('/tab-operating?')) return {status:200,headers:{},data:{code:0,data:{operatingList:[{type:'BANNER',title:'Banner',subjects:[]},{type:'CUSTOM',title:'Join Us',subjects:[]},{type:'SUBJECTS_MOVIE',title:'Midnight Shelf',subjects:[{subjectId:'94001',detailPath:'midnight-fixture',title:'Midnight Fixture',subjectType:1}]}]}}};
  return {status:200,headers:{},data:{code:0,data:{}}};
};
const currentHome = await browse({sourceInstanceId:'john-test',parent:null});
assert.equal(currentHome.sections[0].title,'Popular Movie');
assert.ok(currentHome.items.some(x=>x.title==='Home Fixture'));
clearProviderCache();
const animation = await browse({sourceInstanceId:'john-test',parent:'category:animation'});
assert.equal(animation.items[0].title,'Animation Fixture');
assert.ok(calls.some(x=>x.url.includes('/subject/filter')&&x.method==='POST'));
clearProviderCache();
const midnight = await browse({sourceInstanceId:'john-test',parent:'category:midnight'});
assert.equal(midnight.items[0].title,'Midnight Fixture');
assert.equal(midnight.sections[0].title,'Midnight Shelf');
assert.equal(midnight.sections.some(x=>x.title==='Banner'||x.title==='Join Us'),false);
globalThis.host.http.json = originalJson;

// Current MovieBox series detail puts season counts under data.resource.seasons.
clearProviderCache(); clearProviderSession(); calls.length = 0;
globalThis.host.http.json = async request => {
  calls.push(request);
  if(request.url.includes('/home?')||request.url.includes('/home-v2?')) return {status:200,headers:{'x-user':JSON.stringify({token:'guest-series'})},data:{code:0,data:{operatingList:[]}}};
  if(request.url.includes('/detail?')) return {status:200,headers:{},data:{code:0,data:{subject:{subjectId:'93001',detailPath:'series-fixture',title:'Series Fixture',subjectType:2},resource:{seasons:[{se:1,maxEp:2,allEp:'',resolutions:[{resolution:480,epNum:2}]}]}}}};
  return {status:200,headers:{},data:{code:0,data:{}}};
};
const episodesNow = await browse({sourceInstanceId:'john-test',parent:'john:93001:series-fixture'});
assert.equal(episodesNow.items.length,2);
assert.equal(episodesNow.items[0].title,'Episode 1');
globalThis.host.http.json = originalJson;

// Host bridge array header representation must still capture x-user.
clearProviderCache(); clearProviderSession(); calls.length = 0;
globalThis.host.http.json = async request => {
  calls.push(request);
  if(request.url.includes('/home?')||request.url.includes('/home-v2?')) return {status:200,headers:[{name:'x-user',value:JSON.stringify({token:'guest-array'})}],data:{code:0,data:{operatingList:[]}}};
  return {status:200,headers:[],data:{code:0,data:'https://player.example.test'}};
};
await browse({sourceInstanceId:'john-test',parent:null});
await resolve({itemId:'john:123:sample-title'}).catch(()=>{});
assert.ok(calls.some(x=>x.headers.Authorization==='Bearer guest-array'),'array header token forwarded');
globalThis.host.http.json = originalJson;

// A playback failure invalidates the cached player origin and retries once.
clearProviderCache(); clearProviderSession(); calls.length = 0;
let domains = 0, plays = 0;
globalThis.host.http.json = async request => {
  calls.push(request);
  if(request.url.includes('/home?')||request.url.includes('/home-v2?')) return {status:200,headers:{'x-user':JSON.stringify({token:'guest-recover'})},data:{code:0,data:{operatingList:[]}}};
  if(request.url.includes('/media-player/get-domain')) return {status:200,headers:{},data:{code:0,data:++domains===1?'https://old-player.test':'https://new-player.test'}};
  if(request.url.includes('/subject/play?')) {plays++;if(plays===1)return {status:500,headers:{},data:{code:500,message:'temporary'}};return {status:200,headers:{},data:{code:0,data:{streams:[{id:'recovered',format:'MP4',resolutions:'720',url:'https://cdn.aoneroom.com/recovered.mp4'}]}}};}
  return {status:200,headers:{},data:{code:0,data:{}}};
};
const recovered = await resolve({itemId:'john:123:sample-title'});
assert.equal(recovered.url,'https://cdn.aoneroom.com/recovered.mp4');
assert.equal(domains,2);assert.equal(plays,2);
assert.match(calls.filter(x=>x.url.includes('/subject/play?'))[1].headers.Referer,/new-player\.test/);
globalThis.host.http.json = originalJson;

// API-level code must be checked even when HTTP status is 200.
clearProviderCache(); clearProviderSession(); calls.length = 0;
globalThis.host.http.json = async () => ({status:200,headers:{},data:{code:403,message:'denied'}});
await assert.rejects(()=>browse({sourceInstanceId:'john-test',parent:null}),/denied this request \(403\)/);
globalThis.host.http.json = originalJson;

console.log('John bridge compatibility, live schema, and error tests passed.');
