import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const src=readFileSync(new URL('../../public/sw.js',import.meta.url),'utf8');
const origin='https://midas.invalid';
class FixtureRequest extends Request {
  constructor(input, options){super(typeof input==='string'?new URL(input,origin):input,options)}
}
const keyOf=x=>typeof x==='string'?new URL(x,origin).href:x.url;
function fixture({privateOffline=false}={}){
  const handlers=new Map(), buckets=new Map(), hits=[]; let account='A', offline=false, claimed=false, storageBroken=false, writesBroken=false, beforeWrite;
  const cacheAPI={async open(name){if(storageBroken)throw Error('cache storage unavailable');if(!buckets.has(name))buckets.set(name,new Map());const entries=buckets.get(name);return {
    async match(r){return entries.get(keyOf(r))?.clone()},async put(r,response){if(writesBroken)throw Error('cache quota exceeded'); if(beforeWrite)await beforeWrite; entries.set(keyOf(r),response.clone())},
    async addAll(requests){for(const r of requests){const q=new FixtureRequest(r);const response=await net(q);if(!response.ok)throw Error('fetch failed');await this.put(q,response)}}
  }},async keys(){return [...buckets.keys()]},async delete(name){return buckets.delete(name)},async match(r){for(const c of buckets.values())if(c.has(keyOf(r)))return c.get(keyOf(r)).clone()}};
  async function net(request,options){
    const r=new FixtureRequest(request,options);
    hits.push({url:r.url,credentials:r.credentials,cache:r.cache,authorization:r.headers.get('authorization')});
    if(offline)throw Error('network offline');
    const p=new URL(r.url).pathname, auth=r.headers.get('authorization');
    const cookie=r.credentials==='omit'?'anonymous':account;
    let body='public', type='text/plain', control='public, max-age=60', vary='';
    if(p==='/manifest.json'){body='{"name":"fixture"}';type='application/manifest+json'}
    else if(p==='/offline'){body=privateOffline?`PRIVATE-OFFLINE ${cookie}`:'PUBLIC-OFFLINE';type='text/html';if(privateOffline)control='private, no-store'}
    else if(p.startsWith('/api/')){body=`ACCOUNT ${cookie}`;type='application/json';control='private, no-store'}
    else if(p==='/icons/icon-192.png'){body=`PRIVATE ${cookie}`;type='image/png';control='private, no-store'}
    else if(p==='/icons/icon-512.png'){body=auth?'AUTH-ICON':'PUBLIC-ICON';type='image/png';vary='Authorization'}
    else if(p==='/icons/apple-touch-icon.png'){body='HTML';type='text/html'}
    else if(p.endsWith('.js')){body='PUBLIC-ASSET';type='application/javascript';if(p.includes('vary-cookie'))vary='Cookie';if(p.includes('vary-star'))vary='*';}
    else if(p.endsWith('.png')){body=`PRIVATE ${cookie}`;type='image/png';control='private, no-store'}
    const response=new Response(body,{headers:{'content-type':type,'cache-control':control,'vary':vary,date:new Date().toUTCString()}});
    Object.defineProperty(response,'url',{value:r.url});
    return response;
  }
  const self={location:{origin},addEventListener:(kind,handler)=>handlers.set(kind,handler),skipWaiting:async()=>{},clients:{claim:async()=>{claimed=true}}};
  vm.runInNewContext(src,{self,caches:cacheAPI,fetch:net,Request:FixtureRequest,Response,Headers,URL,Date,JSON,Promise,AbortSignal,console});
  async function event(kind){let promise;handlers.get(kind)({waitUntil:p=>{promise=p}});await promise;}
  async function request(path,opts={}){
    const {mode, waitForCache = true, ...init}=opts;const r=new FixtureRequest(path,init);if(mode)Object.defineProperty(r,'mode',{value:mode});
    let promise; const lifetime=[];
    handlers.get('fetch')({request:r,respondWith:p=>{promise=p},waitUntil:p=>lifetime.push(p)});
    try{const response=await(promise??net(r));if(waitForCache)await Promise.all(lifetime);return {status:response.status,text:await response.text(),lifetime}}catch{return {status:0,text:'NETWORK_ERROR'}}
  }
  return {cacheAPI,buckets,hits,event,request,claimed:()=>claimed,offline:v=>{offline=v},account:v=>{account=v},storageBroken:v=>{storageBroken=v},writesBroken:v=>{writesBroken=v},beforeWrite:v=>{beforeWrite=v},cached:async p=>!!(await cacheAPI.match(p))};
}
async function ready(options){const f=fixture(options);await f.event('install');await f.event('activate');return f}
const privacy=path=>async()=>{const f=await ready();assert.equal((await f.request(path)).status,200);f.offline(true);f.account('B');const result=await f.request(path);assert.ok([0,503].includes(result.status),JSON.stringify(result));assert.ok(!result.text.includes('ACCOUNT A')&&!result.text.includes('PRIVATE A'));};
test('purge old private caches without deleting unrelated cache',async()=>{const f=fixture();for(const n of ['midas-v1-api','midas-v1-trading','midas-v1-static','midas-v3-static','other-app-cache'])await f.cacheAPI.open(n);await f.event('install');await f.event('activate');assert.ok(f.claimed());assert.deepEqual((await f.cacheAPI.keys()).sort(),['midas-v4-static','other-app-cache'])});
test('portfolio private account switch',privacy('/api/portfolio'));
test('general API private account switch',privacy('/api/profile'));
test('API image suffix',privacy('/api/portfolio/avatar.png'));
test('private unknown image',privacy('/documents/private.png'));
test('query-bearing icon',privacy('/icons/icon-192.png?account=A'));
test('private response on allowlisted icon',async()=>{const f=await ready();await f.request('/icons/icon-192.png');assert.equal(await f.cached('/icons/icon-192.png'),false)});
test('authorization-bearing icon',async()=>{const f=await ready();const r=await f.request('/icons/icon-512.png',{headers:{authorization:'Bearer fixture'}});assert.equal(r.text,'AUTH-ICON');assert.equal(await f.cached('/icons/icon-512.png'),false)});
test('wrong icon MIME',async()=>{const f=await ready();await f.request('/icons/apple-touch-icon.png');assert.equal(await f.cached('/icons/apple-touch-icon.png'),false)});
test('public static remains available offline',async()=>{const f=await ready();const p='/_next/static/chunks/fixture.js';assert.equal((await f.request(p)).text,'PUBLIC-ASSET');assert.equal(await f.cached(p),true);f.offline(true);assert.equal((await f.request(p)).text,'PUBLIC-ASSET')});
test('static fetch anonymous',async()=>{const f=await ready();const p='/_next/static/chunks/anonymous.js';await f.request(p);assert.equal(f.hits.find(x=>x.url.endsWith(p)).credentials,'omit')});
for(const [label,stamp] of [['invalid','invalid'],['expired','2000-01-01T00:00:00Z'],['future','2099-01-01T00:00:00Z']])test(`${label} timestamp rejected`,async()=>{const f=await ready();const p='/_next/static/chunks/expired.js';await f.request(p);for(const n of await f.cacheAPI.keys()){const cache=await f.cacheAPI.open(n);if(await cache.match(p))await cache.put(p,new Response('STALE',{headers:{date:stamp,'sw-cached-at':stamp}}))}f.offline(true);const r=await f.request(p);assert.notEqual(r.text,'STALE');assert.ok([0,503].includes(r.status))});
test('cross origin not cached',async()=>{const f=await ready();const p='https://external.invalid/external.png';await f.request(p);assert.equal(await f.cached(p),false)});
test('public offline navigation fallback',async()=>{const f=await ready();f.offline(true);assert.equal((await f.request('/account',{mode:'navigate'})).text,'PUBLIC-OFFLINE')});
test('anonymous manifest precached',async()=>{const f=await ready();assert.equal(f.hits.find(x=>x.url.endsWith('/manifest.json')).credentials,'omit');assert.equal(await f.cached('/manifest.json'),true)});
test('private offline shell not stored',async()=>{const f=await ready({privateOffline:true});assert.equal(await f.cached('/offline'),false);f.offline(true);assert.match((await f.request('/account',{mode:'navigate'})).text,/Hors ligne/)});

test('private Vary Cookie never cached',async()=>{const f=await ready();const p='/_next/static/chunks/vary-cookie.js';assert.equal((await f.request(p)).status,200);assert.equal(await f.cached(p),false)});
test('Vary star never cached',async()=>{const f=await ready();const p='/_next/static/chunks/vary-star.js';assert.equal((await f.request(p)).status,200);assert.equal(await f.cached(p),false)});
test('API network request bypasses HTTP cache',async()=>{const f=await ready();const p='/api/market';await f.request(p);assert.equal(f.hits.find(x=>x.url.endsWith(p)).cache,'no-store')});
test('storage open failure preserves public network retrieval',async()=>{const f=await ready();f.storageBroken(true);assert.equal((await f.request('/_next/static/chunks/storage.js')).text,'PUBLIC-ASSET')});
test('quota write failure preserves public network retrieval',async()=>{const f=await ready();f.writesBroken(true);assert.equal((await f.request('/_next/static/chunks/quota.js')).text,'PUBLIC-ASSET')});
test('non-GET request does not enter cache',async()=>{const f=await ready();await f.request('/api/profile',{method:'POST'});assert.equal(await f.cached('/api/profile'),false)});
test('range request bypasses cache',async()=>{const f=await ready();const p='/_next/static/chunks/range.js';await f.request(p,{headers:{range:'bytes=0-5'}});assert.equal(await f.cached(p),false)});
test('RSC request bypasses static cache',async()=>{const f=await ready();const p='/_next/static/chunks/rsc.js';await f.request(p,{headers:{rsc:'1'}});assert.equal(await f.cached(p),false)});
test('navigation with asset-like suffix never cached',async()=>{const f=await ready();const p='/documents/private.png';await f.request(p,{mode:'navigate'});assert.equal(await f.cached(p),false)});
test('install with optional resources unavailable remains active',async()=>{const f=fixture();f.offline(true);await f.event('install');await f.event('activate');assert.ok(f.claimed());assert.match((await f.request('/account',{mode:'navigate'})).text,/Hors ligne/)});

test('a pending cache write does not delay a static network response', async () => {
  const f = await ready();
  let release;
  f.beforeWrite(new Promise(resolve => { release = resolve; }));
  const path = '/_next/static/chunks/slow-storage.js';
  const timeout = new AbortController();
  const watchdog = new Promise((_, reject) => {
    const id = setTimeout(() => reject(Error('Cache write held the response')), 1000);
    timeout.signal.addEventListener('abort', () => clearTimeout(id), { once: true });
  });
  let result;
  try {
    result = await Promise.race([f.request(path, { waitForCache: false }), watchdog]);
    assert.equal(result.text, 'PUBLIC-ASSET');
    assert.equal(await f.cached(path), false);
  } finally {
    release();
    timeout.abort();
  }
  await Promise.all(result.lifetime);
  assert.equal(await f.cached(path), true);
});

test('expired offline HTML is replaced by the built-in offline message', async () => {
  const f = await ready();
  const cache = await f.cacheAPI.open('midas-v4-static');
  await cache.put('/offline', new Response('STALE HTML', {
    headers: { 'sw-cached-at': '2000-01-01T00:00:00Z' },
  }));
  f.offline(true);
  assert.equal((await f.request('/account', { mode: 'navigate' })).text, 'Hors ligne');
});
