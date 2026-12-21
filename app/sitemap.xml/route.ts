// The sitemap index (plan 67): /sitemap.xml lists one child sitemap per
// page family. Next's generateSitemaps emits only the children and 404s
// /sitemap.xml itself (verified on Next 16.1.6), so the index and its
// children are explicit routes over lib/discoverability instead of the
// app/sitemap.ts metadata convention plan 66 used.
//
// Static: prerendered at build time from the same published rows the
// pages render from, so a sitemap request never queries Postgres.
// Regenerating on a plan 54 snapshot (keeping the previous sitemap live
// when regeneration fails) lands with plans 43/54; until then a deploy
// is the regeneration trigger.

import {
  sitemapIndexXml,
  sitemapSegmentIds,
} from "../../lib/discoverability";
import { getYearsIndex, siteBase } from "../../lib/year-pages";

export const dynamic = "force-static";

export async function GET(): Promise<Response> {
  const index = await getYearsIndex();
  const xml = sitemapIndexXml(
    siteBase(),
    sitemapSegmentIds(index),
    index.dataLastUpdated,
  );
  return new Response(xml, {
    headers: { "Content-Type": "application/xml" },
  });
}
