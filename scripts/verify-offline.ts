// Verifies lib/offline.ts and the public/sw.js contract against plan 74.
//
//   npm run offline:verify
//
// No database, no server, no browser: pure logic plus source assertions
// that the hand-written worker keeps the rules the plan requires (no
// caching no-store/private or error responses, no bulk tile download,
// PMTiles range handling, update prompt instead of forced reload).
// Real service-worker behaviour still needs a browser pass.

import fs from "node:fs";
import path from "node:path";
import {
  DATA_CACHE,
  SHELL_CACHE,
  TILE_CACHE,
  TILE_CACHE_MAX_ENTRIES,
  bboxFromCenter,
  buildPackManifest,
  eventQueryCacheKey,
  eventYearOf,
  filterLocationsForPack,
  formatBytes,
  isNewBadge,
  lastUpdatedLabel,
  queryHash,
  reconcilePack,
  searchCachedEvents,
  shouldClearOutboxEntry,
  staleness,
  submissionStatusLabel,
  tileCountForBbox,
  validatePackSpec,
  validateSubmission,
} from "../lib/offline";
import type { HistoricalLocation } from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const now = new Date("2026-12-13T12:00:00Z");

// Staleness and New-badge rules.
check("fresh at 6 days", staleness("2026-12-07T12:00:00Z", now) === "fresh");
check("stale at 8 days", staleness("2026-12-05T12:00:00Z", now) === "stale");
check(
  "stale label is text with a date",
  lastUpdatedLabel("2026-12-01T00:00:00Z", now).includes("2026-12-01") &&
    lastUpdatedLabel("2026-12-01T00:00:00Z", now).includes("stale"),
);
check("new badge inside 30 days", isNewBadge("2026-11-20T00:00:00Z", now));
check("new badge expires after 30 days", !isNewBadge("2026-11-01T00:00:00Z", now));
check("no first-published date, no badge", !isNewBadge(undefined, now));

// Cache keys.
const keyA = eventQueryCacheKey({ bbox: [-112.001, 40.1, -111.9, 40.2], fromYear: 1800 });
const keyB = eventQueryCacheKey({ bbox: [-112.0014, 40.1004, -111.9, 40.2], fromYear: 1800 });
check("tiny pan reuses one cache key", keyA === keyB, `${keyA} vs ${keyB}`);
check("query hash is stable", queryHash(keyA) === queryHash(keyB));
check("query hash differs per window", queryHash(keyA) !== queryHash(eventQueryCacheKey({ bbox: [-112, 40, -111, 41] })));

// Pack geometry and filtering.
const bbox = bboxFromCenter(40.76, -111.89, 25);
check("bbox contains centre", bbox[0] < -111.89 && bbox[2] > -111.89 && bbox[1] < 40.76 && bbox[3] > 40.76);
check("tile count grows with zoom", tileCountForBbox(bbox, 14, 14) > tileCountForBbox(bbox, 10, 10));
check("tile count sums zoom range", tileCountForBbox(bbox, 10, 11) === tileCountForBbox(bbox, 10, 10) + tileCountForBbox(bbox, 11, 11));
check("BCE year parses", eventYearOf("-0500-01-01") === -500);

const locations: HistoricalLocation[] = [
  {
    id: "a",
    name: "Inside",
    coordinates: [-111.89, 40.76],
    events: [
      { id: "e1", title: "Railroad arrives", description: "Golden spike era", date: "1869-05-10" },
      { id: "e2", title: "Ancient camp", description: "Old", date: "-0500-01-01" },
    ],
  },
  {
    id: "b",
    name: "Outside",
    coordinates: [-100, 40],
    events: [{ id: "e3", title: "Far away", description: "Nope", date: "1900-01-01" }],
  },
];
const filtered = filterLocationsForPack(locations, bbox, 1800, 2000);
check("pack keeps only in-area, in-window events",
  filtered.length === 1 && filtered[0]?.events.length === 1 && filtered[0]?.events[0]?.id === "e1");

const manifest = buildPackManifest(
  { name: "Test", centerLat: 40.76, centerLon: -111.89, radiusKm: 25, fromYear: 1800, toYear: 2000, minZoom: 10, maxZoom: 14 },
  filtered,
  now,
  "pack-1",
);
check("manifest counts and attribution",
  manifest.eventCount === 1 && manifest.byteSize > 0 &&
  manifest.attribution.includes("OpenStreetMap") && manifest.tileCountEstimate > 0);
check("invalid pack spec rejected",
  validatePackSpec({ name: "", centerLat: 0, centerLon: 0, radiusKm: 10, minZoom: 1, maxZoom: 2 }) !== null);
check("oversize radius rejected",
  validatePackSpec({ name: "x", centerLat: 0, centerLon: 0, radiusKm: 9999, minZoom: 1, maxZoom: 2 }) !== null);

// Reconciliation: withdrawn events drop out and are named.
const reconciled = reconcilePack(filtered, [
  { id: "a", name: "Inside", coordinates: [-111.89, 40.76], events: [] },
]);
check("withdrawn event flagged and dropped",
  reconciled.kept.length === 0 && reconciled.withdrawnTitles[0] === "Railroad arrives");
const keptAll = reconcilePack(filtered, locations);
check("nothing withdrawn when fresh set matches",
  keptAll.withdrawnTitles.length === 0 && keptAll.kept.length === 1);

// Cached-only search.
const hits = searchCachedEvents([{ manifest, locations: filtered }], "railroad");
check("cached search finds pack event", hits.length === 1 && hits[0]?.locationName === "Inside");
check("cached search does not invent results", searchCachedEvents([{ manifest, locations: filtered }], "zzzz").length === 0);

// Outbox rules.
check("clears only on stored receipt", shouldClearOutboxEntry(202, { stored: true }));
check("2xx without stored keeps entry", !shouldClearOutboxEntry(200, { stored: false }));
check("501 keeps entry", !shouldClearOutboxEntry(501, { stored: false }));
check("null body keeps entry", !shouldClearOutboxEntry(202, null));
check("waiting label says not sent",
  submissionStatusLabel({ id: "1", type: "correction", text: "x", queuedAt: now.toISOString(), attempts: 0 }).includes("not sent"));
check("submission validation", validateSubmission({ type: "correction", text: " " }) !== null &&
  validateSubmission({ type: "suggestion", text: "A real one" }) === null &&
  validateSubmission({ type: "spam", text: "x" }) !== null);
check("formatBytes", formatBytes(512) === "512 B" && formatBytes(2048) === "2.0 KB");

// Worker contract: source assertions.
const sw = fs.readFileSync(path.resolve("public/sw.js"), "utf-8");
check("worker cache names match lib", sw.includes(SHELL_CACHE.replace("-v1", "")) && sw.includes("hm-tiles-") && sw.includes("hm-data-") && TILE_CACHE.startsWith("hm-tiles-") && DATA_CACHE.startsWith("hm-data-"));
check("tile cap matches lib", sw.includes(`TILE_MAX_ENTRIES = ${TILE_CACHE_MAX_ENTRIES}`));
check("worker refuses no-store/private", sw.includes("no-store") && sw.includes("private"));
check("worker caches only 200s", sw.includes("response.status !== 200"));
check("non-GET is network-only", sw.includes('request.method !== "GET"'));
check("PMTiles range slicing present", sw.includes(".pmtiles") && sw.includes("206") && sw.includes("content-range"));
check("PMTiles never precached", !/PRECACHE_URLS = \[[^\]]*pmtiles/.test(sw));
check("update waits for reader", sw.includes("SKIP_WAITING") && !sw.includes("install\", (event) => {\n  self.skipWaiting"));
check("offline fallback page", sw.includes('cache.match("/offline")'));
check("sign-in routes bypass the worker", sw.includes('url.pathname.startsWith("/auth/")) return;'));
check("no bulk tile download loop", !sw.includes("tile.openstreetmap.org/{z}"));

const manifestTs = fs.readFileSync(path.resolve("app/manifest.ts"), "utf-8");
check("manifest has 192 and 512 icons", manifestTs.includes("192x192") && manifestTs.includes("512x512"));
check("icons exist on disk",
  fs.existsSync(path.resolve("public/icons/icon-192.png")) &&
  fs.existsSync(path.resolve("public/icons/icon-512.png")));
// The manifest promises these sizes, so the files must really be them:
// a PNG's width and height sit at bytes 16-23 of its IHDR chunk.
function pngSize(file: string): [number, number] {
  const b = fs.readFileSync(path.resolve(file));
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
check("icon-192 is 192x192", pngSize("public/icons/icon-192.png").join("x") === "192x192");
check("icon-512 is 512x512", pngSize("public/icons/icon-512.png").join("x") === "512x512");

if (failures > 0) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nAll offline checks passed.");
