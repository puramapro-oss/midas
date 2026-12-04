import assert from 'node:assert/strict';
import test from 'node:test';
import { estimatePaperExecution, openPaperStopLoss, paperStoredAmount, PAPER_FEE_RATE, paperSlippagePct } from './paper-risk.ts';
import type { CoordinatorDecision } from '../agents/types';
import type { OpenPosition } from './risk-manager';
const decision = { action:'buy', pair:'BTC/USDT', entry_price:100, stop_loss:95, take_profit:110 } as CoordinatorDecision;
const position = { symbol:'BTC/USDT', side:'buy', entry_price:100, current_price:100, quantity:1, stop_loss:95, fees:0.1, quote_amount:100 } as OpenPosition;
test('canonical decimal values, including exponent notation, signed loss and zero', () => {
  for (const [input, expected] of [[100,100], [' 100.05 ',100.05], ['-0.01',-0.01], ['1e-8',1e-8], ['0',0], ['.5',0.5]] as const) assert.equal(paperStoredAmount(input),expected);
});
test('rejects hexadecimal stored amount',()=>assert.ok(Number.isNaN(paperStoredAmount('0x64'))));
test('rejects binary stored amount',()=>assert.ok(Number.isNaN(paperStoredAmount('0b100'))));
test('rejects octal stored amount',()=>assert.ok(Number.isNaN(paperStoredAmount('0o10'))));
test('rejects infinite stored amount',()=>assert.ok(Number.isNaN(paperStoredAmount('1e400'))));
test('rejects nonzero amount underflowing to zero',()=>assert.ok(Number.isNaN(paperStoredAmount('1e-400'))));
test('rejects missing values and blanks',()=>{ for(const x of [undefined,null,true,'',' ',{},[]]) assert.ok(Number.isNaN(paperStoredAmount(x))); });
test('rejects string entry price, no implicit arithmetic coercion',()=>assert.throws(()=>estimatePaperExecution({...decision,entry_price:'100'} as unknown as CoordinatorDecision,100)));
test('rejects noncanonical quote currency',()=>assert.throws(()=>estimatePaperExecution({...decision,pair:'ETH/BTC'},100)));
test('rejects coercible non-string pair',()=>assert.throws(()=>estimatePaperExecution({...decision,pair:['BTC/USDT']} as unknown as CoordinatorDecision,100)));
test('rejects quantity below SQL eight-decimal storage precision',()=>assert.throws(()=>estimatePaperExecution(decision,0.0000001)));
test('rejects notional rounding to zero after SQL quantity truncation',()=>assert.throws(()=>estimatePaperExecution({...decision,entry_price:0.01,stop_loss:0.009,take_profit:0.02},0.000000001)));
test('rejects coercible position symbol',()=>assert.throws(()=>openPaperStopLoss([{...position,symbol:['BTC/USDT']} as unknown as OpenPosition])));
test('rejects malformed or missing positions',()=>{for(const x of [null,{},'']) assert.throws(()=>openPaperStopLoss(x as unknown as OpenPosition[])); assert.throws(()=>openPaperStopLoss([null] as unknown as OpenPosition[]));});
test('buy and sell retain conservative adverse exposure, fees and slippage',()=>{
  const buy=estimatePaperExecution(decision,100); const sell=estimatePaperExecution({...decision,action:'sell',stop_loss:105,take_profit:90},100);
  assert.equal(buy.entryPrice,100.05);assert.equal(sell.entryPrice,99.95); assert.ok(buy.stopLoss>5&&sell.stopLoss>5);assert.ok(buy.reward>0&&sell.reward>0);
  assert.equal(PAPER_FEE_RATE,0.001);assert.equal(paperSlippagePct('ADA/USDT'),0.1);
});
test('protected stops still account for fees and a worse observed gap',()=>{
  assert.ok(openPaperStopLoss([position])>5.19);
  assert.ok(openPaperStopLoss([{...position,current_price:80}])>20.18);
  assert.ok(openPaperStopLoss([{...position,stop_loss:100}])>0.2);
  assert.equal(openPaperStopLoss([]),0);
});
test('minimum representable quantity and notional remain admitted',()=>{
  const result=estimatePaperExecution({...decision,entry_price:1,stop_loss:0.5,take_profit:2},1.001e-8);
  assert.ok(result.stopLoss>0);
});
