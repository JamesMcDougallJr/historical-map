# Person detail pages: who was there, and what they did

**Related:** [00-README.md](./00-README.md) (phases 05-09), [22-search-people.md](./22-search-people.md) (people in search), [25-product-backlog.md](./25-product-backlog.md) (product step #39), [26-wikidata-pilot.md](./26-wikidata-pilot.md) (global pilot, publish path), [32-fuzzy-dates.md](./32-fuzzy-dates.md) (date model, EDTF display string), [33-source-licensing-attribution.md](./33-source-licensing-attribution.md) (attribution, licence snapshots, link-only), [37-post-publish-lifecycle.md](./37-post-publish-lifecycle.md) (version rows, merges, tombstones), [38-event-detail-pages-seo.md](./38-event-detail-pages-seo.md) (detail pages, stable slugs, 301/410), [40-accessible-map-experience.md](./40-accessible-map-experience.md) (semantic list, non-color cues), [42-mobile-map-experience.md](./42-mobile-map-experience.md) (bottom sheet), [44-product-analytics-search-intelligence.md](./44-product-analytics-search-intelligence.md) (aggregate measurement), [46-event-selection-notability.md](./46-event-selection-notability.md) (significance bands), [47-multilingual-events-i18n.md](./47-multilingual-events-i18n.md) (language fallback), [48-event-media-wikimedia-commons.md](./48-event-media-wikimedia-commons.md) (image licence), [49-event-relationships.md](./49-event-relationships.md) (shared participants, sourced statements only), [52-saved-collections.md](./52-saved-collections.md) (collections), [58-confidence-provenance-display.md](./58-confidence-provenance-display.md) (certainty labels, How-we-know block), [59-public-read-api.md](./59-public-read-api.md) (read API), [62-cite-this-event.md](./62-cite-this-event.md) (version-pinned citations).

**Changelog:**
- 2026-11-26 - First version. Fills a gap no plan owned: people are a first-class search axis (plan 22) and shared participants are a computed link (plan 49), but no plan gives a person a page. A reader who searches for a name lands on events, never on the person.

## Why this plan exists

People are the entry point to history for most readers, and every comparable product treats them that way.

- **Histropedia** builds interactive timelines from Wikipedia and Wikidata, and person-topic timelines are a core discovery path: "From ABBA albums to Zulu kings, and almost everything in between, the timeline directory lets you discover thousands of timelines on hundreds of topics." A person is a destination, not just a search filter.
- **Wikidocumentaries** is a maker space for citizen historians that navigates Wikimedia content by person and illustrates it with maps and graphs. The person is the hub; events and places hang off it.
- **Groundwar** (a Wikidata visualisation tool) maps battles, sieges, military operations and treaties near any place, "plus notable people born or buried there". Birth and death place are first-class geographic facts about a person, not metadata.
- **Wikidata's WikiProject Biography model** settles the field set this plan stores: instance of (P31) human (Q5), date of birth (P569), date of death (P570), place of birth (P19), place of death (P20), occupation (P106), image (P18), sex or gender (P21), country of citizenship (P27), educated at (P69), employer (P108). When birth or death dates are unknown, floruit (P1317) or start/end of work period (P2031/P2032) stand in, and approximate dates carry a sourcing-circumstances qualifier (P1480: circa, presumably). The same model carries a privacy note this plan adopts as a rule: where a full date of birth cannot be stated, only the year is given.
- **Wikipedia's biographies-of-living-persons policy (BLP)** is the constraint that shapes the whole plan: material about living persons must be written with the greatest care, and contentious material that is unsourced or poorly sourced "must be removed immediately and without waiting for discussion", with the burden of evidence on whoever adds it. The map's defence is structural, not editorial: in v1 a living person gets no page at all, so the map cannot publish a wrong or contentious fact about them on a page it owns.

What no plan owned is the person page itself. Plan 22 puts people in search results, plan 49 links events that share participants, and plan 38 gives events pages - but a search for "Brigham Young" returns events he took part in, and the reader can never see his life as a whole: when and where he was born, what he did, in order, on the map. Without this plan, a coding agent building plan 22's people results invents a person page ad hoc, most likely a bare event list with no lifespan, no map, and no rule for who gets a page.

## What a person page is

- The URL is `/people/<slug>`, server-rendered like plan 38's event pages, under the same slug and slug-history rules: a person renamed in Wikidata keeps the old slug resolving to the new page.
- **Header:** name (plan 47 display language with fallback chain), lifespan as a plan 32 display string ("1801-1877", "c. 1801 - 1877", or "fl. 1840s" when only a floruit is known - never a collapsed midpoint, never an invented January 1), occupations (P106, top 3 by sitelink count of the occupation item, the rest behind a "more" disclosure), the one-line Wikidata description (CC0, same language fallback as the name), and a P18 portrait under plan 48's licence snapshot and TASL caption rules.
- **Events this person took part in:** every published event where the person is a participant, in chronological order, each with the role label from the source statement (commander, founder, signatory, victim, witness - the role as stated, never inferred from the event type). Roles come from plan 49's participant model; where the source gives no role, the label is "participant".
- **Life map:** birth place and death place as pins (resolved through plan 36, drawn against plan 51 period boundaries where the place's borders changed), plus the person's events plotted on the same map, so a life reads as a journey. Birth and death places are the only places a person page asserts on its own authority; every other place on the page belongs to an event.
- **Related people:** co-participants in the same events (plan 49's shared-participant links, ranked by number of shared events), plus explicit Wikidata family statements only where they are sourced (father P22, mother P25, spouse P26, child P40). Family is never inferred from a shared surname. Each related person links to their own page when they have one, otherwise out to their Wikidata item.
- **How-we-know block (plan 58):** the same certainty labels per field, and the sources behind each fact (Wikidata item link, per-field reference). No field without a source is shown as fact.
- **Cite this person (plan 62 pattern):** one CSL-JSON record per person version, the same five styles, version-pinned permalink `/people/<slug>?v=<version-id>`. A person page is citable the same way an event page is.

## What a person page is not

- Not a biography. No prose life story in v1. The page is a structured fact sheet plus an event list. The Wikipedia article link is the biography; the map does not republish it. Open question 100 asks whether the Wikipedia lead paragraph (CC BY-SA, with attribution) becomes the page intro in v2.
- No cause of death (P509) in v1. It is factual and often sourced, but it is the single most sensitive biographical field after living-person data, and it adds nothing to the map's purpose. Deferred, not forbidden.
- No residence history (P551), no awards list (P166), no family-tree view in v1. A tree is a separate plan (Entitree and GeneaWiki are the reference implementations); this plan links out to them rather than building one.
- No "notable people born here" list on place pages in v1. That is the inverse view (Groundwar's model) and a later plan; this plan builds the person rows it would need.

## Who gets a page: the gate

- A person gets a page only if all three hold: (1) instance of (P31) human (Q5); (2) the person is a participant in at least one published event, or has an English Wikipedia sitelink; (3) the person is deceased by the record - Wikidata carries a date of death (P570), or the date of birth (P569) is more than 120 years ago.
- Living people get no page in v1. They still appear in plan 22 search results and in event participant lists, with their names linking out to the Wikidata item, never to a `/people` page. This is the BLP rule made structural: the map cannot publish a wrong or contentious fact about a living person on a page it owns, because the page does not exist.
- Exact birth dates for living people never appear anywhere on the map, even in participant lists (the Wikidata privacy note: year-only where the full date cannot be stated). For deceased people, the full P569/P570 precision is shown as stored.
- Notability is plan 46's bands applied to people: the participant-in-a-published-event bar is the floor. A person with no published event and no sitelink gets no page, however complete their Wikidata item is. Plan 60's coverage page counts person pages in the same modern-country table, labelled as such.
- Name collisions: two people with the same name get disambiguated slugs (name plus occupation plus lifespan, e.g. `/people/john-smith-blacksmith-1820-1890`), following plan 38's slug rules. Where the collision cannot be resolved from stored facts, the page is not created and the pair goes to the plan 34 review queue - never guessed.

## Data model and pipeline

- A new `people` table, one row per QID, versioned under plan 37 (the same SCD2-lite version rows as events, the same tombstone semantics). Person rows are published by the same plan 26 pipeline: the pilot's event ingestion already resolves participant QIDs, so this plan stores the person facts at the same time, from the same Wikidata fetch - no second crawl.
- Fields stored: QID, labels per language (plan 47), description, P569/P570 with precision plus P1480 qualifiers, P19/P20 as place QIDs resolved through plan 36, P106 occupations (ordered), P18 image file plus licence snapshot (plan 48), P21/P27/P69/P108 where sourced, sitelink count (plan 46 band input), participant event ids plus roles (plan 49).
- Person rows go through the plan 34 review queue on the same triggers as events (low confidence, conflicting dates, name collision). A person page is never published from an unreviewed row.
- Merges: when Wikidata merges two QIDs, the person row follows plan 37's merge rule - the surviving page serves a 301, the merged slug keeps its history, and a plan 62 citation of a merged person page resolves with a note naming the cited person and version.
- Deletion: a person row is tombstoned, never hard-deleted, when its last published event is tombstoned or merged away; the 410 page keeps the citation (the plan 62 pattern).

## SEO, API, measurement

- Plan 38 patterns reused: server-rendered pages, a sitemap entry per person page, robots rules, schema.org Person JSON-LD matching only visible content, merged 301 / tombstoned 410 / unknown 404.
- `GET /v1/people/<id>` and `GET /v1/people?event=<id>` under plan 59, same keys and limits as the other read endpoints (plan 43). Person rows appear in plan 54 snapshots as a people table with the same licence-per-row rule; link-only rows stay link-only.
- Plan 44 counts person-page views and `/people` search-result clicks as aggregate counts, and zero-result people searches feed plan 29 source decisions the same way event searches do. No per-person popularity ranking is published: a "most viewed people" list would turn the map into a celebrity chart, which is not its purpose.

## Sequencing

After plans 22 (people in search), 26 (the pilot ingests participants), 32 (lifespan display string), 33 (attribution, link-only), 37 (version rows, merges, tombstones), 38 (page patterns, slugs, 301/410), 46 (notability bands), 47 (language fallback), 48 (portrait licence), 49 (participant roles, shared participants), 58 (certainty labels, How-we-know), 62 (citations). Before public launch: people are a launch discovery path, and a launch where names have no destination teaches readers the map only knows events, not the people in them. Not a plan 26 pilot blocker - the pilot can publish events with participant names linking out, and person pages are the first thing that turns those names into destinations.

## Done when

- `/people/<slug>` renders for every gated person: name, plan 32 lifespan display string, occupations, Wikidata description, P18 portrait with TASL caption, chronological participant event list with role labels, birth/death places plus events on one map, related people from shared events and sourced family statements only, plan 58 How-we-know block, plan 62 cite panel.
- No page exists for a living person; living names in search and participant lists link out to Wikidata, never to `/people`. No exact birth date for a living person appears anywhere.
- Name collisions resolve to disambiguated slugs or land in the plan 34 review queue; no page is created from a guessed identity.
- Person rows are versioned under plan 37, merged persons 301 with a note, tombstoned persons keep a 410 page with the citation, and no citable person-version row is ever purged.
- `GET /v1/people/<id>` serves under plan 59's keys and plan 43's limits; plan 54 snapshots include a people table; plan 44 counts person-page views in aggregate.
- No Splink anywhere in this plan (dedup remains Jev pairwise judging per the 2026-10-23 decision).

## Open questions for James

99. Living people: no pages in v1 (deceased-only, names link out), or link-only pages for living people too?
100. Biography prose: structured facts only, or include the Wikipedia lead paragraph (CC BY-SA, with attribution) as the page intro?
101. Person-page bar: anyone who appears in a published event, or stricter (English Wikipedia sitelink required)?
