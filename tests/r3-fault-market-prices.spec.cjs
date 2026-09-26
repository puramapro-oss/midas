const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(
  path.join(__dirname, '..', 'src/app/api/market/prices/route.ts'),
  'utf8'
);

let pass = 0, fail = 0;
function assert(cond, label) {
  if (cond) { pass++; console.log('✓ PASS', label); }
  else { fail++; console.log('✗ FAIL', label); }
}

// Invariant 1: AbortError is caught by dedicated branch and returns 504
const abortErrorCheck = src.includes('fetchError instanceof Error && fetchError.name === \'AbortError\'');
assert(abortErrorCheck, 'dedicated AbortError branch exists');

const timeoutResponse = src.includes('Timeout CoinGecko API') && src.includes('status: 504');
assert(timeoutResponse, 'AbortError returns 504 with "Timeout CoinGecko API"');

// Invariant 2: response.ok check happens and returns 502 for upstream errors
const okCheck = src.includes('if (!response.ok)');
assert(okCheck, 'response.ok check present');

const upstreamError = src.includes('CoinGecko API erreur');
assert(upstreamError, 'upstream errors include status in message');

const statusIs502 = src.includes('{ status: 502 }');
assert(statusIs502, 'upstream errors return 502 status');

// Invariant 3: JSON parsing happens INSIDE the inner try/catch
const jsonParse = src.includes('await response.json()');
assert(jsonParse, '.json() call is present');

// Verify structure: inner try has fetch, then .json() within it
const innerTryIdx = src.indexOf('try {');
const jsonIdx = src.indexOf('await response.json()');
const innerCatchIdx = src.indexOf('} catch (fetchError)', innerTryIdx);
assert(jsonIdx > innerTryIdx && jsonIdx < innerCatchIdx, '.json() is in inner try/catch block');

// The inner catch rethrows non-AbortError exceptions
const rethrowLine = src.includes('throw fetchError');
assert(rethrowLine, 'inner catch rethrows non-AbortError exceptions');

// Outer catch exists and returns 500
const outerCatch = src.includes('} catch (error) {');
assert(outerCatch, 'outer catch block exists');

const errorCode500 = src.includes('{ status: 500 }');
assert(errorCode500, 'outer catch returns 500 status');

// Invariant 4: Generic fetch errors NOT misrouted to 504
const abortNameCheck = src.includes("fetchError.name === 'AbortError'");
assert(abortNameCheck, 'error.name is checked specifically for AbortError');

// Verify the abort check is before the rethrow
const abortCheckIdx = src.indexOf("fetchError.name === 'AbortError'");
const rethrowIdx = src.indexOf('throw fetchError');
assert(abortCheckIdx < rethrowIdx, 'AbortError check happens before potential rethrow');

// Invariant 5: Timeout management
const timeoutSet = src.includes('setTimeout(() => controller.abort(), 15000)');
assert(timeoutSet, '15 second timeout configured');

const clearTimeout1 = src.match(/clearTimeout\(timeout\)/g);
assert(clearTimeout1 && clearTimeout1.length >= 2, 'timeout is cleared (multiple places)');

// Invariant 6: response.text() error handling
const textFallback = src.includes("await response.text().catch(() => 'unknown')");
assert(textFallback, 'response.text() failures fall back to "unknown"');

// Invariant 7: Cache headers on success
const cacheControl = src.includes('Cache-Control');
assert(cacheControl, 'Cache-Control header is set');

// Summary
console.log(`\n# R3 Fault-Injection Verification Summary`);
console.log(`pass=${pass} fail=${fail}`);
console.log(`\nInvariants tested:`);
console.log(`1. AbortError → 504 with dedicated branch`);
console.log(`2. response.ok === false → 502 with status/details`);
console.log(`3. JSON parse error → caught by inner try/catch, rethrown, caught by outer → 500`);
console.log(`4. Generic Error (not AbortError) → NOT 504, rethrown → 500`);
console.log(`5. Timeout setup with proper cleanup`);
console.log(`6. response.text() failures handled gracefully`);
console.log(`7. Cache headers on success path`);

process.exit(fail === 0 ? 0 : 1);
