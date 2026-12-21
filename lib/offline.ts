// Plan 74 (offline map): pure logic shared by the service worker contract,
// the /offline pack manager, and scripts/verify-offline.ts.
//
// Honest-slice notes, grounded in what exists in this checkout:
// - No Workbox/Serwist dependency is installed and none is added; the worker
//   in public/sw.js is hand-written to the same three strategies the plan
//   names (shell CacheFirst, tiles CacheFirst bounded, data NetworkFirst).
// - There is no plan 51 PMTiles base map, no plan 59 read API, no plan 37
//   version log, and no plan 39/53/34 submission review queue yet. The
//   pieces below that touch those are the minimal real slice: a PMTiles
//   range-request rule in the worker, pack reconciliation against the
//   current /api/data/locations response, and an outbox that only clears
//   on a confirmed stored receipt.
// - Tile terms: the base map is OpenStreetMap raster tiles
//   (ol/source/OSM, tile.openstreetmap.org). The OSM tile usage policy
//   discourages bulk downloading, so packs never bulk-download tiles.
//   Only tiles the reader actually viewed are runtime-cached, bounded
//   below, and attribution stays on the map (MapView keeps the OL
//   attribution control) and is repeated on the /offline page.

import type { HistoricalLocation } from "../app/map/types";

// ---------------------------------------------------------------------------
// Cache contract (public/sw.js mirrors these names and caps; the verify
// script asserts the two stay in step)
// ---------------------------------------------------------------------------

export const SW_VERSION = "v1";
export const SHELL_CACHE = `hm-shell-${SW_VERSION}`;
export const TILE_CACHE = `hm-tiles-${SW_VERSION}`;
export const DATA_CACHE = `hm-data-${SW_VERSION}`;
export const ALL_CACHES = [SHELL_CACHE, TILE_CACHE, DATA_CACHE] as const;

/** Pages precached at worker install so the shell opens with no network. */
export const PRECACHE_URLS = ["/map", "/offline", "/manifest.webmanifest"] as const;

/**
 * Opportunistic viewed-tile cache bounds. An OSM raster tile is roughly
 * 10-30 KB, so 1,500 entries is on the order of 15-45 MB worst case.
 * Eviction is oldest-first and applies only to this cache: packs live in
 * IndexedDB and are never auto-evicted.
 */
export const TILE_CACHE_MAX_ENTRIES = 1500;
export const TILE_CACHE_MAX_AGE_DAYS = 30;

/** Hosts whose tiles may be runtime-cached (viewed tiles only). */
export const TILE_HOSTS = [
  "tile.openstreetmap.org",
  "vtiles.openhistoricalmap.org",
  "basemap.nationalmap.gov",
] as const;

export const OSM_ATTRIBUTION =
  "Base map tiles (c) OpenStreetMap contributors, ODbL. Tiles are cached " +
  "only after you view them; packs never bulk-download tiles, per the " +
  "OpenStreetMap tile usage policy.";

// ---------------------------------------------------------------------------
// Staleness and New-badge rules (text labels, never colour alone)
// ---------------------------------------------------------------------------

/** Cached data older than this is labelled stale (open question 133). */
export const STALE_AFTER_DAYS = 7;
/** Plan 73 rule: a New badge expires 30 days after first publication. */
export const NEW_BADGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type Staleness = "fresh" | "stale";

export function staleness(cachedAtIso: string, now: Date): Staleness {
  const age = now.getTime() - Date.parse(cachedAtIso);
  return age > STALE_AFTER_DAYS * DAY_MS ? "stale" : "fresh";
}

/** Human label every cached view shows, e.g. "Last updated 2026-12-01 (stale)". */
export function lastUpdatedLabel(cachedAtIso: string, now: Date): string {
  const date = cachedAtIso.slice(0, 10);
  return staleness(cachedAtIso, now) === "stale"
    ? `Last updated ${date} - stale, refresh when you have a connection`
    : `Last updated ${date}`;
}

/**
 * Whether a cached snapshot may still show a New badge. Computed from the
 * first-published date at display time, so a stale snapshot never shows a
 * badge for an event that aged out. No event carries a first-published
 * date in the current schema, so callers pass undefined and get false.
 */
export function isNewBadge(
  firstPublishedIso: string | undefined,
  now: Date,
): boolean {
  if (!firstPublishedIso) return false;
  const age = now.getTime() - Date.parse(firstPublishedIso);
  return age >= 0 && age <= NEW_BADGE_DAYS * DAY_MS;
}

// ---------------------------------------------------------------------------
// Event-query cache key (plan 30 viewport + time window shape)
// ---------------------------------------------------------------------------

export interface EventQueryKey {
  /** [west, south, east, north] in degrees. */
  bbox: [number, number, number, number];
  fromYear?: number;
  toYear?: number;
}

/** Canonical key: rounded bbox so tiny pans reuse one cache entry. */
export function eventQueryCacheKey(q: EventQueryKey): string {
  const bbox = q.bbox.map((n) => n.toFixed(3)).join(",");
  return `events?bbox=${bbox}&from=${q.fromYear ?? ""}&to=${q.toYear ?? ""}`;
}

/** Small stable hash for a pack manifest's query fingerprint. */
export function queryHash(key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i += 1) {
    h = ((h << 5) + h + key.charCodeAt(i)) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------------------
// Offline packs
// ---------------------------------------------------------------------------

export interface PackSpec {
  name: string;
  centerLat: number;
  centerLon: number;
  radiusKm: number;
  fromYear?: number;
  toYear?: number;
  minZoom: number;
  maxZoom: number;
}

export interface PackManifest extends PackSpec {
  id: string;
  bbox: [number, number, number, number];
  /** Tiles the area would need. Reported, never bulk-downloaded (OSM terms). */
  tileCountEstimate: number;
  locationCount: number;
  eventCount: number;
  /** Bytes of event data stored for this pack in IndexedDB. */
  byteSize: number;
  queryHash: string;
  createdAt: string;
  lastValidatedAt: string;
  /** Attribution and licence note that travels with the cached data. */
  attribution: string;
}

export function bboxFromCenter(
  lat: number,
  lon: number,
  radiusKm: number,
): [number, number, number, number] {
  const latDelta = radiusKm / 111.32;
  const lonDelta =
    radiusKm / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return [
    Math.max(-180, lon - lonDelta),
    Math.max(-85, lat - latDelta),
    Math.min(180, lon + lonDelta),
    Math.min(85, lat + latDelta),
  ];
}

function lonToTileX(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom);
}

function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      2 ** zoom,
  );
}

/** Exact slippy-tile count for a bbox across a zoom range (estimate only). */
export function tileCountForBbox(
  bbox: [number, number, number, number],
  minZoom: number,
  maxZoom: number,
): number {
  let total = 0;
  for (let z = minZoom; z <= maxZoom; z += 1) {
    const width = Math.abs(lonToTileX(bbox[2], z) - lonToTileX(bbox[0], z)) + 1;
    const height =
      Math.abs(latToTileY(bbox[1], z) - latToTileY(bbox[3], z)) + 1;
    total += width * height;
  }
  return total;
}

export function eventYearOf(dateIso: string): number {
  // Dates may be BCE ("-0500-01-01"); parse the signed year prefix.
  const match = /^(-?\d+)-/.exec(dateIso);
  return match ? Number(match[1]) : Number.NaN;
}

/**
 * Locations inside the pack bbox with at least one event in the year
 * window; events outside the window are trimmed from the stored copy.
 */
export function filterLocationsForPack(
  locations: HistoricalLocation[],
  bbox: [number, number, number, number],
  fromYear?: number,
  toYear?: number,
): HistoricalLocation[] {
  const out: HistoricalLocation[] = [];
  for (const loc of locations) {
    const [lon, lat] = loc.coordinates;
    if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) {
      continue;
    }
    const events = loc.events.filter((e) => {
      const year = eventYearOf(e.date);
      if (Number.isNaN(year)) return fromYear === undefined && toYear === undefined;
      if (fromYear !== undefined && year < fromYear) return false;
      if (toYear !== undefined && year > toYear) return false;
      return true;
    });
    if (events.length > 0) out.push({ ...loc, events });
  }
  return out;
}

export function packByteSize(locations: HistoricalLocation[]): number {
  return new TextEncoder().encode(JSON.stringify(locations)).length;
}

export function buildPackManifest(
  spec: PackSpec,
  locations: HistoricalLocation[],
  now: Date,
  id: string,
): PackManifest {
  const bbox = bboxFromCenter(spec.centerLat, spec.centerLon, spec.radiusKm);
  const key = eventQueryCacheKey({
    bbox,
    ...(spec.fromYear !== undefined ? { fromYear: spec.fromYear } : {}),
    ...(spec.toYear !== undefined ? { toYear: spec.toYear } : {}),
  });
  return {
    ...spec,
    id,
    bbox,
    tileCountEstimate: tileCountForBbox(bbox, spec.minZoom, spec.maxZoom),
    locationCount: locations.length,
    eventCount: locations.reduce((n, l) => n + l.events.length, 0),
    byteSize: packByteSize(locations),
    queryHash: queryHash(key),
    createdAt: now.toISOString(),
    lastValidatedAt: now.toISOString(),
    attribution: OSM_ATTRIBUTION,
  };
}

export function validatePackSpec(spec: PackSpec): string | null {
  if (!spec.name.trim()) return "Give the pack a name.";
  if (spec.centerLat < -85 || spec.centerLat > 85)
    return "Latitude must be between -85 and 85.";
  if (spec.centerLon < -180 || spec.centerLon > 180)
    return "Longitude must be between -180 and 180.";
  if (spec.radiusKm <= 0 || spec.radiusKm > 500)
    return "Radius must be between 0 and 500 km.";
  if (spec.minZoom < 0 || spec.maxZoom > 18 || spec.minZoom > spec.maxZoom)
    return "Zoom range must be within 0-18, min no greater than max.";
  if (
    spec.fromYear !== undefined &&
    spec.toYear !== undefined &&
    spec.fromYear > spec.toYear
  )
    return "From year must not be after to year.";
  return null;
}

/**
 * Reconnect reconciliation without a plan 37 version log: pack events whose
 * ids no longer appear in the fresh location set are reported as withdrawn
 * (tombstoned, merged, or removed) and dropped from the pack view, never
 * silently kept. Returns the surviving locations and the withdrawn titles.
 */
export function reconcilePack(
  packLocations: HistoricalLocation[],
  freshLocations: HistoricalLocation[],
): { kept: HistoricalLocation[]; withdrawnTitles: string[] } {
  const freshEventIds = new Set<string>();
  for (const loc of freshLocations) {
    for (const e of loc.events) freshEventIds.add(e.id);
  }
  const withdrawnTitles: string[] = [];
  const kept: HistoricalLocation[] = [];
  for (const loc of packLocations) {
    const events = loc.events.filter((e) => {
      if (freshEventIds.has(e.id)) return true;
      withdrawnTitles.push(e.title);
      return false;
    });
    if (events.length > 0) kept.push({ ...loc, events });
  }
  return { kept, withdrawnTitles };
}

// ---------------------------------------------------------------------------
// Cached-only search
// ---------------------------------------------------------------------------

export interface CachedSearchHit {
  locationName: string;
  eventTitle: string;
  date: string;
}

/** Search runs only over cached pack data and the UI says so. */
export function searchCachedEvents(
  packs: { manifest: PackManifest; locations: HistoricalLocation[] }[],
  query: string,
  limit = 50,
): CachedSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: CachedSearchHit[] = [];
  for (const pack of packs) {
    for (const loc of pack.locations) {
      for (const e of loc.events) {
        const haystack =
          `${loc.name} ${e.title} ${e.description}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            locationName: loc.name,
            eventTitle: e.title,
            date: e.date,
          });
          if (hits.length >= limit) return hits;
        }
      }
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Queued submissions outbox (plan 39 correction / plan 53 suggestion)
// ---------------------------------------------------------------------------

export type SubmissionType = "correction" | "suggestion";

export interface QueuedSubmission {
  id: string;
  type: SubmissionType;
  /** Free text; capped by validateSubmission. */
  text: string;
  /** Optional event or location the submission refers to. */
  subjectRef?: string;
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export const SUBMISSION_MAX_TEXT = 4000;

export function validateSubmission(input: {
  type: string;
  text: string;
  subjectRef?: string;
}): string | null {
  if (input.type !== "correction" && input.type !== "suggestion")
    return "Type must be correction or suggestion.";
  if (!input.text.trim()) return "Submission text is empty.";
  if (input.text.length > SUBMISSION_MAX_TEXT)
    return `Submission text is over ${SUBMISSION_MAX_TEXT} characters.`;
  if (input.subjectRef && input.subjectRef.length > 200)
    return "Subject reference is too long.";
  return null;
}

/**
 * The outbox clears an entry only on a confirmed stored receipt. A 2xx
 * without stored:true, any error status, and any network failure all keep
 * the entry labelled waiting for connection. Nothing is shown as sent
 * before then.
 */
export function shouldClearOutboxEntry(
  status: number,
  body: { stored?: unknown } | null,
): boolean {
  return status >= 200 && status < 300 && body?.stored === true;
}

export function submissionStatusLabel(s: QueuedSubmission): string {
  return s.attempts === 0
    ? "Waiting for connection - not sent yet"
    : `Waiting for connection - not sent yet (${s.attempts} attempt${s.attempts === 1 ? "" : "s"})`;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
