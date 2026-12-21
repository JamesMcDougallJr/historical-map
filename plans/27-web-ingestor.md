# Web ingestor — fetch sources over HTTP, not just PDFs

**Related:** [00-README.md](./00-README.md) (six-stage pipeline), [05-source-adapters.md](./05-source-adapters.md) (candidate-source table), [07-fetch-worker.md](./07-fetch-worker.md) (fetch stage), [25-product-backlog.md](./25-product-backlog.md) (backlog step: build web ingest), [26-wikidata-pilot.md](./26-wikidata-pilot.md) (first adapter routes through this fetcher).

## Why this plan exists

Standing directive from James (2026-10-20): the ingestion pipeline must not be
PDF-only, and sources must be pulled directly over the web. Today `fetch` is
PDF-first by construction — the shipped six-stage shape has fetch →
extract-text, and plan 05's candidate-source table leans on documents you
download and parse. A curl/HTTP ingestor generalizes fetch into a
content-type-aware retrieval stage so JSON APIs, HTML pages, sitemaps, and
text endpoints are first-class. This is the precondition for most of the new
sources below; without it every new adapter starts by reinventing politeness,
retries, and HTML stripping.

## Design

A single `HttpFetcher` in `services/ingest`, behind a DI token so the fetch
worker's contract and the workers' deployment (plan 10) stay untouched. Given
a URL it returns `{ bytes, contentType, finalUrl, etag, lastModified,
fetchedAt }`:

- **Politeness:** identifying `User-Agent` with a contact URL, per-host rate
  limits, `robots.txt` honoring for crawl-style sources, exponential backoff on
  429/5xx.
- **Conditional requests:** send `If-None-Match`/`If-Modified-Since`; a 304
  response keeps detect idempotent (no new job queued, no bytes wasted).
- **Redirects:** follow with a hop cap; record `finalUrl` for dedup and for
  plan 14's "view the source" attribution links.
- **Safety:** timeouts and a per-response byte cap; never fetch user-supplied
  URLs in a privileged network (this fetcher talks to allowlisted
  source-hosts only).
- **Content routing** after fetch:
  - `application/json` (SlashYear, Wikidata, DPLA…) → parse directly;
  - `text/html` → readability-style extraction: strip nav/chrome/boilerplate,
    keep article text (this is what unlocks historical-site pages, Wikipedia
    "On this day", exhibition pages);
  - `text/plain`, XML/RSS/Atom, IIIF text endpoints → pass through;
  - `application/pdf` → existing unpdf path unchanged.
- **No JS rendering in v1.** Sources that require a headless browser are out
  of scope; record them as candidates for a later Playwright-backed tier.
  None of today's new sources need it.
- **Discovery:** `sitemap.xml` and `Link: <…>; rel=…` response headers as cheap
  discovery surfaces for crawl-style sources; RSS/Atom feeds where published.

`SourceAdapter.fetch` gets an optional `http` handle so adapters — including
the Wikidata pilot's per-event retrieval model — issue requests through the
fetcher and inherit politeness and conditional-fetch for free. Document the
adapter-side choice from plan 26's "decisions" note in the same place.

## New sources this unlocks (research 2026-10-21)

| Source | What it offers | Access |
|---|---|---|
| **SlashYear** | dated historical events as static JSON, each quoted from a cited Wikipedia revision; whole corpus as gzipped NDJSON dumps | no signup, no key, HTTPS |
| Wikidata Query Service | structured events, global | WDQS v2 (QLever) endpoint per plan 26, never v1; rate-limited |
| Wikipedia REST API / "On this day" | per-day events, births, deaths | HTTP |
| Chronicling America (LOC) | newspaper OCR as JSON via the loc.gov API (legacy host retired 2025) | no key, HTTPS, published rate limits |
| loc.gov JSON API | millions of Library of Congress items with metadata | HTTP |
| DPLA API | 50M+ digitized items from US institutions; bulk metadata download also offered | free API key (issued to an email address) |
| Europeana API | European cultural heritage, metadata CC0 | account + API key; personal vs project key tiers since 2025-05-28 |
| NYT Article Search API | 1851–present articles | free API key, rate-limited |
| Internet Archive advancedsearch | texts, audio, video metadata | HTTP |
| Britannica "On This Day" | per-day events, link-only per plan 28 (date + short identifier + link, never its text) | JS-heavy pages, lower priority for this fetcher |

**Selection discipline per 05:** start with what arrives pre-structured and
pre-geocoded. SlashYear is the natural second adapter candidate after Wikidata
(JSON in, dates out, zero PDF parsing). Text-heavy sources (Chronicling
America, DPLA, LOC, NYT) go through the extract + geocoder path and land after
plan 26 proves the pipeline end to end.

## Source access notes (verified 2026-12-17)

The table above was researched 2026-10-21. Re-checked 2026-12-17, during
the plan 81 freeze (which redirects daily research to ingestion); four
rows had gone stale in ways that change adapter design, not just URLs:

- **SlashYear: ingest the dump, do not crawl.** Everything is a static
  JSON file (no key, no rate limit, CORS open), and the whole corpus is
  three gzipped NDJSON files refreshed with every build -
  `/dump/events.ndjson.gz`, `/dump/years.ndjson.gz`,
  `/dump/entities.ndjson.gz`, plus a Frictionless `datapackage.json` -
  free for any use including redistribution. The site explicitly prefers
  dump download over fetching several thousand pages. So the second
  adapter's detect stage is one conditional fetch of the dump (ETag /
  Last-Modified through this fetcher), diffed locally; per-year and
  per-date JSON (`/api/year/1066.json`, `/api/date/september-7.json`)
  are for spot checks and fixtures only. Two mapping notes: years use
  astronomical numbering (`/api/year/-43.json` is 44 BCE, so year 0
  exists in this source and must map to 1 BCE on ingest, per plan 32's
  date handling), and entity timelines carry Wikidata ids
  (`/api/entity/constantinople.json`), which gives plan 29 dedup a
  shared identifier with the plan 26 pilot instead of name matching.
  Each entry carries the exact Wikipedia revision id it was quoted
  from; store it as the citation, it is the provenance story. SlashYear
  also runs an MCP server, but third-party monitors show it answering
  intermittently in Dec 2026; ingest must not depend on it - static
  files only.
- **Chronicling America: legacy API is gone.** The dedicated
  chroniclingamerica.loc.gov API that ran 2007-2025 was retired;
  beginning 2025 the collection is accessible exclusively via the
  loc.gov JSON API (`https://www.loc.gov/collections/chronicling-america/?fo=json`).
  No key or authentication. Design consequences: every request needs
  `fo=json` (HTML is the default, so a missing parameter silently
  returns a web page - the content router must treat text/html from
  this host as an adapter bug, not article text); use the `at=`
  parameter to select top-level attributes, because the unfiltered
  response carries the full page-furniture payload; search results cap
  out around 100,000, so detect must facet (date, state, title) rather
  than page one giant query; and LOC publishes rate limits with
  blocking for excess, so the per-host limiter for www.loc.gov starts
  conservative and honors 429 backoff. The same fo=json shape covers
  the loc.gov row below it - one adapter family, two collections.
- **Europeana: key tiers changed.** Since 2025-05-28 registration
  requires a Europeana account and keys split into personal
  (exploration, one active key per account) and project (a service
  relying on the API, higher rate). Personal-key rate limits were
  progressively reduced through April 2026 to push services onto
  project keys. A production ingest adapter is exactly the project-key
  case; a personal key is fine for fixture capture during development
  only. Send the key in the `X-Api-Key` header (the `wskey` query
  parameter is deprecated), server-side only, never in code or markup.
  Metadata is CC0; media rights vary per item, so filter
  `reusability=open` if media is ever stored. For bulk, Europeana
  itself recommends dataset download (FTP/HTTP) or OAI-PMH over API
  paging - same lesson as SlashYear: prefer the dump where one exists.
- **DPLA: key is identity, not quota.** The free key (32 characters)
  is issued to an email address via POST to api.dp.la and DPLA states
  it does not ordinarily rate-limit; the key exists so requests can be
  correlated with a requester. Still send it in a header, never in a
  logged URL, and keep the per-host limiter polite. Bulk metadata is
  also available as zipped JSON, which may beat API paging for a
  backfill; decide when the adapter is scheduled, not now.
- **Wikidata row** now names the WDQS v2 endpoint, closing the
  follow-up plan 26's 2026-12-15 refinement left for this table.

General rule this adds to the fetcher design: **bulk-first**. Where a
source publishes a dump or dataset download (SlashYear NDJSON, DPLA
bulk JSON, Europeana dataset/OAI-PMH), detect fetches the dump
conditionally and diffs locally; per-item API paging is the fallback
for sources without one (Wikidata SPARQL, loc.gov search). This keeps
politeness trivially satisfied and makes re-runs reproducible from a
stored snapshot, which plan 37 change detection will want anyway.

## Testing

- Fixture-driven: recorded HTTP exchanges covering content-type sniffing, 304
  handling, redirect chains, and robots.txt denial — **no network in CI.**
- A manual `fetch:verify`-style script that *does* hit the network, for when a
  source endpoint is suspected of having changed.
- Politeness tests: per-host rate limiting enforced, robots.txt denial
  respected, allowlist rejects non-source hosts.

## Done when

- `HttpFetcher` + content router exist behind the DI token; the fetch worker's
  contract is unchanged.
- The Wikidata adapter's traffic routes through it with identical output to
  the direct calls (proves the harness is adapter-neutral).
- Fixtures captured; suite green with no network access.

## Open to James (see chat summary)

- SlashYear as the second adapter after Wikidata, ingesting the NDJSON dump rather than crawling - agree?
- Free-API-key sources (DPLA, Europeana, NYT): acceptable, or keys-free only? Note Europeana production use means applying for a project key under an account, not just generating one.
- JS-rendered sources deferred to a later tier — any candidate that needs it
  urgently?
