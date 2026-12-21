// What's new (plan 73): pure logic for the recently-added list and feed.
//
// "New" means first published, and nothing else. The durable source for that
// is meant to be the plan 37 version log, which does not exist as code yet,
// so this slice reads `HistoricalEvent.publishedAt` — stamped once, at first
// write, by lib/server-storage.ts, and never moved by a correction. An event
// with no publishedAt (absent or null) predates publish tracking: its first
// publish time is unknown, so it is never listed as new and never badged.
// That is exactly the curated 44 seed events, which the plan says must never
// appear here. Their data file's lastUpdated is a file-level date, not a
// per-event publish time, and is never borrowed as one.
//
// No database, no React: verifiable by scripts/verify-whats-new.ts.

import type {
  EventSource,
  HistoricalEvent,
  HistoricalLocation,
} from "../app/map/types";
import { formatDate } from "../app/map/utils/date-utils";
import { astroYearFromIso, yearWindow } from "./years";

/** Default /new window and badge lifetime, in days (plan 73; question 129 open). */
export const NEW_WINDOW_DAYS = 30;
export const NEW_BADGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewEventEntry {
  event: HistoricalEvent;
  location: HistoricalLocation;
  /** Validated ISO first-published timestamp. */
  publishedAt: string;
  publishedMs: number;
}

export interface WhatsNewFilters {
  /** Location id, or a case-insensitive substring of the location name. */
  place?: string;
  /** Astronomical years, inclusive (plan 30 time-window shape, minimal slice). */
  fromYear?: number;
  toYear?: number;
}

export interface WhatsNewWindow {
  /** 0 = last 30 days; 1+ = successive 7-day weeks before that. */
  page: number;
  /** Inclusive lower bound, epoch ms. */
  startMs: number;
  /** Exclusive upper bound, epoch ms (page 0: just past `now`). */
  endMs: number;
  label: string;
}

/** Epoch ms for a publishedAt value, or null when absent/invalid. */
export function publishedMs(event: HistoricalEvent): number | null {
  if (!event.publishedAt) return null;
  const ms = Date.parse(event.publishedAt);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The window for a page of /new. Page 0 is the last 30 days; each older
 * page is one week, so paging back is bounded week by week and never an
 * unbounded scroll (plan 73). Windows are half-open [start, end) and tile
 * without overlap or gaps.
 */
export function windowForPage(page: number, nowMs: number): WhatsNewWindow {
  const p = Number.isFinite(page) && page > 0 ? Math.floor(page) : 0;
  if (p === 0) {
    return {
      page: 0,
      startMs: nowMs - NEW_WINDOW_DAYS * DAY_MS,
      endMs: nowMs + 1,
      label: `Last ${NEW_WINDOW_DAYS} days`,
    };
  }
  const endMs = nowMs - (NEW_WINDOW_DAYS + 7 * (p - 1)) * DAY_MS;
  const startMs = endMs - 7 * DAY_MS;
  return {
    page: p,
    startMs,
    endMs,
    label: `${isoDay(startMs)} to ${isoDay(endMs - 1)}`,
  };
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function matchesFilters(
  entry: { event: HistoricalEvent; location: HistoricalLocation },
  filters: WhatsNewFilters,
): boolean {
  if (filters.place) {
    const needle = filters.place.toLowerCase();
    const hit =
      entry.location.id.toLowerCase() === needle ||
      entry.location.name.toLowerCase().includes(needle);
    if (!hit) return false;
  }
  if (filters.fromYear !== undefined || filters.toYear !== undefined) {
    const year = astroYearFromIso(entry.event.date);
    if (year === null) return false;
    if (filters.fromYear !== undefined && year < filters.fromYear)
      return false;
    if (filters.toYear !== undefined && year > filters.toYear) return false;
  }
  return true;
}

/**
 * Every tracked event (valid publishedAt, not in the future), newest first.
 * Inside one publish instant the order is title, then id — the plan 46 band
 * that should order a day does not exist yet, so this is deterministic
 * rather than a ranking claim. Untracked events are counted, never listed.
 */
export function collectTracked(
  locations: HistoricalLocation[],
  nowMs: number,
  filters: WhatsNewFilters = {},
): { entries: NewEventEntry[]; untrackedCount: number; totalCount: number } {
  const entries: NewEventEntry[] = [];
  let untrackedCount = 0;
  let totalCount = 0;
  for (const location of locations) {
    for (const event of location.events) {
      totalCount += 1;
      const ms = publishedMs(event);
      if (ms === null || ms > nowMs) {
        // Unknown or not yet published: never "new". Future timestamps are
        // counted with the untracked rather than shown early.
        untrackedCount += 1;
        continue;
      }
      const entry: NewEventEntry = {
        event,
        location,
        publishedAt: new Date(ms).toISOString(),
        publishedMs: ms,
      };
      if (matchesFilters(entry, filters)) entries.push(entry);
    }
  }
  entries.sort(
    (a, b) =>
      b.publishedMs - a.publishedMs ||
      a.event.title.localeCompare(b.event.title) ||
      a.event.id.localeCompare(b.event.id),
  );
  return { entries, untrackedCount, totalCount };
}

export interface WhatsNewPage {
  window: WhatsNewWindow;
  /** Entries in this window, newest first. */
  entries: NewEventEntry[];
  /** Entries grouped by UTC publish day, newest day first. */
  days: { day: string; label: string; entries: NewEventEntry[] }[];
  /** True when tracked entries exist older than this window. */
  hasOlder: boolean;
  /** Tracked entries newer than this window (older pages only). */
  newerCount: number;
  /** All tracked entries matching the filters, any age. */
  trackedCount: number;
  untrackedCount: number;
  totalCount: number;
}

export function whatsNewPage(
  locations: HistoricalLocation[],
  opts: { page?: number; nowMs: number; filters?: WhatsNewFilters },
): WhatsNewPage {
  const win = windowForPage(opts.page ?? 0, opts.nowMs);
  const { entries: all, untrackedCount, totalCount } = collectTracked(
    locations,
    opts.nowMs,
    opts.filters ?? {},
  );
  const entries = all.filter(
    (e) => e.publishedMs >= win.startMs && e.publishedMs < win.endMs,
  );

  const days: WhatsNewPage["days"] = [];
  for (const entry of entries) {
    const day = isoDay(entry.publishedMs);
    const last = days[days.length - 1];
    if (last && last.day === day) last.entries.push(entry);
    else
      days.push({
        day,
        label: new Date(entry.publishedMs).toLocaleDateString("en-US", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          timeZone: "UTC",
        }),
        entries: [entry],
      });
  }

  return {
    window: win,
    entries,
    days,
    hasOlder: all.some((e) => e.publishedMs < win.startMs),
    newerCount: all.filter((e) => e.publishedMs >= win.endMs).length,
    trackedCount: all.length,
    untrackedCount,
    totalCount,
  };
}

/**
 * The derived "New" badge (plan 73): text label, 30 days from first
 * publish, then it expires silently. Computed at read time; no stored
 * state and no expiry job. Exported for the map pin card and search
 * results to reuse when those surfaces take it up.
 */
export function isNewBadge(
  event: HistoricalEvent,
  nowMs: number,
): boolean {
  const ms = publishedMs(event);
  return ms !== null && ms <= nowMs && nowMs - ms <= NEW_BADGE_DAYS * DAY_MS;
}

/** How many of these publish times are after a device-local last-seen mark. */
export function countSince(
  publishedAts: string[],
  lastSeenMs: number | null,
): number {
  if (lastSeenMs === null) return publishedAts.length;
  return publishedAts.filter((p) => {
    const ms = Date.parse(p);
    return Number.isFinite(ms) && ms > lastSeenMs;
  }).length;
}

/**
 * Link-only sources (plan 33): Britannica rows stay link-only everywhere,
 * including this list and the feed — title and link, no copied prose, no
 * description, no source text. Detected from the source id/name and the
 * event's own citation string, since no licensing flag exists in the
 * domain yet.
 */
export function isLinkOnly(
  event: HistoricalEvent,
  sources: EventSource[] = [],
): boolean {
  const source = sources.find((s) => s.id === event.sourceId);
  const haystacks = [
    event.sourceId ?? "",
    event.source ?? "",
    source?.name ?? "",
    source?.homepageUrl ?? "",
  ];
  return haystacks.some((h) => /britannica/i.test(h));
}

/**
 * Where a row links. Plan 38 event detail pages do not exist yet, so the
 * honest live target is the event's year page (plan 66; thin years redirect
 * to their rollup), falling back to the map when the date has no year.
 */
export function eventHref(event: HistoricalEvent): string {
  const year = astroYearFromIso(event.date);
  return year === null ? "/map" : yearWindow(year).href;
}

/** Uniform random published event ("Surprise me", decided Dec 6 2026). */
export function pickRandomEvent(
  locations: HistoricalLocation[],
  rng: () => number,
): { event: HistoricalEvent; location: HistoricalLocation } | null {
  const flat: { event: HistoricalEvent; location: HistoricalLocation }[] = [];
  for (const location of locations)
    for (const event of location.events) flat.push({ event, location });
  if (flat.length === 0) return null;
  const idx = Math.min(flat.length - 1, Math.floor(rng() * flat.length));
  return flat[Math.max(0, idx)] ?? null;
}

// ── Atom feed ────────────────────────────────────────────────────────────────

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The /new/rss Atom feed: the same 30-day window as the page, one entry per
 * first-published event. The summary is a cite line (display date, place,
 * source name) — never the event description — and a link-only row's entry
 * is title, link and publish date only (plan 33).
 */
export function buildAtomFeed(opts: {
  entries: NewEventEntry[];
  sources?: EventSource[];
  /** Absolute site base, no trailing slash; "" yields relative links. */
  base: string;
  /** Feed-level updated timestamp (newest entry, or now when empty). */
  updatedMs: number;
}): string {
  const { entries, base } = opts;
  const sources = opts.sources ?? [];
  const items = entries.map((entry) => {
    const { event, location } = entry;
    const link = `${base}${eventHref(event)}`;
    const displayDate = formatDate(
      event.date,
      event.datePrecision,
      event.dateText,
    );
    const summary = isLinkOnly(event, sources)
      ? `Published ${isoDay(entry.publishedMs)}.`
      : `${displayDate} · ${location.name}.` +
        (event.source ? ` Source: ${event.source}.` : "");
    return [
      "  <entry>",
      `    <title>${escapeXml(event.title)}</title>`,
      `    <link href="${escapeXml(link)}"/>`,
      `    <id>urn:historical-map:event:${escapeXml(event.id)}</id>`,
      `    <published>${entry.publishedAt}</published>`,
      `    <updated>${entry.publishedAt}</updated>`,
      `    <summary>${escapeXml(summary)}</summary>`,
      "  </entry>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    "  <title>Historical Map: what's new</title>",
    `  <link href="${escapeXml(`${base}/new`)}"/>`,
    `  <link rel="self" href="${escapeXml(`${base}/new/rss`)}"/>`,
    `  <id>${escapeXml(`${base}/new/rss`)}</id>`,
    `  <updated>${new Date(opts.updatedMs).toISOString()}</updated>`,
    ...items,
    "</feed>",
    "",
  ].join("\n");
}
