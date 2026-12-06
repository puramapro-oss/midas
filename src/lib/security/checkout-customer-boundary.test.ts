import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';
function checkout(publicId: string | null = null, midasId: string | null = null, mode = 'ok') {
  const calls = { customer: 0, checkout: 0, userWrites: 0, writes: [] as string[] };
  const state: Record<string, string | null> = { public: publicId, midas: midasId };
  const builder = (schema: string, privileged: boolean) => {
    let update: { stripe_customer_id: string } | undefined; let owner: unknown;
    const resolve = () => {
      if (owner !== 'owner-A') throw new Error('identity not bound');
      if (update && !privileged) { calls.userWrites++; return Promise.resolve({ data: null, error: { code: '42501' } }); }
      if (update) {
        calls.writes.push(schema);
        if (mode === 'write-error' || mode === 'conflict') return Promise.resolve({ data: null, error: mode === 'write-error' ? { code: '42501' } : null });
        state[schema] = update.stripe_customer_id;
      }
      return Promise.resolve({ data: mode === 'missing' && schema === 'midas' ? null : { id: 'owner-A', email: 'synthetic@example.invalid', stripe_customer_id: state[schema] }, error: null });
    };
    const q = { select() { return q; }, eq(key: string, value: unknown) { if(key==='id') owner=value; return q; },
      is(key: string, value: unknown) { assert.equal(key,'stripe_customer_id'); assert.equal(value,null); return q; },
      update(v: { stripe_customer_id: string }) { update=v; return q; }, single:resolve, maybeSingle:resolve,
      then(ok: (x: unknown) => unknown) { return resolve().then(ok); } };
    return q;
  };
  const admin = { rpc: async () => ({ data: true, error: null }), from: () => builder('midas',true), schema: (s:string) => ({ from: () => builder(s,true) }) };
  const route = sourceLoader({
    'next/server':{NextResponse:TestResponse}, 'next/headers':{cookies:async()=>({getAll:()=>[],get:()=>undefined})},
    '@/lib/supabase/request-client':{createReadOnlyServerClient:()=>({auth:{getUser:async()=>({data:{user:{id:'owner-A',email:'synthetic@example.invalid'}},error:null})},from:()=>builder('public',false)})},
    '@/lib/stripe/helpers':{getAdminSupabase:()=>admin},
    '@/lib/stripe/plans':{PLANS:{pro:{priceId:{monthly:'price_fixture'}}}},
    stripe:{default:class {customers={create:async()=>{calls.customer++;return{id:'cus_synthetic'};}};checkout={sessions:{create:async(params:{customer:string})=>{calls.checkout++;assert.equal(params.customer,state.public);assert.equal(params.customer,state.midas);return {url:'https://checkout.stripe.test/synthetic'};}}};}},
  },{NEXT_PUBLIC_SITE_URL:'https://midas.test'})('src/app/api/stripe/checkout/route.ts');
  return {calls,state,run:()=>route.POST(new Request('https://midas.test/api/stripe/checkout',{method:'POST',body:JSON.stringify({plan:'pro',period:'monthly',idempotencyKey:'00000000-0000-4000-8000-000000000001'})}))};
}
test('new checkout binds both billing profiles with server authority before payment session', async()=>{
 const h=checkout(); assert.equal((await h.run()).status,200); assert.equal(h.calls.customer,1); assert.equal(h.calls.userWrites,0);
 assert.deepEqual(h.calls.writes,['public','midas']); assert.equal(h.calls.checkout,1);
});
for (const [publicId,midasId] of [['cus_existing',null],[null,'cus_existing'],['cus_existing','cus_existing']] as const) {
 test(`existing customer reused without duplication ${publicId}/${midasId}`,async()=>{
  const h=checkout(publicId,midasId);assert.equal((await h.run()).status,200);assert.equal(h.calls.customer,0);assert.equal(h.calls.checkout,1);
 });
}
for(const mode of ['missing','write-error','conflict']) {
 test(`incomplete billing binding ${mode} never proceeds to payment`,async()=>{
  const h=checkout(null,null,mode);assert.ok((await h.run()).status>=400);assert.equal(h.calls.checkout,0);assert.equal(h.calls.userWrites,0);
  if(mode==='missing')assert.equal(h.calls.customer,0);
 });
}
test('conflicting existing customer identities fail before any provider mutation',async()=>{
 const h=checkout('cus_one','cus_other');assert.ok((await h.run()).status>=400);assert.equal(h.calls.customer,0);assert.equal(h.calls.checkout,0);assert.deepEqual(h.calls.writes,[]);
});
