// Year pages (plan 66): server-side page data.
//
// Year, decade, century and millennium pages are computed views over the
// published event store, not stored rows — a year is a window over entities,
// and storing a row per year would create a second source of truth for data
// the event store already holds. This module is the one place that turns a
// window into everything the page renders; the routes stay thin.
//
// Born/died and key-topics sections read from plan 63 person rows and plan
// 65 topic rows. Neither exists as code yet, so those sections are empty
// lists today and the page renders an honest empty state for each. When
// plans 63/65 land, their rows feed in here without touching the routes.

import { readData } from "./server-storage";

/**
 * Absolute base for canonical URLs and the sitemap. The configured site URL
 * wins; on Vercel the project's production domain is canonical, and a
 * preview deployment's own URL is the fallback so previews never claim the
 * production canonical.
 */
export function siteBase(): string {
  const configured = process.env["NEXT_PUBLIC_SITE_URL"];
  if (configured) return configured.replace(/\/$/, "");
  const production = process.env["VERCEL_PROJECT_PRODUCTION_URL"];
  if (production) return `https://${production}`;
  const vercel = process.env["VERCEL_URL"];
  return vercel ? `https://${vercel}` : "";
}
import {
  eventsInWindow,
  gatedWindows,
  locationsInWindow,
  resolveWindow,
  type GatedWindow,
  type TimeWindow,
  type WindowEvents,
  type WindowResolution,
} from "./years";
import type { HistoricalLocation } from "../app/map/types";

export interface TimePageData {
  window: TimeWindow;
  resolution: WindowResolution;
  events: WindowEvents;
  /** Locations carrying only the window's events (for the map). */
  mapLocations: HistoricalLocation[];
  /** Distinct sources behind the window's event set (How-we-know). */
  sources: string[];
  /** Plan 54 snapshot version the computed view was taken from. */
  snapshotVersion: string;
  /** When the underlying data last changed. */
  dataLastUpdated: string;
  /** Retrieval date for the cite panel (plan 62 pattern). */
  retrievedAt: string;
  /** Born/died lists from plan 63 rows; empty until plan 63 lands. */
  born: never[];
  died: never[];
  /** Key topics from plan 65 rows; empty until plan 65 lands. */
  topics: never[];
  /** True when this is the in-progress year (labelled "so far"). */
  isCurrentYear: boolean;
  /** As-of date for the "so far" label. */
  asOf: string;
}

export async function getTimePageData(
  win: TimeWindow,
): Promise<TimePageData> {
  const data = await readData();
  const todayIso = new Date().toISOString().slice(0, 10);
  const events = eventsInWindow(data.locations, win, todayIso);
  const sources = Array.from(
    new Set(
      [...events.dated, ...events.undated, ...events.around]
        .map((e) => e.event.source)
        .filter((s): s is string => Boolean(s)),
    ),
  ).sort();

  return {
    window: win,
    resolution: resolveWindow(win, events.total),
    events,
    mapLocations: locationsInWindow(data.locations, win, todayIso),
    sources,
    snapshotVersion: data.version,
    dataLastUpdated: data.lastUpdated,
    retrievedAt: todayIso,
    born: [],
    died: [],
    topics: [],
    isCurrentYear:
      win.kind === "year" && win.startYear === new Date().getFullYear(),
    asOf: todayIso,
  };
}

export interface YearsIndexData {
  years: GatedWindow[];
  decades: GatedWindow[];
  centuries: GatedWindow[];
  millennia: GatedWindow[];
  snapshotVersion: string;
  dataLastUpdated: string;
}

/**
 * The /years index: every gated page, and nothing else. A window not on
 * this index has no page.
 */
export async function getYearsIndex(): Promise<YearsIndexData> {
  const data = await readData();
  const todayIso = new Date().toISOString().slice(0, 10);
  return {
    years: gatedWindows(data.locations, "year", todayIso),
    decades: gatedWindows(data.locations, "decade", todayIso),
    centuries: gatedWindows(data.locations, "century", todayIso),
    millennia: gatedWindows(data.locations, "millennium", todayIso),
    snapshotVersion: data.version,
    dataLastUpdated: data.lastUpdated,
  };
}
