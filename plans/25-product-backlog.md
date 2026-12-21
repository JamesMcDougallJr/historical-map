# Product backlog - next steps and bug fixes

Standing backlog of candidate product steps and bug fixes for historical-map,
maintained by the daily research loop. Coding agents: pick the top unclaimed
item; note your branch in the item when you start so two agents don't collide.

## What's there today

- The map at `/map` serves **44 hand-curated events across 34 locations from one
  source** (`utah-historical`, seeded from `data/map-data.json`). Everything was
  entered by hand or pasted through `/map/import`.
- Plans 01-24 design the ingestion engine (detect -> fetch -> extract -> publish)
  that replaces manual entry - a port of the State Affairs video pipeline.
- Latest on main (Dec 20): plan 82 added (ask the history book: interactive questions, answers that move the map - conversational Q&A over the corpus on plan 14's anchors and segment embeddings, streaming chapter-like answers with inline citations to the exact source page, map/timeline actions restricted to retrieved ids and validated server-side, coverage-grounded starter questions, designed abstentions with coverage notes, ask-about-this entry points, saved/shareable conversations and cite-this-answer, eval sets as the launch gate; after plans 12, 14, 26, 27, 29, 30, 31, 37, 39, 43 and 44 and the plan 81 stack, a bigger feature, not a pilot blocker, not launchable on today's one-source corpus) and plan 80 added (calendar feeds: history in the reader's own calendar - a subscribe-once webcal feed of the plan 56 day set recurring yearly, plus a one-event .ics download from every detail page; all-day dates only, stable UIDs with SEQUENCE bumps, emitted with the plan 54 snapshot, link-only stays link-only; after plans 26, 32, 33, 37, 38, 43, 44, 54, 56, 58, 59, 62 and 75, before public launch, not a pilot blocker) and plan 79 added (first visit: teach the map without a tour - no welcome carousel or video; smart defaults land a first-time reader on a populated view, at most three just-in-time coach marks tied to visible controls, empty states that teach the next action, and an opt-in five-step tour that ends on an event; one versioned localStorage seen-state store shared by every surface, no accounts, no server table; after plans 30, 31, 38, 40, 41, 42, 44, 47, 50, 52, 56, 61, 63, 64, 65, 66, 67 and 68, before public launch, not a pilot blocker) and plan 78 added (print and PDF: a paper version of the map - one print stylesheet for every page, the map printed as a static image with title, scale bar, legend, cursor date and print date plus the plan 40 semantic list below it, a plan 62 cite line, page URL and version id in the footer of every printed page, browser print-to-PDF as the PDF in v1, no server-side PDF generation; after plans 32, 33, 37, 38, 40, 43, 44, 51, 58, 62, 63, 64, 65, 66, 70 and 77, before public launch, not a pilot blocker) and plan 77 added (history of this event: what changed, when, and why - /events/<slug>/history lists plan 37 versions newest-first with change class and a one-sentence reason, compares any two versions field by field, links each version to its plan 62 ?v= permalink, merges relocate history with the relocation recorded, and tombstoned events keep their history visible; after plans 26, 32, 33, 37, 38, 39, 43, 44, 48, 58, 59 and 62, before public launch, not a pilot blocker) and plan 76 added (citable queries: stored map views and searches with persistent identifiers - store the executed query with its timestamp and result-set hash under a version-pinned /q/ permalink, re-executable against plan 37's version rows, with drift reported on verify; after plans 26, 30, 31, 32, 37, 38, 43, 44, 54, 59, 62 and 67, before public launch, not a pilot blocker) and plan 75 added (non-Gregorian calendars: Hijri, Hebrew, and Chinese lunar dates on the map - store the original calendar and verbatim date, convert for timeline math with a named variant, show dual dates with the original first, and flag unconvertible dates to review instead of guessing; after plans 26, 32, 33, 34, 37, 38, 40, 47, 58 and 62, before public launch, not a pilot blocker) and plan 74 added (offline map: use the map with no signal - installable PWA with a service worker, three caches with three strategies, explicit offline packs with size estimates, offline honesty on every cached view, queued corrections and suggestions synced on reconnect, and the PMTiles range-request rule; after plans 30, 38, 40, 42, 43, 51, 59, 70 and 71, before public launch, not a pilot blocker) and plan 73 added (what's new: recently added events - /new lists first-published events newest first for the last 30 days, device-local new-since-your-last-visit marker, new-here slices reusing the plan 30 query, RSS feed in the plan 56 shape, text New badge on pins and search results for 30 days; after plans 30, 31, 33, 37, 38, 40, 43, 46, 56, 59, 60, 61 and 67, before public launch, not a pilot blocker) and plan 72 added (change notifications: webhooks for API consumers - five plan 37 event types, small payloads that point at the plan 59 API, Standard Webhooks HMAC signatures, per-endpoint queues on the Svix retry schedule, disable after 5 days of failures, filtered subscriptions reusing the plan 30 query; after plans 33, 34, 37, 43, 54, 59 and 62, before public launch, not a pilot blocker) and plan 71 added (events near me: find history where you are standing - one tap, one sentence, then the browser prompt; a PostGIS radius query nearest first with honest widening and a plan 60 coverage note in thin areas; coordinates live in memory for the session only, never stored, logged, or put in a URL; after plans 30, 36, 38, 40, 42, 43, 44, 46, 57, 60, 64 and 68, before public launch, not a pilot blocker) and plan 70 added (classroom and educator mode: lesson-ready map views for teachers, no student accounts - a lesson is a plan 52 collection plus a plan 41 journey plus teacher fields, with a teacher link and a locked student link, one prompt question per stop answered device-local only, and a printable black-and-white worksheet; no student data ever reaches the server; after plans 31, 40, 41, 42, 43, 44, 52, 57, 62 and 69, an audience bet, not a launch blocker) and plan 69 added (compare mode: two dates side by side on one screen - two synced panes sharing one viewport, one cursor date each from plan 50, per-pane plan 51 base maps, a what-changed list as the accessible form of the comparison, both dates in the plan 31 share link, stacked panes on narrow screens; after plans 30, 31, 32, 40, 42, 43, 44, 50 and 51, before public launch, not a pilot blocker) and plan 68 added (search autocomplete and query assistance: typeahead suggestions, did-you-mean recovery, and recent searches - one /api/search/suggest endpoint with query-suggestion and direct-match sections, prefix first then trigram over plan 20 indexes, APG combobox keyboard behaviour, did-you-mean on zero results, device-local recent searches; after plans 19, 20, 21, 32, 40, 42, 43, 44, 46, 47, 63, 64, 65 and 66, before public launch, not a pilot blocker) and plan 67 added (search discoverability: segmented sitemaps, honest structured data, and a crawlable link graph for the front-door pages - one child sitemap per page family via Next.js generateSitemaps(), truthful lastmod from the plan 54 snapshot, no schema.org/Event for historical events, CI orphan check within six clicks of home, generated robots.txt and canonicals; after plans 26, 32, 33, 37, 38, 40, 43, 44, 46, 47, 51, 54, 56, 58, 59, 60, 61, 62, 63, 64, 65 and 66, before public launch, not a pilot blocker) and plan 66 added (year pages: a front door for every year the map covers - /years/<year> pages as computed views over published events, people, and topics, with a chronological timeline, map, born and died lists, key topics, and prev/next navigation; five-event gate with 301 rollup to decade, century, and millennium pages; AD 999, 1700 BCE, and 4000 BCE depth cutoffs; no year 0; circa events in an "around this year" section, never pinned to 1 January; snapshot-pinned cite panel under plan 62; no new table; after plans 26, 32, 33, 37, 38, 40, 41, 44, 46, 47, 48, 51, 56, 58, 60, 61, 62, 63, 64 and 65, before public launch, not a pilot blocker) and plan 65 added (topic hub pages: a front door for every subject the map covers - /topics/<slug> pages for editorial subjects with a scope statement of at most two sentences plus the membership rule stated on the page, map and chronological timeline of the topic's events, key people and key places, subtopics and related topics from sourced statements, plan 58 How-we-know block, plan 62 cite panel and plan 61 follow button; membership by sourced statement or editorial override with a review item, never by keyword or category import; five-event gate; after plans 26, 32, 33, 37, 38, 41, 46, 47, 48, 49, 51, 52, 58, 60, 61, 62, 63 and 64, before public launch, not a pilot blocker) and plan 64 added (place detail pages: where it happened, and what it was called then - /places/<slug> pages for places in published events with name history with timespans and evolved-from relationships as a timeline, location history with validity timespans against plan 51 period boundaries, chronological event list, born-here and died-here people from plan 63, related places from sourced part-of and succession statements, plan 58 How-we-know block and plan 62 cite panel; renames are one page, distinct same-name places get disambiguated slugs or go to the plan 34 review queue; after plans 26, 32, 33, 36, 37, 38, 46, 47, 48, 49, 51, 58, 60, 62 and 63, before public launch, not a pilot blocker) and plan 63 added (person detail pages: who was there, and what they did - /people/<slug> pages for participants in published events with lifespan display string, occupations, P18 portrait, chronological participant event list with role labels, birth/death places plus events on one map, related people from shared events and sourced family statements only, plan 58 How-we-know block and plan 62 cite panel; living people get no page in v1 and name collisions go to the plan 34 review queue; after plans 22, 26, 32, 33, 37, 38, 46, 47, 48, 49, 58 and 62, before public launch, not a pilot blocker) and plan 62 added (cite this event: version-pinned citations for readers and researchers - one CSL-JSON record per event version rendered by citation-js into Chicago, MLA, APA, BibTeX and CSL-JSON on the plan 38 detail page, permanent link /events/<slug>?v=<version-id> resolving to the exact plan 37 version row, merged events follow the 301 with a note and tombstoned events keep a 410 page that still shows the citation, underlying sources cited separately with link-only Britannica staying link-only, no DOI minting in v1; after plans 32, 33, 37, 38 and 58, before public launch, not a pilot blocker) and plan 61 added (follow a place or period: watch alerts when the map gains events you care about - a follow is a stored plan 30 query in four shapes, in-app feed with unread markers, per-follow token-authenticated RSS/Atom feed, weekly email digest capped at ten events with a re-arm rule and one-year default expiry, no web push and no per-event email in v1, no accounts inheriting plan 52's anonymous owner token with OPML export, follows as plan 44's strongest demand signal feeding plan 29 source decisions; after the plan 26 pilot, plans 30, 32, 37, 44, 52, 56 and 60, before public launch, not a pilot blocker) and plan 60 added (coverage and gaps: show where the map is thin - H3 hexbin place view at resolution 2 world and 5 city with density per unit area never raw counts, per-century coverage ratios against the pilot's own source-query baselines, modern-country table labelled as such with band mix and image coverage, public /coverage page with honest empty states, internal feed pairing gaps with plan 44 zero-result demand for plan 29 source decisions, coverage block in plan 54 snapshots and GET /v1/coverage under plan 59; after the plan 26 pilot, plans 30, 32, 36, 43, 44, 46 and 51, before public launch, not a pilot blocker) and plan 59 added (public read API: let other people build on the map - read-only v1, five endpoints, cursor pagination, prefixed hm_live_ / hm_test_ keys shown once and revocable self-serve, one error shape with 429 + Retry-After and X-RateLimit-* headers, URI versioning with a six-month Sunset floor, OpenAPI-first spec, licence and attribution travelling with every row, link-only Britannica rows staying link-only, 451 for records whose source terms forbid redistribution, no writes, no OAuth, no GraphQL, no SDKs, no SLA in v1; lands after the plan 26 pilot, plans 38, 33, 43 and 44, before public launch, not a pilot blocker) and plan 58 added (confidence and provenance display: show readers what the map knows and how sure it is - per-field certainty labels computed from plan 32 date signals and plan 36 place bands, the plan 32 display string as the only reader-facing date, a How we know block on plan 38 detail pages with date/place basis and source anchors, disagreements shown side by side, public needs-a-source flags feeding plans 39 and 53, no numeric percentages to readers, labels by text plus shape never color alone; lands with the plan 26 pilot, before public launch, not a pilot blocker) and plan 57 added (offline map experience: the map that works with no signal - Workbox service worker with CacheFirst tiles and NetworkFirst API, precached app shell plus manifest, IndexedDB for last-viewed event windows and collections, explicit save-this-area downloads with size estimates and caps, honest stale labelling, PMTiles never in the precache, tile source must allow caching, read-only offline in v1; after plans 30, 42, 43, 51 and 52 and the pilot's first published set, before public launch, not a plan 26 pilot blocker) and plan 56 added (on this day: a daily view of what happened on this date - /today and /today/MM-DD over published rows, month/day query with plan 46 bands ranking the day, top 10 with show-all, year-only and circa dates excluded, births/deaths out of v1, reader-local today with server-UTC fallback, dated URLs as the shareable form, RSS feed as the no-account daily delivery, no email digest or quiz in v1, February 29 rule, monthly coverage check against the Wikipedia on-this-day feed; after the plan 26 pilot's first published set and plans 30, 32, 38, 40, 43, 44, 46 and 48, before public launch, not a plan 26 pilot blocker) and plan 55 added (embeddable map widget: put the live map on any site - a chrome-less /embed route reusing plan 31's share-state params, a copy-paste plain-iframe snippet from the Share panel with no key and no account, a mandatory non-removable attribution bar with an escape link to the full map, event clicks opening plan 38 detail pages in a new tab, embed traffic under plan 43 limits and counted by Referer under plan 44, noindex on the embed route; after plans 30, 31, 38, 40, 42, 43 and 44, before public launch, not a plan 26 pilot blocker) and plan 54 added (data export: downloadable datasets for readers and researchers - a current-view export as GeoJSON + CSV from plan 30's viewport + time-window query with a 10,000-row cap, and a monthly immutable full snapshot on S3 with a Frictionless datapackage.json manifest, per-row sources and licenses, a file-level license equal to the most restrictive row, link-only Britannica rows staying link-only, tombstoned and unpublished rows never exported; after plans 30, 33 and 37, before public launch, not a plan 26 pilot blocker) and plan 53 added (reader event suggestions: missing-event submissions - anonymous in v1 with an optional contact email and a status token, evidence as links only with at least one source link required, one plan 34 review item per suggestion, approved suggestions enter the plan 26 pipeline as a manual detect and never publish directly, rejected suggestions resolved with a fixed-list reason; answers backlog question 29, after plans 39 and 44, before public launch, not a plan 26 pilot blocker) and plan 52 added (saved collections: reader-curated sets of events - device-local lists in v1, server-stored collections shareable by link in v2 with an anonymous owner token as the only credential and no accounts, private by default with no public directory, member notes that never become event text, and plan 37 lifecycle handling so merged members resolve and tombstoned members show as removed; after plans 30, 31, 32, 37, 38, 40, 41, 42, 46 and 48, before public launch, not a plan 26 pilot blocker) and plan 51 added (historical base maps: period-appropriate boundaries and map layers - an OpenHistoricalMap boundary overlay filtered by the plan 30 / plan 50 cursor date on start_decdate / end_decdate, with a date-labelled toggle and an honest empty state where OHM has no coverage, a full OHM basemap swap as tier 2 gated on a bridge spike and measured coverage, and curated Allmaps georeferenced sheets as a later tier; after plans 29, 30, 32, 40 and 50, before public launch, not a plan 26 pilot blocker) and plan 50 added (temporal playback: play history forward on the map - a moving cursor date shared with plan 30's timeline, play/pause, step-to-next-event, years-per-second vs events-per-second speeds, new-event pulse on already-loaded features with no fetch per frame, pause at the loaded window's edge, no autoplay ever, reduced-motion keeps playback usable without pulses, shared links open paused at the start year; after plans 30, 32 and 40, before public launch, not a plan 26 pilot blocker) and plan 49 added (event relationships: causes, effects, sequence, and part-of links from Wikidata - sourced statements only, causal claims publish only with a reference, sequence never shown as causation, derived part-of kept separate from curated hierarchies, shared participants/places as computed weaker links; lands with the plan 26 pilot, before plan 29 source #3) and plan 48 added (event media: images from Wikimedia Commons - one hero image per event from Wikidata P18, downloaded to S3 at publish time and never hotlinked, licence snapshot and TASL caption stored with the event, relevance measured by a pilot audit sample with reader image-wrong reports to the review queue, imageless events a normal state; lands with the plan 26 pilot, before plan 29 source #3) and plan 47 added (multilingual events and interface language: language-keyed labels with a Wikidata-style fallback chain, GeoNames alternate names as the multilingual place-name tier, Julian calendar-model normalisation to proleptic Gregorian with the original calendar kept for display, next-intl locale routing with hreflang on detail pages, no machine translation of event content in v1; lands with the plan 26 pilot, before plan 29 source #3) and plan 46 added (event selection and notability policy: a versioned per-source class whitelist with measured volumes, significance signals - sitelink count, reference presence, English article, date precision - stored as a high / standard / minor band, thresholds set from the pilot's measured histograms, highest-band cluster representative and a minor-events toggle at low zoom; lands with the plan 26 pilot, before plan 29 source #3) and plan 45 added (public launch readiness and go-live runbook: the launch gate with evidence per item, the release sequence with migrations before code, Vercel rollback plus plan 37 data rollback, the launch-day runbook, and the post-launch week; the last plan before the public launch, not a plan 26 pilot blocker) and plan 44 added (product analytics and the search-intelligence loop: cookieless aggregate web analytics plus a server-side search/event log, with a weekly zero-result review that ranks reader demand into the next source-expansion pass; sequenced before any public launch, not a plan 26 pilot blocker) and plan 43 added (public read surface: rate limiting, caching, and abuse protection before launch - per-endpoint limits, CDN caching with purge on publish, per-query semantic-search result caching, and a transaction-mode pooler in front of RDS; sequenced before any public launch, not a plan 26 pilot blocker) and plan 42 added (mobile map experience: touch-first map with a non-modal bottom sheet replacing the popup on small screens, OpenLayers gesture defaults configured, 44pt touch targets, compact timeline, sequenced after plans 30, 31, 38, 40 and 41 and before any public launch) and plan 41 added (sequence journeys: guided tours through PR #12's event groups as /map?sequence=<id>&step=<n> state, numbered pins, dashed order line labelled as order not a travelled route, plan 40's semantic list as the journey player) and plan 40 added (accessible map experience: a keyboard-operable, escapable OpenLayers map plus a semantic event list as its text equivalent, meaning carried by shape and text never color alone, reduced-motion handling, sequenced after plans 30 and 38 and not a pilot blocker) and plan 39 added (reader corrections: a public report-an-error form on the detail page, routed into the plan 34 review queue as one item per distinct correction, never auto-published, approved corrections applied through plan 37 with a manual-override flag, submitter prose never published) and plan 38 added (event detail pages and search indexing: one server-rendered page per published event at /events/<slug>, stable slugs with slug history, JSON-LD without rich-result chasing, sitemap and robots from the database, merged 301 / split disambiguation / tombstoned 410 / unknown 404, curated-seed pages noindex until retirement) and plan 37 added (post-publish lifecycle: per-source change detection, scoped re-publish, SCD2-lite versions, tombstones, unmerge/split procedure, manual-override preservation) and plan 36 added (geoparsing and place disambiguation for the publish stage: five-step resolution cascade, containment + temporal-validity scoring, confidence bands with abstain path, gold-set eval) and plan 35 added (repair the real-backend E2E
  suite and make it a merge gate: triage the red-since-Oct-19 suite with a
  PR #19 bisect before touching anything, fix the proven cause, give the
  suite its own test database so local runs stop truncating the dev
  database, split the CI job, quarantine flaky specs with a 14-day expiry,
  required check only after a green streak) and plan 34 (pipeline
  observability and publish review queue: Bull Board admin, DLQs with
  replay, durable review queue with fingerprint-verified approval, alerts,
  LLM cost ledger) and plan 33 (source licensing and attribution:
  adapter license declarations, publish gate, merged-event attribution union,
  popup Sources line and /sources page) and plan 32 (fuzzy dates: EDTF Level 1 date
  model with strict bounds and display string; Wikidata precision/circa
  mapping; fuzzy events as timeline spans) and plan 31 (shareable map state:
  deep links for viewport, timeline window, search, selected event) and plan 30
  (map UX at scale: OpenLayers clustering, density-aware zoom/default view,
  timeline semantic zoom, viewport + time-window fetching gated on e2e-real
  going green); plan 29 (source expansion pass, dedup settled as Jev pairwise
  judging 2026-10-23) and plan 28 (Britannica link-only adapter) and plan 26
  (Wikidata pilot, GLOBAL) on deck;
  PR #20 (search) and PR #12 (event sequences) still open; zero open issues.
- Stack 66-80 landed (2026-12-21, plan 81): plans 66-71 and 73-80 merged to main and live on Vercel; plan 72 (webhooks) deferred, branch kept. Stand-ins left on main carry dated TODOs naming plan 77 (plan 76 fingerprint). Not yet in the segmented sitemaps: /near and /calendars. The plan 81 freeze on new surface plans holds until James lifts it.

- Dec 21 follow-through on main: BCE dates fixed end to end (PRs #54-#58,
  #61-#63: Postgres BC storage, signed-year compare in `lib/years.ts`,
  popup grouping, timeline labels - astronomical numbering, no year 0
  shown), map rebuilds keep overlays/home/group lines (#60), middleware
  429 is JSON so rate limits stop reading as lost connections (#59),
  and CI now runs the type check plus all 14 `scripts/verify-*.ts` on
  every PR and push to main (#55). Plan 36's geoparsing refinement
  (WHG reconcile contract) is on main. Plan 83 (auth and preview
  gating) is queued for the weekly batched push; see step 58.

## Bug fixes (triage first)

1. **Real-backend E2E suite red on main.** Observed Oct 19: the mocked E2E suite
   passes, the `e2e-real` suite fails after PR #19 (the S3 production-document
   change). Suspect the S3 change - not yet proven; plan 35 step 0 bisects
   it before any fix. Repro: run the `e2e-real` suite against main.
   Fix before it rots - a red real-backend suite masks every later regression.
   Plan 35 owns the fix and the merge-gate flip.

## Product steps (ranked)

1. **Land the second source.** Wikidata pilot (plan 26), GLOBAL scope, is the
   named second source - it validates detect -> fetch -> extract -> validate ->
   publish end to end. The one-file-per-source `SourceAdapter` design should
   make this the proof point, not another infra plan.
2. **Map UX at scale (plan 30).** The Oct 19 commit moved the timeline and the
   map now opens on the whole world (Oct 14). With 44 events the map is
   navigable; at 4,400 it won't be - plan 30 covers clustering, density-aware
   zoom/default view, timeline semantic zoom, and viewport + time-window
   fetching (gated on e2e-real going green).
3. **Britannica "On This Day" link-only adapter (plan 28).** Editorial curation
   as a link layer: date + short factual identifier + link back, never the
   text. Pending James's call on coordinate enrichment via Wikidata matching.
4. **Retire the curated seed.** Once plan 26's spot-check passes, the 44 curated
   rows leave `data/map-data.json` (keep a snapshot as a test fixture only).
   Standing directive from James (2026-10-20) - do not re-propose keeping them.
5. **Geocoder: evaluate HistGeocoder as a temporal tier.** Confirmed live
   2026-10-22 at histgeocoder.app: Postgres-native, `valid_from`/`valid_to`
   ("did this place exist in 1906"), GNIS public-domain + GeoNames CC BY +
   Wikidata CC0 with the OSM layer switchable off. For the text sources, after
   plan 26 proves the pipeline.
6. **Source #3 and the dedup story (plan 29).** Muffinlabs Today-in-History API
   (keyless JSON, daily refresh, CC BY-SA via Wikipedia) is the named third
   source - it forces the first real geoparsing test since it ships no
   coordinates. Before its overlap analysis runs, the dedup path is
   settled (2026-10-23): deterministic blocking plus Jev pairwise judging
   inside plan 13's vector + judge fusion, per plan 11's
   `JEV_PUBLISH_DEDUP_ENABLED` design. OpenHistoricalMap (CC0) lands as a
   boundary/historical-geography
   layer, not an event adapter; GDELT 2.0 stays deferred (post-1979 news
   coding, needs its own CAMEO mapping).
7. **Shareable map state (plan 31).** Deep links for viewport, timeline window,
   search query, and selected event (popup). URL is the single restorable
   state via replaceState + popstate; merged/deleted event ids degrade to the
   described view instead of erroring. Open Graph event previews as a stretch.

8. **Fuzzy dates (plan 32).** No source ships clean day-precision dates, so
   events get an EDTF Level 1 string plus strict start/end bounds plus a
   display string ("circa 1850", "Spring 1850") instead of a coerced fake
   day. Lands with the plan 26 pilot: its adapter implements the Wikidata
   precision/circa/earliest/latest mapping table, dedup blocking switches
   to interval overlap, and plan 30's timeline renders fuzzy events as
   spans with distinct uncertain markers.

9. **Source licensing and attribution (plan 33).** Every adapter declares
   its license at the boundary (Wikidata CC0, GeoNames CC BY 4.0, OHM
   CC0 with per-element exceptions, Muffinlabs CC BY-SA, Britannica
   link-only with no grant); publish rejects undeclared licenses to the
   review queue; merged events carry the union of attributions; popups
   get a Sources line and the map gets a /sources page. Lands with the
   plan 26 pilot.

10. **Pipeline observability and publish review queue (plan 34).**
    Bull Board admin on the ingest service (auth-gated, truncated
    payloads), per-stage dead-letter queues with a replay script,
    a durable Postgres review queue for everything publish refuses
    to auto-approve (plan 33 license rejects, Jev uncertain band)
    with flagged-field highlighting, source anchors, batch-by-reason
    review, and fingerprint-verified approval; alert thresholds for
    backlog, failures, stalls, silent sources, and review age; a
    per-source LLM cost ledger. The review queue must exist before
    the plan 26 pilot publishes anything.

11. **Repair the real-backend E2E suite; make it a merge gate (plan 35).**
    Triage first (read the latest e2e.yml run, bisect PR #19), fix the
    proven cause in the smallest diff, give the suite an isolated test
    database (Martin's DATABASE_URL is currently hardcoded to the dev
    database, so the E2E_POSTGRES_URL override cannot deliver isolation
    today), split the CI job so failures name their suite, upload
    failure artifacts, quarantine intermittent specs with a 14-day
    expiry (deterministic failures never quarantined), and flip the
    real suite to a required check only after a green streak. Closes
    bug fix #1 and open question 3, and unblocks plan 30's gate.

12. **Geoparsing and place disambiguation (plan 36).** Plan 09 says
    "geocode, dedupe, write" but no plan owned how a free-text place
    name becomes coordinates. Plan 36 fills it in: structured
    pass-through, local gazetteer cache with variant/historical names
    and valid_from/valid_to, WHG reconciliation (handling its 451-on-fetch
    quirk), public Nominatim only at 1 req/s as a last resort, and an
    LLM proposer that never supplies coordinates directly. Scoring ranks
    containment and temporal validity ahead of prominence; uncertain
    cases go to plan 34's review queue and hopeless cases publish no
    pin at all. Lands with the plan 26 pilot; required before plan 29
    source #3 (Muffinlabs ships no coordinates) publishes.

13. **Post-publish lifecycle (plan 37).** No plan owned what happens
    after publish, and sources are living documents. Plan 37 adds
    per-source change detection (Wikidata lastrevid sweep, Muffinlabs
    hash diff, Britannica existence check that stays link-only, book
    file hashes), a 7-day settle rule with three deferrals before
    review, scoped re-publish by change class, SCD2-lite version rows
    and tombstones instead of hard deletes, an unmerge/split procedure
    that never re-merges a recorded split pair automatically, and
    manual-override preservation through the plan 34 review queue.
    The curated-seed retirement runs through it as
    tombstone-then-purge (or immediate purge, per James's call).
    Lands with the plan 26 pilot.

14. **Event detail pages and search indexing (plan 38).** Plan 31
    gives the map shareable URLs but no page behind them, and a
    client-rendered map's popup text is invisible to search engines
    and AI crawlers. Plan 38 adds one server-rendered page per
    published event at /events/<slug> (stable slugs, slug history,
    one-hop redirects), rendered from the same Postgres the map
    reads, with per-page metadata, schema.org/Event JSON-LD that
    never claims more precision than the visible plan 32 date
    display, a sitemap listing only canonical published URLs with
    real lastModified values, and lifecycle states as HTTP statuses
    (merged 301, split disambiguation page, tombstoned 410, unknown
    404). Curated-seed pages stay noindex until retirement so no
    search equity builds on pages slated for purge. Lands with the
    plan 26 pilot, after plans 31 and 37; not a pilot blocker.

15. **Reader corrections (plan 39).** Plan 37 deferred a public
    report-an-error flow; plan 39 is that decision. A form on
    the plan 38 detail page (wrong date, wrong place/pin, wrong
    title/description, duplicate, missing event, inappropriate
    content, other), anonymous in v1, evidence as links only
    (never pasted source text), routed into plan 34's
    /admin/review queue as one ingest_review_items row per
    distinct correction with reason READER_CORRECTION.
    Reports never change a published event, never create a
    public URL, and never enter the sitemap; approved
    corrections apply through plan 37 (version row,
    manual-override flag, scoped plan 32 date or plan 36 place
    re-mapping), and submitter prose is never published as
    event text. Abuse controls: honeypot, hashed-IP rate
    limits, shape limits, no CAPTCHA in v1.

16. **Accessible map experience (plan 40).** No plan owned using
    the map itself by keyboard or screen reader: plan 30 owns map
    behaviour at scale, plan 38 owns the detail page, plan 39 owns
    reporting an error from it. Plan 40 adds a focusable,
    escapable map container (tabindex 0, arrow-key pan, +/-
    zoom, Escape returns focus, skip-map link), a semantic event
    list as the map's text equivalent reusing plan 30's viewport
    + time-window query (clusters expand to individual entries,
    list and pins in sync, one debounced aria-live summary per
    settled view change), meaning by shape and text never color
    alone (settling plan 32 open question 6 on the shape side),
    and prefers-reduced-motion handling. Sequenced after plans
    30 and 38; not a plan 26 pilot blocker; before any public
    launch or SEO push plan 38 enables.

17. **Sequence journeys (plan 41).** No plan owned following a
    sequence: PR #12 builds event groups and the popup only names
    them ("Part of: <sequence>"). Plan 41 turns a group into a
    guided tour on the same map - steps in chronological order
    (plan 32 start bound, PR #12 member order on ties), numbered
    pins, a dashed order line labelled as order not a travelled
    route, plan 31 share links (`sequence` + `step` params),
    unlocated steps kept in the list and merged/tombstoned steps
    degraded per plan 37, and plan 40's semantic list as the
    journey player. No new tables, no authoring UI, no routing
    engine. Hard prerequisite: PR #12 merges first; sequenced
    after plan 38; not a plan 26 pilot blocker.

18. **Mobile map experience (plan 42).** No plan owned the map on a
    phone: plans 30, 31, 38, 40 and 41 all assume a desktop-shaped
    viewport. Plan 42 configures the OpenLayers gesture defaults
    (pinch-rotate off, pin selection on `singleclick`), replaces the
    anchored popup with a non-modal bottom sheet (peek/half/full
    detents, map stays interactive behind it) below the breakpoint,
    sizes every control to 44pt, collapses plan 30's timeline to a
    compact strip, and makes plan 41's journey player the sheet's
    step list on small screens. Sequenced after plans 30, 31, 38, 40
    and 41; before any public launch or SEO push; not a plan 26 pilot
    blocker.

19. **Public read surface protection (plan 43).** No plan owned what
    happens when the public actually arrives: no rate limit on any
    read endpoint, no cached response, nothing between a traffic
    spike and production RDS. Plan 43 adds per-endpoint limits
    (Upstash sliding window in code, Vercel WAF rules where the plan
    tier allows), CDN caching with s-maxage and
    stale-while-revalidate plus purge on publish, per-query result
    caching for semantic search (the Bedrock-embedding endpoint),
    and a transaction-mode pooler (RDS Proxy first choice) in front
    of RDS so a crawl spike cannot exhaust connections. AI training
    crawlers are challenged or blocked via the WAF AI Bots ruleset
    while search crawlers keep access for plan 38's SEO. Sequenced
    before any public launch or SEO push, alongside plans 40 and 42;
    not a plan 26 pilot blocker (the publish purge hook lands with
    the pilot).

20. **Product analytics and the search-intelligence loop (plan 44).**
    Cookieless aggregate web analytics (Plausible default, Vercel
    Analytics or self-hosted Umami as alternatives; PostHog
    deferred) plus a first-party server-side event log in Postgres
    for search queries with result counts, event opens, and
    journey completion. A weekly zero-result review replays and
    classifies failed searches (real gap / vocabulary / retrieval
    miss / filtered out) and ranks the demand into the next source
    expansion pass (plan 29). AI-crawler visits are reported
    separately from server-side logs, since JS analytics never
    sees them. Before any public launch; not a plan 26 pilot
    blocker, but the server-side search event lands with the
    pilot.

21. **Public launch readiness and go-live runbook (plan 45).**
    Six plans say "before any public launch" and none of them
    defines the launch, so plan 45 does: a go/no-go gate with
    evidence per item (e2e-real green and required, pilot
    published, curated seed retired, sitemap submitted, plan 43
    and plan 44 live, backups with a restore drill done once),
    a release sequence (migrations before code, destructive
    migrations as a separate later deploy), Vercel rollback
    rehearsed at T-2d, a launch-day runbook with abort criteria,
    and a T+24h checkpoint before any announcement. The last
    plan before the public launch.


22. **Event selection and notability policy (plan 46).** Plan 26's pilot
    is bounded by a class whitelist and a 5,000-event cap, but no plan owned
    what qualifies at full scale once the cap lifts. Plan 46 adds three
    layers: a versioned per-source class whitelist with measured per-class
    volumes, significance signals (sitelink count, reference presence,
    English Wikipedia article, date precision) stored as a high / standard /
    minor band on the event row with thresholds set from the pilot's measured
    histograms, and density behaviour (highest-band cluster representative,
    minor events behind a toggle at low zoom). Britannica link-only records
    bypass layer 2 as editorially significant by construction. Lands with
    the plan 26 pilot; before plan 29 source #3.


23. **Multilingual events and interface language (plan 47).** Plan 26's
    global pilot returns events whose labels exist only in other languages,
    and no plan owned what language an event title or place name is in, or
    which calendar a pre-1582 date was recorded in. Plan 47 adds the language
    model: language-keyed labels with a Wikidata-style fallback chain
    (requested locale, mul, English, any) and a stored display_lang, GeoNames
    alternate names (isHistoric with from/to dates) as the multilingual tier
    in plan 36's gazetteer cache, Julian calendar-model normalisation to
    proleptic Gregorian for timeline math with the original calendar preserved
    for display, and next-intl `[locale]` routing with hreflang on plan 38
    detail pages (English chrome only in v1, further locales driven by plan 44
    analytics). No machine translation of event content in v1; non-Gregorian
    calendar conversion deferred. Lands with the plan 26 pilot; before plan 29
    source #3.


24. **Event media: images from Wikimedia Commons (plan 48).** Plan 26
    ingests text-only events, and no plan owned whether an event gets a
    picture, where it comes from, or how its licence is honoured. Plan 48
    adds one hero image per event from Wikidata P18 (~5.79M uses), fetched
    as an OPTIONAL in the pilot SPARQL with coverage, rejection rate, and
    median file size measured per class; files are downloaded to the repo's
    S3 at publish time and served from the map's own domain, never hotlinked
    (Commons allows hotlinking but warns a file can be vandalised, renamed,
    or deleted); the licence snapshot (LicenseShortName, LicenseUrl, Artist,
    AttributionRequired, file-page URL) is stored with the event per plan 33
    and every rendered image shows its TASL caption; relevance is a measured
    property (pilot audit sample, plan 39 image-wrong reports to the plan 34
    review queue), merged events keep the winner's image, and events with no
    image ship imageless as a normal state. No generated or AI images. Lands
    with the plan 26 pilot; before plan 29 source #3.


25. **Event relationships: causes, effects, sequence, and part-of links (plan 49).** Plan 26
    ingests events as isolated rows, and no plan owned how events connect to each other. Plan 49 adds
    sourced Wikidata statements only (P155/P156 sequence, P828/P1542 and P1536/P1537 causation, P361/P527
    part-of) in their own table with statement-level provenance; causal claims publish only when the
    source statement carries a reference, unreferenced causal claims go to the plan 34 review queue;
    sequence is never shown as causation and P155/P156 qualifiers are out of v1; derived part-of links
    are stored and shown separately from plan 18 curated hierarchies, disagreements are review items;
    shared participants/places (P710/P276) are computed weaker links, never dedup evidence; links are
    negative dedup evidence for the Jev judge, re-point on merge, re-derive on split, and candidates for
    unpublished targets are re-checked by plan 37. Lands with the plan 26 pilot; before plan 29 source #3.


26. **Temporal playback: play history forward on the map (plan 50).** Plan 30
    gives the reader a timeline to scrub, but nothing moves on its own, and
    every comparable that wins on engagement sells watching history happen.
    Plan 50 adds a cursor date shared with plan 30's timeline and plan 31's
    share state: play/pause, step to the next/previous event date, a speed
    selector with years-per-second and events-per-second modes, a new-event
    pulse (OpenLayers postrender/vectorContext) on already-loaded features
    so playback never triggers a fetch per frame, and a clean pause at the
    loaded window's edge with the fetch running only while paused. Fuzzy
    events appear at interval entry with plan 32's uncertain marker and
    minor-band events obey the plan 46 toggle. No autoplay ever; under
    prefers-reduced-motion the pulses and camera motion go away while
    playback stays usable, Space/arrows/Escape work, and the year is
    announced via plan 40's debounced aria-live summary with the semantic
    list in sync. Shared links open paused at the start year. After plans
    30, 32 and 40; before public launch; not a plan 26 pilot blocker.


27. **Historical base maps: period-appropriate boundaries and map layers (plan 51).** Plan 50
    moves the cursor through time, but the ground under the pins is still a 2026 map — modern borders,
    modern place names, modern roads — under events that predate all of them. Plan 51 makes the ground
    move with the pins: tier 1 is an OpenHistoricalMap boundary overlay on the modern basemap, filtered
    by the cursor date on start_decdate / end_decdate with a date-labelled toggle and an honest empty
    state where OHM has no coverage; tier 2 is a full OHM basemap swap gated on a bridge spike
    (ol-mapbox-style against the repo's pinned ol version, or a second renderer) and on measured
    coverage over the pilot's event set; tier 3 is curated Allmaps georeferenced map sheets, never
    auto-matched. The anachronism rule is non-negotiable: a boundary is shown only inside its validity
    range, fuzzy dates render dashed per plan 32, and the layer fails back to the modern basemap on tile
    error. After plans 29, 30, 32, 40 and 50; before public launch; not a plan 26 pilot blocker.


28. **Saved collections: reader-curated sets of events (plan 52).** The map is
    read-only and forgetful — a reader finds an event, closes the tab, and it is
    gone — while the comparables that win on return visits all let the reader keep
    what they found (Histropedia save/share/embed with sign-in, Atlas Obscura Been
    Here / Want to Visit / Add to List private by default, Google Maps lists with
    view-only links). Plan 52 adds keeping in two tiers: v1 device-local lists
    (localStorage, no account, no sharing), v2 server-stored collections at
    /collections/<slug> shareable by link with an anonymous owner token as the only
    credential and no accounts at all, private by default with no public directory
    in v1. Members are event ids plus the reader's own per-item notes, which never
    become event text; merged members resolve to successors and tombstoned members
    show as removed entries per plan 37, never silently deleted; a collection renders
    as a filtered map view plus the plan 40 semantic list, and plays through the plan
    41 journey player as a view mode. After plans 30, 31, 32, 37, 38, 40, 41, 42, 46
    and 48; before public launch; not a plan 26 pilot blocker.


29. **Reader event suggestions: missing-event submissions (plan 53).** Plan 39 was
    corrections-only and backlog question 29 deferred the missing-event half; plan 53 is
    that half. An anonymous suggestion form (title, plan 32 date, place, short description,
    at least one source link mandatory, evidence as links only, no photo uploads in v1)
    creates one plan 34 review item per distinct suggestion, reason READER_SUGGESTION;
    intake dedup shows the reader near-matches and routes them to plan 39 instead, and a
    close match auto-resolves as already on the map. Approval does not publish: it enters
    the plan 26 pipeline as a manual detect, so extract, geoparse, dedup, licence, and
    notability all run as normal. Rejections carry a fixed-list reason and are resolved,
    not deleted; the reader checks the outcome with an anonymous status token (the plan 52
    owner-token pattern), and an optional contact email gets one decision email at most.
    Surfaced on the detail page, the zero-result search state (feeding plan 44's demand
    signal), and the semantic list; no public suggestion list, no voting, no accounts.
    After plans 39 and 44; before public launch; not a plan 26 pilot blocker.


30. **Data export: downloadable datasets for readers and researchers (plan 54).** No
    plan owned letting a reader take the map's data with them; plan 54 is the export
    half of plan 33's licensing story. A current-view export (GeoJSON + CSV, plan 30's
    viewport + time-window query, 10,000-row cap, over-cap points at the snapshot) and
    a monthly immutable full snapshot on S3 with a Frictionless datapackage.json manifest
    (version, per-resource schemas, licenses, per-source counts, sha256 checksums, a
    ready-to-paste citation string), listed on a generated /data page. The file's license
    is the most restrictive row inside it (a CC BY-SA row makes the file CC BY-SA);
    Britannica link-only rows export as link-only; tombstoned, unpublished, suggestion,
    correction, and collection data never export. No live query API, no embedded media,
    no accounts, no email gate. After plans 30, 33 and 37; before public launch; the
    first snapshot lands with the plan 26 pilot's first published set.


31. **Embeddable map widget: put the live map on any site (plan 55).** Plan 31 made
    a view linkable and plan 54 made the data downloadable, but no plan owned letting
    another site carry the live map itself. Plan 55 adds a chrome-less /embed route
    reusing plan 31's share-state params (lat, lng, z, from, to, q, event) with plan
    31's validation, a copy-paste plain-iframe snippet from the Share panel (width 100%,
    fixed height presets, loading=lazy, no key, no account, no sandbox attribute in v1),
    and a mandatory non-removable attribution bar (History Map link + plan 33 Sources
    line + license) with an escape link to the full map. Event clicks open popups
    in-frame and plan 38 detail pages in a new tab; the host page's navigation is never
    hijacked. Embed traffic stays under plan 43 limits and is counted by Referer under
    plan 44; the embed route is noindex with no sitemap entry. No JS embed API, no
    per-host customization, no oEmbed endpoint in v1. After plans 30, 31, 38, 40, 42,
    43 and 44, and after the plan 26 pilot's first published set; before public launch;
    not a plan 26 pilot blocker.


32. **On this day: a daily view of what happened on this date (plan 56).** Every
    comparable sells a daily habit and the pilot's data is already date-shaped, but
    no plan owned the surface for it. Plan 56 adds /today and /today/MM-DD as a
    month/day query over published rows, ordered by plan 46 significance band then
    year descending, top 10 with a show-all expansion; year-only, circa, and
    interval-spanning events never appear on a single day, fuzzy events with a
    month/day appear with plan 32's uncertain marker, link-only Britannica rows stay
    link-only, births/deaths are out of v1, and February 29 events join February 28
    in non-leap years. "Today" is the reader's local date with server-UTC fallback
    and dated URLs as the shareable form; delivery is the page plus an RSS feed
    (/today/feed.xml), no email digest or quiz in v1; a monthly coverage check
    compares day-set sizes against the Wikipedia on-this-day feed. After the plan 26
    pilot's first published set and plans 30, 32, 38, 40, 43, 44, 46 and 48; before
    public launch; not a plan 26 pilot blocker.


33. **Offline map experience: the map that works with no signal (plan 57).**
    *Superseded by plan 74 (2026-12-21, per plan 81 step 4): plan 74's build is
    the offline implementation; plan 57 stays as research and is not built.* No
    plan owned offline use: no service worker, no manifest, no tile cache, no
    cached event data, so the map dies the moment the reader loses signal —
    exactly when a history map is most useful, on a walk or at a site. Plan 57
    adds a Workbox service worker (CacheFirst tiles, NetworkFirst API,
    precached app shell + manifest for installability), IndexedDB for the
    last-viewed event windows and device-local collections, and explicit
    "save this area" downloads with size estimates and caps; offline content
    is labelled with its cache time and never presented as current, and
    corrections/suggestions stay disabled offline in v1. The PMTiles trap
    is a hard rule: no .pmtiles in the precache (a 200 replay breaks Range
    reads), runtime caching with rangeRequests only. The tile source for the
    offline pack must be one whose terms allow caching. After plans 30, 42,
    43, 51 and 52 and the pilot's first published set; before public launch;
    not a plan 26 pilot blocker.


34. **Confidence and provenance display: show readers what the map knows and how sure it is (plan 58).** Plans 32
    and 36 compute date and place confidence inside the pipeline, and plan 14 stores source anchors, but no plan
    decided what a reader sees — plan 38's pages would present every event as an equally settled fact. Plan 58 is
    the reader-facing half: per-field certainty labels (Secure / Probable / Contested / Approximate, adapted from
    Thought Atlas) computed from stored signals only, the plan 32 display string as the only reader-facing date
    (never the sortable midpoint, never an invented January 1), a "How we know" block on detail pages with
    date/place basis and source anchors, disagreements shown side by side per Spine & Watermark, public
    "needs a source" flags in Wikipedia's Timefact pattern feeding plans 39 and 53, no numeric percentages to
    readers, labels by text + shape never color alone. Lands with the plan 26 pilot; before public launch; not a
    pilot blocker.


35. **Public read API: let other people build on the map (plan 59).** The map has an internal read surface
    (`/api/data/*`), an agent surface (`mcp/`, `/api/mcp`), a bulk surface (plan 54 snapshots) and a browser
    surface (plan 55 embed), but no contract a third-party developer can build against. Plan 59 is the live,
    queryable middle: read-only v1, five endpoints (events list with bbox/date-window/band/source filters,
    event by id or slug, place, sources registry, today), cursor pagination, prefixed `hm_live_` / `hm_test_`
    keys shown once and revocable self-serve, one error shape with 429 + `Retry-After` and `X-RateLimit-*`
    headers, URI versioning with a six-month Sunset floor, OpenAPI-first spec, licence and attribution
    travelling with every row, link-only Britannica rows staying link-only, 451 (not 403) for records whose
    source terms forbid redistribution per the World Historical Gazetteer pattern, MCP read tools dogfooding
    the same read layer, no writes, no OAuth, no GraphQL, no SDKs, no SLA in v1. Lands after the plan 26
    pilot, plans 38, 33, 43 and 44; before public launch; not a pilot blocker.


36. **Coverage and gaps: show where the map is thin (plan 60).** Every plan so far counts what the map has,
    but nothing measures what it lacks. Plan 60 is the honest-empty-state half of the product: an H3 hexbin
    place view (resolution 2 world, 5 city, density per unit area never raw counts), per-century coverage ratios
    judged against the pilot's own Wikidata source-query baselines (a bucket with no baseline is labelled "no
    baseline yet", never given a ratio), and a modern-country table labelled as such with band mix, dominant
    source, latest publish date and image coverage per row. The public /coverage page admits the gaps ("no
    events published yet", never "nothing happened here") and links thin areas to plan 53 suggestions; the
    internal feed pairs gaps with plan 44 zero-result demand and plan 34 queue depth to pick the next source
    under plan 29. Grounded in measured bias: the Global North holds 275.6 geotagged records per 1,000 km2
    against 79.0 in the Global South (ratio 3.49, "Where the World went Missing", Nov 12, 2026). Lands after
    the plan 26 pilot, plans 30, 32, 36, 43, 44, 46 and 51; before public launch; not a pilot blocker.


37. **Follow a place or period: watch alerts when the map gains events you care about (plan 61).**
    The map publishes continuously but a reader who cares about one place or one era has no way to know
    when something new appears there. Plan 61 is the follow: a stored plan 30 query in four shapes (place,
    period, event or sequence, collection), an in-app feed with unread markers, a per-follow
    token-authenticated RSS/Atom feed, and a weekly email digest capped at ten events that skips empty
    weeks and pauses after three unopened digests (Wikipedia's re-arm rule), with one-year default expiry.
    No web push and no per-event email in v1; no accounts, inheriting plan 52's anonymous owner token with
    OPML export for a second device. A follow is plan 44's strongest demand signal - intent, not just a
    failed search - feeding plan 29 source decisions alongside plan 60 coverage gaps. Lands after the
    plan 26 pilot, plans 30, 32, 37, 44, 52, 56 and 60; before public launch; not a pilot blocker.


38. **Cite this event: version-pinned citations for readers and researchers (plan 62).** Plan 54
    cites a whole dataset snapshot; no plan let a reader cite one event and have that citation still
    resolve to the same facts a year later. Plan 62 is the per-event citation: one CSL-JSON record per
    event version, rendered by citation-js into Chicago, MLA, APA, BibTeX and CSL-JSON on the plan 38
    detail page, with a permanent link /events/<slug>?v=<version-id> resolving to the exact plan 37
    version row. Merged events follow the 301 with a note naming the cited event; tombstoned events keep
    a 410 page that still shows the full citation text, and no citable version row is ever purged. The
    underlying sources are cited separately, link-only Britannica rows stay link-only, and the panel
    carries an honest tertiary-source note. No DOI minting in v1 - the version-pinned permalink is the
    persistent identifier. After plans 32, 33, 37, 38 and 58; before public launch; not a pilot blocker.


39. **Person detail pages: who was there, and what they did (plan 63).** People are a
    first-class search axis (plan 22) and shared participants are a computed link (plan 49),
    but no plan gave a person a page. Plan 63 adds /people/<slug> pages for participants in
    published events: lifespan as a plan 32 display string, occupations, Wikidata description
    and P18 portrait, a chronological participant event list with role labels, birth and death
    places plus events on one map, related people from shared events and sourced family
    statements only, a plan 58 How-we-know block and a plan 62 cite panel. Living people get
    no page in v1 (names link out to Wikidata) and name collisions go to the plan 34 review
    queue, never guessed. After plans 22, 26, 32, 33, 37, 38, 46, 47, 48, 49, 58 and 62;
    before public launch; not a pilot blocker.


40. **Place detail pages: where it happened, and what it was called then (plan 64).** Events
    have pages (plan 38) and people have pages (plan 63), but places - the third axis of
    the map - have no destination. Plan 64 adds /places/<slug> pages for places in published
    events: name history with timespans and evolved-from relationships as a timeline, location
    history with validity timespans against plan 51 period boundaries, a chronological event
    list, born-here and died-here people from plan 63, related places from sourced part-of and
    succession statements, a plan 58 How-we-know block and a plan 62 cite panel. Renames are
    one page with a name history; distinct same-name places get disambiguated slugs or go to
    the plan 34 review queue, never guessed; vague locations render as bounding boxes, never
    false-precision pins. After plans 26, 32, 33, 36, 37, 38, 46, 47, 48, 49, 51, 58, 60, 62
    and 63; before public launch; not a pilot blocker.


41. **Topic hub pages: a front door for every subject the map covers (plan 65).** Events
    have pages (plan 38), people have pages (plan 63), and places have pages (plan 64), but
    subjects - the fourth axis readers actually search for - have no destination. Plan 65 adds
    /topics/<slug> pages for editorial subjects: a scope statement of at most two sentences plus
    the membership rule stated on the page, a map and chronological timeline of the topic's
    events, key people and key places, subtopics and related topics from sourced statements, a
    plan 58 How-we-know block, a plan 62 cite panel and a plan 61 follow button. Membership is
    by sourced statement or editorial override with a review item, never by keyword matching or
    category import; a topic needs five published events, a written rule, and an approved review
    item. After plans 26, 32, 33, 37, 38, 41, 46, 47, 48, 49, 51, 52, 58, 60, 61, 62, 63 and 64;
    before public launch; not a pilot blocker.


42. **Year pages: a front door for every year the map covers (plan 66).** Events have
    pages (plan 38), people have pages (plan 63), places have pages (plan 64), and topics have
    pages (plan 65), but time - the axis every reader navigates by - has no destination. Plan 66
    adds /years/<year> pages as computed views over published events, people, and topics: a
    chronological timeline, a map, born and died lists, key topics, and prev/next navigation,
    plus a plan 58 How-we-know block, a plan 62 cite panel pinned to the plan 54 snapshot version,
    and a plan 61 follow button. A year needs five published events or it 301-redirects to its
    decade page (decade to century, century to millennium), with AD 999, 1700 BCE, and 4000 BCE
    depth cutoffs; there is no year 0, and circa events sit in an "around this year" section,
    never pinned to 1 January. No new table. After plans 26, 32, 33, 37, 38, 40, 41, 44, 46, 47,
    48, 51, 56, 58, 60, 61, 62, 63, 64 and 65; before public launch; not a pilot blocker.


43. **Search discoverability: segmented sitemaps, honest structured data, and a crawlable link
    graph for the front-door pages (plan 67).** Plans 38 and 63-66 build thousands of server-rendered
    front-door pages, but no plan owned whether a search engine ever finds them. Plan 67 adds one child
    sitemap per page family via Next.js generateSitemaps(), with truthful lastmod from the plan 54 snapshot
    and only gated pages listed; honest structured data per family (CollectionPage, Person, Place, no
    schema.org/Event for historical events, since Google's event experience is for upcoming events and there
    is no completed status); a crawlable internal link graph with a CI orphan check within six clicks of home;
    and generated robots.txt plus canonicals. No new table, no new API endpoint. After plans 26, 32, 33, 37,
    38, 40, 43, 44, 46, 47, 51, 54, 56, 58, 59, 60, 61, 62, 63, 64, 65 and 66; before public launch; not a
    pilot blocker.


44. **Search autocomplete and query assistance: typeahead suggestions, did-you-mean recovery, and
    recent searches (plan 68).** Plan 20 makes search results typo-tolerant and plan 21 builds the search
    bar, but nothing owns what happens while the user is still typing. Plan 68 adds one
    /api/search/suggest endpoint with query-suggestion and direct-match sections, prefix first then trigram
    over plan 20 indexes, APG combobox keyboard behaviour with focus in the input, did-you-mean recovery on
    zero results (offer only, never silent correction), and device-local recent searches. No new table, no
    new public API endpoint. After plans 19, 20, 21, 32, 40, 42, 43, 44, 46, 47, 63, 64, 65 and 66; before
    public launch; not a pilot blocker.


45. **Compare mode: two dates side by side on one screen (plan 69).** Plan 50 moves one cursor
    through time, but the map shows one date at a time, so the reader's most basic question - what
    changed here between then and now - has no answer on the map itself. Plan 69 adds two synced panes
    sharing one viewport, one cursor date each from plan 50, each with its own plan 51 base map, plus a
    what-changed list (counts per pane plus events in one pane but not the other) as the accessible and
    honest form of the comparison, and both dates in the plan 31 share link. Stacked panes on narrow
    screens, swipe mode deferred. After plans 30, 31, 32, 40, 42, 43, 44, 50 and 51; before public
    launch; not a pilot blocker.


46. **Classroom and educator mode: lesson-ready map views for teachers, no student accounts (plan 70).**
    The index and backlog have zero classroom, teacher, educator, lesson, or school mentions: the map has
    reader features but no shape a teacher can hand to thirty students. Plan 70 adds a lesson as a plan 52
    collection plus a plan 41 journey plus teacher fields, a teacher link and a locked student link, one
    prompt question per stop answered device-local only, and a printable black-and-white worksheet; no
    student data ever reaches the server. After plans 31, 40, 41, 42, 43, 44, 52, 57, 62 and 69; an
    audience bet, not a launch blocker.


47. **Events near me: find history where you are standing (plan 71).**
    The index and backlog have zero mentions of near, nearby, geolocation, or where-I-am: the map is
    pan-to-discover, and a reader standing in a town square has no way to ask what happened where they
    are standing. Plan 71 adds one tap, one sentence, then the browser prompt, a PostGIS radius query
    nearest first (walking 1 km, neighbourhood 5 km, driving 25 km) with honest widening and a plan 60
    coverage note in thin areas, and a manual plan 68 place picker when location is denied; coordinates
    live in memory for the session only, never stored, logged, or put in a URL. After plans 30, 36, 38,
    40, 42, 43, 44, 46, 57, 60, 64 and 68; before public launch; not a pilot blocker.


48. **Change notifications: webhooks for API consumers (plan 72).**
    The index and backlog have zero mentions of webhook, notification, subscription, or change feed: plan 59 gives
    consumers a read API and plan 54 gives them monthly snapshots, but between snapshots the only way to learn an
    event changed is to poll. Plan 72 adds five plan 37 event types, small payloads that point at the plan 59 API
    instead of a second copy of the data, Standard Webhooks HMAC signatures with per-endpoint secrets, per-endpoint
    BullMQ queues on the Svix retry schedule with a DLQ and a 5-day disable policy, and filtered subscriptions
    reusing the plan 30 query, all managed self-serve under the plan 59 key. After plans 33, 34, 37, 43, 54, 59
    and 62; before public launch; not a pilot blocker.
    *Deferred 2026-12-21 under plan 81 step 6: no external API consumer exists yet, and the slice stood in for
    three missing foundations at once (plan 59 keys, plan 43 limits, plan 34 workers) plus a cron and a JSON
    store that a deployed preview cannot keep. PR #29 closed, branch kept; revisit when plan 59 has a consumer.*


49. **What's new: recently added events (plan 73).** The
    index and backlog have zero mentions of recent, recently added, what's new, or random: plan 61 gives a
    reader a weekly digest for a place or period they set up a follow for, plan 56 gives an RSS feed for one
    day of the year, and plan 72 pushes changes to API consumers, but a reader who just opens the map has no
    way to see what arrived lately. Plan 73 adds /new, a reverse-chronological list of first-published events
    for the last 30 days with week-by-week paging, a device-local new-since-your-last-visit marker and home-page
    count badge, new-here slices reusing the plan 30 query, an RSS feed in the plan 56 shape, and a text New
    badge on pins and search results for 30 days. Corrections, merges, and re-publishes are never new, and
    tombstoned events drop out. After plans 30, 31, 33, 37, 38, 40, 43, 46, 56, 59, 60, 61 and 67; before
    public launch; not a pilot blocker.


50. **Offline map: use the map with no signal (plan 74).** The
    index and backlog have zero mentions of offline, PWA, install, service worker, or no signal: plan 42 covers
    the mobile map experience but assumes a live connection, plan 43 covers server-side protection, and plan 70
    covers classroom use but assumes the field has wifi. Plan 74 adds an installable PWA with a service worker
    (Workbox via the maintained @ducanh2912/next-pwa fork or Serwist), three caches with three strategies (app
    shell precached, tiles runtime CacheFirst with hard bounds, event data NetworkFirst keyed on the plan 30
    query), explicit offline packs with size estimates and progress, offline honesty on every cached view with a
    last-updated date and plan 37 tombstone revalidation, queued plan 39/53 submissions synced on reconnect,
    tile-provider terms respected, and the PMTiles range-request rule (never precache a .pmtiles archive). After
    plans 30, 38, 40, 42, 43, 51, 59, 70 and 71; before public launch; not a pilot blocker.


51. **Non-Gregorian calendars: Hijri, Hebrew, and Chinese lunar dates on the map (plan 75).** Plan 47 deferred
    this on purpose (a conversion table is a later plan, not this one); this is that later plan. Plan 75 stores
    the source calendar, the verbatim source date string, and the conversion method per event, derives plan 32
    Gregorian bounds from the conversion, and shows dual dates with the original first and the variant named
    (Umm al-Qura by default for Hijri, tabular fallback outside 1300-1600 AH). Converters disagree by a day
    across variants, so the page names its variant and shows the alternative in the How-we-know block;
    unconvertible dates go to the plan 34 review queue, never guessed. After plans 26, 32, 33, 34, 37, 38, 40,
    47, 58 and 62; before public launch; not a pilot blocker.


52. **Citable queries: stored map views and searches with persistent identifiers (plan 76).** Plan 62 deferred
    this on purpose (a query citation is a later plan, after this one proves the per-event mechanism); this is
    that later plan. Plan 76 stores the executed query with its timestamp and result-set hash under a
    version-pinned /q/ permalink, re-executable against plan 37's version rows, with drift reported on verify.
    A share link (plan 31) returns whatever the map holds now; a snapshot (plan 54) freezes the rows but not
    the question; a stored query proves what the question returned, hash to hash. Minting is one human click
    on the page that shows the set, capped per IP per day under plan 43, with no API minting in v1. After plans
    26, 30, 31, 32, 37, 38, 43, 44, 54, 59, 62 and 67; before public launch; not a pilot blocker.


53. **History of this event: what changed, when, and why (plan 77).** Plan 37 stores a version row for
    every publish and plan 62 pins citations to a version, but no plan showed a reader what changed between
    two versions. Plan 77 adds /events/<slug>/history: plan 37 versions newest-first with change class and a
    one-sentence reason, field-by-field diff of any two versions in detail-page order (old/new labelled in text,
    never color alone), every version linked to its plan 62 ?v= permalink, merges relocating history with the
    relocation recorded, tombstoned events keeping their history visible, no author names and no restore button
    in v1, rapid re-publishes coalesced inside the plan 37 settle window. After plans 26, 32, 33, 37, 38, 39,
    43, 44, 48, 58, 59 and 62; before public launch; not a pilot blocker.


54. **Print and PDF: a paper version of the map (plan 78).** Every front-door page is server-rendered and
    citable, but no plan owned what happens when a reader presses Ctrl+P. Plan 78 adds one print stylesheet
    for every page, the map printed as a static image (OpenLayers canvas flattened at print time, or plan
    70's cached static snapshot) with title, scale bar, legend, cursor date and print date, plus the plan
    40 semantic list below it, a plan 62 cite line, page URL and version id in the footer of every printed
    page, black-and-white-safe with no information carried by color alone. Browser print-to-PDF is the PDF
    in v1; no server-side PDF generation, no screenshot service, no second layout. After plans 32, 33, 37,
    38, 40, 43, 44, 51, 58, 62, 63, 64, 65, 66, 70 and 77; before public launch; not a pilot blocker.


55. **First visit: teach the map without a tour (plan 79).** Every front-door page is server-rendered and
    every control is designed, but no plan owned what a first-time reader sees before they know what the map
    is for. Plan 79 sets the default tour length at zero: smart defaults land a bare arrival on a populated
    view (a busy year and place from plan 60 coverage), at most three just-in-time coach marks tied to one
    visible control each, empty states that name the next action, and an opt-in five-step tour that ends on
    an event, never an automatic carousel or video. Seen-state is one versioned localStorage store shared
    by the map, the front-door pages, and the embed, with no accounts and no server table; plan 44 counts
    first visits and aggregate time to first event open as plan 45 launch-gate evidence. After plans 30, 31,
    38, 40, 41, 42, 44, 47, 50, 52, 56, 61, 63, 64, 65, 66, 67 and 68; before public launch; not a pilot
    blocker.


56. **Calendar feeds: history in the reader's own calendar (plan 80).** No plan owned the calendar as a delivery
    surface: plan 56 is a page to visit, plan 61 is a digest to read, and plan 72 is a machine feed, but nothing
    turned a published event into a calendar event. Plan 80 ships two shapes under RFC 5545: a subscribe-once
    webcal feed of the plan 56 day set (top ten per day, yearly RRULE, all-day dates only) emitted with the
    plan 54 snapshot, and a one-event .ics download from every plan 38 detail page. UIDs are deterministic from
    the event's stable id with SEQUENCE bumps on change; merged and tombstoned events drop at the next snapshot.
    Year-only and circa events are excluded (never pinned to 1 January), births and deaths are out of v1,
    link-only Britannica rows stay link-only, and non-Gregorian dates ship as Gregorian equivalents per plan 75.
    No alarms, no invites, no per-follow feed in v1. After plans 26, 32, 33, 37, 38, 43, 44, 54, 56, 58, 59,
    62 and 75; before public launch; not a pilot blocker.

57. **Ask the history book: interactive questions, answers that move the map
    (plan 82).** At James's request (2026-12-20): readers ask natural-language
    questions and get conversational, streaming, chapter-like answers drawn
    only from ingested sources, on plan 14's anchors and segment embeddings.
    The answer is a structured object - prose spans with inline citations
    deep-linking to the exact source page, event/place/person cards, and
    map/timeline actions that may only reference retrieved ids, validated
    server-side so the model cannot invent coordinates or events. Follow-ups
    resolve through a shown rewrite step and a structured context summary
    that caps per-turn cost (settling plan 14 open question 2 toward
    conversational); starter questions come from plan 60 coverage and are
    verified answerable; thin coverage produces coverage notes and designed
    abstentions, never fluent guesses; ask-about-this entry points sit on
    event, person, place, topic, and year pages and the map viewport;
    conversations are saved, shareable, and citable on the plan 76/62
    patterns; golden, abstention, and follow-up eval sets gate launch.
    After plans 12, 14, 26, 27, 29, 30, 31, 37, 39, 43 and 44, and after
    the plan 81 stack lands or is cut; a bigger feature, not a pilot
    blocker, and not launchable on today's 44-event, one-source corpus -
    corpus breadth is the quality prerequisite.

58. **Auth and preview gating: login for the map, preview events for
    everyone else (plan 83).** James decided Dec 20, 2026: auth is
    coming soon and everything other than some preview events will
    be gated by login. That reverses the public, no-accounts
    assumption under plans 38, 52, 53, 55, 56, 59, 61, 62, 66, 67,
    70, 72, 76, 79 and 80, so plan 83 reconciles each surface into
    preview, gated, or exempt token-scoped, with preview as a
    property of content enforced in the query layer (never page
    hiding over an unfiltered API), a stratified 200-500 event
    preview set shown in full and carrying all SEO since gated
    pages are not indexable, stub treatment for gated front-door
    pages, shared links and citations, canned demo answers instead
    of anonymous /ask model spend, scoped revocable tokens for
    feeds, embeds, API keys, share grants and classroom lesson
    links, accounts as the owner identity replacing plan 52/61
    anonymous tokens with claim-on-signup migration, per-account
    quotas and spend ceilings, and Auth0 (chosen Dec 20, PR #39)
    recommended over Clerk, Supabase Auth and Cognito. Answers
    question 153: /ask is login-gated. Sequenced auth shell first
    with the gate off, preview machinery and gating matrix next,
    gate switched on only after both are green; before public
    launch, rewrites the plan 45 launch gate, not a pilot blocker.

## Open questions for James

1. Britannica: coordinate enrichment via Wikidata matching (pins), or
   display-layer links only?
2. Competitor check: Globe of History runs collector -> generator -> verifier
   (a verifier checks generated summaries against source anchors). Should our
   extract stage (plan 08) get a formal verify-against-source step, or is
   plan 14's RAG-with-citations the grounding story?
3. The red e2e-real suite (bug fix #1, since Oct 19): fix this week, or let it
   ride while ingestion work proceeds?
4. Source #3: Muffinlabs daily feed (needs geoparsing) first, or hold out for a
   second structured source that ships coordinates?
5. GDELT as a modern-history freshness layer: worth the CAMEO mapping work,
   or does the map stay pre-1979 deep history?
6. Fuzzy dates: show uncertainty on the map pin itself (hollow/dashed), or
   keep pins uniform and show it only in the popup?
7. Timeline filtering: interval intersection (a circa-1850 event shows in an
   1849-1851 window) or nominal-date only?
8. BCE scope: is pre-1 CE in scope for v1, or does the pilot clamp to CE
   dates and defer BCE handling?
9. Attribution display: per-event Sources line in the popup plus a
   /sources page, or is the popup line alone enough for v1?
10. Share-alike text: if Muffinlabs/Wikipedia-derived descriptions are
    adapted, show them verbatim with CC BY-SA credit, or stay facts-only
    to keep share-alike out of event records?
11. OHM per-element exceptions: exclude non-CC0 elements outright, or
    carry their individual licenses through like any other source?

12. Review queue: James-only for v1, or built for a second reviewer
    from the start?
13. LLM cost: should a daily budget cap hard-pause detect, or alert
    only?
14. Pipeline alerts: which channel should they go to?
15. E2E test database: isolated test stack locally (second PostGIS +
    Martin on distinct ports) vs keeping the shared dev database with
    the backup ritual?
16. E2E quarantine: 14-day expiry, or a shorter fuse, and who owns
    triaging a quarantined spec when it expires?
17. Merge gate: required check immediately once green, or after a
    five-run green streak - and should the mocked suite become
    required at the same time?
18. Geoparsing prominence: GeoNames population, Wikidata, or something
    else as the tiebreak source when containment and temporal validity
    leave two candidates equal?
19. Geoparsing volume: at what miss rate does the public Nominatim
    trickle valve give way to a self-hosted Photon or Pelias instance?
20. Unresolved events: list-only entries with no pin, or held entirely
    unpublished until resolution succeeds?
21. Lifecycle settle window: 7 days and three deferrals before review,
    or publish corrections immediately and accept edit-war churn?
22. Curated seed: 30-day tombstone window for link stability, or
    purge immediately at retirement?
23. Manual overrides: do reviewer-approved corrections ever expire
    (for example, re-check after a year), or stand until a human
    revisits them?
24. Detail-page slugs: date-prefixed (1847-07-24-pioneers-enter-...)
    for uniqueness, or title-only with numeric suffixes on clash?
25. Per-event OG images (map crop centred on the pin): worth a render
    pipeline for link unfurls, or is the static site-wide OG image
    enough for v1?
26. Split slugs: 200 disambiguation page listing all successors, or
    301 to the first successor with a notice?
27. Reader corrections: anonymous reports (OpenStreetMap Notes
    style) for v1, or require sign-in from the start?
28. Reader reports: one-shot with a single follow-up email at
    most, or a two-way thread and decision emails when a
    contact address is given?
29. Missing-event suggestions in v1 scope, or corrections-only,
    with suggestions deferred?
30. Accessibility target: WCAG AA assumed in plan 40, or AAA for
    any criterion (e.g. enhanced contrast for map labels)?
31. Accessible list placement: below the map on all widths, or a
    side panel on wide screens (simultaneous visibility vs simpler
    focus order)?
32. Live-region verbosity: one summary per settled view change
    enough, or also announce the newly focused event's title when
    selection changes via the list?
33. Sequence journeys: popup and detail-page links only in v1, or a
    browse-all-sequences index page too?
34. Journey route line: dashed order line labelled "not a travelled
    route", or no line at all (numbered pins only) to avoid
    implying a path?
35. Long groups: cap journeys at 30 steps like ArcGIS StoryMaps'
    Guided Tour, stay near 20 per StoryMapJS guidance, or support
    any length with a scrolling step list?
36. Pinch-rotate: disable in v1 to stop accidental rotation, or keep
    OpenLayers' default on?
37. Page-scroll: full-viewport map page on mobile, or an embedded map
    with two-finger pan / tap-to-enable?
38. Geolocation: an opt-in "events near me" button using browser
    geolocation in v1, or skip entirely for privacy and simplicity?
39. Vercel plan tier: Pro (WAF rate limiting and managed rulesets
    available) or Hobby (in-code Upstash limiting only)? The WAF
    layer is the upgrade path, not the baseline.
40. Limiter down: fail open for the map-data endpoints and fail
    closed for semantic search, or one global call?
41. AI training crawlers: challenge/block them via the WAF AI Bots
    ruleset, or allow them behind the same rate limits as humans
    and rely on robots.txt?
42. Analytics vendor: Plausible cloud (cookieless, ~$9/mo at the
    10K-pageview tier, EU-hosted) vs Vercel Analytics (zero setup,
    lives where the app runs) vs self-hosted Umami (MIT, free
    apart from hosting, runs on the Postgres the repo already
    has)?
43. Search-intelligence loop: should a repeated zero-result intent
    auto-create a plan 34 review item (a standing source-request
    queue), or stay a manual weekly read with no automatic ticket?
44. Retention: 90 days for raw search-query rows before aggregating
    and purging, or shorter (30 days) given the queries are the
    most personal thing the table holds?
45. Launch domain: a dedicated domain or subdomain (for example
    map.jamesmcdougalljr.com) for v1, or the Vercel project URL?
    And who owns the registrar / DNS change?
46. Soft launch (quiet, no announcement, watch plan 44's
    analytics for a week and announce only after the T+24h
    checkpoint passes) or an announced launch day with a fixed
    date?
47. Launch data floor: a minimum published-event count and
    source count before the map is worth announcing (for
    example, 500 events from 2+ sources), or launch as soon as
    the pilot validates, regardless of count?
48. Notability default: significant events only by default with minor
    ones one toggle away, or everything shown with significance only
    ordering the clusters?
49. Sitelink bar: once the pilot histogram lands, what sitelink count
    marks `standard` - and does an English Wikipedia article count for
    more than sitelinks in other languages?
50. Minor events: publish but hide at low zoom, or hold unpublished
    entirely until a reader asks for them?
51. Non-English-only events: show them with their native title and a
    language tag, or hold them out of the default view until an English
    label exists?
52. UI languages after English: which locales first (driven by plan 44
    analytics), or a fixed starter set?
53. Julian / Old Style dates: show the original date with an Old Style
    note, or always show the Gregorian equivalent with the original on
    the detail page only?
54. Hero-image relevance: publish P18 as-is and rely on reader
    reports (plan 39) to catch wrong images, or hold images back until a
    human/LLM check verifies each one depicts the event?
55. Serving: download to our S3 at publish (Commons' recommendation,
    full control, storage cost) or hotlink Commons thumbs (zero storage,
    but a vandalised or renamed file changes what readers see)?
56. Imageless events: leave them imageless, or fall back to a non-photo
    visual (e.g. a period map-tile crop of the location) so no event page
    is bare?
57. Causal claims: publish Wikidata's has-cause / has-effect as-is with a
    "Wikidata says" attribution, or hold causal claims for human review until
    verified (causation is a stronger claim than a date)?
58. Detail page: show "followed by" (sequence) and "caused" in separate
    sections, or one combined "Related events" list?
59. Shared participants / places: show "same people were here" style related
    events, or keep relationships to explicit Wikidata statements only?
60. Speed model: fixed years per second (honest about quiet centuries,
    can drag), or event-paced (constant events per second, never stalls
    but time jumps unevenly) — which is the default?
61. End of the loaded window: pause and wait for the reader, or auto-fetch
    and keep playing?
62. Journeys: when a journey is active, should play auto-advance through
    its steps, or should playback stay free-form and ignore the journey?
63. Boundary default: once the cursor is set, should the historical-boundary
    overlay be on by default, or off until the reader turns it on?
64. Full basemap swap: is a second renderer (or the ol-mapbox-style bridge) worth
    it for tier 2, or is the boundaries-only overlay enough for v1?
65. Sparse coverage: where OHM has no boundaries for the cursor date, show the
    modern basemap with a "no historical boundaries here yet" note, or hide
    the toggle entirely for that date/region?
66. Identity: is the anonymous owner-token model (no accounts, edit link is the
    only credential, lose it and you lose edit access) the right call for tier 2,
    or should collections wait for real accounts with email magic links?
67. Discovery: link-only sharing in v1 with no public directory, or should shared
    collections be discoverable from the start?
68. Play as journey: should a collection automatically offer the plan 41 journey
    player, or is that a separate explicit action the reader takes?
69. Evidence bar: is one source link enough to open a review item, or should a
    suggestion need two independent sources before a human looks at it (Wikidata
    asks three for notability)?
70. Approved suggestions: route through the full pipeline as a manual detect, or
    fast-track publish with reviewer approval alone (faster, but skips the dedup
    and geoparse checks)?
71. Status lookup: is the anonymous status token the right call in v1, or should
    status be contact-email-only with one decision email and no token at all?
72. Snapshot cadence: monthly full snapshots, or weekly while the pilot is
    publishing fast and monthly once it settles?
73. Share-alike split: if a snapshot contains any CC BY-SA rows, does the whole
    file carry CC BY-SA, or split into a CC0 file and a CC BY-SA file so the CC0
    rows stay cleanly reusable?
74. Zenodo DOI: worth a manual deposit per snapshot for citability, or is the
    versioned snapshot URL plus immutable filename enough?
75. Open embed or allowlist: anyone may embed from day one (the Google
    share-embed call), or only approved hosts, with everyone else getting a
    "request embed access" path?
76. Attribution bar: always visible at the foot of every embed, or collapsible
    to a small badge once the reader has interacted with the map?
77. Event clicks in an embed: open the plan 38 detail page in a new tab, or keep
    the reader inside the embed popup with the detail link as a secondary action?
78. "Today": the reader's local date (correct for the reader, two readers
    disagree) or server UTC (one canonical today, wrong for half the world
    after local midnight)?
79. Delivery: is an email digest ever worth a provider and a list, or do the
    page plus the RSS feed cover the daily habit?
80. Hero: one featured "story of the day" (Histoday's model, an editorial
    pick) or a flat ranked list led by the highest-band event with an image
    (Wikipedia's model)?
81. Offline scope: whole-app offline (shell + last-viewed area + events,
    everything cached as you browse) or explicit packs only ("save this
    area" is the only way anything goes offline)?
82. Tile source: self-hosted PMTiles built from OSM data, or a paid tile
    provider whose plan permits caching — which one backs the offline pack?
83. Offline submissions: queue corrections and suggestions made offline for
    sending later, or keep the forms disabled offline with the draft
    preserved?
84. Label vocabulary: four labels (Secure / Probable / Contested /
    Approximate, adapted from Thought Atlas) or a simpler three (Certain /
    Approximate / Disputed)?
85. Low-confidence events on the map: shown by default with their labels,
    or behind a "show uncertain events" toggle?
86. "Needs a source" flags: public on the detail page, or reviewer-only
    in the plan 34 queue until a human confirms the gap?
87. Key-required from day one, or an anonymous tier with a much lower
    limit (e.g. 10/minute, no search) for try-before-you-sign-up,
    accepting that anonymous abuse can only be handled by IP blocking?
88. Is the q search-backed list endpoint in v1, or does v1 ship list +
    filter only and search arrives with the plan 19 semantic search
    when it lands?
89. Per-key usage dashboard in v1 (each developer sees their own calls
    and limits), or aggregate-only measurement under plan 44 and no
    dashboard until someone asks for it?
90. Public from day one, or internal-only until the pilot's first
    published set is big enough that the page does not just say "thin
    everywhere"?
91. Country bucketing: modern country only (labelled), or a second
    at-time column from plan 51's OHM boundaries once that lands?
92. Public map view: H3 hexagons (density per area, no large-country
    flattery) or a country choropleth (more familiar, but raw counts
    flatter big countries)?
93. Channels in v1: in-app feed plus per-follow RSS plus a weekly
    email digest, or RSS-only until there is evidence readers want
    email at all?
94. Email: collect addresses for the digest (double opt-in, one
    address, one purpose) or stay address-free and let RSS carry
    following until plan 52 v2?
95. Follow scope in v1: place, period, event and collection all at
    once, or place-only first and expand after measuring which shape
    gets used?
96. Author line: "History Map contributors" (the Wikipedia model)
    or no author at all, with the site as the author?
97. DOIs: register DataCite DOIs for events (and plan 54 snapshots)
    later, or is the version-pinned permalink enough permanently?
98. Styles in v1: Chicago plus MLA plus APA plus BibTeX, or
    Chicago-only plus BibTeX until plan 44 shows which styles
    readers actually copy?
99. Living people: no pages in v1 (deceased-only, names link
    out), or link-only pages for living people too?
100. Biography prose: structured facts only, or include the
    Wikipedia lead paragraph (CC BY-SA, with attribution) as the
    page intro?
101. Person-page bar: anyone who appears in a published event,
    or stricter (English Wikipedia sitelink required)?
102. Name timeline: full WHG-style name-history timeline
    with timespans on every place page, or only the current
    name plus the top historical variant?
103. Place-page bar: any place with one published event, or
    require two events / a sitelink before a page exists?
104. Modern country in the header: show it (plan 60 rule) or
    keep the header period-neutral and put modern country
    only in the facts block?
105. Seed set: launch topics with a fixed editorial seed
    list of about twelve subjects (Roman Empire, World War
    II, and so on) or publish the first topic page only when
    a topic clears the five-event gate organically?
106. Membership: sourced statements only (P361 part-of and
    friends), or allow editorial manual adds through the
    plan 34 queue for events the statements miss?
107. Topic-page bar: five published events (the plan 63/64
    floor), or higher (ten) to keep the directory from
    filling with thin pages?
108. Living people: list birth years of living people on
    year pages (year only, no month or day, per plan 63),
    or exclude living people from the births section
    entirely?
109. Decade convention: the 1940s as 1940-1949 (common
    usage) or strict ordinal decades 1941-1950?
110. Current year: publish a "so far this year" page for
    the in-progress year, or only completed years?
111. Instant indexing: ping IndexNow (or the equivalent)
    on each publish so new pages are found in hours, or
    rely on sitemaps plus crawl and measure whether that
    is enough before adding a ping dependency?
112. Sitemap priority: weight priority by plan 46
    significance band (key events and their pages first)
    or keep it flat within a family and let lastmod do
    the work?
113. Year-page structured data: CollectionPage only (the
    year as a collection), or also an ItemList with each
    event as a ListItem so search engines see the year's
    contents without fetching the page?
114. Empty-field focus: show recent searches when the
    box is focused with nothing typed, or keep the
    dropdown strictly for typed prefixes and show recents
    only after the first character?
115. Did-you-mean threshold: keep v1 as an offer the reader
    clicks, or auto-run the corrected query when
    similarity is very high (say above 0.7) so a
    one-letter typo never shows a zero-result page at all?
116. Semantic suggestions: once plan 23 lands, should the
    dropdown include a semantic "related to your query"
    row, or stay lexical-only so every suggestion is
    explainable as "starts with" or "close to" what was
    typed?
117. Swipe mode: ship side-by-side only in v1, or
    also build the draggable-divider swipe (one map, the
    later layer clipped at the divider) in the same release
    so readers can pick their comparison shape?
118. Date presets: offer one-click pairs (1900 vs 2000,
    before and after a war, a place's first vs last event
    year) or leave date-picking entirely free-form and let
    plan 44 show which pairs readers actually type?
119. Place-page entry: when a reader opens compare from a
    plan 64 place page, should the panes default to that
    place's first and last event years, or to the reader's
    last-used pair?
120. Classrooms as a launch audience, a post-launch
    audience, or not an audience at all? This plan is an
    audience bet, and if the answer is not an audience,
    nothing here needs building, because every piece it
    builds on ships anyway.
121. Student answers: device-local only in v1, or should
    a teacher ever be able to collect them? Collecting
    answers means named student records, which is a
    different product with a different privacy posture.
122. Standards alignment: free-text line in v1, or map
    lessons to a real standards set (C3 Framework, state
    standards) before shipping, and if so, which set first?
123. Default radius: walking (1 km), neighbourhood
    (5 km), or driving (25 km), and fixed steps or a free
    slider? Fixed steps keep the cache and the analytics
    simple; a slider lets a reader ask for exactly their
    street.
124. Share links: should a shared near search re-ask for
    location when opened, or share the place (plan 64)
    instead? Raw coordinates in a URL leak into history,
    server logs, and referers, so the answer is never the
    coordinates.
125. Offline near-me: should the plan 57 offline pack
    include events within a radius of a saved home, or does
    near-me need signal, full stop? A home radius means the
    map holds a home location, which is a bigger privacy
    decision than the session-only search this plan ships.
126. Retry window: the Svix schedule (about 27
    hours, eight attempts) or Stripe's longer one (up to
    three days)? The shorter window fails faster and keeps
    the DLQ small; the longer one survives a weekend outage.
127. Payload size: minimal (id, version, changed fields,
    links, fetch the record) or a full event snapshot in
    the payload? Minimal keeps the signing surface small
    and the link-only rule trivial; a snapshot saves the
    consumer a fetch per event.
128. Ordering: add a per-endpoint sequence number in v1 so
    consumers can detect gaps, or leave ordering to the
    version id and the fetch? A sequence number is cheap
    to add now and expensive to add later, once consumers
    have built around its absence.
129. Window: 30 days of "new", or longer (60 or
    90)? A longer window shows more on a slow week but
    the badge means less; a shorter one stays honest
    about what is actually fresh.
130. Home-page badge: show the "new since your last
    visit" count on the home page in v1, or keep /new a
    page you go to on purpose? The badge is the main
    reason a reader comes back; it is also the main new
    chrome on the home page.
131. Random event: add a "Surprise me" button that opens
    a random published event alongside /new, or keep
    discovery to the chronological list only? Random is
    cheap (one indexed random pick, band-weighted or
    uniform) and is the classic way a reader who has no
    question finds one.
132. Download scope: opportunistic caching of
    visited areas only, or explicit per-area packs in
    v1? Packs are more work but are the only honest way
    to promise offline use before a trip; opportunistic
    caching alone means the first offline visit is a
    gamble.
133. Staleness: how long may cached event data sit
    before the app stops showing it as current and
    forces a refresh or labels it stale? Seven days,
    thirty days, or no limit until the reader
    refreshes?
134. Field-trip sizing: is the v1 offline pack sized
    for a teacher downloading one area before a trip
    (plan 70), or for a reader browsing anywhere? The
    answer sets the pack size cap and the default zoom
    range.
135. Hijri variant: Umm al-Qura as the default
    (Saudi official, what most readers' converters
    show, with tabular fallback outside 1300-1600
    AH), or tabular civil everywhere for one
    deterministic rule? Tabular is deterministic
    everywhere but disagrees with Umm al-Qura on
    about 56 percent of days.
136. Persian (Jalali): join v1 alongside Hijri,
    Hebrew, and Chinese lunar, or a follow-up plan?
    The libraries exist (Intl persian, jdatetime),
    but its leap-year rule needs its own validation
    set.
137. Display: dual dates everywhere (event page,
    map popup, search results, year page), or
    Gregorian primary with the original calendar on
    the detail page only?
138. DOIs: mint DataCite DOIs for stored queries
    now, or is the /q/ permalink enough until
    question 97 is decided? A DOI needs a
    membership, a prefix, and a metadata feed; the
    permalink already resolves forever.
139. Public by default or unlisted: is a stored
    query's landing page discoverable (listed in a
    public registry of cited queries) or only
    reachable through its link? A registry aids
    reproducibility but invites mint-spam to show
    up in it.
140. Retention: are stored queries permanent, or do
    unreferenced ones expire after some years? A
    citation must never 404, but an unlinked mint
    is storage forever.
141. Restore: should staff be able to restore an
    earlier version through the plan 34 review queue,
    or is the rule corrections-only forward, never
    backwards, even for staff?
142. Attribution per version: show the source
    (Wikidata QID, Britannica link-only) that
    supplied each version on every history row, or
    only the change class and reason on the list,
    with sources on the diff?
143. Depth: full version list forever, or only the
    last 20 versions with older ones collapsed into
    a summary ("12 earlier versions, first published
    <date>")?
144. Print scope in v1: whole current map view
    (viewport plus time window) as one sheet, or
    detail and list pages only, with the map view
    following later?
145. Map image: live canvas export flattened at
    print time, or the server-rendered static
    snapshot (plan 70 pattern) so the printed map
    always matches the cited version?
146. Print footer: full plan 62 citation on every
    printed page, or the full citation on the first
    page with a short cite line after?
147. Auto-show or opt-in: show the short tour
    automatically on a first visit, or keep the map
    bare and offer "Take the tour" as a visible
    button only?
148. First landing: open first-time readers on a
    curated starting view (a busy year and place)
    or on their own location or today's date
    (plan 56)?
149. Coach-mark budget: cap just-in-time hints at
    three per surface, or let plan 44 drop-off data
    set the cap after launch?
150. Feed scope: top ten events per day (the plan 56
    set), or every published event with a month and
    day, even if some days hold hundreds at scale?
151. Births and deaths: keep the v1 feed events-only
    (matching plan 56), or ship separate births and
    deaths feeds alongside it?
152. Leap day: a 29 February event recurs only in
    leap years under a yearly RRULE, so it is absent
    three years in four; add a 28 February or 1 March
    occurrence in non-leap years, or leave it absent?

153. Ask launch gating: ANSWERED Dec 20, 2026 by James - login-gated.
     Auth is coming soon and everything other than some preview
     events will be gated by login (plan 83), so /ask is neither
     public nor API-key-gated. Per-account quotas and a daily spend
     ceiling still apply; preview /ask is canned demo answers only,
     no anonymous model spend.
154. Ask corpus floor: what minimum corpus (documents, sources, covered
     centuries/regions) makes plan 82 worth launching rather than
     abstaining in public, or launch as soon as plan 14 lands and let
     coverage notes carry the honesty?
155. Ask answer voice: neutral reference (textbook register, attribution
     forward) or tutor (warmer, asks the reader questions back, plan 70
     classroom fit)?
156. Auth provider (plan 83): ANSWERED Dec 20, 2026 - Auth0,
     confirmed by James, landed in PR #39 (verified-email
     allowlist in ALLOWED_EMAILS, login off until Auth0 env vars
     are set). Auth.js magic-link plus Google was the plan's
     original recommendation, withdrawn in favour of the landed
     decision; Clerk and Cognito were the other alternatives.
157. Preview size and authority (plan 83): 200-500 events or 5-10%
     of corpus, stratified selection with manual pin/exclude
     (proposed), or a smaller hand-curated set, or a larger share
     if conversion data says the gate starves the funnel? Who
     reviews preview membership changes at each snapshot?
158. Classroom and age (plan 83): teacher-issued expiring lesson
     links, no student accounts, 13+ signup floor (proposed), or
     managed student accounts under a teacher/school admin from
     the start, with the COPPA and school-privacy obligations?
