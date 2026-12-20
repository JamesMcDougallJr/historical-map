// Search autocomplete and query assistance (plan 68).
//
// Pure logic, no React, no database: the corpus builder, the ranking, the
// did-you-mean scorer, recent-search list rules, the client LRU cache and
// the stale-response guard. Verifiable by scripts/verify-search-suggest.ts.
//
// Plan 20's pg_trgm indexes do not exist yet, so this is the in-memory
// equivalent the plan allows for the JSON backend: trigram sets padded the
// way pg_trgm pads them (two leading spaces, one trailing), Jaccard
// similarity, and a word_similarity stand-in that scores the query against
// the best matching stretch of a label rather than the whole string. When
// plan 20 lands, the endpoint can swap this scorer for `<%` without
// changing the payload shape.
//
// Corpus families are what exists as code today: event titles, place
// (location) names, and year strings routing to the plan 66 year pages.
// Person rows (plan 63), topic rows (plan 65), alternate names (plan 47)
// and significance bands (plan 46) do not exist yet, so they are absent
// rather than invented; event count breaks ranking ties where bands will.

import type { HistoricalLocation } from "../app/map/types";
import {
  astroYearFromIso,
  eventsInWindow,
  formatYear,
  resolveWindow,
  yearWindow,
} from "./years";

/** Suggestions start after this many normalized characters (plan 68). */
export const MIN_QUERY_LENGTH = 2;
/** At most this many rows across both dropdown sections. */
export const MAX_SUGGESTIONS = 10;
/** Per-section cap, so neither section can crowd out the other. */
export const MAX_PER_SECTION = 5;
/** word_similarity floor for a fuzzy suggestion row. */
export const FUZZY_FLOOR = 0.3;
/** word_similarity floor for a did-you-mean offer (plan 68 v1: 0.4). */
export const DID_YOU_MEAN_FLOOR = 0.4;

export type SuggestKind = "event" | "place" | "year";
export type MatchTier = "prefix" | "word-prefix" | "substring" | "fuzzy";

export interface SuggestItem {
  kind: SuggestKind;
  label: string;
  /** Secondary line: place and year for an event, event count otherwise. */
  detail: string;
  /**
   * Destination. In the direct-matches section this is the entity itself
   * (an event anchor on the search page, a place search, a year page);
   * in the query-suggestions section it runs the completed query.
   */
  href: string;
  match: MatchTier;
  /** word_similarity stand-in, 0..1. */
  score: number;
  /** Tie-breaker until plan 46 significance bands exist. */
  eventCount: number;
}

export interface DidYouMean {
  label: string;
  score: number;
  /** Runs the corrected query as a new search the reader chose. */
  href: string;
}

export interface SuggestResult {
  query: string;
  /** Query completions: selecting one runs that search. */
  suggestions: SuggestItem[];
  /** Actual entities: selecting one navigates to it. */
  directMatches: SuggestItem[];
  didYouMean: DidYouMean | null;
}

export interface CorpusEntry {
  kind: SuggestKind;
  label: string;
  detail: string;
  href: string;
  eventCount: number;
}

// ── Normalization and trigram scoring ───────────────────────────────────────

/**
 * Lowercase, fold diacritics ("Domínguez" matches "dominguez"), and drop
 * punctuation to spaces, so matching never depends on how a name is styled.
 */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Escape a user string for a SQL LIKE/ILIKE pattern (plan 68: % and _). */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** pg_trgm-style trigram set: two leading spaces, one trailing. */
export function trigrams(text: string): Set<string> {
  const padded = `  ${normalize(text)} `;
  const set = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

/** Jaccard similarity of trigram sets, pg_trgm's `similarity()`. */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of Array.from(ta)) if (tb.has(t)) shared += 1;
  return shared / (ta.size + tb.size - shared);
}

/**
 * pg_trgm's `word_similarity()` stand-in: score the query against the best
 * matching stretch of the label (each word, each span up to one word longer
 * than the query, and the whole label), not the whole string, so "citty"
 * still scores high against "Salt Lake City, Utah".
 */
export function wordSimilarity(query: string, label: string): number {
  const q = normalize(query);
  const words = normalize(label).split(" ").filter(Boolean);
  if (!q || words.length === 0) return 0;
  let best = trigramSimilarity(q, label);
  const maxSpan = Math.min(words.length, q.split(" ").length + 1);
  for (let span = 1; span <= maxSpan; span++) {
    for (let i = 0; i + span <= words.length; i++) {
      const score = trigramSimilarity(q, words.slice(i, i + span).join(" "));
      if (score > best) best = score;
    }
  }
  return best;
}

// ── Corpus ──────────────────────────────────────────────────────────────────

/**
 * Suggestion rows are a computed view over the published event store, the
 * same rows the pages render from. There is no unpublished/tombstoned
 * state in this store today; when one exists, filtering belongs here so
 * no suggestion can surface a row the map would not show. Future-dated
 * events are excluded, as on the year pages.
 */
export function buildCorpus(
  locations: HistoricalLocation[],
  todayIso: string = new Date().toISOString().slice(0, 10),
): CorpusEntry[] {
  const entries: CorpusEntry[] = [];
  const placeCounts = new Map<string, number>();
  const years = new Set<number>();

  for (const location of locations) {
    let publishedHere = 0;
    for (const event of location.events) {
      if (event.date > todayIso && /^\d{4}-/.test(event.date)) continue;
      const astroYear = astroYearFromIso(event.date);
      if (astroYear === null) continue;
      publishedHere += 1;
      years.add(astroYear);
      entries.push({
        kind: "event",
        label: event.title,
        detail: `${location.name} · ${formatYear(astroYear)}`,
        href: `/search?q=${encodeURIComponent(event.title)}#event-${event.id}`,
        eventCount: 1,
      });
    }
    if (publishedHere > 0) {
      placeCounts.set(
        location.name,
        (placeCounts.get(location.name) ?? 0) + publishedHere,
      );
    }
  }

  for (const [name, count] of Array.from(placeCounts)) {
    entries.push({
      kind: "place",
      label: name,
      detail: `${count} event${count === 1 ? "" : "s"}`,
      href: `/search?q=${encodeURIComponent(name)}`,
      eventCount: count,
    });
  }

  for (const astroYear of Array.from(years)) {
    const win = yearWindow(astroYear);
    const count = eventsInWindow(locations, win, todayIso).total;
    if (count === 0) continue;
    const resolution = resolveWindow(win, count);
    if (resolution.status === "not-found") continue;
    // A thin year rolls up to its decade/century page (plan 66); link
    // straight at the resolved page instead of through the redirect.
    const target =
      resolution.status === "redirect" ? resolution.target : win;
    entries.push({
      kind: "year",
      label: formatYear(astroYear),
      detail: `${count} event${count === 1 ? "" : "s"}`,
      href: target.href,
      eventCount: count,
    });
  }

  // One row per (kind, normalized label): duplicate titles and same-named
  // pins collapse, keeping the largest event count.
  const deduped = new Map<string, CorpusEntry>();
  for (const entry of entries) {
    const key = `${entry.kind}:${normalize(entry.label)}`;
    const existing = deduped.get(key);
    if (!existing || entry.eventCount > existing.eventCount) {
      deduped.set(key, entry);
    }
  }
  return Array.from(deduped.values());
}

// ── Ranking ─────────────────────────────────────────────────────────────────

const TIER_ORDER: Record<MatchTier, number> = {
  prefix: 0,
  "word-prefix": 1,
  substring: 2,
  fuzzy: 3,
};

function matchTier(query: string, label: string): MatchTier | null {
  const q = normalize(query);
  const l = normalize(label);
  if (!q || !l) return null;
  if (l.startsWith(q)) return "prefix";
  if (l.includes(` ${q}`)) return "word-prefix";
  if (l.includes(q)) return "substring";
  if (wordSimilarity(q, l) >= FUZZY_FLOOR) return "fuzzy";
  return null;
}

/** Prefix ahead of fuzzy, then event count, then score, then shorter label. */
function compareItems(a: SuggestItem, b: SuggestItem): number {
  return (
    TIER_ORDER[a.match] - TIER_ORDER[b.match] ||
    b.eventCount - a.eventCount ||
    b.score - a.score ||
    a.label.length - b.label.length ||
    a.label.localeCompare(b.label)
  );
}

function toItem(entry: CorpusEntry, query: string): SuggestItem | null {
  const match = matchTier(query, entry.label);
  if (!match) return null;
  return {
    kind: entry.kind,
    label: entry.label,
    detail: entry.detail,
    href: entry.href,
    match,
    score: wordSimilarity(query, entry.label),
    eventCount: entry.eventCount,
  };
}

/**
 * The single best correction for a whole query, offered only when it
 * clears the floor. Never auto-run: the caller renders it as a link the
 * reader chooses (plan 68, open question 115 answered conservatively).
 */
export function didYouMean(
  corpus: CorpusEntry[],
  query: string,
  floor: number = DID_YOU_MEAN_FLOOR,
): DidYouMean | null {
  const q = normalize(query);
  if (q.length < MIN_QUERY_LENGTH) return null;
  let best: { entry: CorpusEntry; score: number } | null = null;
  for (const entry of corpus) {
    if (normalize(entry.label) === q) continue; // already exactly that
    const score = wordSimilarity(q, entry.label);
    if (score < floor) continue;
    if (
      !best ||
      score > best.score ||
      (score === best.score && entry.eventCount > best.entry.eventCount)
    ) {
      best = { entry, score };
    }
  }
  if (!best) return null;
  return {
    label: best.entry.label,
    score: best.score,
    href: `/search?q=${encodeURIComponent(best.entry.label)}`,
  };
}

/** Both dropdown sections plus the did-you-mean candidate, capped at 10. */
export function suggest(corpus: CorpusEntry[], rawQuery: string): SuggestResult {
  const query = rawQuery.trim();
  const empty: SuggestResult = {
    query,
    suggestions: [],
    directMatches: [],
    didYouMean: null,
  };
  if (normalize(query).length < MIN_QUERY_LENGTH) return empty;

  const matched = corpus
    .map((entry) => toItem(entry, query))
    .filter((item): item is SuggestItem => item !== null)
    .sort(compareItems);

  const directMatches = matched.slice(0, MAX_PER_SECTION);

  // Query completions: distinct labels that extend what was typed.
  // Selecting one runs that search, so its href is the search, even for a
  // year label (the direct-match year row is the one that navigates).
  const seen = new Set<string>();
  const suggestions: SuggestItem[] = [];
  for (const item of matched) {
    const key = normalize(item.label);
    if (key === normalize(query) || seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      ...item,
      href: `/search?q=${encodeURIComponent(item.label)}`,
    });
    if (suggestions.length >= MAX_PER_SECTION) break;
  }

  return {
    query,
    suggestions: suggestions.slice(0, MAX_SUGGESTIONS - directMatches.length),
    directMatches,
    didYouMean: didYouMean(corpus, query),
  };
}

/**
 * Character range to highlight in a label for a query: the literal match
 * if present, else the word the query prefixes. Empty for fuzzy matches,
 * where highlighting would claim a match that is not literally there.
 */
export function highlightRange(
  label: string,
  query: string,
): [number, number] | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const at = label.toLowerCase().indexOf(q);
  if (at >= 0) return [at, at + q.length];
  const firstWord = q.split(/\s+/)[0]!;
  const wordPattern = new RegExp(
    `(^|[^A-Za-z0-9])(${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
    "i",
  );
  const m = wordPattern.exec(label);
  if (m) {
    const start = m.index + m[1]!.length;
    return [start, start + m[2]!.length];
  }
  return null;
}

// ── Recent searches (device-local, plan 52 pattern) ─────────────────────────

export const RECENT_SEARCHES_KEY = "historical-map:recent-searches";
export const MAX_RECENT_SEARCHES = 5;

/** Parse the stored value defensively; anything unexpected reads as empty. */
export function parseRecentSearches(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v.trim() !== "")
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

/** Most recent first, case-insensitive dedupe, capped. Pure: caller stores. */
export function addRecentSearch(list: string[], query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return list.slice(0, MAX_RECENT_SEARCHES);
  const rest = list.filter(
    (item) => normalize(item) !== normalize(trimmed),
  );
  return [trimmed, ...rest].slice(0, MAX_RECENT_SEARCHES);
}

// ── Client cache and stale-response guard ───────────────────────────────────

/** Small LRU with TTL: 50 queries, 5 minutes by default (plan 68). */
export class SuggestCache<T> {
  private entries = new Map<string, { value: T; storedAt: number }>();

  constructor(
    private capacity: number = 50,
    private ttlMs: number = 5 * 60_000,
  ) {}

  get(key: string, now: number = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now - entry.storedAt > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh recency.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, now: number = Date.now()): void {
    this.entries.delete(key);
    this.entries.set(key, { value, storedAt: now });
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

/**
 * Request guard beside AbortController: each new request takes a token,
 * and only the latest token may write results, so a slow answer for an
 * old prefix can never overwrite a fast answer for the new one.
 */
export class LatestRequestGuard {
  private current = 0;

  next(): number {
    this.current += 1;
    return this.current;
  }

  isCurrent(token: number): boolean {
    return token === this.current;
  }

  invalidate(): void {
    this.current += 1;
  }
}
