// Source execution in an isolated VM: synthetic auth/DB/model, no process secrets/network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const { z } = require('zod');
const source = execFileSync('git', ['show', '9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded:src/app/api/chat/route.ts'], {encoding:'utf8'});
const state = { db: [], model: [] };
const foreignId = '00000000-0000-4000-8000-000000000002';
const profile = { id:'account-a', role:'super_admin', plan:'free', daily_questions_used:0 };
const db = { auth:{ getUser:async()=>({data:{user:{id:'account-a'}}}) }, from(table) {
  const operation = {table, filters:[], mode:'read'};
  state.db.push(operation);
  const result = () => ({data: table === 'profiles' ? profile : table === 'messages' ? [{role:'user',content:'ACCOUNT_B_CANARY'}] : {id:foreignId},error:null});
  const q = {select(){return q},eq(k,v){operation.filters.push([k,v]);return q},order(){return q},limit(){return q},single(){return q},insert(){operation.mode='insert';return q},update(){operation.mode='update';return q},then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}};
  return q;
}};
const imports = {
  'next/server':{NextResponse:{json:(body,init)=>Response.json(body,init)}},
  'next/headers':{cookies:async()=>({getAll:()=>[]})},
  '@supabase/ssr':{createServerClient:()=>db}, zod:{z},
  '@/lib/ai/claude-client':{askClaudeWithHistory:async(...args)=>{state.model.push(args);return 'SYNTHETIC_RESPONSE'}},
  '@/lib/ai/system-prompts':{CHAT_SYSTEM_PROMPT:'STABLE_SYSTEM'},
  '@/lib/ai/chat-context':{buildLiveContext:async()=> 'FOREIGN_SOURCE_INSTRUCTION'},
  '@/lib/utils/constants':{PLAN_LIMITS:{free:{limits:{daily_questions:15}}}},
  '@/lib/utils/rate-limiter':{checkRouteRateLimit:async()=>({allowed:true}),rateLimitHeaders:()=>({})},
};
const exports = {};
const context = vm.createContext({exports,require(name){if(!(name in imports))throw Error('UNMOCKED_IMPORT:'+name);return imports[name]},process:{env:{}},Date,Response,Promise});
vm.runInContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
const controller = new AbortController(); controller.abort();
const response = await exports.POST(new Request('https://midas.invalid/api/chat',{method:'POST',body:JSON.stringify({message:'synthetic',conversationId:foreignId}),signal:controller.signal}));
const findings = {
  provenance:'Base9cf7b1d, Node24, VM doubles; no real RLS/provider/browser proof',
  noExplicitConversationOwnership:!state.db.some(q=>q.table==='conversations'&&q.mode==='read'&&q.filters.some(([k])=>k==='user_id')),
  foreignHistoryPassedToModel:state.model[0][1].some(m=>m.content==='ACCOUNT_B_CANARY'),
  retrievedDataRaisedToSystem:state.model[0][0].includes('FOREIGN_SOURCE_INSTRUCTION'),
  abortedRequestStillCallsModel:state.model.length===1,
  responseStatus:response.status,
};
assert.equal(response.status,200);
for(const [key,value] of Object.entries(findings)) if(typeof value==='boolean')assert.equal(value,true,key);
console.log(JSON.stringify(findings,null,2));
