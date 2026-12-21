// The time-page view (plan 66): one shape for year, decade, century and
// millennium pages, because a rollup page is the same page over a wider
// window. Server-rendered; the only client pieces are the map, the follow
// button and the cite panel.
//
// Sections follow the plan: header (the window, its calendar, its span in
// plain words — no prose narrative), map, chronological timeline, born and
// died, key topics, navigation, How-we-know, cite panel. Born/died and key
// topics read from plan 63/65 rows, which do not exist as code yet, so they
// render honest empty states rather than disappearing.

import Link from "next/link";
import { siteBase, type TimePageData } from "../../../lib/year-pages";
import {
  adjacentWindow,
  centuryWindow,
  decadeWindow,
  millenniumWindow,
  yearSlug,
  formatYear,
  type TimeWindow,
  type WindowEvent,
} from "../../../lib/years";
import { citationStyles } from "../../../lib/citations";
import { convertDateAll, CALENDAR_INFO } from "../../../lib/calendars";
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  serializeJsonLd,
} from "../../../lib/discoverability";
import { formatDate } from "../../map/utils/date-utils";
import {
  calendarDayFor,
  googleCalendarUrl,
  outlookCalendarUrl,
} from "../../../lib/calendar-feeds";
import { YearMap } from "./YearMap";
import {
  CalendarPreferenceProvider,
  CalendarToggle,
  DualDate,
} from "./CalendarDates";
import { FollowButton } from "./FollowButton";
import { CitePanel } from "./CitePanel";
import { PrintButton } from "../../components/print/PrintButton";
import { PrintFooter } from "../../components/print/PrintFooter";
// Plan 79: opt-in tour affordance on front-door pages, teaching empty states.
import { TakeTheTourButton } from "../../components/take-the-tour";
import { EmptyState } from "../../components/empty-state";

function calendarNote(win: TimeWindow): string {
  if (win.endYear <= 0) return "Before the common era";
  if (win.startYear < 1582)
    return "Julian calendar (the Gregorian calendar was adopted in 1582)";
  return "Gregorian calendar";
}

/**
 * The window read through the other calendars (plan 75): a Gregorian year
 * always spans parts of two Hijri years, and saying so is the year page's
 * calendar context. Year and decade windows only — a millennium's span in
 * another calendar is arithmetic, not context.
 */
function alternateSpanNote(win: TimeWindow): string | null {
  if (win.kind !== "year" && win.kind !== "decade") return null;
  const year = win.startYear;
  const iso = `${year < 0 ? "-" : ""}${String(Math.abs(year)).padStart(4, "0")}-01-01`;
  const converted = convertDateAll(iso, win.kind === "year" ? "year" : "decade");
  const readings = (
    Object.entries(converted) as [keyof typeof converted, (typeof converted)[keyof typeof converted]][]
  )
    .filter(([, reading]) => reading !== null)
    .map(
      ([calendar, reading]) =>
        `${CALENDAR_INFO[calendar].label} ${reading!.display}`,
    );
  return readings.length > 0
    ? `In other calendars, this ${win.kind} spans ${readings.join(" · ")}.`
    : null;
}

function EventEntry({ entry }: { entry: WindowEvent }): JSX.Element {
  const { event, location } = entry;
  const calendarDay = calendarDayFor(event);
  const eventUrl = `${siteBase()}/events/${encodeURIComponent(event.id)}`;
  return (
    <li className="border-l-2 border-slate-200 py-2 pl-4 dark:border-slate-700">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        <DualDate
          date={event.date}
          datePrecision={event.datePrecision}
          dateText={event.dateText}
          sourceCalendar={event.sourceCalendar}
          sourceDateString={event.sourceDateString}
          conversionMethod={event.conversionMethod}
        />
        {" · "}
        {location.name}
      </p>
      <p className="font-medium">{event.title}</p>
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
      {calendarDay && (
        // Plan 80 single-event download, where events actually render
        // today (detail pages are plan 38). Day-dated events only: a
        // year-only or circa event gets no link rather than a calendar
        // entry pinned to a day no source gave.
        <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
          Add to calendar:{" "}
          <a
            href={`/api/v1/events/${encodeURIComponent(event.id)}/calendar.ics`}
            download
            className="underline"
          >
            .ics
          </a>
          {" · "}
          <a
            href={googleCalendarUrl(
              { event, location, day: calendarDay },
              eventUrl,
            )}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Google
          </a>
          {" · "}
          <a
            href={outlookCalendarUrl(
              { event, location, day: calendarDay },
              eventUrl,
            )}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Outlook
          </a>
        </p>
      )}
    </li>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function TimePageView({
  data,
  notice,
}: {
  data: TimePageData;
  notice?: string;
}): JSX.Element {
  const { window: win, events } = data;
  const prev = adjacentWindow(win, -1);
  const next = adjacentWindow(win, 1);
  const decade = win.kind === "year" ? decadeWindow(win.startYear) : null;
  const century =
    win.kind === "year" || win.kind === "decade"
      ? centuryWindow(win.startYear)
      : null;
  const millennium =
    win.kind !== "millennium" ? millenniumWindow(win.startYear) : null;
  const rollups = [decade, century, millennium].filter(
    (w): w is TimeWindow => w !== null,
  );

  const base = siteBase();
  const canonical = `${base}${win.href}`;
  const styles = citationStyles({
    title: win.label,
    site: "Historical Map",
    url: canonical,
    snapshotVersion: data.snapshotVersion,
    dataLastUpdated: data.dataLastUpdated,
    retrievedAt: data.retrievedAt,
    key: `historymap:${win.kind}-${win.slug}`,
  });

  // Plan 67: CollectionPage with the visible events as items — never
  // schema.org/Event for a historical event. Items carry only what the
  // timeline below shows (title, date wording, place name).
  const jsonLd = collectionPageJsonLd({
    name: win.label,
    url: canonical,
    temporalCoverage: win.spanLabel,
    items: [...events.dated, ...events.undated, ...events.around]
      .slice(0, 100)
      .map((entry) => ({
        name: entry.event.title,
        dateLabel: formatDate(
          entry.event.date,
          entry.event.datePrecision,
          entry.event.dateText,
        ),
        locationName: entry.location.name,
      })),
  });
  const breadcrumb = breadcrumbJsonLd([
    { name: "Years", url: `${base}/years` },
    ...rollups.map((rollup) => ({
      name: rollup.label,
      url: `${base}${rollup.href}`,
    })),
    { name: win.label, url: canonical },
  ]);

  const alternateSpan = alternateSpanNote(win);

  return (
    <CalendarPreferenceProvider>
    <main className="mx-auto max-w-4xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumb) }}
      />
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/years" className="underline">
          Years
        </Link>
        {rollups.map((rollup) => (
          <span key={rollup.href}>
            {" / "}
            <Link href={rollup.href} className="underline">
              {rollup.label}
            </Link>
          </span>
        ))}
      </nav>

      {notice && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {notice}
        </p>
      )}
      <header className="mt-4">
        <h1 className="text-5xl font-bold tracking-tight">
          {win.label}
          {data.isCurrentYear && (
            <span className="ml-3 align-middle text-base font-medium text-slate-500 dark:text-slate-400">
              so far (as of {data.asOf})
            </span>
          )}
        </h1>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          {win.kind === "year"
            ? `${win.label}: ${win.spanLabel}. ${calendarNote(win)}.`
            : `The ${win.label}: ${win.spanLabel}. ${calendarNote(win)}.`}
        </p>
        <p className="mt-1 text-slate-500 dark:text-slate-400">
          {events.total} published event{events.total === 1 ? "" : "s"} on the
          map.
        </p>
        {alternateSpan && (
          <p className="mt-1 text-slate-500 dark:text-slate-400">
            {alternateSpan}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <FollowButton kind={win.kind} slug={win.slug} label={win.label} />
          <CalendarToggle />
          <PrintButton label="Print / PDF" />
          <TakeTheTourButton />
          <Link
            href={`/compare?a=${yearSlug(win.startYear)}`}
            className="text-sm underline"
          >
            {win.kind === "year"
              ? `Compare ${win.label} with another year`
              : `Compare from ${formatYear(win.startYear)} with another year`}
          </Link>
        </div>
      </header>

      <div className="mt-8">
        <YearMap locations={data.mapLocations} label={win.label} />
      </div>

      <Section id="timeline" title="Timeline">
        {events.dated.length === 0 &&
        events.undated.length === 0 &&
        events.around.length === 0 ? (
          <EmptyState
            title={`No published events in ${win.label} yet`}
            actionHref="/map"
            actionLabel="Open the map to see published events"
          >
            Events dated to {win.label} will be listed here in chronological
            order as they are published. Follow {win.label} above to keep this
            period on your device.
          </EmptyState>
        ) : (
          <>
            {events.dated.length > 0 && (
              <ol className="space-y-1">
                {events.dated.map((entry) => (
                  <EventEntry key={entry.event.id} entry={entry} />
                ))}
              </ol>
            )}
            {events.undated.length > 0 && (
              <>
                <h3 className="mt-6 font-medium">
                  Dated to the year, month not known
                </h3>
                <ol className="mt-2 space-y-1">
                  {events.undated.map((entry) => (
                    <EventEntry key={entry.event.id} entry={entry} />
                  ))}
                </ol>
              </>
            )}
            {events.around.length > 0 && (
              <>
                <h3 className="mt-6 font-medium">Around this time</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Circa, season and decade dates, shown as the sources gave
                  them — never pinned to 1 January.
                </p>
                <ol className="mt-2 space-y-1">
                  {events.around.map((entry) => (
                    <EventEntry key={entry.event.id} entry={entry} />
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </Section>

      <Section id="born" title={`Born in ${win.label}`}>
        <EmptyState
          title={`No birth records for ${win.label} yet`}
          actionHref="/years"
          actionLabel="Browse years with published events"
        >
          People born in {win.label} will be listed here when person pages (plan
          63) feed this list.
        </EmptyState>
      </Section>

      <Section id="died" title={`Died in ${win.label}`}>
        <EmptyState
          title={`No death records for ${win.label} yet`}
          actionHref="/years"
          actionLabel="Browse years with published events"
        >
          People who died in {win.label} will be listed here when person pages
          (plan 63) feed this list.
        </EmptyState>
      </Section>

      <Section id="topics" title={`Key topics active in ${win.label}`}>
        <EmptyState
          title={`No topics cover ${win.label} yet`}
          actionHref="/map"
          actionLabel="Open the map"
        >
          Topics active in {win.label} will be listed here when topic hub pages
          (plan 65) feed this list.
        </EmptyState>
      </Section>

      <nav
        aria-label="Time navigation"
        className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-6 dark:border-slate-700"
      >
        <Link href={prev.href} className="underline">
          ← {prev.label}
        </Link>
        <Link href={next.href} className="underline">
          {next.label} →
        </Link>
        {rollups.map((rollup) => (
          <Link key={rollup.href} href={rollup.href} className="underline">
            {rollup.label}
          </Link>
        ))}
        <Link href="/years" className="underline">
          All years
        </Link>
        <Link href="/map" className="underline">
          Map
        </Link>
      </nav>

      <Section id="how-we-know" title="How we know">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Every event above is a published row on the map, shown with the
          date its source supports: exact days where the source gives a day,
          the year alone where it gives only a year, and circa, season or
          decade wording where that is all the source claims. Nothing is
          pinned to 1 January that the sources do not date there.
        </p>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          Dates also appear in the Hijri, Hebrew, and Chinese lunar
          calendars, converted from the Gregorian date at the same
          precision the source supports — a year-only event converts to
          the span of alternate years, never to an invented day. Hijri
          dates name their variant: Umm al-Qura inside its table range
          (1300-1600 AH), the tabular civil calendar outside it. The
          variants can disagree by a day, and historical month starts
          were set by moon sighting, so a converted Hijri date is a
          calculation, not a sighting. Where a source dated an event in
          one of these calendars, its own wording comes first and the
          Gregorian date follows as the conversion.
        </p>
        {data.sources.length > 0 && (
          <>
            <p className="mt-3 text-sm font-medium">
              Sources behind this page:
            </p>
            <ul className="mt-1 list-disc pl-5 text-sm text-slate-600 dark:text-slate-300">
              {data.sources.map((source) => (
                <li key={source}>{source}</li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <CitePanel
        styles={styles}
        snapshotVersion={data.snapshotVersion}
        retrievedAt={data.retrievedAt}
      />

      {/* Print (plan 78): footer repeats on every printed page with the
          cite line, canonical URL and snapshot version pinned. */}
      <PrintFooter
        citeLine={styles.chicago}
        url={canonical}
        versionId={data.snapshotVersion}
        pageFamily={win.kind}
      />
    </main>
    </CalendarPreferenceProvider>
  );
}
