# MIDAS world intelligence contract

`compileWorldIntelligence(input)` is a pure, deterministic aggregation boundary. It performs no network call, storage write or financial action. Its output always declares `analysis_only`, `orderAuthority: none`, `orderIntentCount: 0` and `executable: false`.

## Inputs

- `evidence`: reviewed observations with immutable provenance, digest, publication/observation/reception timestamps, rights, verification and quality. Optional `event` metadata carries a scheduled date, category, severity, blocking flag and explicit basis.
- `agentSnapshots`: one optional read-only snapshot per existing MIDAS agent. Unknown, duplicate, future or stale snapshots are rejected or exposed.
- `relationships`: non-causal, non-executable event/asset hypotheses only. Unknown fields are rejected.
- `utilitySamples`: retrospective descriptive samples. Future or impossible timestamps are rejected.
- `policy`: injected clock, freshness limits, evidence bound, source-diversity threshold and agent-snapshot age.

Only strict UTC ISO-8601 timestamps ending in `Z` are admitted. Future scheduled events are allowed only through `event.scheduledAt` with `status: scheduled`; evidence publication, observation, reception, agent snapshots and utility evaluation cannot be future-dated beyond the configured skew.

## Output and safety

Semantic duplicates are excluded deterministically and listed in `deduplication`. A source counts toward `distinctSourceCount` only when it is fresh, rights-verified, SATYA/PRAMANA-verified and has quality at least `0.5`; `totalDistinctSourceCount` remains available for audit.

`risk.score` is the maximum declared event severity on a `0..100` scale. Any blocking event produces `decision.action: HOLD`. Incomplete or degraded intelligence also produces `HOLD`; only a complete non-blocking report produces `REVIEW`, never an order.

`adaptOsirisObservation(observation, options)` maps the existing OSIRIS observation shape to reviewed MIDAS evidence. It preserves effective/expiry/modification timestamps, version, URLs, licences, redistribution rights, confidence basis, missing fields and the synthetic marker. Rights, verification, digest, severity and blocking are explicit caller inputs and are never inferred from a provider name or licence string. Synthetic, incomplete, not-yet-effective or expired observations remain auditable but unusable and therefore force `HOLD`.

`adaptOsirisHistoryForMidas(batch)` is the narrower, pure bridge for the released OSIRIS T03 `osiris.world-history/1` contract. It admits only explicit public source classes and HTTPS provenance, requires a SHA-256 content digest, a licence and an exact revision chain, normalizes explicitly zoned RFC 3339 timestamps to UTC, and returns a versioned trace beside every MIDAS evidence item. The backtest cutoff is injected: `validTime`, `publishedAt` and `availableAt` must all be visible at that cutoff. A later revision is excluded without hiding the latest earlier revision.

Observed facts, reconstructions (`hypothesis`), predictions and simulations are preserved as four distinct `kind` values. Derived records must disclose assumptions and are always marked synthetic/unusable. Partial or unavailable observations, absent or expired freshness, unverified rights or pending verification produce bridge `HOLD`; the existing world compiler independently keeps such evidence unusable and never emits an order. Identical record IDs are deduplicated, conflicting duplicates and broken revision chains are rejected. The trace retains every source reference and its licence; no provider call, private source, camera, sensitive military datum or person-surveillance input exists in this boundary.

## Calendar provider outage policy

CoinMarketCal V1 is retired. The official V2 documentation attributes HTTP 403 either to an absent/invalid/revoked API key or to a feature/filter unavailable for the subscribed tier. It explicitly classifies 403 as non-retryable. Do not rotate or substitute a key, scrape the site, change headers to bypass access controls, or retry blindly.

The already validated BEA calendar remains the authorized official macro fallback owned by T1; T04 consumes its reviewed evidence by injection and does not duplicate its adapter. No authorized crypto-events fallback is currently proven. CoinPaprika and CoinGecko can be reputable market-data inputs, but their commercial/customer redistribution rights require an applicable paid or enterprise licence and neither is a substitute crypto calendar. Until T1 records provider entitlement and integrates a licensed source, crypto-calendar coverage is missing/degraded and the aggregate decision remains `HOLD`.

Official references: [CoinMarketCal authentication](https://coinmarketcal.com/developer/docs/authentication), [errors](https://coinmarketcal.com/developer/docs/errors), [events](https://coinmarketcal.com/developer/docs/events), [V1 migration](https://coinmarketcal.com/developer/docs/migration-v1), [API terms](https://coinmarketcal.com/api-terms-of-service), [CoinPaprika licensing](https://coinpaprika.com/api/licensing), [CoinGecko enterprise data licence](https://www.coingecko.com/en/api/enterprise/data-license).
