// GET /api/search/suggest?q=<prefix> (plan 68).
//
// First-party UI endpoint, deliberately not part of the plan 59 public
// read API. Returns at most 10 rows in two labelled sections (query
// suggestions, direct matches) plus the did-you-mean candidate the
// zero-result search page offers. Below two characters it returns empty
// sections without touching the store: trigram scores carry little
// signal there and nearly every row would match.
//
// Rate limiting lives in middleware.ts (per-IP sliding window, 429 with
// Retry-After). Responses are cached per query string for a short TTL in
// this isolate, and carry Cache-Control for shared caches. Plan 44
// aggregate logging is not built yet, so nothing is logged here; when it
// lands it records counts only, never query text beyond plan 44's rules.
//
// The corpus is computed from readData() per cache miss. That is the
// honest slice while plan 20's pg_trgm indexes do not exist; at corpus
// scale this route should become one prefix ILIKE unioned with one
// word-similarity query over those indexes, same payload.

import { NextRequest, NextResponse } from "next/server";
import { readData } from "@/lib/server-storage";
import { checkApiKey } from "@/lib/api-auth";
import { isAuthConfigured } from "@/lib/auth/config";
import { requestHasFullAccess } from "@/lib/auth/access";
import {
  MIN_QUERY_LENGTH,
  buildCorpus,
  normalize,
  suggest,
  type SuggestResult,
} from "@/lib/search-suggest";

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 200;
const cache = new Map<string, { value: SuggestResult; storedAt: number }>();

function cached(key: string): SuggestResult | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function store(key: string, value: SuggestResult): void {
  cache.delete(key);
  cache.set(key, { value, storedAt: Date.now() });
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export async function GET(req: NextRequest) {
  if (!checkApiKey(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 200);

  // With login on, readData() answers from the database for full access and
  // from the preview file for everyone else. The two must never share a
  // cache entry, and database answers must never sit in a shared cache.
  const fullAccess = isAuthConfigured() && (await requestHasFullAccess(req));
  const headers = {
    "Cache-Control": fullAccess
      ? "private, no-store"
      : "public, max-age=60, s-maxage=300, stale-while-revalidate=60",
  };

  if (normalize(q).length < MIN_QUERY_LENGTH) {
    return NextResponse.json(
      { query: q.trim(), suggestions: [], directMatches: [], didYouMean: null },
      { headers },
    );
  }

  const cacheKey = `${fullAccess ? "full" : "preview"}:${normalize(q)}`;
  const hit = cached(cacheKey);
  if (hit) return NextResponse.json(hit, { headers });

  const data = await readData();
  const result = suggest(buildCorpus(data.locations), q);
  store(cacheKey, result);
  return NextResponse.json(result, { headers });
}
