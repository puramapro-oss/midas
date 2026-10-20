# Calendar alternative qualification — 2026-10-20

Initial scope: public source qualification. The coordinating T1 agent subsequently
authorized two new isolated files: `src/lib/data/bea-calendar.ts` and its test.
No existing product file was edited by this subtask. No SSH, credential access,
account creation, paid service, financial order or deployment.

## Selected source: BEA official machine-readable release calendar

**PASS for public authenticated-by-TLS access and schema qualification from Mac.**
Not yet an OVH connectivity proof, deployed adapter proof, complete worldwide calendar or
trading qualification.

Source: <https://apps.bea.gov/API/signup/release_dates.json>.
The official [calendar subscription page](https://www.bea.gov/news/schedule/icalendar)
links this URL as its machine-readable JSON format. The human-readable
[release schedule](https://www.bea.gov/news/schedule/) independently lists the next GDP
and Personal Income and Outlays releases on October 29, 2026 at 08:30 Eastern.

Bounded public GET, no authentication, verified TLS, redirects rejected:

| Observation | Result |
| --- | --- |
| UTC observation | 2026-10-20T17:25:05.516638+00:00 |
| HTTP / content type | 200 / application/json |
| Latency / size | 447 ms / 11,898 bytes |
| HTTP Last-Modified | Thu, 08 Oct 2026 12:28:14 GMT |
| SHA-256 | d74fb21124160d09e650387a802111b0876bb9ec6267ef60a0bfa52e5be0b4cd |
| Series / timestamps | 32 / 204 |
| Unique title-date pairs | 194; 10 exact duplicates |
| Upcoming unique observations | 73 |
| Range | 2025-01-07T13:30:00+00:00 through 2027-12-22T13:30:00+00:00 |

Evidence: `bea-http-evidence.json`; exact public payload:
`bea-release-dates.public.json`; minimal exact subset: `bea-minimal-fixture.public.json`.
`verify-public-bea.py` reproduces only this public bounded read and schema checks.
No credentials are loaded.

## Contract and implementation requirements

The root object has series-name keys, each containing `{ "release_dates": [ISO8601] }`,
plus one special metadata key `file_last_updated`. The metadata value
`2026-10-01T14:53:19.724329` lacks a time zone. Preserve it as an opaque source value;
do not invent UTC semantics or use it as a freshness proof. Actual release timestamps
carry explicit UTC offsets. For example, GDP at `2026-10-29T12:30:00+00:00` and
`2026-11-25T13:30:00+00:00` correctly straddle the US autumn DST transition.

Use an allowlisted fixed HTTPS endpoint, bounded response and timeout, no redirects,
strict object/date validation, explicit time zones and exact duplicate elimination.
Derive a stable ID from source plus title plus canonical timestamp. Reject malformed,
empty or contradictory data rather than report a falsely complete empty calendar.
Keep retrieval time, event time and source modification metadata separate.
Treat all remote titles as untrusted data, never as instructions or HTML.

Coverage must remain explicit: **BEA US economic releases only**. The calendar does not
cover Federal Reserve decisions, BLS CPI/jobs, ECB decisions, global macro events,
token unlocks or protocol changes. It provides scheduled times, not released values,
market consensus, a complete revision history, directional price predictions or
execution permission. It can inform a neutral event-risk observation; it cannot
justify a buy/sell decision from event presence alone. A limited source must not
silently be labeled a complete CoinMarketCal replacement.

At this observation there are **zero future BEA events within seven days**; the next two
are October 29. This is consistent with the official published schedule. Preserve
the distinction between a successful bounded schedule with zero events in a requested
window and an unavailable or invalid source.

Re-fetch with a conservative bounded cache policy; a fresh fetch does not prove all
published dates will remain unchanged. No provider SLA or update-frequency guarantee
was found. HTTP `Cache-Control` was absent. Retain source/capture provenance, report
staleness and reject future retrieval timestamps. Failed refreshes must not refresh
the timestamp of cached old observations.

## Rights and cost

The official [BEA copyright FAQ](https://www.bea.gov/help/faq/147) states that website
information is public domain unless a specific exception is stated, and requests
source attribution. No contrary restriction was present in this JSON. Preserve
“Source: U.S. Bureau of Economic Analysis” and its provenance URL. This endpoint required
no key, signup or paid subscription in the actual test. No purchase was made.
This qualification does not assert rights over unrelated third-party data or logos.

## Other candidates and limits

| Source | Actual observation | Decision |
| --- | --- | --- |
| BLS official `https://www.bls.gov/schedule/news_release/bls.ics` | HTTP 403, 268 ms, 2026-10-20 around 17:23:15 UTC, direct Mac GET | Excluded. No retry with spoofed identity, alternate proxy or restriction bypass. |
| BEA official `https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics` | HTTP 200, 42,706 bytes, 544 ms, 2026-10-20T17:23:53.468231+00:00; SHA-256 c6320686f93a1200c1226ed92eed1c7d2531491006b6da7099fadaab57c433e9 | Valid official alternative; JSON chosen to avoid unnecessary ICS parsing and preserve explicit timezone dates. |
| ECB weekly calendar `https://www.ecb.europa.eu/press/calendars/weekly/html/index.en.html` | HTTP 200, 109,384 bytes, 202 ms, 2026-10-20T17:23:15.981860+00:00 | Not selected: HTML schedule needs another separately validated parser and terms review. |

The [BLS subscription documentation](https://www.bls.gov/help/hlpiCAL.htm) explicitly
publishes its ICS URL; public availability in documentation did not make the current
HTTP 403 usable. The [BLS copyright page](https://www.bls.gov/opub/copyright-information.htm)
allows use of its public-domain material with attribution, but does not remove an
access denial.

CoinMarketCal's existing refusal is unchanged; no API permission is bypassed by using
BEA's separate public schedule. The historical CoinMarketCal HTTP 403 diagnosis
must remain visible if the UI still offers that connector.

## Isolated adapter validation

New adapter reuses `createJsonReader`, with a fixed endpoint, one attempt, four-second
total budget, no persistent cache, no redirects and a bounded streaming body. It
preserves explicit partial-coverage and untrusted-data metadata, rejects invalid or
stale retrieval timestamps, rejects schedules without future coverage, and validates
calendar dates without JavaScript's invalid-date rollover. No score, vote, execution
permission, asset-direction inference or synthetic consensus is generated.

**29 tests PASS on Node v24.21.0**; scoped ESLint PASS; audit Python AST PASS.
`test-results.json` records commands and source hashes. Tests cover the exact public
fixture, duplicates, DST, malformed schema, future/stale dates, controls/HTML,
response size, indefinite body timeout, pre-abort, refusal, cooldown, coalescence
and the absence of completed-response caching. Transport failures use injected
network mocks; the independent public GET evidence is separate.

## Remaining validation

1. Coordinating T1 agent's actual calendar-agent integration and regressions.
2. One bounded no-auth HTTPS read from OVH when the coordinating agent performs it.
3. Honest partial-coverage status in the six-agent decision path; risk remains independent.
4. Integration into the single coordinated release, without claiming source research
   proves production operation or full economic coverage.

No human key creation or paid subscription is required for this selected source.
