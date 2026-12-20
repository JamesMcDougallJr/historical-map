import { datesOverlap } from "./dates";
import {
  conflictingScheme,
  normalizeExternalIds,
  sharedExternalId,
  type ExternalId,
} from "./external-ids";
import { normalizeTitle, titleSimilarity, wordOverlap } from "./normalize";

/**
 * Decides whether an incoming record is an event already on the map.
 *
 * The rules, in order (plan 11's "what a design would have to settle", and
 * plan 29's decision that a model, not a scoring formula, makes the uncertain
 * calls):
 *
 * 1. **Shared external id** (e.g. the same Wikidata item) → the same event.
 *    Certain, and needs no place or date at all.
 * 2. **Conflicting external ids** (both carry a Wikidata item and they differ)
 *    → never the same event, whatever the titles say.
 * 3. **Same normalised title, and dates whose spans overlap** → the same event.
 *    The caller only offers candidates near the same place, so this is "the same
 *    name, at the same place, in the same period". The date rule is the strict
 *    one: two `Earthquake` events a year apart stay two events.
 * 4. Anything else is only **possible**: candidates come back ranked by a free
 *    similarity score, for Jev (when enabled) or a person to decide. Nothing in
 *    this step merges on similarity, because the corpus has a same-place,
 *    same-year pair of *different* events that any word-overlap threshold
 *    would merge (plan 13).
 *
 * Pure: no database, no network, so `dedup:verify` covers it on every commit.
 */

/** What is known about a record arriving from a source. */
export interface MatchSubject {
  title: string;
  description: string;
  /** `YYYY-MM-DD`; a year-only date is `YYYY-01-01`. */
  date: string;
  datePrecision: string | null;
  externalIds?: ExternalId[] | null;
}

/** An event already on the map that the subject might be. */
export interface MatchCandidate extends MatchSubject {
  id: string;
}

export type MatchMethod = "external-id" | "exact-title";

export interface ScoredCandidate<C extends MatchCandidate = MatchCandidate> {
  candidate: C;
  /** 0–1; the mean of title trigram similarity and content-word overlap. */
  score: number;
  titleSimilarity: number;
  wordOverlap: number;
}

export type MatchResult<C extends MatchCandidate = MatchCandidate> =
  /** Certainly the same event as `candidate`. */
  | { kind: "same"; method: MatchMethod; candidate: C; detail: string }
  /** Not decidable here; best first. Conflicting candidates are already removed. */
  | { kind: "possible"; ranked: ScoredCandidate<C>[] }
  /** No candidate left to compare against. */
  | { kind: "none" };

export function scoreCandidate<C extends MatchCandidate>(
  subject: MatchSubject,
  candidate: C,
): ScoredCandidate<C> {
  const t = titleSimilarity(subject.title, candidate.title);
  const w = wordOverlap(
    `${subject.title} ${subject.description}`,
    `${candidate.title} ${candidate.description}`,
  );
  return { candidate, score: (t + w) / 2, titleSimilarity: t, wordOverlap: w };
}

/**
 * Candidates should arrive nearest first (the publish lookup orders them by
 * distance); among equally certain matches the first wins.
 */
export function matchEvent<C extends MatchCandidate>(
  subject: MatchSubject,
  candidates: C[],
): MatchResult<C> {
  const subjectIds = normalizeExternalIds(subject.externalIds);

  // 1. Shared identifier.
  for (const candidate of candidates) {
    const shared = sharedExternalId(subjectIds, normalizeExternalIds(candidate.externalIds));
    if (shared) {
      return {
        kind: "same",
        method: "external-id",
        candidate,
        detail: `same ${shared.scheme} id ${shared.value}`,
      };
    }
  }

  // 2. Different identifiers in one scheme rule a candidate out.
  const comparable = candidates.filter(
    (c) => !conflictingScheme(subjectIds, normalizeExternalIds(c.externalIds)),
  );

  // 3. Same name, same period.
  const title = normalizeTitle(subject.title);
  if (title) {
    for (const candidate of comparable) {
      if (
        normalizeTitle(candidate.title) === title &&
        datesOverlap(subject.date, subject.datePrecision, candidate.date, candidate.datePrecision)
      ) {
        return {
          kind: "same",
          method: "exact-title",
          candidate,
          detail: `same title "${candidate.title}" and overlapping dates`,
        };
      }
    }
  }

  if (comparable.length === 0) return { kind: "none" };

  // 4. Ranked evidence only. Stable sort keeps nearest-first among ties.
  const ranked = comparable
    .map((c) => scoreCandidate(subject, c))
    .sort((a, b) => b.score - a.score);
  return { kind: "possible", ranked };
}
