// One child sitemap per page family (plan 67): /sitemap/static.xml,
// /sitemap/years.xml, /sitemap/rollups.xml, and the still-empty
// events/people/places/topics/on-this-day segments their plans will fill.
//
// Each child lists only pages that exist and clear their gate — gated
// windows come from lib/years gatedWindows via getYearsIndex, exactly
// the source plan 66 used, so a thin year that redirects to its decade
// never appears and a year that drops below the gate leaves the next
// sitemap. No entry is a redirect, a 404 or a 410; "/" itself redirects
// to /map and is not listed. lastmod is the data store's lastUpdated,
// the only truthful per-page change time available until plan 54
// snapshots carry per-page diffs — never the deploy date, never a faked
// "today". Priority is flat within a family; changefreq comes from the
// family. Static and prerendered, like the index.

import {
  entriesForSegment,
  sitemapSegmentIds,
  sitemapUrlsetXml,
} from "../../../lib/discoverability";
import { getYearsIndex, siteBase } from "../../../lib/year-pages";

export const dynamic = "force-static";
export const dynamicParams = false;

export async function generateStaticParams(): Promise<
  { segment: string }[]
> {
  const index = await getYearsIndex();
  return sitemapSegmentIds(index).map((id) => ({ segment: `${id}.xml` }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ segment: string }> },
): Promise<Response> {
  const { segment } = await params;
  const id = segment.endsWith(".xml") ? segment.slice(0, -4) : segment;
  const index = await getYearsIndex();
  const entries = entriesForSegment(id, index);
  if (entries === null) {
    return new Response("Not Found", { status: 404 });
  }
  return new Response(sitemapUrlsetXml(siteBase(), entries), {
    headers: { "Content-Type": "application/xml" },
  });
}
