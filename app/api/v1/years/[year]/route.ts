// GET /v1/years/<year> (plan 66): the year's events, born/died people and
// key topics in one response, under the plan 59 read-API shape. Plan 59's
// keys and dashboard are not built yet, so this serves open and read-only
// like the other public read routes; the per-IP limits in middleware.ts
// (plan 43) already apply.
//
// The API is a data endpoint, not a page: a thin year still returns its
// events, with `page` saying whether the year has a page or rolls up.

import { NextResponse } from "next/server";
import { getTimePageData } from "../../../../../lib/year-pages";
import { parseYearSlug, yearWindow } from "../../../../../lib/years";
import { formatDate } from "../../../../map/utils/date-utils";
import { convertDateAll } from "../../../../../lib/calendars";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ year: string }> },
): Promise<NextResponse> {
  const { year } = await params;
  if (year === "0") {
    return NextResponse.json(
      {
        error: "no_year_zero",
        message:
          "There is no year 0: 1 BCE is followed directly by 1 CE. Try /v1/years/1-bce or /v1/years/1.",
      },
      { status: 404 },
    );
  }
  const astroYear = parseYearSlug(year);
  if (astroYear === null) {
    return NextResponse.json(
      { error: "invalid_year", message: `"${year}" is not a year.` },
      { status: 404 },
    );
  }

  const win = yearWindow(astroYear);
  const data = await getTimePageData(win);
  const toEvent = (entry: (typeof data.events.dated)[number]) => ({
    id: entry.event.id,
    title: entry.event.title,
    date: entry.event.date,
    datePrecision: entry.event.datePrecision ?? "day",
    displayDate: formatDate(
      entry.event.date,
      entry.event.datePrecision,
      entry.event.dateText,
    ),
    // Plan 75: the source calendar and its verbatim date, plus the same
    // day read through the Hijri, Hebrew, and Chinese lunar calendars at
    // the precision the source supports. A consumer can show the
    // original date without re-deriving the conversion.
    sourceCalendar: entry.event.sourceCalendar ?? "gregorian",
    sourceDateString: entry.event.sourceDateString ?? null,
    conversionMethod: entry.event.conversionMethod ?? "none",
    calendars: convertDateAll(entry.event.date, entry.event.datePrecision),
    description: entry.event.description,
    location: {
      id: entry.location.id,
      name: entry.location.name,
      coordinates: entry.location.coordinates,
    },
    source: entry.event.source ?? null,
    sourceId: entry.event.sourceId ?? null,
  });

  return NextResponse.json({
    year: win.label,
    slug: win.slug,
    href: win.href,
    page:
      data.resolution.status === "page"
        ? { exists: true, href: win.href }
        : {
            exists: false,
            rollsUpTo:
              data.resolution.status === "redirect"
                ? data.resolution.target.href
                : null,
          },
    events: {
      dated: data.events.dated.map(toEvent),
      undated: data.events.undated.map(toEvent),
      around: data.events.around.map(toEvent),
      total: data.events.total,
    },
    born: data.born,
    died: data.died,
    topics: data.topics,
    sources: data.sources,
    snapshotVersion: data.snapshotVersion,
    retrievedAt: data.retrievedAt,
  });
}
