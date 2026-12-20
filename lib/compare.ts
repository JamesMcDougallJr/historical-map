// Compare mode (plan 69): two dates side by side on one screen.
//
// Pure logic only: no database, no React. Verified by
// scripts/verify-compare.ts.
//
// Pane membership follows plan 50's cursor rule, which plan 69 inherits:
// a pane at year Y shows every published event that had begun by the end
// of Y (cumulative - history accumulates, events do not leave the pane as
// the cursor advances). The difference between the panes is therefore the
// events that began between the two years, which is the "what changed"
// list. Future-dated events never appear, same as the year pages.
//
// Fuzzy dates: the current schema carries datePrecision but not plan 32's
// strict start/end bounds, so a circa/season/decade event joins a pane at
// its nominal year and is flagged `uncertain` for display ("around"),
// never pinned to 1 January. When plan 32 bounds land, membership becomes
// interval overlap here and nowhere else.

import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";
import {
  astroYearFromIso,
  formatYear,
  parseYearSlug,
  yearSlug,
  GATE,
} from "./years";

/** Below this many events a pane is named thin (plan 60), reusing plan 66's gate. */
export const THIN_THRESHOLD = GATE;

export interface CompareEntry {
  event: HistoricalEvent;
  location: HistoricalLocation;
  astroYear: number;
  /** Circa/season/decade precision: display as "around", not a fixed date. */
  uncertain: boolean;
}

export interface PaneResult {
  /** Astronomical cursor year (0 = 1 BCE). */
  year: number;
  label: string;
  entries: CompareEntry[];
  /** Locations carrying only this pane's events (for the pane map). */
  locations: HistoricalLocation[];
  eventCount: number;
  placeCount: number;
  /** Fewer than THIN_THRESHOLD events: the comparison is limited by this side. */
  thin: boolean;
}

export interface PlaceRef {
  id: string;
  name: string;
}

export interface Comparison {
  a: PaneResult;
  b: PaneResult;
  onlyA: CompareEntry[];
  onlyB: CompareEntry[];
  both: CompareEntry[];
  placesOnlyA: PlaceRef[];
  placesOnlyB: PlaceRef[];
  placesBoth: PlaceRef[];
}

const UNCERTAIN_PRECISIONS = new Set(["circa", "season", "decade"]);

function isFuture(event: HistoricalEvent, todayIso: string): boolean {
  // ISO dates compare lexicographically within the CE range the data uses;
  // a BCE date (leading "-") is never in the future.
  return !event.date.startsWith("-") && event.date > todayIso;
}

/** Every published event begun by the end of `cursorYear`, chronological. */
export function paneEntries(
  locations: HistoricalLocation[],
  cursorYear: number,
  todayIso: string,
): CompareEntry[] {
  const entries: CompareEntry[] = [];
  for (const location of locations) {
    for (const event of location.events) {
      if (isFuture(event, todayIso)) continue;
      const astroYear = astroYearFromIso(event.date);
      if (astroYear === null || astroYear > cursorYear) continue;
      entries.push({
        event,
        location,
        astroYear,
        uncertain: UNCERTAIN_PRECISIONS.has(event.datePrecision ?? "day"),
      });
    }
  }
  entries.sort((x, y) =>
    x.event.date < y.event.date
      ? -1
      : x.event.date > y.event.date
        ? 1
        : x.event.title.localeCompare(y.event.title),
  );
  return entries;
}

function pane(
  locations: HistoricalLocation[],
  cursorYear: number,
  todayIso: string,
): PaneResult {
  const entries = paneEntries(locations, cursorYear, todayIso);
  const ids = new Set(entries.map((e) => e.event.id));
  const paneLocations = locations
    .map((location) => ({
      ...location,
      events: location.events.filter((e) => ids.has(e.id)),
    }))
    .filter((location) => location.events.length > 0);
  return {
    year: cursorYear,
    label: formatYear(cursorYear),
    entries,
    locations: paneLocations,
    eventCount: entries.length,
    placeCount: paneLocations.length,
    thin: entries.length < THIN_THRESHOLD,
  };
}

function placeRefs(entries: CompareEntry[]): PlaceRef[] {
  const byId = new Map<string, PlaceRef>();
  for (const e of entries) {
    if (!byId.has(e.location.id)) {
      byId.set(e.location.id, { id: e.location.id, name: e.location.name });
    }
  }
  return Array.from(byId.values()).sort((x, y) =>
    x.name.localeCompare(y.name),
  );
}

/** The full comparison: both panes plus the event/place set differences. */
export function compareYears(
  locations: HistoricalLocation[],
  yearA: number,
  yearB: number,
  todayIso: string,
): Comparison {
  const a = pane(locations, yearA, todayIso);
  const b = pane(locations, yearB, todayIso);
  const idsA = new Set(a.entries.map((e) => e.event.id));
  const idsB = new Set(b.entries.map((e) => e.event.id));

  const placesA = new Map(placeRefs(a.entries).map((p) => [p.id, p]));
  const placesB = new Map(placeRefs(b.entries).map((p) => [p.id, p]));

  return {
    a,
    b,
    onlyA: a.entries.filter((e) => !idsB.has(e.event.id)),
    onlyB: b.entries.filter((e) => !idsA.has(e.event.id)),
    both: a.entries.filter((e) => idsB.has(e.event.id)),
    placesOnlyA: Array.from(placesA.values()).filter((p) => !placesB.has(p.id)),
    placesOnlyB: Array.from(placesB.values()).filter((p) => !placesA.has(p.id)),
    placesBoth: Array.from(placesA.values()).filter((p) => placesB.has(p.id)),
  };
}

/** First and last event years in the data (the no-params default pair). */
export function eventYearRange(
  locations: HistoricalLocation[],
  todayIso: string,
): { first: number; last: number } | null {
  let first: number | null = null;
  let last: number | null = null;
  for (const location of locations) {
    for (const event of location.events) {
      if (isFuture(event, todayIso)) continue;
      const y = astroYearFromIso(event.date);
      if (y === null) continue;
      if (first === null || y < first) first = y;
      if (last === null || y > last) last = y;
    }
  }
  return first === null || last === null ? null : { first, last };
}

// ── URL state (plan 31 is not built; these params are the share state) ──────

export interface Viewport {
  lon: number;
  lat: number;
  zoom: number;
}

/**
 * Parse a pane year from a URL param or form field: "1945" or "44-bce"
 * (the year-page slug form). Null for anything else, including "0".
 */
export function parseCompareYear(raw: string | undefined): number | null {
  if (!raw) return null;
  return parseYearSlug(raw.trim().toLowerCase());
}

/** Parse lon/lat/zoom share params; null unless all three are sane. */
export function parseViewport(params: {
  lon?: string;
  lat?: string;
  z?: string;
}): Viewport | null {
  const lon = Number(params.lon);
  const lat = Number(params.lat);
  const zoom = Number(params.z);
  if (
    !params.lon ||
    !params.lat ||
    !params.z ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(zoom) ||
    lon < -180 ||
    lon > 180 ||
    lat < -85 ||
    lat > 85 ||
    zoom < 1 ||
    zoom > 20
  ) {
    return null;
  }
  return { lon, lat, zoom };
}

/** Canonical share URL for a comparison: /compare?a=1869&b=1896[&lon&lat&z]. */
export function compareHref(
  yearA: number,
  yearB: number,
  viewport?: Viewport | null,
): string {
  const params = new URLSearchParams({
    a: yearSlug(yearA),
    b: yearSlug(yearB),
  });
  if (viewport) {
    params.set("lon", viewport.lon.toFixed(4));
    params.set("lat", viewport.lat.toFixed(4));
    params.set("z", viewport.zoom.toFixed(2));
  }
  return `/compare?${params.toString()}`;
}
