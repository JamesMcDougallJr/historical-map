// Sitemap (plan 66 slice): only gated time pages plus the /years index.
//
// Thin years never appear here; a year that drops below the gate leaves the
// sitemap on the next regeneration and its old URL permanently redirects to
// the parent rollup. Plan 67 (search discoverability) extends this into
// segmented sitemaps for every front-door page; the gated-window source
// (lib/years gatedWindows) is what it will reuse.

import type { MetadataRoute } from "next";
import { getYearsIndex, siteBase } from "../lib/year-pages";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const index = await getYearsIndex();
  const base = siteBase();
  const lastModified = new Date(index.dataLastUpdated);

  const gated = [
    ...index.years,
    ...index.decades,
    ...index.centuries,
    ...index.millennia,
  ].map(({ window: win }) => ({
    url: `${base}${win.href}`,
    lastModified,
  }));

  return [
    { url: `${base}/years`, lastModified },
    // Plan 80: the calendars landing page is indexed; the .ics feed
    // file itself never appears here (generated files are not pages).
    { url: `${base}/calendars`, lastModified },
    ...gated,
  ];
}
