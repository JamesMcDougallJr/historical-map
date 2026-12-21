// Verifies lib/compare.ts against plan 69's rules — cumulative pane
// membership (plan 50's cursor), the what-changed set differences, thin
// panes, and the share-URL params.
//
//   npm run compare:verify
//
// No database, no server: pure functions over synthetic events plus the
// real data/map-data.json invariants (counts partition, swap symmetry).

import fs from "node:fs";
import path from "node:path";
import {
  compareHref,
  compareYears,
  eventYearRange,
  paneEntries,
  parseCompareYear,
  parseViewport,
  THIN_THRESHOLD,
} from "../lib/compare";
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

const loc = (id: string, events: HistoricalEvent[]): HistoricalLocation => ({
  id,
  name: `Place ${id}`,
  coordinates: [0, 0],
  events,
});
const ev = (
  id: string,
  date: string,
  datePrecision?: HistoricalEvent["datePrecision"],
): HistoricalEvent => ({
  id,
  title: `Event ${id}`,
  description: "",
  date,
  ...(datePrecision ? { datePrecision } : {}),
});
const today = "2026-12-13";

const places = [
  loc("alpha", [ev("a1", "1847-07-24"), ev("a2", "1896-01-04")]),
  loc("beta", [ev("b1", "1869-05-10"), ev("b2", "1850-01-01", "circa")]),
  loc("gamma", [ev("g1", "2002-02-08"), ev("future", "2999-01-01")]),
];

console.log("pane membership is cumulative (plan 50 cursor)");
eq("by 1846: nothing yet", paneEntries(places, 1846, today).length, 0);
eq(
  "by 1869: 1847 + circa-1850 + 1869, chronological",
  paneEntries(places, 1869, today).map((e) => e.event.id).join(","),
  "a1,b2,b1",
);
eq("by 2002: all five, future excluded", paneEntries(places, 2002, today).length, 5);
eq("by 2999: future still excluded", paneEntries(places, 2999, today).length, 5);
check(
  "circa event is flagged uncertain, day event is not",
  paneEntries(places, 1869, today).find((e) => e.event.id === "b2")!.uncertain &&
    !paneEntries(places, 1869, today).find((e) => e.event.id === "a1")!.uncertain,
);

console.log("what changed: set differences");
const cmp = compareYears(places, 1869, 2002, today);
eq("left count", cmp.a.eventCount, 3);
eq("right count", cmp.b.eventCount, 5);
eq("both = the earlier pane (cumulative)", cmp.both.map((e) => e.event.id).join(","), "a1,b2,b1");
eq("only left is empty when left is earlier", cmp.onlyA.length, 0);
eq("only right = what began between", cmp.onlyB.map((e) => e.event.id).join(","), "a2,g1");
eq("places only right", cmp.placesOnlyB.map((p) => p.id).join(","), "gamma");
eq("places both", cmp.placesBoth.map((p) => p.id).join(","), "alpha,beta");
eq("place counts", `${cmp.a.placeCount}/${cmp.b.placeCount}`, "2/3");
check(
  "counts partition: both + onlyA = a, both + onlyB = b",
  cmp.both.length + cmp.onlyA.length === cmp.a.eventCount &&
    cmp.both.length + cmp.onlyB.length === cmp.b.eventCount,
);

console.log("swap symmetry and same-year");
const swapped = compareYears(places, 2002, 1869, today);
eq("swapped onlyA = original onlyB", swapped.onlyA.length, cmp.onlyB.length);
eq("swapped onlyB = original onlyA", swapped.onlyB.length, cmp.onlyA.length);
eq("swapped both = original both", swapped.both.length, cmp.both.length);
const same = compareYears(places, 1869, 1869, today);
eq("same year: everything in both", same.both.length, 3);
eq("same year: nothing only on a side", same.onlyA.length + same.onlyB.length, 0);

console.log("thin panes are named, not hidden");
eq("thin threshold reuses the year gate", THIN_THRESHOLD, 5);
check("3-event pane is thin", cmp.a.thin);
check("5-event pane is not thin", !cmp.b.thin);
check("empty pane is thin", compareYears(places, 1800, 2002, today).a.thin);

console.log("year range defaults");
const range = eventYearRange(places, today);
eq("first event year", range?.first, 1847);
eq("last event year excludes future", range?.last, 2002);
eq("no events, no range", eventYearRange([], today), null);

console.log("share-URL params");
eq('"1869" parses', parseCompareYear("1869"), 1869);
eq('"44-bce" parses to astronomical -43', parseCompareYear("44-bce"), -43);
eq('"0" is not a year', parseCompareYear("0"), null);
eq("garbage is not a year", parseCompareYear("soon"), null);
eq("missing is null", parseCompareYear(undefined), null);
eq(
  "href carries both years",
  compareHref(1869, 1896),
  "/compare?a=1869&b=1896",
);
eq(
  "href carries BCE slug and viewport",
  compareHref(-43, 1869, { lon: -111.891, lat: 40.7608, zoom: 7 }),
  "/compare?a=44-bce&b=1869&lon=-111.8910&lat=40.7608&z=7.00",
);
const vp = parseViewport({ lon: "-111.891", lat: "40.7608", z: "7" });
check("viewport parses", vp !== null && vp.zoom === 7);
eq("partial viewport rejected", parseViewport({ lon: "-111" }), null);
eq(
  "out-of-range viewport rejected",
  parseViewport({ lon: "999", lat: "0", z: "7" }),
  null,
);

console.log("real data invariants");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const real = eventYearRange(data.locations, today);
check("real data has a year range", real !== null);
if (real) {
  const full = compareYears(data.locations, real.first, real.last, today);
  console.log(
    `       ${full.a.label}: ${full.a.eventCount} events; ${full.b.label}: ${full.b.eventCount} events; both ${full.both.length}, only-right ${full.onlyB.length}`,
  );
  check(
    "real counts partition",
    full.both.length + full.onlyA.length === full.a.eventCount &&
      full.both.length + full.onlyB.length === full.b.eventCount,
  );
  check(
    "pane locations carry exactly the pane's events",
    full.b.locations.reduce((n, l) => n + l.events.length, 0) ===
      full.b.eventCount,
  );
  const mid = compareYears(data.locations, 1869, 1896, today);
  console.log(
    `       1869 vs 1896: ${mid.a.eventCount} vs ${mid.b.eventCount} events, ${mid.onlyB.length} began between`,
  );
  check("1869 pane is a subset of 1896 pane", mid.onlyA.length === 0);
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall compare-mode checks passed");
