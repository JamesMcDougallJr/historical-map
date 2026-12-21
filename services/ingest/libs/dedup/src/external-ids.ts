/**
 * Identifiers a source gives for the event itself, such as a Wikidata item.
 *
 * Two records carrying the same identifier are the same event, with no judgment
 * needed — the strongest and cheapest signal there is, and the reason structured
 * sources (Wikidata, and anything that cites it) should be matched on it first.
 *
 * **An id here must name the event, not something it involves.** A battle's
 * Wikidata item belongs here; the item for the town it was fought in does not.
 * The matcher treats two different ids in one scheme as proof of two different
 * events, so an adapter that puts a place's or a person's id here would both
 * merge unrelated events and keep real duplicates apart.
 */
import type { ExternalId } from "@historical-map/domain";

export type { ExternalId };

/**
 * Schemes whose values are case-insensitive and conventionally upper-case.
 * Wikidata items are `Q` + digits; `q193518` from a sloppy source is the same item.
 */
const UPPERCASE_SCHEMES = new Set(["wikidata"]);

/** Trimmed, lower-cased scheme, canonical value, duplicates and blanks dropped. */
export function normalizeExternalIds(ids: ReadonlyArray<ExternalId> | null | undefined): ExternalId[] {
  const seen = new Set<string>();
  const out: ExternalId[] = [];
  for (const id of ids ?? []) {
    const scheme = String(id?.scheme ?? "").trim().toLowerCase();
    let value = String(id?.value ?? "").trim();
    if (!scheme || !value) continue;
    if (UPPERCASE_SCHEMES.has(scheme)) value = value.toUpperCase();
    const key = `${scheme}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ scheme, value });
  }
  return out;
}

export function externalIdKey(id: ExternalId): string {
  return `${id.scheme}:${id.value}`;
}

/** The first id both lists carry, or null. Both lists must already be normalised. */
export function sharedExternalId(a: ExternalId[], b: ExternalId[]): ExternalId | null {
  const keys = new Set(b.map(externalIdKey));
  return a.find((id) => keys.has(externalIdKey(id))) ?? null;
}

/**
 * A scheme in which both records carry ids and none of them match: proof the
 * two are different events (see the note on `ExternalId`). Null when no scheme
 * is in conflict.
 */
export function conflictingScheme(a: ExternalId[], b: ExternalId[]): string | null {
  if (sharedExternalId(a, b)) return null;
  const bSchemes = new Set(b.map((id) => id.scheme));
  return a.find((id) => bSchemes.has(id.scheme))?.scheme ?? null;
}
