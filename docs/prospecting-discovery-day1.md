# Prospecting discovery: Day 1 backend preview

This change adds `POST /api/v1/prospecting/campaigns/:id/discovery/preview` on top of Prospecting Release 2 (PR #7). It only reads business listings. It creates no runs, candidates, leads, messages, or paid-provider charges. The existing `/campaigns/:id/discover` endpoint remains blocked.

## Contract

Request JSON: `industry` (`roofer`, `plumber`, `electrician`, `dentist`, `lawyer`, `restaurant`), `city`, `region`, optional `limit` (1–25; default 25). The campaign must be an active `DRAFT` in the same tenant, with a matching region and, if configured, industry. The caller needs `automation.run` and the `automation` and `ai-assistant` tenant modules. The server clamps the result count to remaining campaign capacity.

Response `data`: `businesses`, `count`, `capacityLeft`, `source`, `costCredits: 0`, `attribution`, `attributionUrl`, `previewOnly: true`. Each business contains its name, normalized website domain and phone (nullable), city, region, source ID and URL, matched industry, and a `likelyDuplicate` flag. A shared domain in the same location is flagged, not silently merged. The provider is OpenStreetMap Overpass. Unsupported industries fail validation rather than returning a misleading empty list.

The route uses a one-minute per-tenant/employee in-process throttle, an 18-second HTTP deadline, a 25-result cap, and a bounded provider response. This in-process throttle is appropriate for the pilot only; a shared distributed limiter is required before multiple application instances or broader public rollout. Day 2 must add a signed selection/confirmation flow before any candidates are persisted.

Configure `PROSPECTING_OVERPASS_URL` with an authorized HTTPS endpoint ending in `/interpreter`. The adapter rejects the public `overpass-api.de` and `overpass.kumi.systems` endpoints and fails closed when no licensed endpoint is configured. HTTP 406 is reported as an authorization rejection and is not retried. No endpoint credential should be put in the URL; configure private access at the network/service layer if needed.

## Verification

- Backend TypeScript build passed after generating Prisma Client for this branch.
- Focused unit and route suites: 14 tests passed, covering normalization, deduplication, unsupported industries, empty/malformed payloads, provider errors/timeouts, permissions, tenant scope, campaign criteria/capacity, result cap, and throttle.
- Live public Overpass smoke check from this environment did not pass: the main endpoint returned HTTP 406; the alternate endpoint timed out. The Overpass operator states that commercial apps must use self-hosted or commercial instances. A successful licensed-endpoint smoke check is required before enabling a production UI.

OpenStreetMap data requires visible attribution and an ODbL notice when displayed. The response supplies the required attribution text and link for Day 2 UI work. Public Overpass instances are shared, rate limited, and unsuitable as the sole source for commercial-scale discovery.
