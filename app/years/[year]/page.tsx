// /years/<year> (plan 66): the front door for a year.
//
// Slugs are the historical year: /years/1945, /years/1066, /years/44-bce.
// There is no year 0: /years/0 permanently redirects to /decades/0s-bce
// with a note explaining why. A year below the five-event gate (or rolled
// up by a depth cutoff) permanently redirects to its parent rollup.

import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { parseYearSlug, yearWindow } from "../../../lib/years";
import {
  renderTimePage,
  timePageMetadata,
} from "../components/time-route";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const { year } = await params;
  const astroYear = parseYearSlug(year);
  if (astroYear === null) return { title: "Historical Map" };
  return timePageMetadata(yearWindow(astroYear));
}

export default async function YearPage({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<JSX.Element> {
  const { year } = await params;
  if (year === "0") {
    // No year 0 in historical notation: 1 BCE is followed directly by 1 CE.
    permanentRedirect("/decades/0s-bce?note=no-year-zero");
  }
  const astroYear = parseYearSlug(year);
  if (astroYear === null) notFound();
  return renderTimePage(yearWindow(astroYear));
}
