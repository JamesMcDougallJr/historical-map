// Search discoverability (plan 67): segmented sitemaps, robots rules,
// honest structured data, and the crawlable link graph.
//
// Pure logic only — no database, no React — so scripts/verify-discoverability.ts
// can check every rule without a server. The routes (app/sitemap.xml/,
// app/sitemap/[segment]/, app/robots.ts) are thin wrappers over this
// module, and the page families
// that do not exist as code yet (events, people, places, topics,
// on-this-day: plans 38/63/64/65/56) are declared here with empty entry
// lists rather than invented URLs. When those plans land, they fill in
// their family's entries; the segment, its change frequency and its flat
// priority already exist.
//
// Two honesty rules run through the whole module:
//   - A sitemap never lists a redirect, a 404 or a page that does not
//     exist. The home page redirects to /map, so "/" is not listed; thin
//     years redirect to their rollup, so only gated windows are listed
//     (lib/years gatedWindows is the source, exactly as plan 66 left it).
//   - Structured data describes only content visible on the page, and no
//     historical event is ever schema.org/Event: Google's event experience
//     is for events people can attend, and schema.org has no "happened"
//     status, so Event markup on a centuries-old event would be false
//     markup. CollectionPage with the events as items is the honest shape.

import {
  adjacentWindow,
  centuryWindow,
  decadeWindow,
  millenniumWindow,
  type GatedWindow,
  type TimeWindow,
} from "./years";

// ── Page families and sitemap segments ──────────────────────────────────────

/** The sitemap protocol limits: 50,000 URLs and 50 MB uncompressed per file. */
export const MAX_URLS_PER_SITEMAP = 50_000;

export type PageFamily =
  | "static"
  | "events"
  | "people"
  | "places"
  | "topics"
  | "years"
  | "rollups"
  | "on-this-day";

export interface FamilySpec {
  family: PageFamily;
  /** True when the family's pages exist as code today. */
  built: boolean;
  /**
   * Derived from the family, not guessed per page: years and rollups change
   * when the underlying snapshot changes, people and places change rarely,
   * on-this-day content never changes (only its place in the rotation).
   */
  changeFrequency:
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "never";
  /**
   * Flat within a family (plan 67 open question 112, answered flat for
   * now): the sitemap does not pretend to know which 1945 matters more
   * than which 1066. lastmod does the work instead.
   */
  priority: number;
}

export const PAGE_FAMILIES: readonly FamilySpec[] = [
  { family: "static", built: true, changeFrequency: "weekly", priority: 0.9 },
  // Plans 38/63/64/65/56 are design docs, not code. Their segments exist
  // and are empty; an empty segment is honest, an invented URL is not.
  { family: "events", built: false, changeFrequency: "weekly", priority: 0.8 },
  { family: "people", built: false, changeFrequency: "monthly", priority: 0.7 },
  { family: "places", built: false, changeFrequency: "monthly", priority: 0.7 },
  { family: "topics", built: false, changeFrequency: "monthly", priority: 0.7 },
  { family: "years", built: true, changeFrequency: "weekly", priority: 0.8 },
  { family: "rollups", built: true, changeFrequency: "weekly", priority: 0.7 },
  { family: "on-this-day", built: false, changeFrequency: "never", priority: 0.6 },
];

export interface SitemapEntry {
  /** Canonical path, e.g. "/years/1945". Never a redirect target's alias. */
  path: string;
  /**
   * When the page's underlying rows last changed. Today the only truthful
   * value available is the data store's lastUpdated (plan 54 snapshots with
   * per-page diffs do not exist yet), so every entry carries that — never
   * the deploy date and never a faked "today".
   */
  lastModified: string;
  changeFrequency: FamilySpec["changeFrequency"];
  priority: number;
}

export interface DiscoverabilityInput {
  years: GatedWindow[];
  decades: GatedWindow[];
  centuries: GatedWindow[];
  millennia: GatedWindow[];
  /** When the underlying data last changed (the truthful lastmod). */
  dataLastUpdated: string;
}

function entry(
  spec: FamilySpec,
  path: string,
  lastModified: string,
): SitemapEntry {
  return {
    path,
    lastModified,
    changeFrequency: spec.changeFrequency,
    priority: spec.priority,
  };
}

/**
 * The indexable pages with no data gate: the map, the years index, and the
 * two utility pages that are meant to be found (plan 71 /near, plan 80
 * /calendars). /new, /search, /compare, /classroom and /q are noindex and
 * stay out. The years index links to /near and /calendars, so the link
 * graph below reaches them; the sitemap is never the only route.
 */
export const STATIC_PATHS: readonly string[] = [
  "/map",
  "/years",
  "/near",
  "/calendars",
];

/**
 * The entries for one family. Only pages that exist and clear their gate:
 * static is STATIC_PATHS ("/" redirects to /map and a sitemap never lists
 * a redirect), years and rollups come straight from
 * gatedWindows, and unbuilt families are empty.
 */
export function entriesForFamily(
  family: PageFamily,
  input: DiscoverabilityInput,
): SitemapEntry[] {
  const spec = PAGE_FAMILIES.find((f) => f.family === family)!;
  const lastModified = input.dataLastUpdated;
  switch (family) {
    case "static":
      return STATIC_PATHS.map((path) => entry(spec, path, lastModified));
    case "years":
      return input.years.map(({ window: win }) =>
        entry(spec, win.href, lastModified),
      );
    case "rollups":
      return [...input.decades, ...input.centuries, ...input.millennia].map(
        ({ window: win }) => entry(spec, win.href, lastModified),
      );
    case "events":
    case "people":
    case "places":
    case "topics":
    case "on-this-day":
      return [];
  }
}

/**
 * Split a family's entries into protocol-sized chunks. Families are far
 * below the limit at pilot scale; when one crosses it, the segment splits
 * (years, years-2, ...) rather than failing or truncating.
 */
export function chunkEntries<T>(
  entries: readonly T[],
  maxPerChunk: number = MAX_URLS_PER_SITEMAP,
): T[][] {
  if (entries.length === 0) return [[]];
  const chunks: T[][] = [];
  for (let i = 0; i < entries.length; i += maxPerChunk) {
    chunks.push(entries.slice(i, i + maxPerChunk));
  }
  return chunks;
}

/** Segment ids for generateSitemaps: one per family, suffixed when split. */
export function sitemapSegmentIds(
  input: DiscoverabilityInput,
  maxPerChunk: number = MAX_URLS_PER_SITEMAP,
): string[] {
  const ids: string[] = [];
  for (const spec of PAGE_FAMILIES) {
    const chunks = chunkEntries(
      entriesForFamily(spec.family, input),
      maxPerChunk,
    );
    chunks.forEach((_, i) => {
      ids.push(i === 0 ? spec.family : `${spec.family}-${i + 1}`);
    });
  }
  return ids;
}

/** The entries behind one segment id, or null for an unknown id. */
export function entriesForSegment(
  id: string,
  input: DiscoverabilityInput,
  maxPerChunk: number = MAX_URLS_PER_SITEMAP,
): SitemapEntry[] | null {
  for (const spec of PAGE_FAMILIES) {
    const chunks = chunkEntries(
      entriesForFamily(spec.family, input),
      maxPerChunk,
    );
    for (let i = 0; i < chunks.length; i++) {
      const segmentId = i === 0 ? spec.family : `${spec.family}-${i + 1}`;
      if (segmentId === id) return chunks[i]!;
    }
  }
  return null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The sitemap index served at /sitemap.xml. Next's generateSitemaps
 * (verified on 16.1.6) emits only the child sitemaps at
 * /sitemap/<id>.xml and 404s /sitemap.xml itself, so the index is an
 * explicit route over this builder instead.
 */
export function sitemapIndexXml(
  siteBase: string,
  segmentIds: readonly string[],
  lastModified: string,
): string {
  const sitemaps = segmentIds
    .map(
      (id) =>
        `<sitemap><loc>${escapeXml(`${siteBase}/sitemap/${id}.xml`)}</loc>` +
        `<lastmod>${escapeXml(lastModified)}</lastmod></sitemap>`,
    )
    .join("\n");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${sitemaps}\n</sitemapindex>\n`
  );
}

/** One child sitemap (a urlset) for a family segment. */
export function sitemapUrlsetXml(
  siteBase: string,
  entries: readonly SitemapEntry[],
): string {
  const urls = entries
    .map(
      (entry) =>
        `<url><loc>${escapeXml(`${siteBase}${entry.path}`)}</loc>` +
        `<lastmod>${escapeXml(entry.lastModified)}</lastmod>` +
        `<changefreq>${entry.changeFrequency}</changefreq>` +
        `<priority>${entry.priority.toFixed(1)}</priority></url>`,
    )
    .join("\n");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    (urls ? `${urls}\n` : "") +
    `</urlset>\n`
  );
}

/** Every path any segment lists — the set the orphan check must reach. */
export function allSitemapPaths(input: DiscoverabilityInput): string[] {
  return PAGE_FAMILIES.flatMap((spec) =>
    entriesForFamily(spec.family, input).map((e) => e.path),
  );
}

// ── robots.txt ──────────────────────────────────────────────────────────────

export interface RobotsRules {
  rules: { userAgent: string; allow: string[]; disallow: string[] };
  sitemap?: string;
}

/**
 * One robots policy for the whole site. Page families and the sitemap
 * index are allowed; /api/ is not (the plan 59 read-API documentation
 * exception does not exist as code yet, so there is no exception to make),
 * search/filter query URLs are not, and the import tool is not a front
 * door. Plan 52 anonymous-token and plan 61 follow-management URLs do not
 * exist as routes yet; their disallows land with those plans rather than
 * guessing paths here.
 */
export function robotsRules(siteBase: string): RobotsRules {
  return {
    rules: {
      userAgent: "*",
      allow: ["/"],
      disallow: ["/api/", "/map/import", "/map?*", "/search?*"],
    },
    // A relative sitemap URL in robots.txt is invalid; omit it when no
    // absolute base is configured rather than emitting a broken one.
    ...(siteBase ? { sitemap: `${siteBase}/sitemap.xml` } : {}),
  };
}

// ── Structured data (honest per family, visible content only) ───────────────

/** A Wikidata QID as a sameAs URL, or undefined for anything that is not one. */
export function wikidataSameAs(qid: string | undefined): string | undefined {
  if (!qid || !/^Q[1-9]\d*$/.test(qid)) return undefined;
  return `https://www.wikidata.org/wiki/${qid}`;
}

export interface CollectionItem {
  name: string;
  /** Visible date wording, e.g. "24 July 1847" or "around 900". */
  dateLabel?: string;
  /** Visible place name. */
  locationName?: string;
}

/**
 * CollectionPage for year, rollup, topic and (plan 38) event pages: the
 * page is the collection, its visible contents are the items. The ItemList
 * answers plan 67 open question 113 the way plan 66 already shipped it.
 * Items are ListItems with names — never schema.org/Event (see header).
 */
export function collectionPageJsonLd(args: {
  name: string;
  url: string;
  description?: string;
  /** The span in plain words as shown on the page, e.g. "1860-1869". */
  temporalCoverage?: string;
  items: CollectionItem[];
}): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: args.name,
    url: args.url,
    ...(args.description ? { description: args.description } : {}),
    ...(args.temporalCoverage
      ? { temporalCoverage: args.temporalCoverage }
      : {}),
    isPartOf: { "@type": "WebSite", name: "Historical Map" },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: args.items.length,
      itemListElement: args.items.map((item, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: item.name,
        ...(item.dateLabel || item.locationName
          ? {
              description: [item.dateLabel, item.locationName]
                .filter(Boolean)
                .join(" · "),
            }
          : {}),
      })),
    },
  };
}

/**
 * Person JSON-LD for plan 63 pages, ready before the pages exist so the
 * shape is decided once. Only fields the page shows; no jobTitle invented
 * from a single event; sameAs only from a stored QID, never backfilled
 * from a search; a living person's birthDate is truncated to the year.
 */
export function personJsonLd(args: {
  name: string;
  url: string;
  birthDate?: string;
  deathDate?: string;
  living?: boolean;
  wikidataQid?: string;
}): Record<string, unknown> {
  const sameAs = wikidataSameAs(args.wikidataQid);
  const birthDate =
    args.birthDate && args.living
      ? args.birthDate.slice(0, 4)
      : args.birthDate;
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: args.name,
    url: args.url,
    ...(birthDate ? { birthDate } : {}),
    ...(args.deathDate && !args.living ? { deathDate: args.deathDate } : {}),
    ...(sameAs ? { sameAs } : {}),
  };
}

/**
 * Place JSON-LD for plan 64 pages: Place with GeoCoordinates and sameAs to
 * the Wikidata QID and, where plan 51 supplies one, the OpenHistoricalMap
 * feature. Coordinates are [longitude, latitude], the store's order.
 */
export function placeJsonLd(args: {
  name: string;
  url: string;
  coordinates?: [number, number];
  wikidataQid?: string;
  openHistoricalMapUrl?: string;
}): Record<string, unknown> {
  const sameAs = [
    wikidataSameAs(args.wikidataQid),
    args.openHistoricalMapUrl,
  ].filter((u): u is string => Boolean(u));
  return {
    "@context": "https://schema.org",
    "@type": "Place",
    name: args.name,
    url: args.url,
    ...(args.coordinates
      ? {
          geo: {
            "@type": "GeoCoordinates",
            longitude: args.coordinates[0],
            latitude: args.coordinates[1],
          },
        }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

/** BreadcrumbList matching the breadcrumb a page actually renders. */
export function breadcrumbJsonLd(
  crumbs: { name: string; url: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      item: crumb.url,
    })),
  };
}

/**
 * JSON-LD for a <script> tag. The `<` escape keeps a title containing
 * "</script>" from closing the tag early — event titles are source text,
 * not trusted markup.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// ── The crawlable link graph ────────────────────────────────────────────────

/**
 * The internal links a time page renders: breadcrumb/index, prev/next
 * window, parent rollups, and the map. Prev/next and rollup links may
 * point at windows below the gate; those permanently redirect to their
 * parent rollup, which is where the crawler lands — the orphan check
 * follows the redirect rather than pretending the link is a page.
 */
export function timePageLinks(win: TimeWindow): string[] {
  const rollups: TimeWindow[] = [];
  if (win.kind === "year") rollups.push(decadeWindow(win.startYear));
  if (win.kind === "year" || win.kind === "decade") {
    rollups.push(centuryWindow(win.startYear));
  }
  if (win.kind !== "millennium") {
    rollups.push(millenniumWindow(win.startYear));
  }
  return Array.from(
    new Set([
      "/years",
      adjacentWindow(win, -1).href,
      adjacentWindow(win, 1).href,
      ...rollups.map((r) => r.href),
      "/map",
    ]),
  );
}

/**
 * The front-door link graph as rendered today: home redirects to the map,
 * the map links to the years index (server-rendered in app/map/layout.tsx,
 * so it is in the raw HTML a first-wave crawl reads), the index links to
 * every gated window and, in its footer, to /near and /calendars, and each
 * gated window links per timePageLinks.
 */
export function frontDoorLinkGraph(
  input: DiscoverabilityInput,
): Map<string, string[]> {
  const gated = [
    ...input.years,
    ...input.decades,
    ...input.centuries,
    ...input.millennia,
  ];
  const graph = new Map<string, string[]>();
  graph.set("/", ["/map"]);
  graph.set("/map", ["/years"]);
  graph.set("/years", [
    "/map",
    "/near",
    "/calendars",
    ...gated.map(({ window: win }) => win.href),
  ]);
  graph.set("/near", ["/map", "/years"]);
  graph.set("/calendars", ["/map", "/years"]);
  for (const { window: win } of gated) {
    graph.set(win.href, timePageLinks(win));
  }
  return graph;
}

/**
 * Breadth-first reachability from `start`, following `resolve` for hrefs
 * that are not graph nodes (redirects: a thin year's href resolves to its
 * rollup's href, which is a node). Returns click depth per reached path.
 */
export function reachableDepths(
  graph: Map<string, string[]>,
  start: string,
  resolve: (href: string) => string | null = () => null,
): Map<string, number> {
  const depths = new Map<string, number>([[start, 0]]);
  let frontier = [start];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const path of frontier) {
      const depth = depths.get(path)!;
      for (const href of graph.get(path) ?? []) {
        const target = graph.has(href) ? href : resolve(href);
        if (target === null || depths.has(target)) continue;
        depths.set(target, depth + 1);
        next.push(target);
      }
    }
    frontier = next;
  }
  return depths;
}

/**
 * Gated pages a crawler starting at home cannot reach within maxDepth
 * clicks. A page on this list is a bug in the link graph, not a sitemap
 * problem: the sitemap is the backup route, never the only one.
 */
export function findOrphans(
  graph: Map<string, string[]>,
  gatedPaths: readonly string[],
  maxDepth = 6,
  resolve: (href: string) => string | null = () => null,
): string[] {
  const depths = reachableDepths(graph, "/", resolve);
  return gatedPaths.filter((path) => {
    const depth = depths.get(path);
    return depth === undefined || depth > maxDepth;
  });
}
