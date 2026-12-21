// Verifies lib/whats-new.ts against plan 73's rules — first publish only,
// the 30-day window with week-by-week paging, the 30-day badge, link-only
// rows in the feed, and the seed never appearing as new.
//
//   npm run whats-new:verify
//
// No database, no server: pure functions over synthetic events plus the
// real data/map-data.json invariants (no seed event carries publishedAt,
// so /new over the seed is honestly empty).

import fs from "node:fs";
import path from "node:path";
import {
  buildAtomFeed,
  collectTracked,
  countSince,
  escapeXml,
  eventHref,
  isLinkOnly,
  isNewBadge,
  pickRandomEvent,
  whatsNewPage,
  windowForPage,
} from "../lib/whats-new";
import type {
  HistoricalEvent,
  HistoricalEventsData,
  HistoricalLocation,
} from "../app/map/types";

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

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-13T12:00:00.000Z");
const ago = (days: number): string => new Date(NOW - days * DAY).toISOString();

function ev(partial: Partial<HistoricalEvent> & { id: string }): HistoricalEvent {
  return {
    title: partial.id,
    description: "description prose",
    date: "1847-07-24",
    ...partial,
  };
}
function loc(id: string, name: string, events: HistoricalEvent[]): HistoricalLocation {
  return { id, name, coordinates: [-111.9, 40.76], events };
}

const locations: HistoricalLocation[] = [
  loc("slc", "Salt Lake City, Utah", [
    ev({ id: "seed-1" }), // no publishedAt: predates tracking
    ev({ id: "seed-2", publishedAt: null }),
    ev({ id: "today", publishedAt: ago(0), title: "Today <&> \"quoted\"" }),
    ev({ id: "week-ago", publishedAt: ago(7) }),
    ev({ id: "edge-30", publishedAt: ago(30) }),
    ev({ id: "day-31", publishedAt: ago(31) }),
    ev({ id: "day-44", publishedAt: ago(44), date: "1896-01-04" }),
    ev({ id: "future", publishedAt: ago(-1) }),
    ev({ id: "garbage", publishedAt: "not-a-date" }),
  ]),
  loc("ogden", "Ogden, Utah", [
    ev({
      id: "brit",
      publishedAt: ago(1),
      sourceId: "britannica",
      source: "Encyclopaedia Britannica",
      description: "SECRET BRITANNICA PROSE",
    }),
  ]),
];

console.log("first publish only: untracked, future and invalid never list");
const tracked = collectTracked(locations, NOW);
eq("tracked count", tracked.entries.length, 6);
eq("untracked count (2 seed + future + garbage)", tracked.untrackedCount, 4);
eq("newest first", tracked.entries[0]?.event.id, "today");
eq("then yesterday's", tracked.entries[1]?.event.id, "brit");
check(
  "no seed/future/garbage in list",
  tracked.entries.every(
    (e) => !["seed-1", "seed-2", "future", "garbage"].includes(e.event.id),
  ),
);

console.log("30-day window, week-by-week paging, no overlap or gaps");
const page0 = whatsNewPage(locations, { page: 0, nowMs: NOW });
eq("page 0 holds last 30 days incl. the edge", page0.entries.length, 4);
check("page 0 has older weeks behind it", page0.hasOlder);
const page1 = whatsNewPage(locations, { page: 1, nowMs: NOW });
eq("page 1 is the next week back", page1.entries.map((e) => e.event.id).join(), "day-31");
const page2 = whatsNewPage(locations, { page: 2, nowMs: NOW });
eq("page 2 the week after", page2.entries.map((e) => e.event.id).join(), "day-44");
check("page 2 has nothing older", !page2.hasOlder);
eq("older pages know newer exist", page1.newerCount, 4);
const w0 = windowForPage(0, NOW);
const w1 = windowForPage(1, NOW);
eq("windows tile exactly", w1.endMs, w0.startMs);
eq("negative page clamps to 0", windowForPage(-3, NOW).page, 0);
check(
  "grouped by publish day, newest day first",
  page0.days.length === 4 && page0.days[0]?.day === "2026-12-13",
);

console.log("badge: 30 days from first publish, then expires");
check("today is badged", isNewBadge(ev({ id: "a", publishedAt: ago(0) }), NOW));
check("day 30 still badged", isNewBadge(ev({ id: "b", publishedAt: ago(30) }), NOW));
check("day 31 not badged", !isNewBadge(ev({ id: "c", publishedAt: ago(31) }), NOW));
check("untracked never badged", !isNewBadge(ev({ id: "d" }), NOW));
check("future never badged", !isNewBadge(ev({ id: "e", publishedAt: ago(-1) }), NOW));

console.log("new-here filters: place and time window");
eq(
  "place substring",
  whatsNewPage(locations, { nowMs: NOW, filters: { place: "ogden" } }).entries.length,
  1,
);
eq(
  "place by id",
  whatsNewPage(locations, { nowMs: NOW, filters: { place: "slc" } }).trackedCount,
  5,
);
eq(
  "time window excludes 1847, keeps 1896 (older page)",
  whatsNewPage(locations, {
    page: 2,
    nowMs: NOW,
    filters: { fromYear: 1800, toYear: 1899 },
  }).entries.length,
  1,
);
eq(
  "thin slice is honestly empty",
  whatsNewPage(locations, { nowMs: NOW, filters: { place: "nowhere" } }).entries.length,
  0,
);

console.log("last-seen counting (device-local marker)");
eq("no mark: whole window counts", countSince([ago(1), ago(2)], null), 2);
eq("after mark only", countSince([ago(1), ago(2)], NOW - 1.5 * DAY), 1);
eq("nothing after a fresh mark", countSince([ago(1)], NOW), 0);

console.log("link-only rows and the Atom feed");
const brit = locations[1]!.events[0]!;
check("britannica detected by source", isLinkOnly(brit, []));
check(
  "ordinary event is not link-only",
  !isLinkOnly(ev({ id: "x", source: "Utah Division of State History" }), []),
);
const feed = buildAtomFeed({
  entries: page0.entries,
  sources: [{ id: "britannica", name: "Encyclopaedia Britannica" }],
  base: "https://example.test",
  updatedMs: NOW,
});
check("feed is an Atom document", feed.startsWith('<?xml version="1.0"') && feed.includes('<feed xmlns="http://www.w3.org/2005/Atom">'));
eq("one entry per event", (feed.match(/<entry>/g) ?? []).length, 4);
check("no britannica prose in feed", !feed.includes("SECRET BRITANNICA PROSE"));
check("no description prose at all in feed", !feed.includes("description prose"));
check("titles are XML-escaped", feed.includes("Today &lt;&amp;&gt; &quot;quoted&quot;"));
check("published timestamps present", feed.includes(`<published>${ago(0)}</published>`));
check("stable urn ids", feed.includes("urn:historical-map:event:today"));
eq("escapeXml", escapeXml(`<a href="x">&'</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;");
const emptyFeed = buildAtomFeed({ entries: [], base: "", updatedMs: NOW });
check("empty feed still valid shape", emptyFeed.includes("</feed>") && !emptyFeed.includes("<entry>"));

console.log("surprise me: uniform pick over published events");
eq("rng 0 picks the first", pickRandomEvent(locations, () => 0)?.event.id, "seed-1");
eq("rng near 1 picks the last", pickRandomEvent(locations, () => 0.999)?.event.id, "brit");
eq("no events, no pick", pickRandomEvent([], () => 0), null);
eq("row link is the year page", eventHref(ev({ id: "y", date: "1847-07-24" })), "/years/1847");

console.log("real seed data: no seed event ever appears as new");
const seed = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const seedEvents = seed.locations.flatMap((l) => l.events);
// The seed grows (the curated 44 plus the preview highlights), so the
// checks below hold for whatever it holds rather than a fixed count.
check("seed holds events", seedEvents.length > 0);
check(
  "no seed event carries publishedAt",
  seedEvents.every((e) => !e.publishedAt),
);
const seedPage = whatsNewPage(seed.locations, { nowMs: Date.now() });
eq("/new over the seed is empty", seedPage.entries.length, 0);
eq(
  "every seed event counted as predating tracking",
  seedPage.untrackedCount,
  seedEvents.length,
);
check(
  "seed lastUpdated is not borrowed as a publish time",
  seedPage.trackedCount === 0 && typeof seed.lastUpdated === "string",
);

if (failures > 0) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall whats-new checks passed");
