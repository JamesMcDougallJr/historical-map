// GET /calendars/on-this-day.ics (plan 80): the subscribe-once feed.
//
// Deliberately NOT under /api/: middleware.ts UA-blocks API routes for
// curl-like agents, and calendar clients polling a subscription are
// exactly the non-browser agents that filter would break. The per-IP
// limits in middleware (plan 43) still apply to the route family.
//
// Cacheable for a day (the plan's snapshot cadence in miniature), with an
// ETag so a poll against unchanged data is a 304. noindex: generated
// files are not pages (plan 67), and the sitemap lists /calendars only.

import type { NextRequest } from "next/server";
import { requestHasFullAccess } from "../../../lib/auth/access";
import { isAuthConfigured } from "../../../lib/auth/config";
import { calendarBase, getOnThisDayFeed } from "../../../lib/calendar-feed-data";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  // A signed-in reader's feed comes from the full database, a visitor's
  // from the public preview. Only the preview may sit in a shared cache,
  // or the CDN would hand database events to every subscriber.
  const fullAccess = isAuthConfigured() && (await requestHasFullAccess(request));
  const feed = await getOnThisDayFeed(calendarBase(request));
  const headers = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Cache-Control": fullAccess
      ? "private, no-store"
      : "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
    ETag: feed.etag,
    "X-Robots-Tag": "noindex",
  };
  if (request.headers.get("if-none-match") === feed.etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(feed.body, { headers });
}
