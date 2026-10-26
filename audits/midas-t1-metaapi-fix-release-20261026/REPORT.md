# MIDAS MetaApi production release — 2026-10-26

## Verdict

`PASS_TECHNICAL_DEPLOYMENT`, `BLOCKED_REAL_ACTIVATION`.

- Source active: `a0cb6abf18f863d7ef9c72e4649973aebff36099`.
- Image active: `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`.
- Immediate rollback: source `3f228434053521755e6e9ec2cf4d225e4cfe2ae8`, image `sha256:ec60eba628d3997838a3811964f4c995a3887c67bde34276b9d544c1298c1fcc`.
- Four services healthy with zero restart; HTTPS and API return 200; no migration replay.
- Backup `/opt/purama/apps/midas/backups/20261026T162628Z`: both manifests valid.
- MetaApi/Vantage authenticated read-only proof: real MT4 identity, trading permission allowed, non-investor mode, fresh EURUSD quote, full trade mode, broker SL/TP capabilities declared. MIDAS readiness reports `trading=enabled`.
- Kraken authenticated read-only readiness is up; trading permission is recognized while funding and withdrawals remain disabled.
- `LIVE_TRADING_ENABLED=false`, `NIYAMA_LIVE_EXECUTION=DENIED`, database halt true, zero intent, position and submitted order.

Real activation was not performed because this mission explicitly forbids financial orders. A broker-native open/modify/close lifecycle and effective SL/TP execution therefore remain not tested and cannot be inferred from capability metadata.
