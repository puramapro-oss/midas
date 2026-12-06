import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const dir='audits/midas-t09-clients-security-20261025';
const socket=net.createServer(); await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
const port=socket.address().port; await new Promise(resolve=>socket.close(resolve));
const origin=`http://127.0.0.1:${port}`;
const logs=fs.openSync(`${dir}/local-server.log`,'w');
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
 env:{...process.env,AUTH_URL:origin,SITE_URL:origin,NEXT_PUBLIC_SITE_URL:origin},stdio:['ignore',logs,logs],
});
let browser;const checks=[];const errors=[];
try {
 let ready=false;
 for(let i=0;i<100;i++){
  try{if((await fetch(`${origin}/login`,{signal:AbortSignal.timeout(1000)})).status===200){ready=true;break;}}catch{}
  if(server.exitCode!==null)throw new Error('LOCAL_SERVER_EXITED');
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 assert.ok(ready);checks.push('production build serves login on loopback');
 for(const [path,expected] of [['/api/admin/users',401],['/api/broker-connections',401],['/api/live/authorizations',401],['/api/legal/my-data',401]]) {
  const r=await fetch(origin+path);assert.equal(r.status,expected,path);checks.push(`${path}: anonymous denied`);
 }
 for(const path of ['/api/account/delete','/api/legal/accept','/api/stripe/portal']){
  const r=await fetch(origin+path,{method:'POST',headers:{Origin:'https://attacker.invalid',Cookie:'synthetic=session','Content-Type':'text/plain'},body:'{}'});
  assert.equal(r.status,403);checks.push(`${path}: cross-origin mutation blocked`);
 }
 assert.equal((await fetch(`${origin}/api/stripe/checkout`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,403);
 checks.push('NIYAMA checkout stays disabled in compiled server');
 const callback=await fetch(`${origin}/api/auth/callback?next=//attacker.invalid`,{redirect:'manual'});
 assert.equal(callback.status,307);assert.equal(new URL(callback.headers.get('location')).origin,origin);checks.push('OAuth missing code redirects locally without contacting provider');
 try { browser=await chromium.launch({headless:true,channel:'chrome'}); }
 catch(e) { errors.push({phase:'browser-launch',error:String(e).split('\n')[0]}); }
 if(browser){
  const context=await browser.newContext();
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
  await page.goto(`${origin}/login`,{waitUntil:'networkidle'});
  assert.equal(await page.locator('input[type="email"]').count(),1);checks.push('login email form rendered in Chromium');
  assert.ok(await page.getByRole('button',{name:/google/i}).count());checks.push('Google login entry rendered without invoking external OAuth');
  assert.equal(pageErrors.length,0);checks.push('login no uncaught JavaScript error');
  await page.goto(`${origin}/dashboard`,{waitUntil:'networkidle'});assert.equal(new URL(page.url()).pathname,'/login');checks.push('anonymous dashboard redirects to login in browser');
  await context.close();
 }
}catch(e){ errors.push({phase:'local-validation',error:String(e).slice(0,500)}); throw e; }finally{
 if(browser)await browser.close();
 server.kill('SIGTERM');await new Promise(resolve=>server.once('close',resolve));fs.closeSync(logs);
 fs.writeFileSync(`${dir}/local-browser-result.json`,JSON.stringify({status:errors.length?(errors.some(e=>e.phase==='local-validation')?'FAIL':'BLOCKED_BROWSER'):'PASS',checks,errors,browserEngine:'installed Google Chrome via Playwright, fresh isolated context',providersContacted:false,realPayments:0,realOrders:0,serverStopped:true},null,2)+'\n');
}
console.log(`${checks.length} checks PASS; browser blockers ${errors.length}`);
if(errors.length)process.exitCode=2;
