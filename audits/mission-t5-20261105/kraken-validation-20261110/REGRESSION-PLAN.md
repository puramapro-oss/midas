# Proposed minimal contract

Only normalizeOrder, normalizeTrade and assertTimestamp change.
- Order: finite amount > 0; finite fill in [0, amount]; supplied price finite > 0. Missing/null market price stays null.
- Trade: finite amount and price > 0; finite cost >= 0 (rounded zero remains representable); fee rebates stay unchanged.
- Provider timestamp: optional for balance/order; required for trade; safe integer >= 0 and <= observed time + existing skew.
No new configurable financial threshold, rounding tolerance, execution method or provider call.

Regressions: reproduced overfill 2/1; negative amount/price/cost trade; negative timestamps on balance/order/trade. Boundary tests cover zero/nonfinite/nonnumeric values, tiny positives, partial/exact/canceled zero fills, optional price, Unix epoch, current skew boundary and future/fractional/unsafe times. Page fails as a whole when a later record is malformed.

Read-only reader adds no execution: preserve engine, receipts, duplicate reconciliation and risk code byte-for-byte. Reuse historical exact-SHA evidence; if admitted, run only engine/receipt suites as supplemental protection checks.

Primary contract reference consulted read-only: https://github.com/ccxt/ccxt/wiki/Manual#order-structure ; unified order amount/fill and optional market price. This is an application validation policy, not a statement of provider qualification.
