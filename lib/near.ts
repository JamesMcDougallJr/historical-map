// Events near me (plan 71): find history where you are standing.
//
// Pure radius math and result shaping for /near. No database, no React, no
// logging: every function here is verifiable by scripts/verify-near.ts.
//
// Privacy is the design, not a footnote (plan 71): a reader's coordinates
// exist only as a query parameter in memory. Nothing in this module stores
// them, and the one place a center is turned into a string — the plan 43
// cache key — rounds to 3 decimal places (about 100 m) first, so no precise
// coordinate ever becomes a key, a log line, or a URL. The API route takes
// coordinates in a POST body for the same reason: a URL leaks into browser
// history, server logs and referers; a body does not.
//
// Ordering is nearest first. Plan 46's notability bands do not exist as
// data yet, so nothing here invents a band to rank a crowded radius by —
// distance, then date, then title is the whole order until they land.

import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";

/** A point on Earth. Longitude first, matching HistoricalLocation.coordinates. */
export interface GeoPoint {
  lon: number;
  lat: number;
}

/**
 * The three fixed radius steps (plan 71, open question 123 answered with
 * fixed steps): walking, neighbourhood, driving. Fixed steps keep the
 * cache key and the analytics vocabulary small, and stop a radius query
 * from being a free-form enumeration dial.
 */
export const RADIUS_STEPS = [
  { id: "walking", label: "Walking", meters: 1_000 },
  { id: "neighbourhood", label: "Neighbourhood", meters: 5_000 },
  { id: "driving", label: "Driving", meters: 25_000 },
] as const;

export type RadiusStepId = (typeof RADIUS_STEPS)[number]["id"];

/** Neighbourhood is the default (plan 71). */
export const DEFAULT_RADIUS_METERS = 5_000;

/** Widening stops at driving distance; beyond that is a coverage note. */
export const MAX_RADIUS_METERS = 25_000;

/** At or below this many results, the list says the map is thin here yet. */
export const THIN_COVERAGE_MAX = 2;

/** Nearest-first cap per search, so one circle cannot dump the database. */
export const MAX_NEAR_RESULTS = 50;

/**
 * A fix wider than this is coarse (cell-tower scale): the circle widens
 * and the page says so instead of implying metre precision.
 */
export const COARSE_FIX_METERS = 1_000;

const EARTH_RADIUS_METERS = 6_371_008.8;

export function isRadiusStep(meters: unknown): meters is number {
  return RADIUS_STEPS.some((step) => step.meters === meters);
}

/** The next radius step up, or null at driving distance. */
export function nextRadiusStep(meters: number): number | null {
  const idx = RADIUS_STEPS.findIndex((step) => step.meters === meters);
  if (idx < 0 || idx >= RADIUS_STEPS.length - 1) return null;
  return RADIUS_STEPS[idx + 1]!.meters;
}

export function isValidPoint(point: unknown): point is GeoPoint {
  if (typeof point !== "object" || point === null) return false;
  const { lon, lat } = point as Record<string, unknown>;
  return (
    typeof lon === "number" &&
    typeof lat === "number" &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/** Great-circle distance in metres (haversine; stable at short ranges). */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A bounding box that certainly contains the circle, for reusing plan 30's
 * viewport query as a prefilter before the exact haversine cut. Returns
 * null where a box cannot represent the circle (crossing the antimeridian
 * or covering a pole) — the caller then searches unfiltered rather than
 * silently dropping results across the seam.
 */
export function bboxForRadius(
  center: GeoPoint,
  radiusMeters: number,
): [number, number, number, number] | null {
  const latDelta = (radiusMeters / EARTH_RADIUS_METERS) * (180 / Math.PI);
  const minLat = center.lat - latDelta;
  const maxLat = center.lat + latDelta;
  if (minLat <= -90 || maxLat >= 90) return null;
  const lonDelta = latDelta / Math.cos((center.lat * Math.PI) / 180);
  const minLon = center.lon - lonDelta;
  const maxLon = center.lon + lonDelta;
  if (minLon < -180 || maxLon > 180) return null;
  return [minLon, minLat, maxLon, maxLat];
}

/**
 * The plan 43 cache key: rounded center (3 decimal places, about 100 m)
 * plus the radius step. Two readers in the same neighbourhood share a key;
 * a precise coordinate is never one.
 */
export function nearCacheKey(center: GeoPoint, radiusMeters: number): string {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return `near:${round(center.lat).toFixed(3)},${round(center.lon).toFixed(3)}:${radiusMeters}`;
}

export interface NearEvent {
  event: HistoricalEvent;
  location: HistoricalLocation;
  distanceMeters: number;
}

/**
 * Every published event within the radius, nearest first. Distance is to
 * the event's published coordinates (its location's pin), as the crow
 * flies — no routing, no driving time (plan 71 is not directions).
 */
export function eventsWithinRadius(
  locations: HistoricalLocation[],
  center: GeoPoint,
  radiusMeters: number,
): NearEvent[] {
  const results: NearEvent[] = [];
  for (const location of locations) {
    const [lon, lat] = location.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const distanceMeters = haversineMeters(center, { lon, lat });
    if (distanceMeters > radiusMeters) continue;
    for (const event of location.events) {
      results.push({ event, location, distanceMeters });
    }
  }
  results.sort(
    (a, b) =>
      a.distanceMeters - b.distanceMeters ||
      (a.event.date < b.event.date
        ? -1
        : a.event.date > b.event.date
          ? 1
          : a.event.title.localeCompare(b.event.title)),
  );
  return results;
}

export interface NearSearch {
  /** The radius the reader asked for. */
  requestedRadiusMeters: number;
  /** The radius actually searched (one step wider when widened). */
  radiusMeters: number;
  /** Set when an empty radius widened one step; the page must say so. */
  widenedFromMeters: number | null;
  /** Nearest first, capped at MAX_NEAR_RESULTS. */
  results: NearEvent[];
  /** Total within the searched radius, before the cap. */
  totalWithinRadius: number;
  /** True when the map is thin here: few or no results (plan 60 honesty). */
  thinCoverage: boolean;
  /**
   * When nothing is within driving distance, the nearest published event
   * anywhere, so the empty state can say how far the map's coverage is
   * instead of pretending nothing happened here. Null when there are
   * results, or when the map has no events at all.
   */
  nearestBeyond: NearEvent | null;
}

/**
 * One near search: the requested radius, widened exactly one step when it
 * comes back empty — never silently, and never past driving distance.
 * Beyond that the answer is the coverage note, not a bigger circle.
 */
export function nearSearch(
  locations: HistoricalLocation[],
  center: GeoPoint,
  requestedRadiusMeters: number,
): NearSearch {
  let radiusMeters = requestedRadiusMeters;
  let widenedFromMeters: number | null = null;
  let found = eventsWithinRadius(locations, center, radiusMeters);

  if (found.length === 0) {
    const wider = nextRadiusStep(radiusMeters);
    if (wider !== null) {
      widenedFromMeters = radiusMeters;
      radiusMeters = wider;
      found = eventsWithinRadius(locations, center, radiusMeters);
    }
  }

  let nearestBeyond: NearEvent | null = null;
  if (found.length === 0) {
    // The whole published set, nearest first, just to name the distance
    // to coverage. Published rows only — the same set the map draws.
    const everywhere = eventsWithinRadius(
      locations,
      center,
      Number.POSITIVE_INFINITY,
    );
    nearestBeyond = everywhere[0] ?? null;
  }

  return {
    requestedRadiusMeters,
    radiusMeters,
    widenedFromMeters,
    results: found.slice(0, MAX_NEAR_RESULTS),
    totalWithinRadius: found.length,
    thinCoverage: found.length <= THIN_COVERAGE_MAX,
    nearestBeyond,
  };
}

// ── The manual fallback: type a place, get the same search ──────────────────
//
// Plan 68's autocomplete and plan 64's place pages do not exist yet, so the
// fallback resolves against the places the map already publishes — the
// same location rows the pins come from. A typed name that matches no
// published place is an honest "not on the map yet", never a guess at
// coordinates from somewhere else.

function normalizePlaceName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type PlaceResolution =
  | { status: "resolved"; location: HistoricalLocation }
  | { status: "ambiguous"; candidates: HistoricalLocation[] }
  | { status: "not-found"; suggestions: HistoricalLocation[] };

/**
 * Resolve a typed place name against published locations. Exact name wins;
 * a unique substring match resolves; several matches are the reader's to
 * pick from, never silently chosen. Suggestions on a miss are places
 * sharing a word with the query, so "Salt Lake" still points somewhere.
 */
export function resolvePlace(
  locations: HistoricalLocation[],
  query: string,
): PlaceResolution {
  const q = normalizePlaceName(query);
  if (!q) return { status: "not-found", suggestions: [] };

  const exact = locations.filter(
    (l) => normalizePlaceName(l.name) === q,
  );
  if (exact.length === 1) return { status: "resolved", location: exact[0]! };
  if (exact.length > 1) return { status: "ambiguous", candidates: exact };

  const substring = locations.filter((l) =>
    normalizePlaceName(l.name).includes(q),
  );
  if (substring.length === 1)
    return { status: "resolved", location: substring[0]! };
  if (substring.length > 1)
    return { status: "ambiguous", candidates: substring.slice(0, 8) };

  const words = new Set(q.split(" ").filter((w) => w.length > 2));
  const suggestions = locations
    .filter((l) =>
      normalizePlaceName(l.name)
        .split(" ")
        .some((w) => words.has(w)),
    )
    .slice(0, 8);
  return { status: "not-found", suggestions };
}

// ── Reader units ─────────────────────────────────────────────────────────────

export type DistanceUnit = "miles" | "kilometres";

/** Miles for US locales, kilometres elsewhere (plan 71: reader units). */
export function unitForLocale(locale: string | undefined): DistanceUnit {
  if (!locale) return "kilometres";
  return /-US\b/i.test(locale) || locale.toLowerCase() === "en-us"
    ? "miles"
    : "kilometres";
}

/**
 * "0.4 mi", "3.1 mi", "12 mi" / "600 m", "1.2 km", "25 km". Short distances
 * keep a decimal; long ones round, because the pin is not that precise.
 */
export function formatDistance(
  meters: number,
  unit: DistanceUnit,
): string {
  if (unit === "miles") {
    const miles = meters / 1609.344;
    if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
    return miles < 10 ? `${miles.toFixed(1)} mi` : `${Math.round(miles)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** "within 5 km" / "within 3.1 mi", for the radius in plain words. */
export function formatRadius(meters: number, unit: DistanceUnit): string {
  return `within ${formatDistance(meters, unit)}`;
}
