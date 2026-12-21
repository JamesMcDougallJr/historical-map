// /new (plan 73): recently added events, newest first.
//
// First publish is the only thing that counts. Events with no recorded
// first-published time — today that is all 44 curated seed events, which
// predate publish tracking — are never listed here and never badged; the
// page says so plainly instead of borrowing the data file's lastUpdated
// date and dressing the seed up as arrivals. A thin or empty window is
// shown honestly, with the coverage note, never padded with corrections.
//
// Utility page: noindex and kept out of the sitemap (plan 73); the events
// it links to are indexed through their own pages.

import type { Metadata } from "next";
import Link from "next/link";
import { getWhatsNewData } from "../../lib/whats-new-server";
import {
  eventHref,
  isLinkOnly,
  isNewBadge,
  NEW_WINDOW_DAYS,
  type NewEventEntry,
  type WhatsNewFilters,
} from "../../lib/whats-new";
import { formatDate } from "../map/utils/date-utils";
import { LastSeen } from "./LastSeen";

export const metadata: Metadata = {
  title: "What's new | Historical Map",
  description:
    "Events recently added to the Historical Map, newest first, by first-published date.",
  robots: { index: false, follow: true },
  alternates: {
    canonical: "/new",
    types: { "application/atom+xml": "/new/rss" },
  },
};

export const dynamic = "force-dynamic";

function parseIntParam(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isInteger(n) ? n : undefined;
}

function pageHref(
  page: number,
  filters: WhatsNewFilters,
): string {
  const params = new URLSearchParams();
  if (page > 0) params.set("page", String(page));
  if (filters.place) params.set("place", filters.place);
  if (filters.fromYear !== undefined)
    params.set("fromYear", String(filters.fromYear));
  if (filters.toYear !== undefined)
    params.set("toYear", String(filters.toYear));
  const qs = params.toString();
  return qs ? `/new?${qs}` : "/new";
}

function EventRow({
  entry,
  nowMs,
  linkOnly,
}: {
  entry: NewEventEntry;
  nowMs: number;
  linkOnly: boolean;
}): JSX.Element {
  const { event, location } = entry;
  return (
    <li
      data-published-at={entry.publishedAt}
      className="border-l-2 border-slate-200 py-2 pl-4 dark:border-slate-700"
    >
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {formatDate(event.date, event.datePrecision, event.dateText)}
        {" · "}
        {location.name}
      </p>
      <p data-event-title className="font-medium">
        <Link href={eventHref(event)} className="underline">
          {event.title}
        </Link>
        {isNewBadge(event, nowMs) && (
          <span className="ml-2 rounded-full border border-slate-400 px-2 py-0.5 text-xs font-medium">
            New
          </span>
        )}
      </p>
      {!linkOnly && event.source && (
        <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
          Source: {event.source}
        </p>
      )}
    </li>
  );
}

export default async function WhatsNewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const params = await searchParams;
  const first = (key: string): string | undefined => {
    const v = params[key];
    return Array.isArray(v) ? v[0] : v;
  };
  const page = Math.max(0, parseIntParam(first("page")) ?? 0);
  const filters: WhatsNewFilters = {
    place: first("place")?.trim() || undefined,
    fromYear: parseIntParam(first("fromYear")),
    toYear: parseIntParam(first("toYear")),
  };
  const filtered =
    filters.place !== undefined ||
    filters.fromYear !== undefined ||
    filters.toYear !== undefined;

  const { page: result, sources, dataLastUpdated, nowMs } =
    await getWhatsNewData({ page, filters });
  const { window: win, entries, days } = result;

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <header>
        <h1 className="text-4xl font-bold tracking-tight">What&apos;s new</h1>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          Events added to the map, newest first — by the day each was first
          published. Corrections and re-publishes never appear here; only
          first publishes count.
        </p>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/new/rss" className="underline">
            Atom feed
          </Link>
          <Link href="/new/random" className="underline" prefetch={false}>
            Surprise me — a random event
          </Link>
          <Link href="/map" className="underline">
            Map
          </Link>
          <Link href="/years" className="underline">
            Years
          </Link>
        </p>
      </header>

      <LastSeen publishedAts={entries.map((e) => e.publishedAt)} />

      <form
        method="get"
        action="/new"
        className="mt-6 flex flex-wrap items-end gap-3 text-sm"
        aria-label="New here: filter by place and time window"
      >
        <label className="flex flex-col gap-1">
          Place
          <input
            name="place"
            defaultValue={filters.place ?? ""}
            placeholder="e.g. Salt Lake City"
            className="rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
          />
        </label>
        <label className="flex flex-col gap-1">
          From year
          <input
            name="fromYear"
            inputMode="numeric"
            defaultValue={filters.fromYear ?? ""}
            placeholder="1800"
            className="w-24 rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
          />
        </label>
        <label className="flex flex-col gap-1">
          To year
          <input
            name="toYear"
            inputMode="numeric"
            defaultValue={filters.toYear ?? ""}
            placeholder="1899"
            className="w-24 rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
          />
        </label>
        <button
          type="submit"
          className="rounded border border-slate-400 px-3 py-1 font-medium"
        >
          Show new here
        </button>
        {filtered && (
          <Link href="/new" className="underline">
            Clear filters
          </Link>
        )}
      </form>

      <h2 className="mt-8 text-lg font-semibold">
        {win.page === 0
          ? `Published in the last ${NEW_WINDOW_DAYS} days`
          : `Published ${win.label} (UTC)`}
      </h2>

      {entries.length === 0 ? (
        <div className="mt-3 text-slate-500 dark:text-slate-400">
          <p>
            {win.page === 0
              ? `Nothing new was published in the last ${NEW_WINDOW_DAYS} days${filtered ? " matching those filters" : ""}.`
              : `Nothing new was published that week${filtered ? " matching those filters" : ""}.`}{" "}
            Coverage is still thin: the map is being built out place by
            place, and a quiet week means nothing arrived — not that
            nothing is coming.
          </p>
          {result.trackedCount === 0 && (
            <p className="mt-2">
              No event on the map has a recorded first-published date yet.
              Publish tracking starts with the next event added; everything
              already here predates it and is not shown as new.
            </p>
          )}
        </div>
      ) : (
        days.map((day) => (
          <section key={day.day} aria-labelledby={`day-${day.day}`} className="mt-6">
            <h3 id={`day-${day.day}`} className="font-medium">
              <time dateTime={day.day}>{day.label}</time>
            </h3>
            <ol className="mt-2 space-y-1">
              {day.entries.map((entry) => (
                <EventRow
                  key={entry.event.id}
                  entry={entry}
                  nowMs={nowMs}
                  linkOnly={isLinkOnly(entry.event, sources)}
                />
              ))}
            </ol>
          </section>
        ))
      )}

      <nav
        aria-label="Older weeks"
        className="mt-10 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-6 text-sm dark:border-slate-700"
      >
        {win.page > 0 && (
          <Link href={pageHref(win.page - 1, filters)} className="underline">
            ← Newer
          </Link>
        )}
        {result.hasOlder && (
          <Link href={pageHref(win.page + 1, filters)} className="underline">
            Older week →
          </Link>
        )}
      </nav>

      <footer className="mt-8 text-sm text-slate-500 dark:text-slate-400">
        <p>
          {result.untrackedCount} of the {result.totalCount} events on the
          map predate publish tracking — including the curated seed events —
          so their first-published dates are unknown and they never appear
          here. The underlying data last changed{" "}
          {dataLastUpdated.slice(0, 10)}; that is a data-file date, not a
          publish date for any single event.
        </p>
      </footer>
    </main>
  );
}
