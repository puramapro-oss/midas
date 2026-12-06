import React from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'sonner';
import PaperPage from '@/app/dashboard/paper/page';
import PaperOpenForm from '@/app/dashboard/paper/PaperOpenForm';
import MarketsPage from '@/app/dashboard/markets/page';
import BacktestingPage from '@/app/dashboard/backtesting/page';
import SettingsPage from '@/app/dashboard/settings/page';
import ChatPage from '@/app/dashboard/chat/page';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import BottomNav from '@/components/layout/BottomNav';
import { TRACKED_ASSETS } from '@/app/dashboard/markets/constants';
import { profile } from './auth';

const params = new URLSearchParams(location.search);
const page = params.get('page') || 'paper';
const scenario = params.get('scenario') || 'loaded';
const realFetch = window.fetch.bind(window);
const requests: Array<{ url: string; method: string }> = [];
const runtimeErrors: string[] = [];
let frameCount = 0;
function frame() { frameCount++; requestAnimationFrame(frame); }
requestAnimationFrame(frame);
window.addEventListener('error', event => runtimeErrors.push(String(event.message)));
window.addEventListener('unhandledrejection', event => runtimeErrors.push(String(event.reason)));

function snapshot() {
  const count = scenario === 'empty' ? 0 : scenario === 'long' ? 3 : 1;
  const trades = Array.from({length:count},(_,i)=>({id:'synthetic-'+i,pair:'BTC/USDT',side:'buy',quantity:i?0.00000001:0.01,quote_amount:i?0.000001:1000,
    entry_price:100000,exit_price:null,fees:i?0.00000001:1,netPnl:null,pnlBasis:'gross',status:'open',
    strategy:scenario==='long'?'Une stratégie pédagogique avec un libellé très long '+'SansEspace'.repeat(16):'Manuelle',created_at:new Date().toISOString(),closed_at:null}));
  return {trades,stats:{total:count,open:count,closed:0,cancelled:0,error:0,wins:0,losses:0,breakeven:0,winRate:null,totalPnl:0,grossPnl:0,totalFees:0,openFees:count?1:0},
    pagination:{offset:0,limit:50,returned:count,total:count,hasMore:false},scope:{mode:'paper',currency:'USDT',asOf:new Date().toISOString(),pnlBasis:'realized_net_of_recorded_fees',completenessChecked:true,atomicSnapshot:false,maximumPositions:10000}};
}
window.fetch = async (input, init={}) => {
  const url = String(input); requests.push({url,method:init.method||'GET'});
  if (url === '/evidence') return realFetch(input,init);
  if (scenario === 'loading') return new Promise((_,reject)=>init.signal?.addEventListener('abort',()=>reject(new DOMException('Timeout','AbortError'))));
  let status = scenario==='error'?503:scenario==='denied'?403:scenario==='expired'?401:200;
  let body = {};
  if(url.startsWith('/api/paper/trades')) {
    if(init.method==='POST') {
      const intent=JSON.parse(String(init.body));
      body=scenario==='uncertain'?{}:{success:true,trade_id:'synthetic-trade',operation_id:intent.operation_id,order_id:'PAPER-'+intent.operation_id,state:'paper_executed',audit_status:'recorded',is_paper:true,error:null,executed_price:100000,executed_quantity:.01,fees:1,slippage_pct:.1,timestamp:Date.now()};
    } else body=scenario==='invalid'?{...snapshot(),scope:{currency:'EUR'}}:snapshot();
  } else if(url.startsWith('/api/market/prices')) {
    body={source:'coingecko',currency:'USD',indicative:true,prices:Object.fromEntries(TRACKED_ASSETS.map((a,i)=>[a.geckoId,{usd:i?0.00000001:65000,usd_24h_change:i%2?-2.99:12.01,usd_24h_vol:1234567890,last_updated_at:Date.now()/1000}]))};
    if(scenario==='invalid'||scenario==='empty')body={};
  } else if(url.startsWith('/api/notifications')) body={notifications:[],unread_count:0};
  else if(url.startsWith('/api/chat')) {status=503;body={error:'Synthetic unavailable'};}
  else if(url.startsWith('/api/backtest')) {status=503;body={error:'Synthetic unavailable'};}
  else {status=503;body={error:'Unimplemented synthetic route'};}
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
};
const pages: Record<string, React.ReactElement>={paper:<PaperPage/>,form:<PaperOpenForm ownerId={profile.id} onClose={()=>{}}/>,markets:<MarketsPage/>,backtesting:<BacktestingPage/>,settings:<SettingsPage/>,chat:<ChatPage/>,session:<PaperPage/>};
createRoot(document.getElementById('root')!).render(<MotionConfig reducedMotion="user"><div className="trading relative min-h-screen bg-[var(--bg-primary)] text-white flex"><Sidebar/><div className="relative flex-1 flex flex-col min-h-screen min-w-0"><Header profile={profile} onOpenChat={()=>location.assign('/view?page=chat')}/><main id="contenu-principal" className="flex-1 p-4 md:p-6 pb-20 md:pb-6">{pages[page]||pages.paper}</main></div><BottomNav/><Toaster/></div></MotionConfig>);
// Passive instrumentation, never clicks, submits or changes a product state.
function evidence() {
  const overflow=[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&getComputedStyle(el).position!=='fixed';}).slice(0,25).map(el=>({tag:el.tagName,class:el.className,text:el.textContent?.slice(0,100),width:el.getBoundingClientRect().width}));
  void realFetch('/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page,scenario,backgroundScheduler:document.documentElement.dataset.t7BackgroundScheduler||'native',frameCount,visibility:document.visibilityState,runtimeErrors,width:innerWidth,height:innerHeight,at:new Date().toISOString(),overflow,documentWidth:document.documentElement.scrollWidth,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,requests,focus:document.activeElement?.outerHTML?.slice(0,400),focusStyle:document.activeElement?{outline:getComputedStyle(document.activeElement).outline,boxShadow:getComputedStyle(document.activeElement).boxShadow}:null,navColors:[...document.querySelectorAll('nav a')].map(el=>({text:el.textContent,color:getComputedStyle(el.querySelector('span')||el).color,background:getComputedStyle(el.closest('nav') || el).backgroundColor,height:el.getBoundingClientRect().height})),alerts:[...document.querySelectorAll('[role="alert"]')].map(el=>el.textContent),statuses:[...document.querySelectorAll('[role="status"]')].map(el=>el.textContent)})});
}
setInterval(evidence,3000);
document.addEventListener('focusin',evidence);
