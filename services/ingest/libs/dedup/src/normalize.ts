/**
 * Text normalisation and a free, deterministic similarity measure.
 *
 * The similarity is **evidence, not a decision**. Plan 13 shows why: the Tula
 * pair (same event, different words) and the 1527 Inquisition/bishopric pair
 * (different events, similar words) cannot be separated by any threshold on
 * word overlap. So the score only orders candidates and is recorded; it never
 * merges anything by itself (see `matchEvent`).
 */

/** Words too common to say anything about which event a text describes. */
const STOPWORDS = new Set(
  (
    "a an and are as at be by de del der des di du el en for from had has have in into is it its la le " +
    "les los of on or that the their this to was were which with y"
  ).split(" "),
);

/**
 * Lowercase, accents and punctuation removed, parenthetical asides dropped,
 * a leading article dropped. "The Battle of Otumba (1520)" and
 * "battle of otumba" normalise to the same string.
 */
export function normalizeTitle(title: string): string {
  return foldText(title.replace(/\([^)]*\)/g, " "))
    .replace(/^(the|a|an)\s+/, "")
    .trim();
}

/** Lowercase ASCII words separated by single spaces. */
export function foldText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Distinct content words (stopwords removed). */
export function contentWords(text: string): Set<string> {
  return new Set(
    foldText(text)
      .split(" ")
      .filter((w) => w.length > 1 && !STOPWORDS.has(w)),
  );
}

function trigrams(text: string): Map<string, number> {
  const grams = new Map<string, number>();
  for (const word of text.split(" ")) {
    if (!word) continue;
    // Padded like pg_trgm, so short words still contribute.
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) {
      const g = padded.slice(i, i + 3);
      grams.set(g, (grams.get(g) ?? 0) + 1);
    }
  }
  return grams;
}

/** Dice coefficient over character trigrams of two normalised titles, 0–1. */
export function titleSimilarity(a: string, b: string): number {
  const x = trigrams(normalizeTitle(a));
  const y = trigrams(normalizeTitle(b));
  let total = 0;
  let shared = 0;
  for (const count of x.values()) total += count;
  for (const [g, count] of y) {
    total += count;
    shared += Math.min(count, x.get(g) ?? 0);
  }
  return total === 0 ? 0 : (2 * shared) / total;
}

/** Jaccard overlap of content words, 0–1. */
export function wordOverlap(a: string, b: string): number {
  const x = contentWords(a);
  const y = contentWords(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}
