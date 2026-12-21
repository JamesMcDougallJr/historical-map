// /compare?a=1869&b=1896 (plan 69): two dates side by side on one screen.
//
// A parameterized view of the map, not a destination: no sitemap entry,
// noindex, canonical to /map (plan 67's rule). The URL params are the
// share state until plan 31 lands - both years plus lon/lat/z, the last
// three maintained by the client panes as the reader pans.
//
// Each pane is a plan 50 cursor: every published event begun by the end
// of that year. One server read feeds both panes (plan 30's
// viewport-plus-time-window query is not built yet, so there is no
// per-pane query to issue; when it lands, each pane re-queries only
// itself). Period base maps (plan 51) are likewise not built: both panes
// sit on the modern base and the page says so.

import type { Metadata } from "next";
import Link from "next/link";
import { readData } from "../../lib/server-storage";
import { siteBase } from "../../lib/year-pages";
import { formatYear, yearSlug, yearWindow } from "../../lib/years";
import {
  compareHref,
  compareYears,
  eventYearRange,
  parseCompareYear,
  parseViewport,
  type CompareEntry,
  type PaneResult,
} from "../../lib/compare";
import { formatDate } from "../map/utils/date-utils";
import { CompareMaps } from "./components/CompareMaps";

export const metadata: Metadata = {
  title: "Compare two dates - Historical Map",
  description:
    "Two moments on one screen: what had happened by one year, set against another.",
  robots: { index: false, follow: true },
  alternates: { canonical: `${siteBase()}/map` },
};

function EntryItem({ entry }: { entry: CompareEntry }): JSX.Element {
  const { event, location } = entry;
  return (
    <li className="border-l-2 border-slate-200 py-2 pl-4 dark:border-slate-700">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {entry.uncertain ? "around " : ""}
        {formatDate(event.date, event.datePrecision, event.dateText)}
        {" · "}
        {location.name}
      </p>
      <p className="font-medium">
        {/* Plan 38 event detail pages are not built; the year page is the
            nearest destination that exists. */}
        <Link href={yearWindow(entry.astroYear).href} className="underline">
          {event.title}
        </Link>
      </p>
      {event.description && (
        <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
          {event.description}
        </p>
      )}
      {event.source && (
        <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
          Source: {event.source}
        </p>
      )}
    </li>
  );
}

function EntryList({
  entries,
  emptyText,
}: {
  entries: CompareEntry[];
  emptyText: string;
}): JSX.Element {
  if (entries.length === 0) {
    return <p className="text-slate-500 dark:text-slate-400">{emptyText}</p>;
  }
  return (
    <ol className="space-y-1">
      {entries.map((entry) => (
        <EntryItem key={entry.event.id} entry={entry} />
      ))}
    </ol>
  );
}

function ThinNote({ pane }: { pane: PaneResult }): JSX.Element | null {
  if (!pane.thin) return null;
  return (
    <p
      role="note"
      className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      Thin coverage on the {pane.label} side: {pane.eventCount} published
      event{pane.eventCount === 1 ? "" : "s"} by {pane.label}. The
      comparison is only as strong as this pane; a quiet side here means a
      thin record, not necessarily a quiet past. Browse what the record
      holds by year on the{" "}
      <Link href="/years" className="underline">
        years index
      </Link>
      .
    </p>
  );
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{
    a?: string;
    b?: string;
    lon?: string;
    lat?: string;
    z?: string;
  }>;
}): Promise<JSX.Element> {
  const params = await searchParams;
  const data = await readData();
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();
  const range = eventYearRange(data.locations, todayIso);

  const notices: string[] = [];
  const resolve = (
    raw: string | undefined,
    fallback: number,
    side: string,
  ): number => {
    if (raw === undefined) return fallback;
    const parsed = parseCompareYear(raw);
    if (parsed === null) {
      notices.push(
        `"${raw}" is not a year we can read for the ${side} pane (try 1869, or 44-bce). Showing ${formatYear(fallback)} instead.`,
      );
      return fallback;
    }
    if (parsed > currentYear) {
      notices.push(
        `The ${side} pane asked for ${formatYear(parsed)}, which is in the future. The map is historical only, so it shows ${currentYear} instead.`,
      );
      return currentYear;
    }
    return parsed;
  };

  const first = range?.first ?? currentYear;
  const last = range?.last ?? currentYear;
  // One side given (e.g. from a year page's "Compare this year with..."):
  // the other defaults to the far end of the record.
  const yearA = resolve(params.a, first, "left");
  const yearB = resolve(
    params.b,
    params.a !== undefined && yearA === last ? first : last,
    "right",
  );
  const viewport = parseViewport(params);
  const comparison = compareYears(data.locations, yearA, yearB, todayIso);
  const { a, b } = comparison;

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/map" className="underline">
          Map
        </Link>
        {" / Compare"}
      </nav>

      <header className="mt-4">
        <h1 className="text-4xl font-bold tracking-tight">
          By {a.label} vs by {b.label}
        </h1>
        <p className="mt-2 max-w-3xl text-slate-500 dark:text-slate-400">
          Two moments, one viewport: panning or zooming either pane moves
          both, so the only difference on screen is time. Each pane shows
          every published event that had begun by the end of its year.
          Both panes sit on the modern base map; period base maps are not
          built yet.
        </p>
        {params.a === undefined && params.b === undefined && range && (
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            No years chosen, so this opens on the first and last event
            years in the record ({formatYear(first)} and {formatYear(last)}
            ).
          </p>
        )}
      </header>

      {notices.map((notice) => (
        <p
          key={notice}
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {notice}
        </p>
      ))}

      {/* A plain GET form: the controls work without JavaScript, and the
          submitted URL is the share link. */}
      <form
        method="get"
        action="/compare"
        className="mt-6 flex flex-wrap items-end gap-3"
        aria-label="Choose the two years to compare"
      >
        <div>
          <label htmlFor="compare-a" className="block text-sm font-medium">
            Left year
          </label>
          <input
            id="compare-a"
            name="a"
            type="text"
            inputMode="numeric"
            defaultValue={yearSlug(yearA)}
            aria-describedby="compare-year-hint"
            className="mt-1 min-h-11 w-32 rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-600"
          />
        </div>
        <div>
          <label htmlFor="compare-b" className="block text-sm font-medium">
            Right year
          </label>
          <input
            id="compare-b"
            name="b"
            type="text"
            inputMode="numeric"
            defaultValue={yearSlug(yearB)}
            aria-describedby="compare-year-hint"
            className="mt-1 min-h-11 w-32 rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-600"
          />
        </div>
        <button
          type="submit"
          className="min-h-11 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white dark:bg-slate-100 dark:text-slate-900"
        >
          Compare
        </button>
        <Link
          href={compareHref(yearB, yearA, viewport)}
          className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-slate-600"
          aria-label={`Swap the two years: left ${b.label}, right ${a.label}`}
        >
          Swap years
        </Link>
        <Link
          href="/map"
          className="inline-flex min-h-11 items-center px-2 py-2 text-sm underline"
        >
          Exit compare
        </Link>
        <p
          id="compare-year-hint"
          className="w-full text-sm text-slate-500 dark:text-slate-400"
        >
          A year like 1869, or 44-bce for before the common era. Changing
          one year and pressing Compare re-reads that pane; the link in
          your address bar reopens this exact comparison.
        </p>
      </form>

      <div className="mt-6">
        <CompareMaps
          left={{
            label: a.label,
            locations: a.locations,
            eventCount: a.eventCount,
          }}
          right={{
            label: b.label,
            locations: b.locations,
            eventCount: b.eventCount,
          }}
          initialViewport={viewport}
        />
      </div>

      <section aria-labelledby="what-changed" className="mt-10">
        <h2 id="what-changed" className="text-lg font-semibold">
          What changed
        </h2>
        <p className="mt-2" aria-live="polite">
          {a.eventCount} event{a.eventCount === 1 ? "" : "s"} at{" "}
          {a.placeCount} place{a.placeCount === 1 ? "" : "s"} by {a.label};{" "}
          {b.eventCount} event{b.eventCount === 1 ? "" : "s"} at{" "}
          {b.placeCount} place{b.placeCount === 1 ? "" : "s"} by {b.label}.{" "}
          {comparison.both.length} event
          {comparison.both.length === 1 ? " is" : "s are"} in both panes,{" "}
          {comparison.onlyA.length} only by {a.label}, and{" "}
          {comparison.onlyB.length} only by {b.label}.
        </p>
        <ThinNote pane={a} />
        <ThinNote pane={b} />

        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <section aria-labelledby="only-a">
            <h3 id="only-a" className="font-semibold">
              Only by {a.label} ({comparison.onlyA.length})
            </h3>
            <div className="mt-3">
              <EntryList
                entries={comparison.onlyA}
                emptyText={`Nothing is in the ${a.label} pane that is missing from the ${b.label} pane.`}
              />
            </div>
            {comparison.placesOnlyA.length > 0 && (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Places only on this side:{" "}
                {comparison.placesOnlyA.map((p) => p.name).join(", ")}.
              </p>
            )}
          </section>
          <section aria-labelledby="only-b">
            <h3 id="only-b" className="font-semibold">
              Only by {b.label} ({comparison.onlyB.length})
            </h3>
            <div className="mt-3">
              <EntryList
                entries={comparison.onlyB}
                emptyText={`Nothing is in the ${b.label} pane that is missing from the ${a.label} pane.`}
              />
            </div>
            {comparison.placesOnlyB.length > 0 && (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Places only on this side:{" "}
                {comparison.placesOnlyB.map((p) => p.name).join(", ")}.
              </p>
            )}
          </section>
        </div>

        <section aria-labelledby="in-both" className="mt-8">
          <h3 id="in-both" className="font-semibold">
            In both panes ({comparison.both.length})
          </h3>
          <div className="mt-3">
            <EntryList
              entries={comparison.both}
              emptyText="No event had begun by both years."
            />
          </div>
          {comparison.placesBoth.length > 0 && (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Places in both panes:{" "}
              {comparison.placesBoth.map((p) => p.name).join(", ")}.
            </p>
          )}
        </section>
      </section>

      {/* The full semantic list per side (plan 40): the whole comparison
          without either map. */}
      <section aria-labelledby="pane-lists" className="mt-10">
        <h2 id="pane-lists" className="text-lg font-semibold">
          Each pane in full
        </h2>
        <div className="mt-4 grid gap-8 md:grid-cols-2">
          {[
            { pane: a, side: "Left" },
            { pane: b, side: "Right" },
          ].map(({ pane, side }) => (
            <details key={side} open={pane.eventCount <= 10}>
              <summary className="min-h-11 cursor-pointer font-semibold">
                {side}: all {pane.eventCount} event
                {pane.eventCount === 1 ? "" : "s"} by {pane.label}
              </summary>
              <div className="mt-3">
                <EntryList
                  entries={pane.entries}
                  emptyText={`No published events by ${pane.label} yet.`}
                />
              </div>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
