import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

test('export includes current broker/financial-consent metadata for its owner without ciphertext', async () => {
 const reads: {table:string;owner?:unknown;columns?:string}[]=[];
 const from=(table:string)=>{
  const call:{table:string;owner?:unknown;columns?:string}={table};reads.push(call);
  const result=()=>{
   const row=table==='broker_connections'?{id:'synthetic-broker',provider:'kraken',secret_encrypted:'SYNTHETIC_SECRET',identifier_encrypted:'SYNTHETIC_SECRET'}
    :table==='live_trading_authorizations'?{id:'synthetic-consent',status:'pending',consent_version:'v-test',approval_ref:'PRIVATE_REVIEW_REF'}:null;
   const columns=call.columns?.split(',').map(s=>s.trim())??[];
   const safe=row?Object.fromEntries(Object.entries(row).filter(([key])=>columns.includes(key))):null;
   return Promise.resolve({data:safe?[safe]:[],error:null});
  };
  const q={select(c:string){call.columns=c;return q;},eq(_k:string,v:unknown){call.owner=v;return q;},maybeSingle:result,then(done:(x:unknown)=>unknown){return result().then(done);}};return q;
 };
 const route=sourceLoader({'next/server':{NextResponse:TestResponse},'@/lib/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'owner-A'}},error:null})},from})},'@/lib/legal/db':{getLegalServiceClient:()=>({from})}})('src/app/api/legal/my-data/route.ts');
 const r=await route.GET(new Request('https://midas.test/api/legal/my-data?user_id=owner-B'));
 assert.equal(r.status,200);const body=await r.json();
 assert.equal(body.connexionsCourtiers[0].id,'synthetic-broker');assert.equal(body.autorisationsTrading[0].status,'pending');
 assert.doesNotMatch(JSON.stringify(body),/SYNTHETIC_SECRET|PRIVATE_REVIEW_REF/);
 for(const table of ['broker_connections','live_trading_authorizations'])assert.equal(reads.find(c=>c.table===table)?.owner,'owner-A');
});
