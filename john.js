// John — UniFiles Media Provider API v2 for MovieBox/AOneRoom.
// Direct H5 BFF adapter. No trailer handling, token scraping, fingerprint spoofing,
// bot-check evasion, DRM defeat, or access-control bypass.
const API="https://h5-api.aoneroom.com/wefeed-h5api-bff";
const API_HOST="movieboxhd.net";
const SITE_ORIGIN="https://"+API_HOST;
const PAGE = 24, MAX_PAGE = 500, CACHE_LIMIT = 100;
const cache = new Map(), inFlight = new Map();
// Runtime-only MovieBox guest session. The H5 BFF returns its guest JWT in
// the x-user response header; subsequent calls use Authorization: Bearer <token>.
// Cookies are retained only as ancillary transport state when the bridge exposes them.
const cookieJar = new Map();
const SESSION_HOST = "h5-api.aoneroom.com";
let bearerToken = "";
let playerDomain = "";
let playerDomainUntil = 0;
let bootstrapPromise = null;
// Bridge capability state — probed on first request, never assumed.
let bridgeProbed = false;
let bridgeHeadersAvailable = false;
let bridgeResponseShape = "unknown"; // "full" | "body-only" | "unknown"
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const str = v => typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
const arr = v => Array.isArray(v) ? v : v == null ? [] : [v];
function pick(o, keys, fallback) { for (let i=0;i<keys.length;i++) { const v=o && o[keys[i]]; if (v!==undefined && v!==null && v!=="") return v; } return fallback; }
const enc = v => encodeURIComponent(str(v));
const safeId = v => /^[A-Za-z0-9._:-]{1,180}$/.test(str(v));
function qs(o) { const a=[]; Object.keys(o||{}).forEach(k=>{const v=o[k];if(v!==undefined&&v!==null&&v!=="")a.push(enc(k)+"="+enc(v));});return a.length?"?"+a.join("&"):""; }
function cacheGet(k) { const h=cache.get(k);if(!h||h.until<=Date.now()){cache.delete(k);return null;}cache.delete(k);cache.set(k,h);return h.value; }
function cacheSet(k,v,ttl) { cache.set(k,{value:v,until:Date.now()+ttl});while(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value); }
function unwrap(r) { let d=r&&r.data!==undefined?r.data:r;if(d&&d.data!==undefined&&!Array.isArray(d.data))d=d.data;return d||{}; }
function responseHeader(r,name) {
  const h=r&&r.headers;if(!h)return null;const wanted=name.toLowerCase();
  if(typeof h.get==="function")return h.get(name)||h.get(wanted)||null;
  if(Array.isArray(h)){for(let i=0;i<h.length;i++){const x=h[i];if(x&&str(pick(x,["name","key","header"],"")).toLowerCase()===wanted)return pick(x,["value","val"],null);}return null;}
  if(typeof h==="object"){const keys=Object.keys(h);for(let i=0;i<keys.length;i++)if(keys[i].toLowerCase()===wanted)return h[keys[i]];}
  return null;
}
function normalizeResponse(r) {
  if(!r)return r;
  // Already a full response: {status, headers, data}
  if(r.status!==undefined||r.headers!==undefined||r.data!==undefined)return r;
  // Bridge returned parsed body only — wrap it, mark headers as unavailable.
  return{status:200,headers:{},data:r};
}
async function probeBridge() {
  if(bridgeProbed)return bridgeHeadersAvailable;
  bridgeProbed=true;
  const a={url:API+"/home-v2?host="+enc(API_HOST),method:"GET",headers:{Accept:"application/json","x-request-lang":"en","Origin":SITE_ORIGIN,"Referer":SITE_ORIGIN+"/"}};
  let r=null,direct=false;
  if(hasFetchTransport())try{r=await fetchTransportRequest(a);direct=true;}catch(_){r=null;}
  if(r==null&&globalThis.host&&host.http&&host.http.json)try{r=await host.http.json(a);}catch(_){r=null;}
  if(r==null){bridgeHeadersAvailable=false;bridgeResponseShape="unavailable";return false;}
  const rawHeaders=r&&r.headers;
  bridgeHeadersAvailable=!!responseHeader(r,"x-user");
  bridgeResponseShape=direct?(bridgeHeadersAvailable?"fetch-with-x-user":"fetch-without-x-user"):(rawHeaders===undefined?"body-only":bridgeHeadersAvailable?"bridge-with-x-user":"bridge-full-without-x-user");
  captureSession(normalizeResponse(r));
  return bridgeHeadersAvailable;
}
function setCookieLines(value) {
  if(!value)return[];if(Array.isArray(value))return value.map(str).filter(Boolean);
  const text=str(value);if(!text)return[];
  // A combined Set-Cookie header can contain commas in Expires. Split only
  // where a new cookie pair begins, not on the Expires date comma.
  return text.split(/,(?=\s*[^;,=\s]+=[^;,]*)/g).map(x=>x.trim()).filter(Boolean);
}
function captureBearer(r) {
  const raw=responseHeader(r,"x-user");if(!raw)return;
  try { const parsed=typeof raw==="string"?JSON.parse(raw):raw;const token=parsed&&typeof parsed.token==="string"?parsed.token:"";if(token)bearerToken=token; } catch(_) {}
}
function invalidToken(r) {
  const status=Number(pick(r,["status","statusCode","httpStatus"],0));
  const d=r&&r.data!==undefined?r.data:r;
  const code=Number(pick(d,["code","statusCode"],0));
  const message=str(pick(d,["message","msg","error"],"")).toLowerCase();
  return status===401||code===401||((status===400||code===400)&&message.indexOf("invalid token")>=0);
}
function captureSession(r) {
  captureBearer(r);
  const raw=responseHeader(r,"set-cookie");if(!raw)return;
  const lines=setCookieLines(raw),now=Date.now();
  for(let i=0;i<lines.length;i++){
    const parts=lines[i].split(";"),pair=parts.shift(),at=pair.indexOf("=");if(at<=0)continue;
    const name=pair.slice(0,at).trim(),value=pair.slice(at+1).trim();if(!name)continue;
    let domain=SESSION_HOST,path="/",expires=0,remove=value==="";
    for(let j=0;j<parts.length;j++){
      const bit=parts[j].trim(),eq=bit.indexOf("="),k=(eq<0?bit:bit.slice(0,eq)).toLowerCase(),v=eq<0?"":bit.slice(eq+1).trim();
      if(k==="domain")domain=v.replace(/^\./,"").toLowerCase();
      else if(k==="path"&&v)path=v;
      else if(k==="max-age"){const seconds=Number(v);if(Number.isFinite(seconds)){if(seconds<=0)remove=true;else expires=now+seconds*1000;}}
      else if(k==="expires"&&!expires){const t=Date.parse(v);if(Number.isFinite(t)){expires=t;if(t<=now)remove=true;}}
    }
    // Only retain cookies scoped to the MovieBox/AOneRoom API parent domain.
    if(domain!=="aoneroom.com"&&domain!==SESSION_HOST)continue;
    const key=domain+"|"+path+"|"+name;if(remove)cookieJar.delete(key);else cookieJar.set(key,{name,value,domain,path,expires});
  }
}
function sessionCookieHeader() {
  const now=Date.now(),out=[];for(const [key,c] of cookieJar){if(c.expires&&c.expires<=now){cookieJar.delete(key);continue;}if(c.domain===SESSION_HOST||c.domain==="aoneroom.com")out.push(c.name+"="+c.value);}
  return out.join("; ");
}
function clearSession() { cookieJar.clear(); bearerToken=""; }
function checkError(r) {
  const status=Number(pick(r,["status","statusCode","httpStatus"],0));
  const d=r&&r.data!==undefined?r.data:r,code=Number(pick(d,["code","statusCode"],0));
  const effective=status>=400?status:(code&&code!==200?code:0);
  if(effective===401){clearSession();fail("authentication_required","MovieBox rejected or expired John's session (401). Guest-session renewal did not authorize this request.");}
  if(effective===403)fail("authentication_required","MovieBox denied this request (403). This may require an authorized account or may be unavailable in this region.");
  if(effective===404)fail("not_found","MovieBox endpoint or title was not found (404).");
  if(effective===429)fail("rate_limited","MovieBox rate limited this request (429). Try again later.");
  if(effective>=500)fail("connection_failed","MovieBox upstream server error (HTTP "+effective+").");
  if(effective)fail("connection_failed","MovieBox API returned error code "+effective+".");
}
function hasFetchTransport() { return typeof globalThis.fetch === "function"; }
async function fetchTransportRequest(a) {
  const headers = new Headers(a.headers || {});
  const r = await fetch(a.url, { method: a.method || "GET", headers, body: a.body });
  const h = { get(name){ const v=r.headers.get(name); return v===null?null:v; }, has(name){ return r.headers.has(name); }, forEach(fn){ r.headers.forEach((v,k)=>fn(v,k)); } };
  let data=null;
  try { data=await r.json(); } catch(_) { const t=await r.text(); try{data=JSON.parse(t);}catch(_){data=t;} }
  return {status:r.status,headers:h,data};
}
async function rawRequest(method,path,params,body,extraHeaders) {
  const url=API+path+qs(params),headers=Object.assign({Accept:"application/json","Content-Type":"application/json","x-request-lang":"en","x-client-info":"{\"timezone\":\"UTC\"}"},extraHeaders||{});
  if(bearerToken&&!headers.Authorization&&!headers.authorization)headers.Authorization="Bearer "+bearerToken;
  const cookie=sessionCookieHeader();if(cookie&&!headers.Cookie&&!headers.cookie)headers.Cookie=cookie;
  const a={url,method,headers};if(body!==undefined&&body!==null)a.body=JSON.stringify(body);
  let r=null;
  if(hasFetchTransport()){
    try{r=await fetchTransportRequest(a);}catch(e){}
  }
  if(r==null){
    if(!globalThis.host||!host.http||!host.http.json)fail("connection_failed","UniFiles HTTP capability is unavailable");
    try{r=await host.http.json(a);}catch(e){throw Object.assign(new Error("MovieBox request failed: "+str(e&&e.message||e)),{code:"connection_failed",cause:e});}
  }
  if(r==null)fail("connection_failed","MovieBox returned an empty response");
  r=normalizeResponse(r);
  captureSession(r);return r;
}
async function bootstrapGuestSession() {
  if(bearerToken)return bearerToken;
  if(bootstrapPromise)return bootstrapPromise;
  bootstrapPromise=(async()=>{
    // The public home feed is the normal guest-session bootstrap. Its response
    // may expose x-user containing the guest JWT; never synthesize a token.
    const r=await rawRequest("GET","/home-v2",{host:API_HOST},null,{Referer:SITE_ORIGIN+"/",Origin:SITE_ORIGIN});
    checkError(r);
    return bearerToken;
  })();
  try{return await bootstrapPromise;}finally{bootstrapPromise=null;}
}
async function request(method,path,params,body,ttl,extraHeaders) {
  const url=API+path+qs(params),key=method+":"+url+(body?":"+JSON.stringify(body):"")+(bearerToken?":auth":"guest");
  const hit=cacheGet(key);if(hit!==null)return hit;if(inFlight.has(key))return inFlight.get(key);
  const task=(async()=>{
    // Home itself bootstraps the token. All other API operations first obtain
    // the same upstream-issued guest token when the bridge exposes x-user.
    if(path!=="/home"&&path!=="/home-v2"&&!bearerToken)await bootstrapGuestSession();
    if(/^\/subject\/(?:search|filter|play|caption)$/.test(path)&&!bearerToken)fail("authentication_required","MovieBox did not expose its upstream x-user guest token through the available response transport. Search and playback require that token; no token is present in the response body.");
    let r=await rawRequest(method,path,params,body,extraHeaders);
    if(invalidToken(r)&&path!=="/home"){
      bearerToken="";
      await bootstrapGuestSession();
      r=await rawRequest(method,path,params,body,extraHeaders);
    }
    checkError(r);if(ttl)cacheSet(key,r,ttl);return r;
  })();
  inFlight.set(key,task);try{return await task;}finally{inFlight.delete(key);}
}
async function getPlayerDomain() {
  if(playerDomain&&playerDomainUntil>Date.now())return playerDomain;
  const r=await request("GET","/media-player/get-domain",{},null,300000);
  const d=unwrap(r),value=typeof d==="string"?d:str(pick(d,["domain","url","playerDomain"],""));
  if(!/^https:\/\//i.test(value))fail("connection_failed","MovieBox did not return a valid player domain");
  playerDomain=value.replace(/\/$/,"");playerDomainUntil=Date.now()+300000;return playerDomain;
}
function invalidatePlayerDomain(){playerDomain="";playerDomainUntil=0;for(const k of Array.from(cache.keys()))if(k.indexOf("GET:"+API+"/media-player/get-domain")===0)cache.delete(k);}
function sid(x){return str(pick(x,["subjectId","subject_id","id"],""));}
function slug(x){return str(pick(x,["detailPath","detail_path","slug"],""));}
function title(x){return str(pick(x,["title","name","subjectName"],sid(x)));}
function cover(x){const c=pick(x,["cover","poster","coverUrl","posterUrl","cover_url"],null);return typeof c==="string"?c:str(pick(c,["url","src"],pick(x,["poster_url","imageUrl"],"")));}
function artworkAspect(x){const c=pick(x,["cover","poster","image"],null),w=Number(pick(c,["width"],0)),h=Number(pick(c,["height"],0));if(w>0&&h>0){const ratio=w/h;if(ratio>=1.2)return"wide";if(ratio<=0.86)return"poster";}return"poster";}
function genres(x){const g=pick(x,["genre","genres"],[]);return (Array.isArray(g)?g.map(v=>typeof v==="object"?str(pick(v,["name","title"],"")):str(v)):str(g).split(/[,|]/)).map(v=>str(v)).filter(Boolean);}
function duration(x){const sec=Number(pick(x,["durationSeconds","duration_seconds"],0));if(sec>0)return Math.round(sec*1000);const ms=Number(pick(x,["durationMs","duration_ms"],0));if(ms>0)return Math.round(ms);const n=Number(x&&x.duration);return n>0?Math.round(n*(n<100000?1000:1)):null;}
function series(x){const t=str(pick(x,["subjectType","subject_type","type"],""));return t==="2"||t==="7"||/series|tv|shorts|animation|anime/i.test(t)||!!(x&&(x.seasons||x.seasonList));}
function card(x,source,hint) { const id=sid(x),path=slug(x);if(!id||!safeId(id)||!path)return null;const isSeries=series(x)||hint==="series";const y=str(pick(x,["releaseDate","release_date","year"],"")).match(/(?:18|19|20)\d{2}/);const rating=str(pick(x,["imdbRatingValue","imdbRating","imdb_rating","rating"],""));const meta=[y?y[0]:"",rating?"★ "+rating:"",genres(x).slice(0,3).join(" · ")].filter(Boolean).join(" · ");const itemId="john:"+id+":"+path;return{id:itemId,reference:{sourceInstanceId:source,itemId},title:title(x)||id,kind:isSeries?"collection":"video",playbackModes:isSeries?[]:["video"],subtitle:meta||null,artwork:cover(x)||null,artworkAspect:artworkAspect(x),durationMs:duration(x),playable:!isSeries,resumePositionMs:0}; }
function items(r) { const d=unwrap(r);if(Array.isArray(d.items))return d.items;if(Array.isArray(d.list))return d.list;if(Array.isArray(d.subjects))return d.subjects;if(Array.isArray(d.subjectList))return d.subjectList;return[]; }
function more(r,count,page) { const d=unwrap(r),p=d.pager||d.page||d.pagination||{};const e=pick(p,["hasMore","hasNext"],pick(d,["hasMore","hasNext"],undefined));if(e!==undefined)return!!e;const total=Number(pick(p,["totalCount","total","total_count"],pick(d,["totalCount","total"],0)));return total>0?page*PAGE<total:count>=PAGE; }
function pageResult(r,source,parent,page,hint) { const raw=items(r),out=[],seen={};for(let i=0;i<raw.length;i++){const c=card(raw[i],source,hint);if(c&&!seen[c.id]){seen[c.id]=1;out.push(c);}}return{items:out,sections:[],nextCursor:more(r,raw.length,page)&&out.length?JSON.stringify({parent,page:page+1}):null}; }
function cursorPage(c,parent) { if(!c)return 1;if(c.length>1000)fail("invalid_path","Invalid page cursor");let v;try{v=JSON.parse(c);}catch(_){fail("invalid_path","Invalid page cursor");}if(!v||v.parent!==parent||!Number.isSafeInteger(v.page)||v.page<1||v.page>MAX_PAGE)fail("invalid_path","Cursor does not belong to this catalogue");return v.page; }
function folder(source,id,name,art) { return{id,reference:{sourceInstanceId:source,itemId:id},title:name,kind:"collection",playbackModes:[],subtitle:null,artwork:art||null,durationMs:null,playable:false,resumePositionMs:0}; }
function rowsFrom(r) { const d=unwrap(r);if(Array.isArray(d.operatingList))return d.operatingList;if(Array.isArray(d.sections))return d.sections;if(Array.isArray(d.blocks))return d.blocks;if(Array.isArray(d.items))return d.items.filter(x=>Array.isArray(x.items)||Array.isArray(x.subjects)||Array.isArray(x.mixTabs));return[]; }
function rowName(r) { return str(pick(r,["title","name","section","sectionName"],"Featured")); }
function rowItems(r) { const tabs=arr(r&&r.mixTabs).filter(x=>x&&typeof x==="object");if(tabs.length){const active=tabs.find(x=>/^all$/i.test(str(x.title)))||tabs[0];return arr(pick(active,["subjects","items","list"],[]));}return arr(pick(r,["items","subjects","list","data"],[])); }
function homeCategoryRoute(item){const url=str(item&&item.url),m=/(?:^|&)filterType=([^&]*)/.exec(url);if(!m)return null;let filters;try{filters=JSON.parse(decodeURIComponent(m[1]));}catch(_){try{filters=JSON.parse(m[1]);}catch(__){return null;}}if(!filters||typeof filters!=="object")return null;const kind=str(item.deepLinkType||"").toUpperCase(),channelId=kind.includes("TV")?2:1;return{channelId,filters};}
function homeCategoryItem(source,item,index){const route=homeCategoryRoute(item),label=str(item&&item.title),image=item&&item.image;if(!route||!label)return null;const id="home-category:"+encodeURIComponent(JSON.stringify(route));return{id,reference:{sourceInstanceId:source,itemId:id},title:label,kind:"collection",playbackModes:[],subtitle:null,artwork:cover({cover:image})||null,artworkAspect:artworkAspect({image}),durationMs:null,playable:false,resumePositionMs:0};}
async function homeCategoryResults(source,parent,cursor){let route;try{route=JSON.parse(decodeURIComponent(parent.slice("home-category:".length)));}catch(_){fail("invalid_path","Invalid MovieBox home category");}if(!route||![1,2].includes(Number(route.channelId))||!route.filters||typeof route.filters!=="object")fail("invalid_path","Invalid MovieBox home category");const page=cursorPage(cursor,parent),body=Object.assign({page,perPage:PAGE,channelId:Number(route.channelId),genre:"All",country:"All",year:"All",classify:"All",sort:"ForYou"},route.filters);return pageResult(await request("POST","/subject/filter",{},body,45000),source,parent,page,Number(route.channelId)===2?"series":null); }
function categoryLabel(parent){return str(parent).slice(9).replace(/-/g," ");}
function categoryChannel(name){return /tv|series|drama|animation|anime|short|midnight/i.test(name)?2:1;}
const CAT_FILTERS={};
const CH_NAME={"movies":"Movies","tv series":"TV Series","animation":"Animation","short dramas":"Short Dramas","sports":"Sports","midnight":"Midnight","connection check":"Connection check"};
async function filterOptions(channel){return request("GET","/filter",{channelId:channel},null,300000);}
function filterGenre(options,label){const f=options&&unwrap(options),groups=arr(f&&f.filterItemsData&&pick(f.filterItemsData,["typeList"],[])).flatMap(x=>arr(x.items)),g=groups.find(x=>str(x.filterType).toLowerCase()==="genre"),alias=label==="Sports"?"Sport":label==="Short Dramas"?"Short":label;const hit=g&&arr(g.filterVals).find(x=>str(x.name).toLowerCase()===alias.toLowerCase());return hit?str(hit.id):"";}
async function midnightResults(source,parent,page){const r=await request("GET","/tab-operating",{tabId:"ONEROOM_MIDNIGHT",host:API_HOST},null,60000),rows=rowsFrom(r).filter(x=>!/^(BANNER|CUSTOM)$/.test(str(x.type)));const out=[],sections=[],seen={};for(const row of rows){const ids=[];for(const raw of rowItems(row)){const c=card(raw,source);if(c&&!seen[c.id]){seen[c.id]=1;out.push(c);ids.push(c.id);}}if(ids.length)sections.push({title:rowName(row),itemIds:ids});}return{items:out,sections,nextCursor:null};}
async function categoryResults(source,parent,page){const name=categoryLabel(parent),label=CH_NAME[name]||name;if(label==="Connection check")return connectionCheck(source);if(label==="Midnight")return midnightResults(source,parent,page);const channels=label==="Movies"?[1]:label==="TV Series"?[2]:[1,2],out=[],seen={};let moreAny=false;for(const channel of channels){let options=CAT_FILTERS[channel];if(!options){try{options=await filterOptions(channel);CAT_FILTERS[channel]=options;}catch(_){options=null;}}const body={page,perPage:PAGE,channelId:channel,genre:"All",country:"All",year:"All",classify:"All",sort:"ForYou"};if(label!=="Movies"&&label!=="TV Series"){const genre=filterGenre(options,label);if(!genre)continue;body.genre=genre;}const r=await request("POST","/subject/filter",{},body,45000),pg=pageResult(r,source,parent,page,label==="TV Series"||channel===2?"series":null);moreAny=moreAny||!!pg.nextCursor;for(const c of pg.items)if(!seen[c.id]){seen[c.id]=1;out.push(c);}}return{items:out,sections:[],nextCursor:moreAny&&out.length?JSON.stringify({parent,page:page+1}):null};}
async function connectionCheck(source){clearProviderCache();const out=[];const report=(name,ok,detail)=>{const i=out.length,id="john-check:"+i;out.push({id,reference:{sourceInstanceId:source,itemId:id},title:(ok?"PASS · ":"FAIL · ")+name,kind:"video",playbackModes:[],subtitle:detail||null,artwork:null,artworkAspect:null,durationMs:null,playable:false,resumePositionMs:0});};try{await probeBridge();report("HTTP response received",bridgeProbed,"Shape: "+bridgeResponseShape);report("Direct fetch transport",hasFetchTransport(),hasFetchTransport()?"Global fetch exists; actual CORS/session access is checked below.":"No global fetch; using host.http.json only.");}catch(_){report("HTTP response received",false,"Bridge probe threw before returning a response.");}try{if(!bearerToken)await bootstrapGuestSession();report("x-user response header",!!bearerToken,bearerToken?"Captured through an available transport; value hidden.":"No response transport exposed x-user.");report("Guest token",!!bearerToken,bearerToken?"Captured in memory; value hidden.":"No x-user token captured.");}catch(e){report("x-user response header",false,"No response transport exposed x-user.");report("Guest token",false,str(e&&e.message||e));}if(!bearerToken){report("Search API",false,"Skipped: guest token unavailable.");report("Playback resolver API",false,"Skipped: guest token unavailable.");report("Download metadata",false,"Skipped: no resolved stream.");return{items:out,sections:[],nextCursor:null};}let homeData=null,sample=null;try{homeData=unwrap(await request("GET","/home-v2",{host:API_HOST},null,0));report("Catalogue API",Array.isArray(homeData.operatingList),Array.isArray(homeData.operatingList)?homeData.operatingList.length+" rows.":"operatingList missing.");for(const row of rowsFrom({data:homeData})){for(const x of rowItems(row)){const raw=x&&x.subject&&typeof x.subject==="object"?x.subject:x;const c=card(raw,source);if(c){sample=c;break;}}if(sample)break;}}catch(e){report("Catalogue API",false,str(e&&e.message||e));}try{const res=await request("POST","/subject/search",{}, {keyword:sample?title(sample):"MovieBox",page:1,perPage:5},0);const n=items(res).length;report("Search API",n>0,n?"Returned "+n+" result(s).":"Request passed but returned no results.");}catch(e){report("Search API",false,str(e&&e.message||e));}if(!sample){report("Playback resolver API",false,"No valid title reference in catalogue.");report("Download metadata",false,"No stream to evaluate.");return{items:out,sections:[],nextCursor:null};}try{const p=parseItem(sample.id),resolved=await resolve({itemId:sample.id});report("Playback resolver API",!!resolved.url,resolved.url?"Returned stream metadata; app player not tested.":"No URL returned.");report("Download eligibility",!!resolved.canDownload,resolved.canDownload?"Resolver marked selected stream downloadable.":"Resolver did not mark selected stream downloadable.");}catch(e){report("Playback resolver API",false,str(e&&e.message||e));report("Download eligibility",false,"Resolve did not return media metadata.");}return{items:out,sections:[],nextCursor:null};}
const CATS=["Movies","TV Series","Animation","Short Dramas","Sports","Midnight"];
async function home(source) { const r=await request("GET","/home-v2",{host:API_HOST},null,90000),rows=rowsFrom(r),out=[],sections=[],seen={};for(let i=0;i<rows.length;i++){const row=rows[i],name=rowName(row);if(str(row.type)==="SPORT_LIVE")continue;const custom=arr(row&&row.customData&&row.customData.items);if(custom.length){const ids=[];for(let j=0;j<custom.length;j++){const c=homeCategoryItem(source,custom[j],j);if(c&&!seen[c.id]){seen[c.id]=1;out.push(c);ids.push(c.id);}}if(ids.length)sections.push({title:name,itemIds:ids});continue;}const ids=[],raw=rowItems(row);for(let j=0;j<raw.length&&ids.length<20;j++){const c=card(raw[j],source);if(c&&!seen[c.id]){seen[c.id]=1;out.push(c);ids.push(c.id);}}if(ids.length)sections.push({title:name,itemIds:ids});}const nav=CATS.map(n=>folder(source,"category:"+n.toLowerCase().replace(/\s+/g,"-"),n));if(nav.length){out.push(...nav);sections.push({title:"Browse categories",itemIds:nav.map(f=>f.id)});}return{items:out,sections,nextCursor:null}; }
async function search(q,page) { return request("POST","/subject/search",{}, {keyword:q,page,perPage:PAGE},45000); }
function parseItem(itemId) { const p=str(itemId).split(":");if(p.length<3||p[0]!=="john"||!safeId(p[1]))fail("invalid_path","Invalid John title reference");return{id:p[1],slug:p.slice(2).join(":")}; }
function detailData(r) { const d=unwrap(r),s=d.subject||d.subjectDetail||d.detail||d;const out=d.resource&&s&&typeof s==="object"?Object.assign({},s,{resource:d.resource,metadata:d.metadata||s.metadata}):Object.assign({},s);for(const k of ["accessStrategy","adUnlockRequired","unlockEpisodeCount","watchTimeLimit","requiredVipLevel","freeEpisodeCount","vipLocked","hasResource","trailer"])if(d[k]!==undefined)out[k]=d[k];return out; }
function trailerUrl(d){const t=d&&d.trailer||d&&d.subject&&d.subject.trailer||d&&d.resource&&d.resource.trailer;const v=t&&t.videoAddress;return str(v&&pick(v,["url","contentUrl"],""));}
function sameMediaUrl(a,b){if(!a||!b)return false;if(a===b)return true;try{const x=new URL(a),y=new URL(b);return x.pathname===y.pathname&&x.hostname===y.hostname;}catch(_){return false;}}
function gateNotice(d){const notes=[];if(d&&d.adUnlockRequired)notes.push("MovieBox marks this title as requiring its ad-unlock flow.");const n=Number(pick(d,["unlockEpisodeCount"],0));if(n>0)notes.push("Upstream unlock episode count: "+n+".");const w=Number(pick(d,["watchTimeLimit"],0));if(w>0)notes.push("Upstream watch-time limit: "+w+".");const level=Number(pick(d&&d.accessStrategy,["requiredVipLevel"],pick(d,["requiredVipLevel"],0)));if(level>0)notes.push("MovieBox requires VIP level "+level+" for restricted playback.");return notes.join(" ");}
function playableStreams(r,d){const pd=unwrap(r);if(pd.vipLocked===true)fail("authentication_required","MovieBox marked this title or episode as VIP-locked. John will not bypass the access gate.");const list=streams(r),trailer=trailerUrl(d);if(trailer&&list.some(x=>sameMediaUrl(x.url,trailer)))fail("unsupported","MovieBox returned a promotional trailer/preview, not the requested movie or episode.");if(!list.length)fail("unsupported","MovieBox returned no directly playable stream for this title or episode.");return list;}
async function getDetail(p) { return detailData(await request("GET","/detail",{detailPath:p.slug},null,180000)); }
function seasons(d) { const raw=arr(pick(d,["seasons","seasonList"],pick(d&&d.resource,["seasons","seasonList"],[]))),out=[];for(let i=0;i<raw.length;i++){const s=raw[i],sn=Number(pick(s,["se","seasonNumber","season","number"],i+1)),eps=arr(pick(s,["episodes","episodeList","list"],[])),list=[];for(let j=0;j<eps.length;j++){const e=eps[j];list.push({season:sn,episode:Number(pick(e,["ep","episodeNumber","episode","number"],j+1)),title:str(pick(e,["title","name"],"Episode "+(j+1)))});}if(!list.length){const max=Number(pick(s,["maxEp","episodeCount","totalEpisodes"],0));for(let j=1;j<=Math.min(max,500);j++)list.push({season:sn,episode:j,title:"Episode "+j});}if(list.length)out.push({season:sn,episodes:list});}return out; }
async function episodeBrowse(source,p) { const d=await getDetail(p),ss=seasons(d),out=[];for(let i=0;i<ss.length;i++)for(let j=0;j<ss[i].episodes.length;j++){const e=ss[i].episodes[j],id="john:"+p.id+":"+p.slug+":s"+e.season+"e"+e.episode;out.push({id,reference:{sourceInstanceId:source,itemId:id},title:e.title,kind:"video",playbackModes:["video"],subtitle:"Season "+e.season+" · Episode "+e.episode,artwork:cover(d)||null,artworkAspect:artworkAspect(d),durationMs:null,playable:true,resumePositionMs:0});}if(!out.length)fail("unsupported","MovieBox returned no episode list for this series");return{items:out,sections:[],nextCursor:null}; }
function episodeParts(id) { const m=/:s(\d+)e(\d+)$/.exec(id);return m?{base:id.slice(0,m.index),season:Number(m[1]),episode:Number(m[2])}:{base:id,season:0,episode:0}; }
export async function browse(a) { const source=a.sourceInstanceId,parent=a.parent==null?null:str(a.parent),q=str(a.query||"");if(q){const clean=q.replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,100);if(!clean)return{items:[],sections:[],nextCursor:null};const key="search:"+clean,page=cursorPage(a.cursor,key);return pageResult(await search(clean,page),source,key,page);}if(parent===null)return home(source);if(parent.indexOf("home-category:")===0)return homeCategoryResults(source,parent,a.cursor);if(parent.indexOf("john:")===0)return episodeBrowse(source,parseItem(parent));if(parent.indexOf("category:")===0){const name=categoryLabel(parent),page=cursorPage(a.cursor,parent);return categoryResults(source,parent,page);}fail("invalid_path","Unknown John catalogue location"); }
function streams(r) { const d=unwrap(r),raw=arr(pick(d,["streams","streamList","sources","list"],[])),out=[];for(let i=0;i<raw.length;i++){const s=raw[i],url=str(pick(s,["url","playUrl","resourceLink"],""));if(!/^https?:\/\//i.test(url))continue;const q=str(pick(s,["resolutions","resolution","quality","name"],"Source "+(i+1))),rawFormat=str(pick(s,["format","type","mimeType"],"")),fmt=rawFormat.toLowerCase(),mime=/m3u8|hls/.test(fmt+url)?"application/vnd.apple.mpegurl":/mpd|dash/.test(fmt+url)?"application/dash+xml":/mp4/.test(fmt+url)?"video/mp4":null;out.push({id:str(pick(s,["id","streamId"],"")),format:rawFormat,url,quality:q,mimeType:mime,headers:s.headers&&typeof s.headers==="object"?s.headers:undefined,captions:pick(s,["captions","subtitles"],null)});}return out; }
function captions(r) { const d=unwrap(r),raw=arr(pick(d,["captions","subtitles","list","items"],[])),out=[];for(let i=0;i<raw.length;i++){const s=raw[i],url=str(pick(s,["url","downloadUrl","subtitleUrl"],""));if(/^https?:\/\//i.test(url))out.push({title:str(pick(s,["lanName","languageName","title","name"],"Subtitle")),language:str(pick(s,["lan","languageCode","lang"],""))||null,url});}return out; }
async function play(p,se,ep) { for(let attempt=0;attempt<2;attempt++){const domain=await getPlayerDomain(),referer=domain+"/spa/videoPlayPage/movies/"+p.slug+"?id="+enc(p.id)+"&type=%2Fmovie%2Fdetail&detailSe="+se+"&detailEp="+ep+"&lang=en";try{return await request("GET","/subject/play",{subjectId:p.id,se,ep,detailPath:p.slug,host:API_HOST},null,0,{Referer:referer,Origin:domain});}catch(e){if(attempt||e.code==="authentication_required")throw e;invalidatePlayerDomain();}}fail("connection_failed","MovieBox playback resolution failed after refreshing its player domain."); }
function sortStreams(a) { a.sort((x,y)=>{const rank=q=>/1080/.test(q)?4:/720/.test(q)?3:/480/.test(q)?2:/360/.test(q)?1:0;return rank(y.quality)-rank(x.quality);});return a; }
function mediaDescriptor(s){const out={url:s.url,mimeType:s.mimeType||"video/mp4",durationMs:null,expiresAt:null,canDownload:(s.mimeType==="video/mp4"||/\.mp4(?:$|\?)/i.test(s.url))&&!/\.m3u8(?:$|\?)/i.test(s.url)&&!/\.mpd(?:$|\?)/i.test(s.url),quality:s.quality};if(s.headers)out.headers=s.headers;return out;}
export async function resolve(a) { const ep=episodeParts(str(a.itemId)),p=parseItem(ep.base),d=await getDetail(p),r=await play(p,ep.season,ep.episode),ss=sortStreams(playableStreams(r,d));const n=Number(a.options&&a.options.mediaIndex||1)-1,s=ss[n]||ss[0],out=mediaDescriptor(s);let capRows=pick(unwrap(r),["captions","subtitles"],s.captions||[]);if(s.id){try{const cr=await request("GET","/subject/caption",{format:s.format||"MP4",id:s.id,subjectId:p.id,detailPath:p.slug},null,30000);capRows=pick(unwrap(cr),["captions"],capRows);}catch(_){}}const caps=captions({data:{list:capRows}});if(caps.length)out.subtitles=caps;return out; }
export async function details(a) { const p=parseItem(str(a.itemId).replace(/:s\d+e\d+$/,"")),d=await getDetail(p),g=genres(d),cast=arr(pick(d,["staffList","cast","actors","stars"],[])).map(x=>typeof x==="object"?str(pick(x,["name","title"],"")):str(x)).filter(Boolean).slice(0,10),y=str(pick(d,["releaseDate","release_date","year"],"")).match(/(?:18|19|20)\d{2}/),rating=str(pick(d,["imdbRatingValue","imdbRating","rating"],"")),facts=[y?y[0]:"",str(pick(d,["countryName","country","region"],"")),g.join(" · "),rating?"IMDb "+rating:"",cast.length?"Cast: "+cast.join(", "):""].filter(Boolean).join(" · "),synopsis=str(pick(d,["description","synopsis","introduction","summary"],""));let versions=[];try{versions=sortStreams(playableStreams(await play(p,0,0),d)).map((s,i)=>({index:i+1,title:s.quality||"Source "+(i+1),streams:[mediaDescriptor(s)]}));}catch(_){}const access={};if(d.adUnlockRequired)access.adUnlockRequired=true;if(d.unlockEpisodeCount)access.unlockEpisodeCount=d.unlockEpisodeCount;if(d.watchTimeLimit)access.watchTimeLimit=d.watchTimeLimit;const notice=gateNotice(d);return{title:title(d)||p.id,summary:[facts,notice,synopsis].filter(Boolean).join("\n\n")||null,durationMs:duration(d),episodeCount:seasons(d).reduce((n,s)=>n+s.episodes.length,0)||undefined,access:Object.keys(access).length?access:null,versions}; }
export async function related(a) { const p=parseItem(str(a.itemId).replace(/:s\d+e\d+$/,"")),parent="related:"+p.id,page=cursorPage(a.cursor,parent),d=await getDetail(p),g=genres(d),q=g.length?g[0]:title(d),r=pageResult(await search(q,page),a.sourceInstanceId,parent,page);r.items=r.items.filter(x=>x.reference.itemId.indexOf("john:"+p.id+":")!==0);return r; }
export function clearProviderCache(){cache.clear();inFlight.clear();Object.keys(CAT_FILTERS).forEach(k=>delete CAT_FILTERS[k]);}
export function clearProviderSession(){clearSession();playerDomain="";playerDomainUntil=0;bootstrapPromise=null;cache.clear();inFlight.clear();Object.keys(CAT_FILTERS).forEach(k=>delete CAT_FILTERS[k]);bridgeProbed=false;bridgeHeadersAvailable=false;bridgeResponseShape="unknown";}

export async function diagnoseBridge(options={}) {
  const itemId=str(options&&options.itemId),report={bridge:{headersAvailable:false,responseShape:"unknown",probed:false},bootstrap:{ok:false,hasXUser:false,tokenLength:0,error:null},playerDomain:{ok:false,domain:null,error:null},play:{attempted:!!itemId,ok:false,streamCount:0,error:null,reason:itemId?null:"item_id_required"}};
  try{await probeBridge();}catch(e){report.bridge.error=str(e&&e.message||e);}
  report.bridge.probed=bridgeProbed;report.bridge.headersAvailable=bridgeHeadersAvailable;report.bridge.responseShape=bridgeResponseShape;
  try{await bootstrapGuestSession();report.bootstrap.ok=!!bearerToken;report.bootstrap.hasXUser=!!bearerToken;report.bootstrap.tokenLength=bearerToken.length;}catch(e){report.bootstrap.error=str(e&&e.message||e);}
  if(bearerToken){try{const domain=await getPlayerDomain();report.playerDomain.ok=true;report.playerDomain.domain=domain;}catch(e){report.playerDomain.error=str(e&&e.message||e);}}
  if(itemId&&bearerToken&&report.playerDomain.domain){try{const ep=episodeParts(itemId),p=parseItem(ep.base),r=await play(p,ep.season,ep.episode),ss=streams(r);report.play.ok=ss.length>0;report.play.streamCount=ss.length;if(!ss.length)report.play.reason="upstream_returned_no_streams";}catch(e){report.play.error=str(e&&e.message||e);}}
  else if(itemId&&!bearerToken)report.play.reason="guest_session_unavailable";
  else if(itemId&&!report.playerDomain.ok)report.play.reason="player_domain_unavailable";
  return report;
}
export function bridgeStatus(){return{probed:bridgeProbed,headersAvailable:bridgeHeadersAvailable,responseShape:bridgeResponseShape,hasBearer:!!bearerToken,hasPlayerDomain:!!playerDomain};}
