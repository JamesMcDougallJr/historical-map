// Verifies lib/near.ts against plan 71's rules — the radius steps, the
// honest one-step widening, nearest-first order, thin-coverage honesty,
// the manual place fallback, reader units, and the privacy invariants
// (rounded cache key, no precise coordinate in a string).
//
//   npm run near:verify
//
// No database, no server, no geolocation: pure functions over synthetic
// places plus the real data/map-data.json invariants (a search from Salt
// Lake City finds Salt Lake City first; a search from the middle of
// nowhere is thin and names the distance to coverage). The browser prompt
// itself cannot run headlessly here; the denied/manual paths are covered
// by the place-resolution checks below and by code review of
// app/near/components/NearMe.tsx.

import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_RADIUS_METERS,
  MAX_NEAR_RESULTS,
  bboxForRadius,
  eventsWithinRadius,
  formatDistance,
  haversineMeters,
  isRadiusStep,
  isValidPoint,
  nearCacheKey,
  nearSearch,
  nextRadiusStep,
  resolvePlace,
  unitForLocale,
} from "../lib/near";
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
  check(
    name,
    actual === expected,
    `expected ${String(expected)}, got ${String(actual)}`,
  );
}

function near(name: string, actual: number, expected: number, tol: number) {
  check(
    name,
    Math.abs(actual - expected) <= tol,
    `expected ~${expected}±${tol}, got ${actual}`,
  );
}

console.log("haversine distance");
eq("same point is zero", haversineMeters({ lon: 0, lat: 0 }, { lon: 0, lat: 0 }), 0);
near(
  "one degree of latitude",
  haversineMeters({ lon: 0, lat: 0 }, { lon: 0, lat: 1 }),
  111_195,
  50,
);
near(
  "antipodal points",
  haversineMeters({ lon: 0, lat: 0 }, { lon: 180, lat: 0 }),
  20_015_114,
  1_000,
);
const slc = { lon: -111.891, lat: 40.7608 };
near(
  "Salt Lake City to Provo",
  haversineMeters(slc, { lon: -111.6585, lat: 40.2338 }),
  61_810,
  500,
);
near(
  "Salt Lake City to Fort Douglas",
  haversineMeters(slc, { lon: -111.8285, lat: 40.7739 }),
  5_461,
  100,
);

console.log("radius steps");
eq("default is neighbourhood (5 km)", DEFAULT_RADIUS_METERS, 5_000);
check("1 km is a step", isRadiusStep(1_000));
check("5 km is a step", isRadiusStep(5_000));
check("25 km is a step", isRadiusStep(25_000));
check("a free-form radius is not a step", !isRadiusStep(7_500));
check("a string radius is not a step", !isRadiusStep("5000"));
eq("walking widens to neighbourhood", nextRadiusStep(1_000), 5_000);
eq("neighbourhood widens to driving", nextRadiusStep(5_000), 25_000);
eq("driving widens no further", nextRadiusStep(25_000), null);

console.log("point validation");
check("a real point validates", isValidPoint(slc));
check("latitude past the pole rejected", !isValidPoint({ lon: 0, lat: 91 }));
check("longitude past the seam rejected", !isValidPoint({ lon: 181, lat: 0 }));
check("NaN rejected", !isValidPoint({ lon: NaN, lat: 0 }));
check("strings rejected", !isValidPoint({ lon: "-111.9", lat: "40.7" }));
check("null rejected", !isValidPoint(null));

console.log("bounding box prefilter");
const bbox = bboxForRadius(slc, 5_000);
check("box contains the center", !!bbox && bbox[0] < slc.lon && slc.lon < bbox[2] && bbox[1] < slc.lat && slc.lat < bbox[3]);
check(
  "box contains a point 5 km north",
  !!bbox && 40.7608 + 0.0449 < bbox[3],
);
eq("antimeridian circle has no box", bboxForRadius({ lon: 179.99, lat: 0 }, 25_000), null);
eq("polar circle has no box", bboxForRadius({ lon: 0, lat: 89.99 }, 25_000), null);

console.log("cache key privacy");
const key = nearCacheKey({ lon: -111.8912345, lat: 40.7608123 }, 5_000);
eq("key rounds to 3 decimal places", key, "near:40.761,-111.891:5000");
check("precise coordinate is not in the key", !key.includes("8912345"));
eq(
  "two readers in one neighbourhood share a key",
  nearCacheKey({ lon: -111.8914, lat: 40.7609 }, 5_000),
  nearCacheKey({ lon: -111.8906, lat: 40.7607 }, 5_000),
);

console.log("reader units");
eq("en-US reads miles", unitForLocale("en-US"), "miles");
eq("en-GB reads kilometres", unitForLocale("en-GB"), "kilometres");
eq("no locale reads kilometres", unitForLocale(undefined), "kilometres");
eq("600 m stays metres", formatDistance(600, "kilometres"), "600 m");
eq("1.2 km keeps a decimal", formatDistance(1_200, "kilometres"), "1.2 km");
eq("25 km rounds", formatDistance(25_000, "kilometres"), "25 km");
eq("5 km in miles", formatDistance(5_000, "miles"), "3.1 mi");
eq("25 km in miles", formatDistance(25_000, "miles"), "16 mi");
eq("short hop in feet", formatDistance(60, "miles"), "197 ft");

// Synthetic places along a meridian: 0.01° of latitude is about 1.11 km.
const ev = (id: string, date: string): HistoricalEvent => ({
  id,
  title: `Event ${id}`,
  description: "",
  date,
});
const loc = (
  id: string,
  name: string,
  lat: number,
  events: HistoricalEvent[],
): HistoricalLocation => ({ id, name, coordinates: [0, lat], events });
const places = [
  loc("here", "Here Town, Utah", 0, [ev("h1", "1900-01-01"), ev("h2", "1850-01-01")]),
  loc("near", "Nearville, Utah", 0.02, [ev("n1", "1800-01-01")]), // ~2.2 km
  loc("far", "Far City, Utah", 0.1, [ev("f1", "1700-01-01")]), // ~11 km
  loc("remote", "Remote, Utah", 1, [ev("r1", "1600-01-01")]), // ~111 km
];
const origin = { lon: 0, lat: 0 };

console.log("radius query, nearest first");
const within5 = eventsWithinRadius(places, origin, 5_000);
eq("5 km holds here + nearville", within5.length, 3);
eq(
  "nearest first, date breaks the tie at one pin",
  within5.map((r) => r.event.id).join(","),
  "h2,h1,n1",
);
eq("1 km holds only here", eventsWithinRadius(places, origin, 1_000).length, 2);
eq("25 km adds far city", eventsWithinRadius(places, origin, 25_000).length, 4);

console.log("honest widening");
const widened = nearSearch(places, { lon: 0, lat: 0.05 }, 1_000); // ~5.6 km from nearville/far
eq("empty walking radius widens one step", widened.widenedFromMeters, 1_000);
eq("widened search runs at neighbourhood", widened.radiusMeters, 5_000);
const noWiden = nearSearch(places, origin, 1_000);
eq("a radius with results does not widen", noWiden.widenedFromMeters, null);
const oneStepOnly = nearSearch(places, { lon: 0, lat: 0.5 }, 1_000);
eq("widening is one step, not to driving", oneStepOnly.radiusMeters, 5_000);
eq("still empty after one step", oneStepOnly.results.length, 0);
check("empty after widening is thin coverage", oneStepOnly.thinCoverage);
check(
  "empty state names the nearest published event",
  oneStepOnly.nearestBeyond?.event.id === "r1" ||
    oneStepOnly.nearestBeyond?.event.id === "f1",
);
const driving = nearSearch(places, { lon: 0, lat: 0.5 }, 25_000);
eq("driving radius never widens", driving.widenedFromMeters, null);
eq("beyond driving is the coverage note, not a bigger circle", driving.results.length, 0);

console.log("thin coverage and the cap");
check("two results is thin", nearSearch(places, origin, 1_000).thinCoverage);
check("three results is not thin", !nearSearch(places, origin, 5_000).thinCoverage);
const crowded = [
  loc(
    "crowd",
    "Crowd City, Utah",
    0,
    Array.from({ length: MAX_NEAR_RESULTS + 10 }, (_, i) =>
      ev(`c${i}`, "1900-01-01"),
    ),
  ),
];
const capped = nearSearch(crowded, origin, 5_000);
eq("results are capped", capped.results.length, MAX_NEAR_RESULTS);
eq("the total before the cap is reported", capped.totalWithinRadius, MAX_NEAR_RESULTS + 10);
eq("no nearest-beyond when there are results", capped.nearestBeyond, null);
eq(
  "an empty map has no nearest-beyond",
  nearSearch([], origin, 5_000).nearestBeyond,
  null,
);

console.log("manual place fallback");
const exact = resolvePlace(places, "Nearville, Utah");
check("exact name resolves", exact.status === "resolved" && exact.location.id === "near");
const partial = resolvePlace(places, "nearville");
check("unique substring resolves", partial.status === "resolved" && partial.location.id === "near");
const ambiguous = resolvePlace(places, "utah");
check("several matches are the reader's to pick", ambiguous.status === "ambiguous");
const miss = resolvePlace(places, "Atlantis");
eq("an unpublished place is not found, never guessed", miss.status, "not-found");
const wordMiss = resolvePlace(places, "Far Town");
check(
  "a miss suggests places sharing a word",
  wordMiss.status === "not-found" &&
    wordMiss.suggestions.some((l) => l.id === "far"),
);
eq("empty query resolves nothing", resolvePlace(places, "  ").status, "not-found");

console.log("real data invariants");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const fromSlc = nearSearch(data.locations, slc, DEFAULT_RADIUS_METERS);
check("a search from Salt Lake City finds events", fromSlc.results.length > 0);
eq(
  "the nearest event is a Salt Lake City event",
  fromSlc.results[0]?.location.name,
  "Salt Lake City, Utah",
);
check(
  "results are nearest-first on real data",
  fromSlc.results.every(
    (r, i, all) => i === 0 || all[i - 1]!.distanceMeters <= r.distanceMeters,
  ),
);
check(
  "every result is inside the searched radius",
  fromSlc.results.every((r) => r.distanceMeters <= fromSlc.radiusMeters),
);
// Point Nemo, the ocean point farthest from any land. (0,0 in the Gulf of
// Guinea is only about 620 km from the seed's Accra pin.)
const fromNowhere = nearSearch(
  data.locations,
  { lon: -123.4, lat: -48.9 },
  25_000,
);
eq("the middle of the Pacific finds nothing", fromNowhere.results.length, 0);
check("and says coverage is thin there", fromNowhere.thinCoverage);
check(
  "and names how far coverage is",
  (fromNowhere.nearestBeyond?.distanceMeters ?? 0) > 1_000_000,
);
const typed = resolvePlace(data.locations, "Salt Lake City");
check(
  "typing Salt Lake City resolves on real data",
  typed.status === "resolved" || typed.status === "ambiguous",
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall near-me checks passed");
