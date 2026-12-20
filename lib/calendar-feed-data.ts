// Calendar feeds (plan 80): server-side assembly.
//
// The plan emits the feed with the plan 54 monthly snapshot and stores it
// beside the snapshot on S3; neither the snapshot job nor S3 storage for
// it exists as code yet, so the feed is generated per request from the
// same published rows readData() serves everywhere else, with a day-long
// cache and an ETag doing the snapshot's job of keeping polls cheap.
// DTSTAMP is the data's lastUpdated (the snapshot publish time proxy),
// so rebuilding from unchanged data yields byte-identical output.
// When plan 54 lands, this module's output is what the snapshot job
// writes; the routes then serve the stored file instead.

import { createHash } from "node:crypto";
import { readData } from "./server-storage";
import { siteBase } from "./year-pages";
import { yearSlug } from "./years";
import {
  buildOnThisDayFeed,
  buildSingleEventCalendar,
  calendarDayFor,
  onThisDayEntries,
  type CalendarDay,
  type CalendarEntry,
} from "./calendar-feeds";
import type { HistoricalEventsData } from "../app/map/types";

export interface CalendarDocument {
  body: string;
  etag: string;
  snapshotVersion: string;
  dataLastUpdated: string;
  eventCount: number;
}

/**
 * Absolute base for links inside the feed. The configured site URL wins
 * (siteBase); otherwise the origin the reader fetched from, so a preview
 * deployment's feed links back to itself rather than claiming production.
 * UIDs never derive from this -- see UID_DOMAIN in lib/calendar-feeds.ts.
 */
export function calendarBase(request: Request): string {
  const configured = siteBase();
  if (configured) return configured;
  return new URL(request.url).origin;
}

function today(): CalendarDay {
  const now = new Date();
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

function dtstampFor(data: HistoricalEventsData): Date {
  const parsed = new Date(data.lastUpdated);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function urlFor(base: string): (entry: CalendarEntry) => string {
  // Event detail pages (plan 38) do not exist yet, so a feed event links
  // to its year page -- the archive view of the same event (plan 66).
  // A thin year redirects to its rollup, so the link always resolves.
  // When plan 38 lands, this becomes the detail-page URL in one place.
  return (entry) => `${base}/years/${yearSlug(entry.day.year)}`;
}

function document(
  body: string,
  data: HistoricalEventsData,
  eventCount: number,
): CalendarDocument {
  return {
    body,
    etag: `"${createHash("sha256").update(body, "utf-8").digest("hex")}"`,
    snapshotVersion: data.version,
    dataLastUpdated: data.lastUpdated,
    eventCount,
  };
}

/** The subscribe-once on-this-day feed over the current published rows. */
export async function getOnThisDayFeed(
  base: string,
): Promise<CalendarDocument> {
  const data = await readData();
  const entries = onThisDayEntries(data.locations, today());
  const body = buildOnThisDayFeed(entries, {
    dtstamp: dtstampFor(data),
    urlFor: urlFor(base),
  });
  return document(body, data, entries.length);
}

export type SingleEventResult =
  | { status: "ok"; document: CalendarDocument; filename: string }
  | { status: "not-found" }
  | { status: "no-calendar-day"; reason: string };

/**
 * One event as a downloadable .ics, addressed by its stable internal id
 * (there are no event slugs until plan 38). An event with no honest
 * calendar day -- year-only, circa, season, BCE -- is refused with the
 * reason rather than pinned to 1 January.
 */
export async function getSingleEventCalendar(
  eventId: string,
  base: string,
): Promise<SingleEventResult> {
  const data = await readData();
  for (const location of data.locations) {
    const event = location.events.find((e) => e.id === eventId);
    if (!event) continue;
    const day = calendarDayFor(event);
    if (!day) {
      return {
        status: "no-calendar-day",
        reason:
          "This event is not dated to a specific day the calendar can " +
          "hold (its date precision is coarser than a day, or it predates " +
          "year 1), so no .ics is offered rather than inventing a date.",
      };
    }
    const entry: CalendarEntry = { event, location, day };
    const body = buildSingleEventCalendar(entry, {
      dtstamp: dtstampFor(data),
      urlFor: urlFor(base),
    });
    const safeId = event.id.replace(/[^A-Za-z0-9._-]+/g, "-");
    return {
      status: "ok",
      document: document(body, data, 1),
      filename: `hm-event-${safeId}.ics`,
    };
  }
  return { status: "not-found" };
}

/** Feed metadata for the /calendars landing page, without building the file. */
export async function getCalendarFeedInfo(): Promise<{
  eventCount: number;
  snapshotVersion: string;
  dataLastUpdated: string;
}> {
  const data = await readData();
  return {
    eventCount: onThisDayEntries(data.locations, today()).length,
    snapshotVersion: data.version,
    dataLastUpdated: data.lastUpdated,
  };
}
