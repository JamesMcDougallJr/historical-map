// /years (plan 66): the index of every gated year page, grouped by century,
// each with its event count. The index is the directory; there is no
// second, hidden directory. A year not on this index has no page — thin
// years redirect to their decade, and the rollups have their own sections
// below.

import type { Metadata } from "next";
import Link from "next/link";
import { getYearsIndex, siteBase } from "../../lib/year-pages";
import { citationStyles } from "../../lib/citations";
import { PrintButton } from "../components/print/PrintButton";
import { PrintFooter } from "../components/print/PrintFooter";
import { centuryWindow, type GatedWindow } from "../../lib/years";
import {
  collectionPageJsonLd,
  serializeJsonLd,
} from "../../lib/discoverability";
// Plan 79: teaching empty state + opt-in tour affordance.
import { EmptyState } from "../components/empty-state";
import { TakeTheTourButton } from "../components/take-the-tour";

export const metadata: Metadata = {
  title: "Years | Historical Map",
  description:
    "Every year page on the Historical Map, grouped by century, with decade, century and millennium rollups.",
  alternates: { canonical: "/years" },
};

function WindowList({ windows }: { windows: GatedWindow[] }): JSX.Element {
  return (
    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
      {windows.map(({ window: win, eventCount }) => (
        <li key={win.href}>
          <Link href={win.href} className="underline">
            {win.label}
          </Link>{" "}
          <span className="text-sm text-slate-500 dark:text-slate-400">
            ({eventCount} event{eventCount === 1 ? "" : "s"})
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function YearsIndexPage(): Promise<JSX.Element> {
  const index = await getYearsIndex();
  const canonical = `${siteBase()}/years`;
  const citeLine = citationStyles({
    title: "Years",
    site: "Historical Map",
    url: canonical,
    snapshotVersion: index.snapshotVersion,
    dataLastUpdated: index.dataLastUpdated,
    retrievedAt: new Date().toISOString().slice(0, 10),
    key: "historymap:years",
  }).chicago;

  // Group gated years by their century, in chronological order.
  const yearsByCentury = new Map<string, GatedWindow[]>();
  for (const gated of index.years) {
    const century = centuryWindow(gated.window.startYear);
    const list = yearsByCentury.get(century.label) ?? [];
    list.push(gated);
    yearsByCentury.set(century.label, list);
  }

  // Plan 67: CollectionPage over exactly the gated pages listed below.
  const jsonLd = collectionPageJsonLd({
    name: "Years",
    url: `${siteBase()}/years`,
    description:
      "Every year page on the Historical Map, grouped by century, with decade, century and millennium rollups.",
    items: [
      ...index.years,
      ...index.decades,
      ...index.centuries,
      ...index.millennia,
    ].map(({ window: win }) => ({ name: win.label })),
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-4xl font-bold tracking-tight">Years</h1>
        <PrintButton label="Print / PDF" />
      </div>
      <p className="mt-2 text-slate-500 dark:text-slate-400">
        A front door for every year the map covers. A year gets a page once
        it holds at least five published events; thinner years roll up to
        their decade, century and millennium pages below.
      </p>

      {index.years.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="No year pages yet"
            actionHref="/map"
            actionLabel="Open the map to see published events"
          >
            A year gets its own page once it holds at least five published
            events. Until then, the decade, century and millennium rollups below
            are where the map's years live.
          </EmptyState>
        </div>
      ) : (
        Array.from(yearsByCentury.entries()).map(([centuryLabel, years]) => (
          <section key={centuryLabel} className="mt-8">
            <h2 className="text-lg font-semibold">{centuryLabel}</h2>
            <div className="mt-3">
              <WindowList windows={years} />
            </div>
          </section>
        ))
      )}

      {index.decades.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Decades</h2>
          <div className="mt-3">
            <WindowList windows={index.decades} />
          </div>
        </section>
      )}

      {index.centuries.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Centuries</h2>
          <div className="mt-3">
            <WindowList windows={index.centuries} />
          </div>
        </section>
      )}

      {index.millennia.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Millennia</h2>
          <div className="mt-3">
            <WindowList windows={index.millennia} />
          </div>
        </section>
      )}

      <nav className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-6 dark:border-slate-700">
        <Link href="/map" className="underline">
          Map
        </Link>
        <Link href="/near" className="underline">
          Events near me
        </Link>
        <Link href="/calendars" className="underline">
          Calendar feeds
        </Link>
        <TakeTheTourButton />
      </nav>

      <PrintFooter
        citeLine={citeLine}
        url={canonical}
        versionId={index.snapshotVersion}
        pageFamily="years-index"
      />
    </main>
  );
}
