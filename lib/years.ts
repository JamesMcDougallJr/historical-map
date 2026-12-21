// Year pages (plan 66): the time-axis front door.
//
// Pure window math for /years, /decades, /centuries and /millennia. Years are
// astronomical internally (year 0 = 1 BCE, -43 = 44 BCE) because the math
// needs a zero; display is always BCE/CE with no year 0, and slugs are the
// historical year (/years/1945, /years/44-bce). There is no /years/0.
//
// The gate and the rollup are borrowed from Wikipedia (plan 66): a window
// gets a page only with at least five published events, otherwise it
// 301-redirects to its parent rollup; and the depth cutoffs (AD 999 to its
// decade, 1700 BCE to its century, 4000 BCE to its millennium) apply even
// when the gate clears. Decades use the common convention (the 1940s is
// 1940-1949) and say so on the page; centuries and millennia are ordinal
// (the 20th century is 1901-2000) and say so too.
//
// No database, no React: every function here is verifiable by
// scripts/verify-years.ts against the plan's rules.

import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";

/** A window gets a page only with at least this many published events. */
export const GATE = 5;

/** Depth cutoffs (astronomical years): at or below these, roll up. */
export const DEPTH_CUTOFFS = {
  /** Years AD 999 and earlier roll to their decade page. */
  yearToDecade: 999,
  /** Years 1700 BCE and earlier roll to their century page. */
  decadeToCentury: -1699, // 1700 BCE
  /** Years 4000 BCE and earlier roll to their millennium page. */
  centuryToMillennium: -3999, // 4000 BCE
} as const;

export type WindowKind = "year" | "decade" | "century" | "millennium";

export interface TimeWindow {
  kind: WindowKind;
  /** Astronomical years, inclusive on both ends. */
  startYear: number;
  endYear: number;
  /** URL slug: "1945", "44-bce", "1940s", "40s-bce", "20th-century", "2nd-millennium". */
  slug: string;
  /** Reader-facing label: "1945", "44 BCE", "1940s", "20th century". */
  label: string;
  /** The window in plain words: "1940-1949", "1901-2000", "1 January to 31 December". */
  spanLabel: string;
  /** Canonical path: "/years/1945", "/decades/1940s", ... */
  href: string;
}

// ── Year arithmetic (astronomical inside, BCE/CE outside) ───────────────────

/** Astronomical year of an ISO date string ("1847-07-24" -> 1847, "-0044-03-15" -> -44). */
export function astroYearFromIso(date: string): number | null {
  const m = /^(-?\d+)-\d{2}-\d{2}/.exec(date) ?? /^(-?\d+)$/.exec(date);
  if (!m) return null;
  const year = parseInt(m[1]!, 10);
  return Number.isFinite(year) ? year : null;
}

/**
 * Chronological order for two ISO date strings, BCE included. Plain string
 * order is wrong for negative years: "-0044-03-15" (45 BCE) sorts before
 * "-0490-09-12" (491 BCE). Compares the signed year as a number, then the
 * rest of the string (month and day). Strings with no leading year go last.
 */
export function compareIsoDates(a: string, b: string): number {
  const ma = /^[+-]?\d+/.exec(a);
  const mb = /^[+-]?\d+/.exec(b);
  if (!ma || !mb) {
    if (ma) return -1;
    if (mb) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  const diff = Number(ma[0]) - Number(mb[0]);
  if (diff !== 0) return diff;
  const ra = a.slice(ma[0].length);
  const rb = b.slice(mb[0].length);
  return ra < rb ? -1 : ra > rb ? 1 : 0;
}

/** "1945", "1 BCE", "44 BCE". Never "0". */
export function formatYear(astroYear: number): string {
  return astroYear > 0 ? String(astroYear) : `${1 - astroYear} BCE`;
}

/** "1945", "44-bce", "1-bce". */
export function yearSlug(astroYear: number): string {
  return astroYear > 0 ? String(astroYear) : `${1 - astroYear}-bce`;
}

/**
 * Parse a /years/<slug> param. Returns the astronomical year, or null for
 * anything that is not a year — including "0", which is not a year.
 */
export function parseYearSlug(slug: string): number | null {
  const bce = /^(\d+)-bce$/.exec(slug);
  if (bce) {
    const y = parseInt(bce[1]!, 10);
    return y >= 1 ? 1 - y : null;
  }
  if (/^\d+$/.test(slug)) {
    const y = parseInt(slug, 10);
    return y >= 1 ? y : null; // no year 0
  }
  return null;
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** The year window containing an astronomical year. */
export function yearWindow(astroYear: number): TimeWindow {
  const slug = yearSlug(astroYear);
  const label = formatYear(astroYear);
  return {
    kind: "year",
    startYear: astroYear,
    endYear: astroYear,
    slug,
    label,
    spanLabel: `1 January to 31 December ${label}`,
    href: `/years/${slug}`,
  };
}

/**
 * The decade containing an astronomical year, common usage: the 1940s is
 * 1940-1949. BCE decades are named the same way: the 40s BCE is 49-40 BCE
 * (astronomical -48..-39), and the 0s BCE is 9-1 BCE (-8..0).
 */
export function decadeWindow(astroYear: number): TimeWindow {
  if (astroYear > 0) {
    const start = Math.floor(astroYear / 10) * 10;
    const slug = `${start}s`;
    return {
      kind: "decade",
      startYear: start,
      endYear: start + 9,
      slug,
      label: slug,
      spanLabel: `${start}-${start + 9}`,
      href: `/decades/${slug}`,
    };
  }
  const bceYear = 1 - astroYear; // 44 for 44 BCE
  const decade = Math.floor((bceYear - 1) / 10) * 10; // 40 for 44 BCE, 0 for 9-1 BCE
  const slug = `${decade}s-bce`;
  const label = `${decade}s BCE`;
  return {
    kind: "decade",
    startYear: -decade - 8,
    // The 0s BCE is nine years (9-1 BCE): there is no year 0 to end on.
    endYear: decade === 0 ? 0 : 1 - decade,
    slug,
    label,
    spanLabel:
      decade === 0 ? "9-1 BCE" : `${decade + 9}-${decade} BCE`,
    href: `/decades/${slug}`,
  };
}

export function parseDecadeSlug(slug: string): TimeWindow | null {
  const bce = /^(\d+)s-bce$/.exec(slug);
  if (bce) {
    const decade = parseInt(bce[1]!, 10);
    if (decade % 10 !== 0) return null;
    // Any year in the decade resolves to the same window; use its first.
    return decadeWindow(-decade - 8);
  }
  const ce = /^(\d+)s$/.exec(slug);
  if (ce) {
    const start = parseInt(ce[1]!, 10);
    if (start % 10 !== 0 || start === 0) return null; // the 0s CE does not exist
    return decadeWindow(start);
  }
  return null;
}

/** Ordinal centuries: the 20th century is 1901-2000; the 1st century BCE is 100-1 BCE. */
export function centuryWindow(astroYear: number): TimeWindow {
  if (astroYear > 0) {
    const n = Math.floor((astroYear - 1) / 100) + 1;
    const start = (n - 1) * 100 + 1;
    const slug = `${ordinal(n)}-century`;
    return {
      kind: "century",
      startYear: start,
      endYear: start + 99,
      slug,
      label: `${ordinal(n)} century`,
      spanLabel: `${start}-${start + 99}`,
      href: `/centuries/${slug}`,
    };
  }
  const bceYear = 1 - astroYear;
  const n = Math.floor((bceYear - 1) / 100) + 1;
  const slug = `${ordinal(n)}-century-bce`;
  return {
    kind: "century",
    startYear: 1 - n * 100,
    endYear: -(n - 1) * 100,
    slug,
    label: `${ordinal(n)} century BCE`,
    spanLabel: `${n * 100}-${(n - 1) * 100 + 1} BCE`,
    href: `/centuries/${slug}`,
  };
}

export function parseCenturySlug(slug: string): TimeWindow | null {
  const m = /^(\d+)(st|nd|rd|th)-century(-bce)?$/.exec(slug);
  if (!m) return null;
  const n = parseInt(m[1]!, 10);
  if (n < 1 || ordinal(n) !== `${n}${m[2]}`) return null;
  // Any year in the century resolves to the same window.
  return m[3] ? centuryWindow(1 - n * 100) : centuryWindow((n - 1) * 100 + 1);
}

/** Ordinal millennia: the 2nd millennium is 1001-2000. */
export function millenniumWindow(astroYear: number): TimeWindow {
  if (astroYear > 0) {
    const n = Math.floor((astroYear - 1) / 1000) + 1;
    const start = (n - 1) * 1000 + 1;
    const slug = `${ordinal(n)}-millennium`;
    return {
      kind: "millennium",
      startYear: start,
      endYear: start + 999,
      slug,
      label: `${ordinal(n)} millennium`,
      spanLabel: `${start}-${start + 999}`,
      href: `/millennia/${slug}`,
    };
  }
  const bceYear = 1 - astroYear;
  const n = Math.floor((bceYear - 1) / 1000) + 1;
  const slug = `${ordinal(n)}-millennium-bce`;
  return {
    kind: "millennium",
    startYear: 1 - n * 1000,
    endYear: -(n - 1) * 1000,
    slug,
    label: `${ordinal(n)} millennium BCE`,
    spanLabel: `${n * 1000}-${(n - 1) * 1000 + 1} BCE`,
    href: `/millennia/${slug}`,
  };
}

export function parseMillenniumSlug(slug: string): TimeWindow | null {
  const m = /^(\d+)(st|nd|rd|th)-millennium(-bce)?$/.exec(slug);
  if (!m) return null;
  const n = parseInt(m[1]!, 10);
  if (n < 1 || ordinal(n) !== `${n}${m[2]}`) return null;
  return m[3]
    ? millenniumWindow(1 - n * 1000)
    : millenniumWindow((n - 1) * 1000 + 1);
}

/** The parent rollup of a window (year -> decade -> century -> millennium). */
export function parentWindow(win: TimeWindow): TimeWindow | null {
  switch (win.kind) {
    case "year":
      return decadeWindow(win.startYear);
    case "decade":
      return centuryWindow(win.startYear);
    case "century":
      return millenniumWindow(win.startYear);
    case "millennium":
      return null;
  }
}

/** Previous/next window of the same kind (for prev/next navigation). */
export function adjacentWindow(win: TimeWindow, delta: 1 | -1): TimeWindow {
  const step = win.endYear - win.startYear + 1;
  const target = delta === 1 ? win.endYear + 1 : win.startYear - step;
  switch (win.kind) {
    case "year":
      return yearWindow(target);
    case "decade":
      return decadeWindow(target);
    case "century":
      return centuryWindow(target);
    case "millennium":
      return millenniumWindow(target);
  }
}

// ── The gate and the rollup ─────────────────────────────────────────────────

export type WindowResolution =
  | { status: "page"; window: TimeWindow }
  | { status: "redirect"; window: TimeWindow; target: TimeWindow }
  | { status: "not-found"; window: TimeWindow };

/**
 * Decide whether a window gets a page, given its published event count.
 *
 * Order matters: the depth cutoffs roll a window up even when it clears the
 * gate (deep history is sparse and uncertain; the rollup is where it
 * belongs), and a thin window rolls up to its parent. A millennium below
 * the gate has nowhere to roll to: it is a 404, not a soft redirect home.
 */
export function resolveWindow(
  win: TimeWindow,
  eventCount: number,
): WindowResolution {
  const parent = parentWindow(win);
  const redirect = (): WindowResolution =>
    parent
      ? { status: "redirect", window: win, target: parent }
      : { status: "not-found", window: win };

  // Depth cutoffs first: they apply even when the gate clears.
  if (win.kind === "year" && win.startYear <= DEPTH_CUTOFFS.yearToDecade) {
    // A year at or below 1700 BCE skips straight to its century, and at or
    // below 4000 BCE straight to its millennium, rather than redirecting
    // through a decade that would itself redirect.
    if (win.startYear <= DEPTH_CUTOFFS.centuryToMillennium) {
      return {
        status: "redirect",
        window: win,
        target: millenniumWindow(win.startYear),
      };
    }
    if (win.startYear <= DEPTH_CUTOFFS.decadeToCentury) {
      return {
        status: "redirect",
        window: win,
        target: centuryWindow(win.startYear),
      };
    }
    return redirect();
  }
  if (
    win.kind === "decade" &&
    win.endYear <= DEPTH_CUTOFFS.decadeToCentury
  ) {
    if (win.endYear <= DEPTH_CUTOFFS.centuryToMillennium) {
      return {
        status: "redirect",
        window: win,
        target: millenniumWindow(win.startYear),
      };
    }
    return redirect();
  }
  if (
    win.kind === "century" &&
    win.endYear <= DEPTH_CUTOFFS.centuryToMillennium
  ) {
    return redirect();
  }

  if (eventCount < GATE) return redirect();
  return { status: "page", window: win };
}

// ── Events in a window ──────────────────────────────────────────────────────

export interface WindowEvent {
  event: HistoricalEvent;
  location: HistoricalLocation;
  astroYear: number;
}

export interface WindowEvents {
  /** Exact-day (and month-precision) events, chronological. */
  dated: WindowEvent[];
  /** Year-only events: the year is known, the month is not. */
  undated: WindowEvent[];
  /** Circa, season and decade events: "around this year", never pinned to 1 January. */
  around: WindowEvent[];
  /** Total published events in the window (the gate count). */
  total: number;
}

const AROUND_PRECISIONS = new Set(["circa", "season", "decade"]);

/** [astroYear, month, day] for an ISO date, or null if unparseable. */
function dateParts(date: string): [number, number, number] | null {
  const m = /^(-?\d+)(?:-(\d{2}))?(?:-(\d{2}))?/.exec(date);
  if (!m) return null;
  const year = parseInt(m[1]!, 10);
  if (!Number.isFinite(year)) return null;
  return [year, m[2] ? parseInt(m[2], 10) : 1, m[3] ? parseInt(m[3], 10) : 1];
}

function isFutureDate(date: string, todayIso: string): boolean {
  const parts = dateParts(date);
  const today = dateParts(todayIso);
  if (!parts || !today) return false;
  for (let i = 0; i < 3; i++) {
    if (parts[i]! !== today[i]!) return parts[i]! > today[i]!;
  }
  return false;
}

/**
 * Every published event whose stored date falls in the window, split the
 * way the plan's timeline shows them. Membership is by the event's own
 * date, never by keyword matching on titles.
 *
 * Future-dated events never appear (the map is historical only), so the
 * caller passes `todayIso` and anything dated after it is excluded.
 */
export function eventsInWindow(
  locations: HistoricalLocation[],
  win: TimeWindow,
  todayIso: string,
): WindowEvents {
  const dated: WindowEvent[] = [];
  const undated: WindowEvent[] = [];
  const around: WindowEvent[] = [];

  for (const location of locations) {
    for (const event of location.events) {
      if (isFutureDate(event.date, todayIso)) continue; // no future-dated events, ever
      const astroYear = astroYearFromIso(event.date);
      if (astroYear === null) continue;
      if (astroYear < win.startYear || astroYear > win.endYear) continue;
      const entry: WindowEvent = { event, location, astroYear };
      const precision = event.datePrecision ?? "day";
      if (AROUND_PRECISIONS.has(precision)) around.push(entry);
      else if (precision === "year") undated.push(entry);
      else dated.push(entry);
    }
  }

  const byDate = (a: WindowEvent, b: WindowEvent) =>
    compareIsoDates(a.event.date, b.event.date) ||
    a.event.title.localeCompare(b.event.title);
  dated.sort(byDate);
  around.sort(byDate);
  undated.sort((a, b) =>
    a.astroYear !== b.astroYear
      ? a.astroYear - b.astroYear
      : a.event.title.localeCompare(b.event.title),
  );

  return {
    dated,
    undated,
    around,
    total: dated.length + undated.length + around.length,
  };
}

/** Locations carrying only the window's events (for the year map). */
export function locationsInWindow(
  locations: HistoricalLocation[],
  win: TimeWindow,
  todayIso: string,
): HistoricalLocation[] {
  const inWindow = eventsInWindow(locations, win, todayIso);
  const ids = new Set(
    [...inWindow.dated, ...inWindow.undated, ...inWindow.around].map(
      (e) => e.event.id,
    ),
  );
  return locations
    .map((location) => ({
      ...location,
      events: location.events.filter((e) => ids.has(e.id)),
    }))
    .filter((location) => location.events.length > 0);
}

// ── The index: which windows clear the gate ─────────────────────────────────

export interface GatedWindow {
  window: TimeWindow;
  eventCount: number;
}

/**
 * Every window of a kind that clears the gate (and is not rolled up by a
 * depth cutoff), derived from the events themselves. This is the /years
 * index and the sitemap's source: a window not listed here has no page.
 */
export function gatedWindows(
  locations: HistoricalLocation[],
  kind: WindowKind,
  todayIso: string,
): GatedWindow[] {
  const counts = new Map<string, { window: TimeWindow; count: number }>();
  const windowFor = (astroYear: number): TimeWindow => {
    switch (kind) {
      case "year":
        return yearWindow(astroYear);
      case "decade":
        return decadeWindow(astroYear);
      case "century":
        return centuryWindow(astroYear);
      case "millennium":
        return millenniumWindow(astroYear);
    }
  };

  for (const location of locations) {
    for (const event of location.events) {
      if (isFutureDate(event.date, todayIso)) continue;
      const astroYear = astroYearFromIso(event.date);
      if (astroYear === null) continue;
      const win = windowFor(astroYear);
      const entry = counts.get(win.href);
      if (entry) entry.count += 1;
      else counts.set(win.href, { window: win, count: 1 });
    }
  }

  return Array.from(counts.values())
    .filter(({ window, count }) => resolveWindow(window, count).status === "page")
    .map(({ window, count }) => ({ window, eventCount: count }))
    .sort((a, b) => a.window.startYear - b.window.startYear);
}
