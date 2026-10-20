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

## Calendar provider outage policy

CoinMarketCal V1 is retired. The official V2 documentation attributes HTTP 403 either to an absent/invalid/revoked API key or to a feature/filter unavailable for the subscribed tier. It explicitly classifies 403 as non-retryable. Do not rotate or substitute a key, scrape the site, change headers to bypass access controls, or retry blindly.

The already validated BEA calendar remains the authorized official macro fallback owned by T1; T04 consumes its reviewed evidence by injection and does not duplicate its adapter. No authorized crypto-events fallback is currently proven. CoinPaprika and CoinGecko can be reputable market-data inputs, but their commercial/customer redistribution rights require an applicable paid or enterprise licence and neither is a substitute crypto calendar. Until T1 records provider entitlement and integrates a licensed source, crypto-calendar coverage is missing/degraded and the aggregate decision remains `HOLD`.

Official references: [CoinMarketCal authentication](https://coinmarketcal.com/developer/docs/authentication), [errors](https://coinmarketcal.com/developer/docs/errors), [events](https://coinmarketcal.com/developer/docs/events), [V1 migration](https://coinmarketcal.com/developer/docs/migration-v1), [API terms](https://coinmarketcal.com/api-terms-of-service), [CoinPaprika licensing](https://coinpaprika.com/api/licensing), [CoinGecko enterprise data licence](https://www.coingecko.com/en/api/enterprise/data-license).
