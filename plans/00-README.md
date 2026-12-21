# Ingestion Engine — Phase Index

The map at `/map` currently serves **44 hand-curated events across 34 locations from one
source** (`utah-historical`, seeded from `data/map-data.json`). Everything in it was entered
by hand or pasted through `/map/import`. This directory plans the engine that replaces that
with continuous, automated ingestion — and makes adding the _second_ source, and the
fiftieth, a one-file change.

The design is deliberately a port of the State Affairs video pipeline (`~/Code/StateAffairs`),
because the problem is the same shape: poll a set of external publishers on a schedule,
retrieve what's new exactly once, run an expensive transformation over it, and survive
network failure without manual intervention.

## The mapping

| State Affairs                                 | Here                                                | What changed                                                                                                |
| --------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `detect` — poll MI House/Senate video portals | `detect` — poll historical-source catalogues        | Nothing structural. `SourceAdapter` gets a new implementation per source.                                   |
| `download` — `ffmpeg` stream → 16kHz WAV → S3 | `fetch` — HTTP/PDF/IIIF → extracted text → Postgres | No `ffmpeg` and no object storage. Text extraction reuses `unpdf`, already a dependency of the web app.     |
| `transcribe` — Groq Whisper → transcript      | `extract` — Claude API → `ParsedEvent[]`            | Different engine, identical shape: a chunked, retryable, interface-backed transformation behind a DI token. |
| —                                             | `publish` — geocode, dedupe, write                  | **New stage.** See below.                                                                                   |

**Why a fourth stage.** In State Affairs the transcript was terminal — once written, the job
was done. Here, extraction output is not yet map data: a `ParsedEvent` has a free-text place
name ("Promontory Summit"), not coordinates, and may duplicate an event another source already
published. Geocoding is a separate rate-limited external dependency, and deduplication needs
to read existing rows. Folding either into `extract` would mean a geocoder outage discards an
expensive LLM extraction. Splitting them means the extraction is durable the moment it lands.

This is the same "durable-progress-beats-monolithic-retry" reasoning behind both of State
Affairs' documented known limitations — applied up front this time rather than as a fix
sketch.

## Phases

Each phase gets discussed and adjusted immediately before it is implemented. These files are
a starting point per phase, **not a green light to build all of them in one pass** — the same
working agreement as `~/Code/StateAffairs/plans/00-README.md`.

1. [01-monorepo.md](./01-monorepo.md) — npm workspaces + Nx, `packages/domain`, Vercel
   deploys unchanged. **Implemented.**
2. [02-ingest-scaffold.md](./02-ingest-scaffold.md) — `services/ingest` as a Nest monorepo;
   config/env validation; `docker-compose` gains Redis.
3. [03-database-layer.md](./03-database-layer.md) — TypeORM entities + migrations for the
   ingestion tables, in the existing Postgres alongside what `lib/postgres-storage.ts` reads.
4. [04-queue-layer.md](./04-queue-layer.md) — BullMQ contracts, deterministic job IDs, the
   detection Job Scheduler.
5. [05-source-adapters.md](./05-source-adapters.md) — `SourceAdapter` implementations. The
   scale story lives here.
6. [06-detect-worker.md](./06-detect-worker.md) — discovery and idempotent insert.
7. [07-fetch-worker.md](./07-fetch-worker.md) — retrieval and text extraction.
8. [08-extract-worker.md](./08-extract-worker.md) — Claude API structured extraction.
9. [09-publish-worker.md](./09-publish-worker.md) — geocode, dedupe, write to the map.
10. [10-deployment.md](./10-deployment.md) — where the workers run, given the web app is on
    Vercel.
11. [11-identity-and-fusion.md](./11-identity-and-fusion.md) — **gaps recorded, not
    scheduled.** What today's deduplication actually covers, and what breaks when a second
    document describes an event the first already published.
12. [12-embeddings-and-bedrock.md](./12-embeddings-and-bedrock.md) — the shared substrate for
    13 and 14: Bedrock as embedding + judge provider, pgvector in the same Postgres, the
    `EmbeddingEngine`/`JudgeEngine` tokens.
13. [13-similarity-and-fusion.md](./13-similarity-and-fusion.md) — vector search proposes, an
    LLM judge disposes, assertions fuse into clusters. Answers the gaps in 11.
14. [14-source-retrieval-and-rag.md](./14-source-retrieval-and-rag.md) — anchors, "view the
    source" deep links, and RAG with citations across multiple sources.
15. [19-search.md](./19-search.md) — **search track, design only.** Full-text search over
    events, sequences and source text (20), the typed search bar (21), people (22), and
    semantic/hybrid search on plan 12's substrate (23). Stretch goals: people (22), MCP (24).
16. [25-product-backlog.md](./25-product-backlog.md) — **product track.** The living backlog
    James works from: land the second source, build web ingest, retire the curated seed.
17. [26-wikidata-pilot.md](./26-wikidata-pilot.md) — Wikidata as the first ingestion source,
    **GLOBAL** scope. The 44 curated events are a transient spot-check set, deleted once
    ingestion is validated (James, 2026-10-20).
18. [27-web-ingestor.md](./27-web-ingestor.md) — curl/HTTP fetcher so sources come over the
    web: JSON APIs, HTML, sitemaps — not PDFs only.
19. [28-britannica-link-only.md](./28-britannica-link-only.md) - Britannica "On This Day"
    as a LINK-ONLY source: date + short factual identifier + link back, never the text
    (James, 2026-10-21). Server-rendered day pages; per-date discovery via sitemap scan.
20. [29-source-expansion-dedup.md](./29-source-expansion-dedup.md) - source expansion
    pass (2026-10-23): Muffinlabs Today-in-History API as source #3, OpenHistoricalMap
    as boundary layer, GDELT 2.0 deferred; dedup via Jev pairwise judging (settled 2026-10-23)
    inside plan 13's design; WHG v4 as temporal-gazetteer tier alongside HistGeocoder.
21. [30-map-ux-at-scale.md](./30-map-ux-at-scale.md) - map UX at scale
    (2026-10-24, drafted; pushed 2026-10-25): clustering, density-aware zoom and
    default view, timeline semantic zoom, viewport + time-window fetching gated on
    e2e-real going green. Display-side counterpart to the ingestion plans.
22. [31-shareable-map-state.md](./31-shareable-map-state.md) - shareable map state
    (2026-10-25): deep links for viewport, timeline window, search, and selected
    event; URL as the single restorable state, with graceful degradation for
    merged/deleted event ids.

23. [32-fuzzy-dates.md](./32-fuzzy-dates.md) - fuzzy dates (2026-10-26):
    EDTF Level 1 date model for events - canonical EDTF string plus strict
    start/end bounds plus a display string; Wikidata precision/circa/
    earliest/latest mapping table; fuzzy events render as timeline spans
    with distinct uncertain markers; dedup blocking uses interval overlap.

24. [33-source-licensing-attribution.md](./33-source-licensing-attribution.md)
    - source licensing and attribution (2026-10-27): every adapter declares
    its license (SPDX) at the boundary; publish rejects undeclared licenses;
    merged events carry the union of attributions; link-only records stay
    link-only through fusion; popup Sources line plus a /sources page;
    OHM is CC0 by default with per-element license exceptions, not ODbL.

25. [34-pipeline-observability-review-queue.md](./34-pipeline-observability-review-queue.md)
    - pipeline observability and publish review queue (2026-10-28):
    Bull Board admin on the ingest service, per-stage dead-letter
    queues with replay, a durable Postgres review queue with
    approve-fingerprint verification and TTL escalation, alert
    thresholds, and a per-source LLM cost ledger.

26. [35-e2e-real-repair-merge-gate.md](./35-e2e-real-repair-merge-gate.md)
    - repair the real-backend E2E suite and make it a merge gate
    (2026-10-29): triage the red-since-Oct-19 suite before touching
    anything (bisect PR #19's S3 change vs environment), fix the
    proven cause, give the suite its own test database so local runs
    stop truncating the dev database, split the CI job so failures
    name their suite, quarantine flaky specs with a 14-day expiry,
    and make the real suite a required check only after a green
    streak. Unblocks plan 30's gate.

27. [36-geoparsing-place-disambiguation.md](./36-geoparsing-place-disambiguation.md)
    - geoparsing and place disambiguation for the publish stage
    (2026-10-30): a five-step resolution cascade (structured
    pass-through, local gazetteer cache, WHG reconciliation, public
    Nominatim as a 1 req/s last resort, LLM proposer never authority),
    disambiguation scoring with containment and temporal validity
    ahead of prominence, confidence bands with an abstain path into
    plan 34's review queue, and a gold-set eval reporting accuracy
    within 161 km plus abstention rate. Lands with the plan 26 pilot;
    required before plan 29 source #3 publishes.

28. [37-post-publish-lifecycle.md](./37-post-publish-lifecycle.md)
    - post-publish lifecycle (2026-10-31): change detection per
    source (Wikidata lastrevid sweep, Muffinlabs hash diff, link-only
    Britannica existence check, book file hashes), change classes
    with scoped re-publish, SCD2-lite version rows plus tombstones
    instead of hard deletes, an unmerge/split procedure with a
    no-automatic-remerge guard, manual-override preservation, and
    the curated-seed retirement run as tombstone-then-purge. Lands
    with the plan 26 pilot; no published event is ever final until
    this exists.

29. [38-event-detail-pages-seo.md](./38-event-detail-pages-seo.md)
    - event detail pages and search indexing (2026-11-01): one
    server-rendered page per published event at /events/<slug>
    with stable slugs and slug history, generateMetadata plus
    schema.org/Event JSON-LD (no rich-result chasing: historical
    events are not bookable future events), a sitemap from the
    database with real lastModified values, robots rules, and
    lifecycle states as honest HTTP statuses (merged 301 in one
    hop, split 200 disambiguation page, tombstoned 410, unknown
    404, never a home-page redirect or a soft 404). Curated-seed
    pages stay noindex until retirement. Lands with the plan 26
    pilot, after plans 31 and 37.

30. [39-reader-corrections.md](./39-reader-corrections.md)
    - reader corrections (2026-11-02): the public "report an
    error" flow plan 37 deferred. A form on the plan 38 detail
    page, anonymous in v1, routed into plan 34's review queue
    as one item per distinct correction (reason
    READER_CORRECTION), never auto-published and never a public
    URL. Approved corrections apply through plan 37 (version
    row, manual-override flag, scoped plan 32 / plan 36
    re-mapping); submitter prose is never published; abuse
    controls are honeypot, hashed-IP rate limits, and shape
    limits, with no CAPTCHA in v1.
31. [40-accessible-map-experience.md](./40-accessible-map-experience.md)
    - accessible map experience (2026-11-03): keyboard, screen
    reader, and non-color cues for the OpenLayers map. A focusable,
    escapable map container (tabindex 0, arrow-key pan, +/- zoom,
    Escape returns focus, skip-map link), a semantic event list as
    the map's text equivalent reusing plan 30's viewport +
    time-window query (clusters expand to individual entries, list
    and pins kept in sync, one debounced aria-live summary per
    settled view), meaning carried by shape and text never color
    alone (settling plan 32 open question 6 on the shape side),
    and prefers-reduced-motion handling. Sequenced after plans 30
    and 38; not a pilot blocker.
32. [41-sequence-journeys.md](./41-sequence-journeys.md) - sequence
    journeys (2026-11-04): guided tours through PR #12's event
    groups - one step at a time, in chronological order, on the
    same map, as `/map?sequence=<id>&step=<n>` state (plan 31).
    Numbered pins, a dashed order line labelled as order not a
    travelled route (StoryMapJS pattern), unlocated and
    merged/tombstoned steps degrade without breaking the tour,
    and plan 40's semantic list is the journey player. No new
    tables, no authoring UI, no routing engine. After PR #12
    merges and plan 38's detail pages; not a pilot blocker.

33. [42-mobile-map-experience.md](./42-mobile-map-experience.md) -
    mobile map experience (2026-11-05): touch-first map - the
    OpenLayers gesture defaults configured (pinch-rotate off, pin
    selection on `singleclick`), a non-modal bottom sheet with
    peek/half/full detents replacing the popup below the breakpoint,
    44pt touch targets, a compact timeline, and the plan 41 journey
    player as the sheet's step list. After plans 30, 31, 38, 40 and
    41; before any public launch; not a pilot blocker.

34. [43-public-read-surface-protection.md](./43-public-read-surface-protection.md) -
    public read surface: rate limiting, caching, and abuse
    protection (2026-11-06): per-endpoint limits on the map, search,
    and MCP read surface (Upstash sliding window in code, or Vercel
    WAF rules where the plan tier allows), CDN caching with s-maxage
    and stale-while-revalidate plus purge on publish, per-query
    result caching for semantic search, and a transaction-mode
    pooler in front of RDS so a crawl spike cannot exhaust Postgres
    connections. Before any public launch or SEO push; not a plan
    26 pilot blocker.

35. [44-product-analytics-search-intelligence.md](./44-product-analytics-search-intelligence.md) -
    product analytics and the search-intelligence loop
    (2026-11-07): cookieless aggregate web analytics (Plausible
    default, Vercel Analytics or self-hosted Umami as
    alternatives; PostHog deferred) plus a first-party
    server-side event log in Postgres for search, event opens,
    and journey completion; a weekly zero-result review that
    classifies failed searches and ranks the demand they show
    into the next source-expansion pass. Before any public
    launch; not a plan 26 pilot blocker.

36. [45-public-launch-readiness.md](./45-public-launch-readiness.md) -
    public launch readiness and go-live runbook (2026-11-08):
    the launch gate (code, data, read surface, measurement,
    accessibility, backups with a restore drill), the release
    sequence (migrations before code, backward-compatible only),
    Vercel rollback plus plan 37 data rollback, the launch-day
    runbook, and the post-launch week. The last plan before the
    public launch; not a plan 26 pilot blocker.

37. [46-event-selection-notability.md](./46-event-selection-notability.md) -
    event selection and notability policy (2026-11-09): the pilot's class
    whitelist and 5,000-event cap are a pilot device, not a policy, so plan 46
    defines what qualifies for the map at full scale — a versioned per-source
    class whitelist with measured per-class volumes, cheap significance signals
    (sitelink count, reference presence, English article, date precision)
    stored as a high / standard / minor band on the event row, thresholds set
    from the pilot's measured sitelink histograms, and density behaviour
    (highest-band cluster representative, minor events behind a toggle at low
    zoom). Lands with the plan 26 pilot; before plan 29 source #3.

38. [47-multilingual-events-i18n.md](./47-multilingual-events-i18n.md) -
    multilingual events and interface language (2026-11-10): the global
    pilot surfaces events whose labels exist only in other languages, so
    plan 47 defines the language model — language-keyed labels with a
    Wikidata-style fallback chain (requested locale, mul, English, any),
    GeoNames alternate names as the multilingual place-name tier, Julian
    calendar-model normalisation to proleptic Gregorian for timeline math
    with the original calendar kept for display, and next-intl locale
    routing with hreflang on the plan 38 detail pages. No machine
    translation of event content in v1. Lands with the plan 26 pilot;
    before plan 29 source #3.

39. [48-event-media-wikimedia-commons.md](./48-event-media-wikimedia-commons.md) -
    event media: images from Wikimedia Commons (2026-11-11): the pilot
    ingests text-only events, so plan 48 defines the picture — one hero
    image per event from Wikidata P18, downloaded to the repo's S3 at
    publish time (never hotlinked), licence snapshot and TASL caption
    stored with the event per plan 33, relevance measured by a pilot audit
    sample with plan 39 image-wrong reports to the plan 34 review queue,
    imageless events a normal state. Lands with the plan 26 pilot;
    before plan 29 source #3.

40. [49-event-relationships.md](./49-event-relationships.md) -
    event relationships: causes, effects, sequence, and part-of links
    (2026-11-12): the pilot ingests events as isolated rows, so plan 49
    defines how events connect — sourced Wikidata statements only
    (P155/P156 sequence, P828/P1542 and P1536/P1537 causation, P361/P527
    part-of), causal claims publish only with a reference, sequence is
    never shown as causation, derived part-of is kept separate from plan
    18 curated hierarchies, and shared participants/places are computed
    weaker links. Lands with the plan 26 pilot; before plan 29 source #3.

41. [50-temporal-playback.md](./50-temporal-playback.md) -
    temporal playback: play history forward on the map (2026-11-13):
    a moving cursor date shared with plan 30's timeline, play/pause,
    step-to-next-event, years-per-second vs events-per-second speeds,
    new-event pulse on already-loaded features (never a fetch per
    frame), pause at the loaded window's edge, no autoplay ever,
    prefers-reduced-motion turns pulses off while keeping playback
    usable, shared links open paused at the start year. After plans 30,
    32 and 40; before public launch; not a plan 26 pilot blocker.

42. [51-historical-base-maps.md](./51-historical-base-maps.md) -
    historical base maps: period-appropriate boundaries and map layers
    (2026-11-14): the ground moves with the pins — an OpenHistoricalMap
    boundary overlay filtered by the plan 30 / plan 50 cursor date on
    start_decdate / end_decdate, with a date-labelled toggle and an
    honest empty state where OHM has no coverage; a full OHM basemap
    swap as tier 2 gated on a bridge spike and measured coverage, and
    curated Allmaps georeferenced sheets as a later tier. After plans
    29, 30, 32, 40 and 50; before public launch; not a plan 26 pilot
    blocker.

43. [52-saved-collections.md](./52-saved-collections.md) -
    saved collections: reader-curated sets of events (2026-11-15):
    the map is read-only and forgetful, so plan 52 adds keeping —
    device-local lists in v1, server-stored collections shareable
    by link in v2 with an anonymous owner token as the only
    credential and no accounts, private by default with no public
    directory, member notes that never become event text, and
    plan 37 lifecycle handling so merged members resolve and
    tombstoned members show as removed, never silently deleted.
    After plans 30, 31, 32, 37, 38, 40, 41, 42, 46 and 48;
    before public launch; not a plan 26 pilot blocker.

44. [53-reader-event-suggestions.md](./53-reader-event-suggestions.md) -
    reader event suggestions: missing-event submissions (2026-11-16):
    plan 39 was corrections-only, so plan 53 is the deferred half —
    an anonymous suggestion form with a mandatory source link, one
    plan 34 review item per suggestion, approved suggestions entering
    the plan 26 pipeline as a manual detect and never publishing
    directly, rejected suggestions resolved with a fixed-list reason,
    and a status token so the reader can check the outcome. Answers
    backlog question 29. After plans 39 and 44; before public launch;
    not a plan 26 pilot blocker.

45. [54-data-export.md](./54-data-export.md) -
    data export: downloadable datasets for readers and researchers
    (2026-11-17): the map's data made portable — a current-view export
    (GeoJSON + CSV, same viewport + time-window query as plan 30,
    10,000-row cap) and a monthly immutable full snapshot on S3 with
    a Frictionless datapackage.json manifest, per-row sources and
    licenses, a file-level license equal to the most restrictive row,
    link-only Britannica rows staying link-only, and tombstoned or
    unpublished rows never exported. After plans 30, 33 and 37; before
    public launch; not a plan 26 pilot blocker.

46. [55-embeddable-map-widget.md](./55-embeddable-map-widget.md) -
    embeddable map widget: put the live map on any site (2026-11-18):
    a chrome-less /embed route reusing plan 31's share-state params,
    a copy-paste plain-iframe snippet from the Share panel (no key,
    no account, Google share-embed pattern), a mandatory non-removable
    attribution bar with an escape link to the full map, event clicks
    opening plan 38 detail pages in a new tab, embed traffic under
    plan 43 limits and counted by Referer under plan 44, noindex on
    the embed route. After plans 30, 31, 38, 40, 42, 43 and 44; before
    public launch; not a plan 26 pilot blocker.

47. [56-on-this-day.md](./56-on-this-day.md) -
    on this day: a daily view of what happened on this date
    (2026-11-19): /today and /today/MM-DD over published rows
    (month/day query, plan 46 bands rank the day, top 10 with
    show-all, year-only and circa dates excluded, births/deaths
    out of v1, reader-local today with server-UTC fallback, dated
    URLs as the shareable form, RSS feed as the no-account daily
    delivery, no email digest or quiz in v1, Feb 29 rule, monthly
    coverage check against the Wikipedia on-this-day feed. After
    the plan 26 pilot's first published set and plans 30, 32, 38,
    40, 43, 44, 46 and 48; before public launch; not a plan 26
    pilot blocker.

48. [57-offline-map-experience.md](./57-offline-map-experience.md) -
    **superseded by plan 74 (2026-12-21); do not build.**
    offline map experience: the map that works with no signal
    (2026-11-20): Workbox service worker (CacheFirst tiles,
    NetworkFirst API, precached app shell + manifest), IndexedDB
    for last-viewed event windows and collections, explicit
    "save this area" downloads with size estimates and caps,
    honest stale labelling, PMTiles never in the precache
    (rangeRequests runtime route only), tile source must allow
    caching, read-only offline in v1. After plans 30, 42, 43,
    51 and 52 and the pilot's first published set; before public
    launch; not a plan 26 pilot blocker.

49. [58-confidence-provenance-display.md](./58-confidence-provenance-display.md) -
    confidence and provenance display: show readers what the map
    knows and how sure it is (2026-11-21): per-field certainty
    labels (Secure / Probable / Contested / Approximate) computed
    from plan 32 date signals and plan 36 place bands, the plan 32
    display string as the only reader-facing date, a "How we know"
    block on plan 38 detail pages with date/place basis and source
    anchors, disagreements shown side by side, public "needs a
    source" flags feeding plan 39 / 53, no numeric percentages to
    readers, labels by text + shape never color alone. Lands with
    the plan 26 pilot; before public launch; not a pilot blocker.

50. [59-public-read-api.md](./59-public-read-api.md) -
    public read API: let other people build on the map (2026-11-22):
    read-only v1 with five endpoints (events list, event by id/slug,
    place, sources, today), cursor pagination, prefixed hm_live_ /
    hm_test_ keys shown once and revocable self-serve, one error
    shape with 429 + Retry-After and X-RateLimit-* headers, URI
    versioning with a six-month Sunset floor, OpenAPI-first spec,
    licence and attribution travelling with every row, link-only
    Britannica rows staying link-only, 451 for records whose source
    terms forbid redistribution, no writes, no OAuth, no GraphQL,
    no SDKs, no SLA in v1. Lands after the plan 26 pilot, plans 38,
    33, 43 and 44; before public launch; not a pilot blocker.

51. [60-coverage-and-gaps.md](./60-coverage-and-gaps.md) -
    coverage and gaps: show where the map is thin (2026-11-23):
    H3 hexbin place view (resolution 2 world, 5 city, density per
    unit area never raw counts), per-century coverage ratios against
    the pilot's own source-query baselines, modern-country table
    labelled as such with band mix and image coverage, public
    /coverage page with honest empty states ("no events published
    yet", never "nothing happened here"), internal feed pairing gaps
    with plan 44 zero-result demand for plan 29 source decisions,
    coverage block in plan 54 snapshots and GET /v1/coverage under
    plan 59. After the plan 26 pilot, plans 30, 32, 36, 43, 44, 46
    and 51; before public launch; not a pilot blocker.

52. [61-follow-place-or-period.md](./61-follow-place-or-period.md) -
    follow a place or period: watch alerts when the map gains
    events you care about (2026-11-24): a follow is a stored plan
    30 query (place, period, event or collection), in-app feed with
    unread markers, per-follow token-authenticated RSS/Atom feed,
    weekly email digest capped at ten events with a re-arm rule
    (three unopened digests pause it) and one-year default expiry,
    no web push and no per-event email in v1, no accounts (inherits
    plan 52's anonymous owner token, OPML export for a second
    device), follows as plan 44's strongest demand signal feeding
    plan 29 source decisions. After the plan 26 pilot, plans 30,
    32, 37, 44, 52, 56 and 60; before public launch; not a pilot
    blocker.

53. [62-cite-this-event.md](./62-cite-this-event.md) -
    cite this event: version-pinned citations for readers and
    researchers (2026-11-25): one CSL-JSON record per event
    version rendered by citation-js into Chicago, MLA, APA,
    BibTeX and CSL-JSON on the plan 38 detail page, permanent
    link /events/<slug>?v=<version-id> resolving to the exact
    plan 37 version row, merged events follow the 301 with a
    note and tombstoned events keep a 410 page that still shows
    the citation, underlying sources cited separately with
    link-only Britannica staying link-only, no DOI minting in
    v1. After plans 32, 33, 37, 38 and 58; before public launch;
    not a pilot blocker.

54. [63-person-detail-pages.md](./63-person-detail-pages.md) -
    person detail pages: who was there, and what they did
    (2026-11-26): /people/<slug> pages for participants in
    published events, lifespan as a plan 32 display string,
    occupations, Wikidata description and P18 portrait,
    chronological participant event list with role labels,
    birth/death places plus events on one map, related people
    from shared events and sourced family statements only,
    plan 58 How-we-know block and plan 62 cite panel; living
    people get no page in v1 (names link out to Wikidata),
    name collisions go to the plan 34 review queue, never
    guessed. After plans 22, 26, 32, 33, 37, 38, 46, 47, 48,
    49, 58 and 62; before public launch; not a pilot blocker.

55. [64-place-detail-pages.md](./64-place-detail-pages.md) -
    place detail pages: where it happened, and what it was
    called then (2026-11-27): /places/<slug> pages for places
    in published events, name history with timespans and
    evolved-from relationships as a timeline, location
    history with validity timespans against plan 51 period
    boundaries, chronological event list, born-here and
    died-here people from plan 63, related places from
    sourced part-of and succession statements, plan 58
    How-we-know block and plan 62 cite panel; renames are
    one page, distinct same-name places get disambiguated
    slugs or go to the plan 34 review queue, never guessed.
    After plans 26, 32, 33, 36, 37, 38, 46, 47, 48, 49, 51,
    58, 60, 62 and 63; before public launch; not a pilot
    blocker.

56. [65-topic-hub-pages.md](./65-topic-hub-pages.md) -
    topic hub pages: a front door for every subject the map
    covers (2026-11-28): /topics/<slug> pages for editorial
    subjects, scope statement of at most two sentences plus
    the membership rule stated on the page, map and
    chronological timeline of the topic's events, key people
    and key places, subtopics and related topics from sourced
    statements, plan 58 How-we-know block, plan 62 cite panel
    and plan 61 follow button; membership by sourced
    statement or editorial override with a review item,
    never by keyword or category import; five-event gate.
    After plans 26, 32, 33, 37, 38, 41, 46, 47, 48, 49, 51,
    52, 58, 60, 61, 62, 63 and 64; before public launch;
    not a pilot blocker.

57. [66-year-pages.md](./66-year-pages.md) -
    **merged to main (2026-12-20, plan 81 step 4): PR #22.**
    year pages: a front door for every year the map covers
    (2026-11-29): /years/<year> pages as computed views
    over published events, people, and topics - chronological
    timeline, map, born and died lists, key topics, prev/next
    navigation; five-event gate with 301 rollup to decade,
    century, and millennium pages; AD 999, 1700 BCE, and 4000
    BCE depth cutoffs; no year 0 (astronomical numbering
    inside, BCE/CE display); circa events in an "around this
    year" section, never pinned to 1 January; snapshot-pinned
    cite panel under plan 62; no new table. After plans 26,
    32, 33, 37, 38, 40, 41, 44, 46, 47, 48, 51, 56, 58, 60,
    61, 62, 63, 64 and 65; before public launch; not a
    pilot blocker.

58. [67-search-discoverability.md](./67-search-discoverability.md) -
    **merged to main (2026-12-20, plan 81 step 4): PR #23.**
    search discoverability: segmented sitemaps, honest
    structured data, and a crawlable link graph for the
    front-door pages (2026-11-30): one child sitemap per
    page family via Next.js generateSitemaps(), truthful
    lastmod from the plan 54 snapshot, no schema.org/Event
    for historical events (Google's event experience is for
    upcoming events; there is no completed status), CI
    orphan check within six clicks of home, generated
    robots.txt and canonicals. After plans 26, 32, 33, 37,
    38, 40, 43, 44, 46, 47, 51, 54, 56, 58, 59, 60, 61,
    62, 63, 64, 65 and 66; before public launch; not a
    pilot blocker.

59. [68-search-autocomplete-query-assistance.md](./68-search-autocomplete-query-assistance.md) -
    **merged to main (2026-12-20, plan 81 step 4): PR #24.**
    search autocomplete and query assistance: typeahead
    suggestions, did-you-mean recovery, and recent searches
    (2026-12-01): one /api/search/suggest endpoint with
    query-suggestion and direct-match sections, prefix first
    then trigram over plan 20 indexes, APG combobox keyboard
    behaviour, did-you-mean on zero results, device-local
    recent searches. After plans 19, 20, 21, 32, 40, 42,
    43, 44, 46, 47, 63, 64, 65 and 66; before public
    launch; not a pilot blocker.

60. [69-compare-mode.md](./69-compare-mode.md) -
    **merged to main (2026-12-20, plan 81 step 4): PR #35.**
    compare mode: two dates side by side on one screen
    (2026-12-02): two synced panes sharing one viewport,
    one cursor date each from plan 50, per-pane plan 51
    base maps, a what-changed list as the accessible form
    of the comparison, both dates in the plan 31 share
    link, stacked panes on narrow screens. After plans 30,
    31, 32, 40, 42, 43, 44, 50 and 51; before public
    launch; not a pilot blocker.

61. [70-classroom-and-educator-mode.md](./70-classroom-and-educator-mode.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #36.**
    classroom and educator mode: lesson-ready map views
    for teachers, no student accounts (2026-12-03): a
    lesson is a plan 52 collection plus a plan 41 journey
    plus teacher fields, with a teacher link and a locked
    student link, one prompt question per stop answered
    device-local only, and a printable black-and-white
    worksheet; no student data ever reaches the server.
    After plans 31, 40, 41, 42, 43, 44, 52, 57, 62 and
    69; an audience bet, not a launch blocker.

62. [71-events-near-me.md](./71-events-near-me.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #30.**
    events near me: find history where you are standing
    (2026-12-04): one tap, one sentence, then the browser
    prompt; a PostGIS radius query (walking 1 km, neighbourhood
    5 km, driving 25 km) nearest first, with honest widening
    and a plan 60 coverage note in thin areas; coordinates
    live in memory for the session only, never stored,
    logged, or put in a URL. After plans 30, 36, 38, 40,
    42, 43, 44, 46, 57, 60, 64 and 68; before public
    launch; not a pilot blocker.

63. [72-change-notifications-webhooks.md](./72-change-notifications-webhooks.md) -
    **deferred (2026-12-21, plan 81 step 6): PR #29 closed, branch plan-72-change-notifications-webhooks kept.**
    change notifications: webhooks for API consumers
    (2026-12-05): five plan 37 event types, small payloads
    that point at the plan 59 API instead of a second copy
    of the data, Standard Webhooks HMAC signatures, per-
    endpoint BullMQ queues on the Svix retry schedule,
    disable after 5 days of failures, filtered
    subscriptions reusing the plan 30 query. After plans
    33, 34, 37, 43, 54, 59 and 62; before public launch;
    not a pilot blocker.

64. [73-whats-new-recently-added.md](./73-whats-new-recently-added.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #33.**
    what's new: recently added events
    (2026-12-06): /new lists first-published events
    newest first for the last 30 days, with a device-
    local new-since-your-last-visit marker, new-here
    slices reusing the plan 30 query, an RSS feed in the
    plan 56 shape, and a text New badge on pins and
    search results for 30 days. After plans 30, 31, 33,
    37, 38, 40, 43, 46, 56, 59, 60, 61 and 67; before
    public launch; not a pilot blocker.

65. [74-offline-map-pwa.md](./74-offline-map-pwa.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #26.**
    offline map: use the map with no signal
    (2026-12-07): installable PWA with a service
    worker, three caches with three strategies,
    explicit offline packs with size estimates,
    offline honesty on every cached view, queued
    corrections and suggestions synced on reconnect,
    and the PMTiles range-request rule. After plans
    30, 38, 40, 42, 43, 51, 59, 70 and 71; before
    public launch; not a pilot blocker.

66. [75-non-gregorian-calendars.md](./75-non-gregorian-calendars.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #31.**
    non-Gregorian calendars: Hijri, Hebrew, and
    Chinese lunar dates on the map
    (2026-12-08): store the original calendar and
    verbatim date, convert for timeline math with a
    named variant, show dual dates with the original
    first, and flag unconvertible dates to review
    instead of guessing. After plans 26, 32, 33,
    34, 37, 38, 40, 47, 58 and 62; before public
    launch; not a pilot blocker.

67. [76-citable-queries.md](./76-citable-queries.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #32.**
    citable queries: stored map views and searches
    with persistent identifiers
    (2026-12-09): store the executed query with its
    timestamp and result-set hash under a
    version-pinned /q/ permalink, re-executable
    against plan 37's version rows, with drift
    reported on verify. After plans 26, 30, 31,
    32, 37, 38, 43, 44, 54, 59, 62 and 67; before
    public launch; not a pilot blocker.

68. [77-event-version-history.md](./77-event-version-history.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #27.**
    history of this event: what changed, when, and
    why (2026-12-10): /events/<slug>/history lists
    plan 37 versions newest-first with change class
    and a one-sentence reason, compares any two
    versions field by field, links each version to
    its plan 62 ?v= permalink, merges relocate
    history with the relocation recorded, and
    tombstoned events keep their history visible.
    After plans 26, 32, 33, 37, 38, 39, 43, 44,
    48, 58, 59 and 62; before public launch; not
    a pilot blocker.

69. [78-print-and-pdf.md](./78-print-and-pdf.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #34.**
    print and PDF: a paper version of the map
    (2026-12-11): one print stylesheet for every
    page, the map printed as a static image with
    title, scale bar, legend, cursor date and
    print date plus the plan 40 semantic list
    below it, a plan 62 cite line, page URL and
    version id in the footer of every printed
    page, browser print-to-PDF as the PDF in v1,
    no server-side PDF generation. After plans
    32, 33, 37, 38, 40, 43, 44, 51, 58, 62, 63,
    64, 65, 66, 70 and 77; before public launch;
    not a pilot blocker.

70. [79-first-visit-onboarding.md](./79-first-visit-onboarding.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #25.**
    first visit: teach the map without a tour
    (2026-12-12): no welcome carousel or video;
    smart defaults land a first-time reader on
    a populated view, at most three just-in-time
    coach marks tied to visible controls, empty
    states that teach the next action, and an
    opt-in five-step tour that ends on an event;
    one versioned localStorage seen-state store
    shared by every surface, no accounts, no
    server table. After plans 30, 31, 38, 40, 41,
    42, 44, 47, 50, 52, 56, 61, 63, 64, 65, 66,
    67 and 68; before public launch; not a
    pilot blocker.

71. [80-calendar-feeds.md](./80-calendar-feeds.md) -
    **merged to main (2026-12-21, plan 81 step 4): PR #28.**
    calendar feeds: history in the reader's own
    calendar (2026-12-13): a subscribe-once
    webcal feed of the plan 56 day set recurring
    yearly, plus a one-event .ics download from
    every detail page; all-day dates only, stable
    UIDs with SEQUENCE bumps, emitted with the
    plan 54 snapshot, link-only stays link-only.
    After plans 26, 32, 33, 37, 38, 43, 44, 54,
    56, 58, 59, 62 and 75; before public launch;
    not a pilot blocker.

72. [81-landing-the-66-80-stack.md](./81-landing-the-66-80-stack.md) -
    landing the 66-80 stack: merge order, gates,
    and a freeze on new surface plans (2026-12-14):
    PR #21 merges first, PR #22 E2E failure triaged
    and labelled, James reviews plan 66, then 67-80
    drain bottom-up one PR at a time, each
    re-verified on its real base, with cut criteria
    decided in advance; plan 57 folds into plan 74;
    no new surface plans until the stack lands or
    is cut to a named remainder. Ahead of every
    other backlog step; plan 26 pilot proceeds in
    parallel.

73. [82-ask-the-history-book.md](./82-ask-the-history-book.md) -
    ask the history book: interactive questions,
    answers that move the map (2026-12-20, at
    James's request): a conversational Q&A over
    the corpus on plan 14's anchors and segment
    embeddings, settling plan 14 open question 2
    toward conversational with a structured
    context summary capping per-turn cost;
    streaming chapter-like answers whose inline
    citations deep-link to the exact source page,
    and whose map/timeline actions may only
    reference retrieved event, place, and person
    ids, validated server-side so the model
    cannot invent coordinates or events; starter
    questions generated from plan 60 coverage and
    verified answerable, coverage notes and a
    designed abstention shape when the corpus is
    thin, ask-about-this entry points from event,
    person, place, topic, and year pages and the
    map viewport, saved/shareable conversations
    and cite-this-answer on the plan 76/62
    patterns, golden/abstention/follow-up eval
    sets as the launch gate. After plans 12, 14,
    26, 27, 29, 30, 31, 37, 39, 43 and 44, and
    after the plan 81 stack lands or is cut; a
    bigger feature, not a pilot blocker, and not
    launchable on today's one-source corpus.

74. [83-auth-and-preview-gating.md](./83-auth-and-preview-gating.md) -
    auth and preview gating: login for the map,
    preview events for everyone else
    (2026-12-20, at James's decision, queued
    for the weekly batched plan push):
    everything behind login except a preview
    set of events, answering plan 82 question
    153 - /ask is login-gated, not public and
    not API-key-gated. Three tiers (preview,
    gated, exempt token-scoped) reconciled
    surface by surface against the plans
    written for a public no-accounts product:
    preview is a property of content enforced
    in the query layer, stratified selection
    of 200-500 full-content events carrying
    all discoverability since gated pages are
    not indexable, stub treatment for gated
    front-door pages and shared links, canned
    demo answers instead of anonymous model
    spend, scoped revocable tokens for feeds,
    embeds, API keys and classroom lesson
    links, accounts replacing the plan 52/61
    anonymous owner tokens with claim-on-
    signup migration, per-account quotas,
    Auth0 chosen Dec 20 (PR #39, verified-email
    allowlist, login off until env vars set) over Auth.js,
    Clerk, Supabase Auth and Cognito with
    the provider as James's call. Sequenced
    auth shell first, gate switched on only
    after preview machinery and the gating
    matrix are green; rewrites the plan 45
    launch gate.

> **Groq cannot embed, and Bedrock is not in the default region.** Groq exposes no embedding
> models at all, so 12 adds AWS Bedrock alongside it — and the account's configured region
> (`us-west-1`) carries only one embedding model against us-west-2's five. Both verified
> live; see 12.

> **The pipeline shipped as six stages, not four.** `fetch` split into
> `fetch` → `extract-text`, and `validate` was added between extraction and publishing.
> Phases 07–09 above describe the four-stage shape and are kept as the reasoning that led
> here; `CLAUDE.md` describes what actually runs.

## Locked decisions

Do not relitigate without discussion.

- **Monorepo tooling: npm workspaces, with Nx as a package-based task runner.** Nx does _not_
  own any build — every target is a plain `package.json` script, and `vercel.json` pins
  `installCommand`/`buildCommand` so Vercel's monorepo detection can never reroute the web
  build through Nx. Rationale and the alternative considered are in
  [01-monorepo.md](./01-monorepo.md).
- **The web app stays the root package.** It is not moved to `apps/web`. That relocation would
  require flipping the Vercel project's Root Directory setting, which is project-wide rather
  than per-branch — so the PR preview would fail and production would break between merge and
  the dashboard change. The monorepo goal (one repo, many deployables) is met without it.
- **Queue: BullMQ + Redis**, with deterministic content-derived job IDs as the queue-layer
  idempotency mechanism. Same rationale as State Affairs — the scheduler's state lives in
  Redis, so it survives a restart of whichever worker registered it.
- **Database: the Postgres this repo already has.** `docker-compose.yml` already runs
  PostGIS + Martin, and `lib/postgres-storage.ts` already reads map data from it. Ingestion
  writes into the _same_ database, adding its own tables. No second datastore, and no API hop
  between the workers and the map.
- **ORM: TypeORM, for both entities and migrations.** No Prisma — the State Affairs
  Prisma-schema-plus-hand-mirrored-entities split is not carried over. One tool owns the
  `ingest_*` tables. `synchronize` stays `false` in every environment. See
  [03-database-layer.md](./03-database-layer.md).
- ~~**No object storage.**~~ **Reversed.** The original reasoning — `fetch` produces tens of
  KB of text, so a Postgres column suffices — held only while text extraction lived inside
  `fetch`. Once the two split, keeping the original bytes is what makes re-extraction
  possible without re-downloading, and cleaning rules change constantly. MinIO/S3 now holds
  originals and text artifacts; `StorageService`/`STORAGE_SERVICE` exists. The preference did
  not change, the reasoning did. Retaining the artifacts is also what makes
  [14-source-retrieval-and-rag.md](./14-source-retrieval-and-rag.md) possible at all.
- **Extraction runs behind an `ExtractionEngine` interface and an `EXTRACTION_ENGINE` DI
  token**, so the engine is swappable without touching the worker, the queue contract, or
  storage. **The engine shipped as Groq** (`openai/gpt-oss-120b`), not the Claude API as
  phase 8 assumed — the interface is what was locked, and it did its job. Measured findings
  in `CLAUDE.md` ("Groq, measured"). Groq exposes **no embedding models**, which is why
  [12-embeddings-and-bedrock.md](./12-embeddings-and-bedrock.md) adds Bedrock beside it
  rather than replacing it.
- **Shared types live in `packages/domain`**, imported by both the web app and the workers.
  The two must not drift on what a `HistoricalEvent` is.
- **The workers do not run on Vercel.** They are long-lived processes holding Redis
  connections; Vercel functions are neither. See [10-deployment.md](./10-deployment.md).

## Correction to CLAUDE.md

`CLAUDE.md` describes `/api/parse` as "AI parse (Claude API via `/api/parse`)". It is not —
`app/api/parse/route.ts` calls `parseDocument()` from
`app/map/import/services/processing-service.ts`, which runs the local `regex` and `structured`
parsers. **There is no Claude API call anywhere in the repo today**, and no `@anthropic-ai/sdk`
dependency. Phase 8 introduces the first one. Worth fixing in `CLAUDE.md` whenever that file
is next touched.