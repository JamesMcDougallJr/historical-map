// Verifies lib/discoverability.ts against plan 67's rules — segmented
// sitemaps listing only gated pages, truthful lastmod, flat priority,
// robots rules, honest structured data (never schema.org/Event), and a
// link graph with no orphans within six clicks of home.
//
//   npm run discoverability:verify
//
// No database, no server: pure functions over synthetic windows plus the
// real data/map-data.json invariants (every sitemap path is gated, every
// gated page is reachable from home).

import fs from "node:fs";
import path from "node:path";
import {
  PAGE_FAMILIES,
  allSitemapPaths,
  breadcrumbJsonLd,
  chunkEntries,
  collectionPageJsonLd,
  entriesForFamily,
  entriesForSegment,
  findOrphans,
  frontDoorLinkGraph,
  STATIC_PATHS,
  personJsonLd,
  placeJsonLd,
  reachableDepths,
  robotsRules,
  serializeJsonLd,
  sitemapIndexXml,
  sitemapSegmentIds,
  sitemapUrlsetXml,
  wikidataSameAs,
  type DiscoverabilityInput,
} from "../lib/discoverability";
import {
  eventsInWindow,
  gatedWindows,
  parseCenturySlug,
  parseDecadeSlug,
  parseMillenniumSlug,
  parseYearSlug,
  resolveWindow,
  yearWindow,
  type TimeWindow,
} from "../lib/years";
import type { HistoricalEventsData } from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq<T>(name: string, actual: T, expected: T): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const LAST_UPDATED = "2026-03-24T00:00:00.000Z";
const synthetic: DiscoverabilityInput = {
  years: [{ window: yearWindow(1945), eventCount: 9 }],
  decades: [],
  centuries: [],
  millennia: [],
  dataLastUpdated: LAST_UPDATED,
};

console.log("segmented sitemaps, one child per family");
eq(
  "segment ids are the eight families",
  sitemapSegmentIds(synthetic).join(","),
  "static,events,people,places,topics,years,rollups,on-this-day",
);
eq(
  "static lists /map, /years, /near and /calendars, never the redirecting home page",
  entriesForFamily("static", synthetic).map((e) => e.path).join(","),
  "/map,/years,/near,/calendars",
);
eq(
  "years lists only the gated year",
  entriesForFamily("years", synthetic).map((e) => e.path).join(","),
  "/years/1945",
);
for (const family of ["events", "people", "places", "topics", "on-this-day"] as const) {
  eq(
    `${family} segment exists and is empty until its pages exist`,
    entriesForFamily(family, synthetic).length,
    0,
  );
  check(
    `${family} is marked unbuilt`,
    PAGE_FAMILIES.find((f) => f.family === family)?.built === false,
  );
}
eq("unknown segment id has no entries", entriesForSegment("nope", synthetic), null);
eq(
  "segment lookup matches the family entries",
  entriesForSegment("years", synthetic)?.[0]?.path,
  "/years/1945",
);

console.log("the index and urlset XML a crawler receives");
const indexXml = sitemapIndexXml(
  "https://example.org",
  sitemapSegmentIds(synthetic),
  LAST_UPDATED,
);
check("index is a sitemapindex", indexXml.includes("<sitemapindex"));
check(
  "index lists every segment child",
  sitemapSegmentIds(synthetic).every((id) =>
    indexXml.includes(`https://example.org/sitemap/${id}.xml`),
  ),
);
const urlsetXml = sitemapUrlsetXml(
  "https://example.org",
  entriesForFamily("static", synthetic),
);
check("child is a urlset", urlsetXml.includes("<urlset"));
check(
  "child URLs are absolute with lastmod/changefreq/priority",
  urlsetXml.includes("<loc>https://example.org/map</loc>") &&
    urlsetXml.includes(`<lastmod>${LAST_UPDATED}</lastmod>`) &&
    urlsetXml.includes("<changefreq>weekly</changefreq>") &&
    urlsetXml.includes("<priority>0.9</priority>"),
);
check(
  "an empty family is a valid empty urlset",
  !sitemapUrlsetXml("", []).includes("<url>"),
);

console.log("truthful lastmod, flat priority, family changefreq");
const allSynthetic = PAGE_FAMILIES.flatMap((spec) =>
  entriesForFamily(spec.family, synthetic),
);
check(
  "every lastmod is the data lastUpdated, not today",
  allSynthetic.every((e) => e.lastModified === LAST_UPDATED),
);
for (const spec of PAGE_FAMILIES) {
  const entries = entriesForFamily(spec.family, synthetic);
  check(
    `${spec.family} priority is flat within the family`,
    entries.every((e) => e.priority === spec.priority),
  );
  check(
    `${spec.family} changefreq comes from the family`,
    entries.every((e) => e.changeFrequency === spec.changeFrequency),
  );
}

console.log("protocol limits split instead of truncating");
eq("empty family is one empty chunk", chunkEntries([], 2).length, 1);
eq(
  "chunks respect the cap",
  chunkEntries([1, 2, 3, 4, 5], 2).map((c) => c.length).join(","),
  "2,2,1",
);
const manyYears: DiscoverabilityInput = {
  ...synthetic,
  years: Array.from({ length: 5 }, (_, i) => ({
    window: yearWindow(1900 + i),
    eventCount: 5,
  })),
};
check(
  "an over-cap family gets suffixed segment ids",
  sitemapSegmentIds(manyYears, 2).includes("years-3"),
);
eq(
  "the last chunk holds the remainder",
  entriesForSegment("years-3", manyYears, 2)?.length,
  1,
);

console.log("robots.txt");
const robots = robotsRules("https://example.org");
eq("robots allows the page families", robots.rules.allow.join(","), "/");
for (const disallowed of ["/api/", "/map?*", "/search?*", "/map/import"]) {
  check(
    `robots disallows ${disallowed}`,
    robots.rules.disallow.includes(disallowed),
  );
}
eq(
  "robots points at the sitemap index",
  robots.sitemap,
  "https://example.org/sitemap.xml",
);
eq(
  "no configured base means no broken relative sitemap URL",
  robotsRules("").sitemap,
  undefined,
);

console.log("structured data is honest per family");
function typesIn(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((v) => typesIn(v, found));
  } else if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (key === "@type" && typeof v === "string") found.push(v);
      else typesIn(v, found);
    }
  }
  return found;
}
const collection = collectionPageJsonLd({
  name: "1860s",
  url: "https://example.org/decades/1860s",
  temporalCoverage: "1860-1869",
  items: [
    {
      name: "Battle of </script> Example",
      dateLabel: "1 July 1863",
      locationName: "Gettysburg, Pennsylvania",
    },
  ],
});
eq("year/rollup/topic pages are CollectionPage", collection["@type"], "CollectionPage");
check(
  "no schema.org/Event anywhere in the collection markup",
  !typesIn(collection).includes("Event"),
);
check(
  "no EventScheduled for something in the past",
  !JSON.stringify(collection).includes("EventScheduled"),
);
check(
  "serializeJsonLd cannot break out of the script tag",
  !serializeJsonLd(collection).includes("</script>"),
);
eq(
  "breadcrumb positions are 1-based and ordered",
  JSON.stringify(
    (breadcrumbJsonLd([
      { name: "Years", url: "https://example.org/years" },
      { name: "1860s", url: "https://example.org/decades/1860s" },
    ])["itemListElement"] as { position: number }[]).map((i) => i.position),
  ),
  "[1,2]",
);

const person = personJsonLd({
  name: "Example Person",
  url: "https://example.org/people/example",
  birthDate: "1980-05-01",
  living: true,
  wikidataQid: "Q42",
});
eq("person pages are Person", person["@type"], "Person");
eq("a living person's birthDate is year-only", person["birthDate"], "1980");
check("no jobTitle is invented", !("jobTitle" in person));
eq(
  "sameAs comes from the stored QID",
  person["sameAs"],
  "https://www.wikidata.org/wiki/Q42",
);
check(
  "no QID means no sameAs, never a backfilled guess",
  !("sameAs" in personJsonLd({ name: "X", url: "https://example.org/x" })),
);
eq("a non-QID is not a sameAs", wikidataSameAs("Douglas Adams"), undefined);

const place = placeJsonLd({
  name: "Salt Lake City, Utah",
  url: "https://example.org/places/salt-lake-city",
  coordinates: [-111.891, 40.7608],
});
eq("place pages are Place", place["@type"], "Place");
eq(
  "GeoCoordinates keep longitude/latitude straight",
  JSON.stringify(place["geo"]),
  JSON.stringify({
    "@type": "GeoCoordinates",
    longitude: -111.891,
    latitude: 40.7608,
  }),
);
check(
  "no Event markup in person or place data either",
  !typesIn([person, place]).includes("Event"),
);

console.log("the link graph has no orphans");
const orphanGraph = new Map<string, string[]>([
  ["/", ["/map"]],
  ["/map", ["/years"]],
  ["/years", ["/map"]],
]);
eq(
  "an unlinked gated page is reported as an orphan",
  findOrphans(orphanGraph, ["/years/1945"]).join(","),
  "/years/1945",
);
eq(
  "a linked page within six clicks is not an orphan",
  findOrphans(orphanGraph, ["/years"]).length,
  0,
);
eq(
  "home to years index is two clicks",
  reachableDepths(orphanGraph, "/").get("/years"),
  2,
);

// ── Real seed data invariants ───────────────────────────────────────────────

console.log("real data/map-data.json");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const todayIso = new Date().toISOString().slice(0, 10);
const input: DiscoverabilityInput = {
  years: gatedWindows(data.locations, "year", todayIso),
  decades: gatedWindows(data.locations, "decade", todayIso),
  centuries: gatedWindows(data.locations, "century", todayIso),
  millennia: gatedWindows(data.locations, "millennium", todayIso),
  dataLastUpdated: data.lastUpdated,
};
const gatedPaths = [
  ...input.years,
  ...input.decades,
  ...input.centuries,
  ...input.millennia,
].map(({ window: win }) => win.href);
const sitemapPaths = allSitemapPaths(input);
check(
  "every gated window is in a sitemap segment",
  gatedPaths.every((p) => sitemapPaths.includes(p)),
);
check(
  "no sitemap path is the redirecting home page",
  !sitemapPaths.includes("/"),
);
check(
  "no sitemap path is a thin window below the gate",
  sitemapPaths.every(
    (p) => STATIC_PATHS.includes(p) || gatedPaths.includes(p),
  ),
);
check(
  "every segment is under the protocol URL cap",
  PAGE_FAMILIES.every(
    (spec) => entriesForFamily(spec.family, input).length <= 50_000,
  ),
);

// Follow a rendered href the way a crawler does: a window below the gate
// permanently redirects to its parent rollup, repeatedly, until a page
// (or a 404 millennium) is reached.
function windowForHref(href: string): TimeWindow | null {
  const [family, slug] = href.split("/").filter(Boolean);
  if (!slug) return null;
  switch (family) {
    case "years": {
      const year = parseYearSlug(slug);
      return year === null ? null : yearWindow(year);
    }
    case "decades":
      return parseDecadeSlug(slug);
    case "centuries":
      return parseCenturySlug(slug);
    case "millennia":
      return parseMillenniumSlug(slug);
    default:
      return null;
  }
}
function resolveRedirect(href: string): string | null {
  let win = windowForHref(href);
  while (win) {
    const count = eventsInWindow(data.locations, win, todayIso).total;
    const resolution = resolveWindow(win, count);
    if (resolution.status === "page") return win.href;
    if (resolution.status === "not-found") return null;
    win = resolution.target;
  }
  return null;
}

const graph = frontDoorLinkGraph(input);
const orphans = findOrphans(graph, sitemapPaths, 6, resolveRedirect);
eq(
  `every sitemap page is reachable from home within six clicks (${sitemapPaths.length} pages)`,
  orphans.join(","),
  "",
);
const depths = reachableDepths(graph, "/", resolveRedirect);
check(
  "the years index is reachable from the map link",
  (depths.get("/years") ?? Infinity) <= 2,
);
check(
  "/near and /calendars are linked from the years index",
  (depths.get("/near") ?? Infinity) <= 3 &&
    (depths.get("/calendars") ?? Infinity) <= 3,
);

if (failures > 0) {
  console.error(`\n${failures} discoverability check(s) failed`);
  process.exit(1);
}
console.log("\nall discoverability checks passed");
