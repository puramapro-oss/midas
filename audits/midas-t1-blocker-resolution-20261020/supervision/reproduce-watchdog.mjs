import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import assert from 'node:assert/strict';
// Keep the red reproduction stable after the product correction.
const source=execFileSync('git',['show','877371a4058aa26de3dcfba7595ebf5ddbebc97a:deploy/ovh/watchdog.mjs'],{encoding:'utf8'});
const start=source.indexOf('async function probe('),end=source.indexOf('\nasync function cycle(',start);
const checks=[];
for(const [path,body] of [['/api/status',{app:'midas',status:'degraded',services:{kraken_public_market_data:'degraded'}}],['/api/cron/reconciliation',{success:true,anomalies_found:1,anomalies:[{reason:'synthetic'}]}]]){
 const context=vm.createContext({AbortController,setTimeout,clearTimeout,Date,baseUrl:'https://synthetic.invalid',timeoutMs:1000,cronSecret:'synthetic-only',fetch:async()=>Response.json(body)});
 const result=await vm.runInContext(source.slice(start,end)+`;probe(${JSON.stringify(path)})`,context);
 assert.equal(result.ok,true);
 checks.push({path,http:200,bodyIndicatesFailure:true,reportedHealthy:result.ok});
}
console.log(JSON.stringify({status:'FAIL_REPRODUCED',checks,networkRequests:0,orders:0},null,2));
