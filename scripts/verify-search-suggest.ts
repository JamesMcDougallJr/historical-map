// Verifies lib/search-suggest.ts against plan 68's rules — prefix ahead
// of fuzzy, the 10-row two-section cap, the did-you-mean floor, recent
// searches, the client cache, and the stale-response guard.
//
//   npm run search:verify
//
// No database, no server: pure functions over synthetic locations plus
// the real data/map-data.json invariants.

import fs from "node:fs";
import path from "node:path";
import {
  DID_YOU_MEAN_FLOOR,
  LatestRequestGuard,
  MAX_PER_SECTION,
  MAX_SUGGESTIONS,
  SuggestCache,
  addRecentSearch,
  buildCorpus,
  didYouMean,
  escapeLikePattern,
  highlightRange,
  normalize,
  parseRecentSearches,
  suggest,
  trigramSimilarity,
  wordSimilarity,
  type CorpusEntry,
} from "../lib/search-suggest";
import type {
  HistoricalEvent,
  HistoricalEventsData,
  HistoricalLocation,
} from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
function eq<T>(name: string, actual: T, expected: T): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const ev = (id: string, title: string, date: string): HistoricalEvent => ({
  id,
  title,
  description: "",
  date,
});
const loc = (
  id: string,
  name: string,
  events: HistoricalEvent[],
): HistoricalLocation => ({ id, name, coordinates: [0, 0], events });

const today = "2026-12-13";
const synthetic: HistoricalLocation[] = [
  loc("slc", "Salt Lake City, Utah", [
    ev("e1", "Mormon Pioneers Arrive in Salt Lake Valley", "1847-07-24"),
    ev("e2", "Salt Lake Temple Completed", "1893-04-06"),
    ev("e3", "Utah Admitted to the Union", "1896-01-04"),
  ]),
  loc("prom", "Promontory Summit, Utah", [
    ev("e4", "Golden Spike: Transcontinental Railroad Completed", "1869-05-10"),
  ]),
  loc("future", "Future Town", [ev("e5", "Future Event", "2999-01-01")]),
];
const corpus = buildCorpus(synthetic, today);

console.log("normalization and trigram scoring");
eq("diacritics fold", normalize("Domínguez–Escalante"), "dominguez escalante");
eq("LIKE pattern escapes % _ and backslash", escapeLikePattern("50%_\\"), "50\\%\\_\\\\");
check("identical strings score 1", trigramSimilarity("salt", "salt") === 1);
check(
  "word similarity finds the best stretch",
  wordSimilarity("citty", "Salt Lake City, Utah") > 0.4,
  String(wordSimilarity("citty", "Salt Lake City, Utah")),
);
check(
  "unrelated strings score low",
  wordSimilarity("zzzzqq", "Salt Lake City, Utah") < 0.3,
);

console.log("corpus");
check(
  "future-dated events never enter the corpus",
  !corpus.some((c) => c.label === "Future Event" || c.label === "Future Town"),
);
check(
  "year rows route to year pages (thin years roll up)",
  corpus.some((c) => c.kind === "year" && c.label === "1847" && c.href === "/decades/1840s"),
  corpus.filter((c) => c.kind === "year").map((c) => `${c.label}->${c.href}`).join(" "),
);
check(
  "place rows carry their event count",
  corpus.some((c) => c.kind === "place" && c.label.startsWith("Salt Lake City") && c.eventCount === 3),
);

console.log("suggestions");
eq("one character suggests nothing", suggest(corpus, "s").directMatches.length, 0);
const salt = suggest(corpus, "salt");
check(
  "prefix matches surface in both sections",
  salt.suggestions.length > 0 && salt.directMatches.length > 0,
);
check(
  "query suggestions run a search, direct years navigate",
  salt.suggestions.every((s) => s.href.startsWith("/search?q=")),
);
const yearQuery = suggest(corpus, "184");
check(
  "typing a year prefix suggests the year",
  yearQuery.directMatches.some((d) => d.kind === "year" && d.label === "1847"),
  yearQuery.directMatches.map((d) => d.label).join(" | "),
);
check(
  "total rows capped at 10, sections at 5",
  salt.suggestions.length + salt.directMatches.length <= MAX_SUGGESTIONS &&
    salt.suggestions.length <= MAX_PER_SECTION &&
    salt.directMatches.length <= MAX_PER_SECTION,
);

// Prefix ahead of fuzzy, and event count breaking ties within a tier.
const ranked: CorpusEntry[] = [
  { kind: "place", label: "Promontary Summit", detail: "", href: "/x", eventCount: 99 },
  { kind: "place", label: "Promontory Flats", detail: "", href: "/y", eventCount: 1 },
  { kind: "place", label: "Promontory Summit", detail: "", href: "/z", eventCount: 14 },
];
const rankedResult = suggest(ranked, "promontory");
eq(
  "prefix beats fuzzy even with fewer events",
  rankedResult.directMatches[rankedResult.directMatches.length - 1]!.label,
  "Promontary Summit",
);
eq(
  "event count breaks prefix ties",
  rankedResult.directMatches[0]!.label,
  "Promontory Summit",
);

console.log("did-you-mean");
const typo = didYouMean(corpus, "Salt Lake Citty");
check(
  "a typo clears the floor and offers the correction",
  typo !== null && typo.label === "Salt Lake City, Utah" && typo.score >= DID_YOU_MEAN_FLOOR,
  JSON.stringify(typo),
);
check(
  "the offer runs the corrected query, visibly",
  typo?.href === `/search?q=${encodeURIComponent("Salt Lake City, Utah")}`,
);
eq("gibberish gets no invented guess", didYouMean(corpus, "zzzzqqxx"), null);
eq("an exact label is not corrected to itself", didYouMean(corpus, "Promontory Summit, Utah")?.label === "Promontory Summit, Utah", false);

console.log("highlighting");
eq("literal match range", JSON.stringify(highlightRange("Salt Lake City", "lake")), "[5,9]");
eq("fuzzy match highlights nothing", highlightRange("Salt Lake City", "citty"), null);

console.log("recent searches");
eq("garbage storage reads as empty", parseRecentSearches("{nope").length, 0);
eq("non-array storage reads as empty", parseRecentSearches('{"a":1}').length, 0);
let recents: string[] = [];
for (const q of ["a", "b", "c", "d", "e", "f"]) recents = addRecentSearch(recents, q);
eq("capped at five, most recent first", recents.join(","), "f,e,d,c,b");
eq(
  "re-submitting moves to front without duplicating",
  addRecentSearch(recents, "D").join(","),
  "D,f,e,c,b",
);
eq("blank query records nothing", addRecentSearch(recents, "  ").join(","), recents.join(","));

console.log("client cache and stale-response guard");
const cache = new SuggestCache<string>(2, 1000);
cache.set("a", "A", 0);
cache.set("b", "B", 0);
eq("cache hit within TTL", cache.get("a", 500), "A");
cache.set("c", "C", 600); // evicts b, the least recently used
eq("LRU evicts the oldest", cache.get("b", 600), undefined);
eq("expired entry misses", cache.get("a", 2000), undefined);

const guard = new LatestRequestGuard();
const slowOld = guard.next();
const fastNew = guard.next();
check("out-of-order: old answer is stale", !guard.isCurrent(slowOld));
check("out-of-order: new answer wins", guard.isCurrent(fastNew));
guard.invalidate();
check("invalidate stales everything", !guard.isCurrent(fastNew));

console.log("real data invariants");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const realCorpus = buildCorpus(data.locations, today);
check("real corpus is non-empty", realCorpus.length > 0, String(realCorpus.length));
check(
  "every real suggestion row has a destination",
  realCorpus.every((c) => c.href.startsWith("/")),
);
const realSalt = suggest(realCorpus, "salt");
check(
  "'salt' finds Salt Lake rows in the real data",
  realSalt.directMatches.some((d) => d.label.includes("Salt Lake")),
  realSalt.directMatches.map((d) => d.label).join(" | "),
);
console.log(
  `       corpus: ${realCorpus.length} rows ` +
    `(${realCorpus.filter((c) => c.kind === "event").length} events, ` +
    `${realCorpus.filter((c) => c.kind === "place").length} places, ` +
    `${realCorpus.filter((c) => c.kind === "year").length} years)`,
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall search-suggest checks passed");
