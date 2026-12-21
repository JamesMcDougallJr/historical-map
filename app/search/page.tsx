// /search?q=... (plan 68 slice of the plan 21 results page).
//
// Plan 21's full results page does not exist yet; this is the minimal
// honest destination the autocomplete submits to: the existing
// searchEvents free-text match, year queries answered with that year's
// events, and did-you-mean recovery on zero results. The correction is
// always a visible link the reader clicks, never a silent rewrite of
// what they typed. Below the floor the page says so plainly and points
// at the year index and the map (plan 56 on-this-day and the plan 60
// coverage page do not exist yet).

import type { Metadata } from "next";
import Link from "next/link";
import { readData, searchEvents } from "@/lib/server-storage";
import { buildCorpus, didYouMean } from "@/lib/search-suggest";
import { astroYearFromIso, compareIsoDates, formatYear } from "@/lib/years";
import { SearchAutocomplete } from "../map/components/SearchAutocomplete";
import type { EventSearchResult } from "../map/utils/event-query";

export const metadata: Metadata = {
  title: "Search | Historical Map",
  description: "Search historical events, places and years.",
  robots: { index: false, follow: true },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<JSX.Element> {
  const { q: rawQ } = await searchParams;
  const q = (rawQ ?? "").trim();

  let results: EventSearchResult[] = [];
  let correction: ReturnType<typeof didYouMean> = null;

  if (q) {
    results = await searchEvents({ q });

    // A bare year ("1847", "44 BCE") is a year query: answer with that
    // year's events even though no title contains the digits.
    const yearMatch = /^(\d{1,4})(?:\s*bce)?$/i.exec(q);
    if (yearMatch) {
      const astroYear = /bce/i.test(q)
        ? 1 - parseInt(yearMatch[1]!, 10)
        : parseInt(yearMatch[1]!, 10);
      const data = await readData();
      const seen = new Set(results.map((r) => r.event.id));
      for (const location of data.locations) {
        for (const event of location.events) {
          if (astroYearFromIso(event.date) === astroYear && !seen.has(event.id)) {
            results.push({ location, event });
          }
        }
      }
    }

    results.sort((a, b) => compareIsoDates(a.event.date, b.event.date));

    if (results.length === 0) {
      const data = await readData();
      correction = didYouMean(buildCorpus(data.locations), q);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-4xl font-bold tracking-tight">Search</h1>
      <div className="mt-6">
        <SearchAutocomplete initialQuery={q} />
      </div>

      {!q ? (
        <p className="mt-8 text-slate-500 dark:text-slate-400">
          Type at least two characters for suggestions, or browse by{" "}
          <Link href="/years" className="underline">
            year
          </Link>{" "}
          or on the{" "}
          <Link href="/map" className="underline">
            map
          </Link>
          .
        </p>
      ) : results.length === 0 ? (
        <div className="mt-8">
          <p>
            No results for <strong>{q}</strong>.
          </p>
          {correction ? (
            <p className="mt-3">
              Did you mean{" "}
              <Link href={correction.href} className="font-medium underline">
                {correction.label}
              </Link>
              ?
            </p>
          ) : (
            <p className="mt-3 text-slate-500 dark:text-slate-400">
              No close match to suggest. Try a place name, an event title,
              or a year, or browse the{" "}
              <Link href="/years" className="underline">
                year index
              </Link>{" "}
              and the{" "}
              <Link href="/map" className="underline">
                map
              </Link>
              .
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-8 text-sm text-slate-500 dark:text-slate-400">
            {results.length} result{results.length === 1 ? "" : "s"} for{" "}
            <strong>{q}</strong>
          </p>
          <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {results.map(({ location, event }) => {
              const astroYear = astroYearFromIso(event.date);
              return (
                <li key={event.id} id={`event-${event.id}`} className="py-4">
                  <h2 className="font-semibold">{event.title}</h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {location.name}
                    {astroYear !== null && (
                      <>
                        {" · "}
                        <Link
                          href={`/search?q=${encodeURIComponent(formatYear(astroYear))}`}
                          className="underline"
                        >
                          {formatYear(astroYear)}
                        </Link>
                      </>
                    )}
                  </p>
                  <p className="mt-2 text-sm">{event.description}</p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
