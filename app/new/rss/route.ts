// /new/rss (plan 73): Atom feed of the last 30 days of first publishes.
//
// Deliberately outside /api/: middleware's bot filter blocks curl-like
// User-Agents on /api/ paths, and feed readers are exactly the clients
// that look like that. A page-route handler here is reachable by them.
//
// Cached read, not a live query per subscriber: short shared TTL plus an
// ETag, so an hourly-polling reader mostly gets a 304. No unpublished
// content, no link-only Britannica text (title, link and date only), no
// reader data.

import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { requestHasFullAccess } from "../../../lib/auth/access";
import { isAuthConfigured } from "../../../lib/auth/config";
import { getWhatsNewData } from "../../../lib/whats-new-server";
import { buildAtomFeed } from "../../../lib/whats-new";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  // A signed-in reader's feed comes from the full database, a visitor's from
  // the public preview. Only the preview may sit in a shared cache, or the
  // CDN would hand database entries to everyone.
  const fullAccess = isAuthConfigured() && (await requestHasFullAccess(request));
  const { page, sources, base, nowMs } = await getWhatsNewData({ page: 0 });
  const updatedMs = page.entries[0]?.publishedMs ?? nowMs;
  const body = buildAtomFeed({
    entries: page.entries,
    sources,
    base,
    updatedMs,
  });
  const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
  const headers = {
    "Content-Type": "application/atom+xml; charset=utf-8",
    "Cache-Control": fullAccess
      ? "private, no-store"
      : "public, max-age=300, s-maxage=900, stale-while-revalidate=3600",
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}
