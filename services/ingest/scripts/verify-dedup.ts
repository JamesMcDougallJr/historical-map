/**
 * The deduplication rules (`libs/dedup`) against realistic duplicate and
 * non-duplicate pairs — the kinds of overlap expected once Wikidata, the
 * Historical Marker Database, the National Register and book extraction all
 * describe the same events. Pure: no database, no network, no Redis.
 *
 *   npm run dedup:verify --workspace=services/ingest
 *
 * The publish wiring (merging into `event_attestations`, the review queue) is
 * covered by `run-ingestion-fixture.ts`, against a real database.
 *
 * Identifiers below are illustrative (`Q9…` style), not real Wikidata items: the
 * rules only compare them, so their real-world meaning does not matter here.
 */
import {
  datesCompatible,
  datesOverlap,
  daySpan,
  dayNumber,
  matchEvent,
  normalizeExternalIds,
  normalizeTitle,
  titleSimilarity,
  wordOverlap,
  type MatchCandidate,
  type MatchSubject,
} from "../libs/dedup/src";

let failures = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function subject(
  title: string,
  date: string,
  datePrecision: string,
  description = "",
  externalIds: MatchSubject["externalIds"] = [],
): MatchSubject {
  return { title, date, datePrecision, description, externalIds };
}

function candidate(id: string, s: MatchSubject): MatchCandidate {
  return { id, ...s };
}

console.log("normalisation");
check(
  "article, case, punctuation and a parenthetical year are ignored",
  normalizeTitle("The Mountain Meadows Massacre (1857).") ===
    normalizeTitle("mountain meadows massacre"),
);
check(
  "accents are ignored",
  normalizeTitle("Fundación de Tenochtitlán") === normalizeTitle("Fundacion de Tenochtitlan"),
);
check(
  "different words stay different",
  normalizeTitle("Overthrow of Tula") !== normalizeTitle("Rebellion that overthrew the Toltec government"),
);
check(
  "Wikidata ids are upper-cased, blanks and repeats dropped",
  JSON.stringify(
    normalizeExternalIds([
      { scheme: " Wikidata ", value: "q9001 " },
      { scheme: "wikidata", value: "Q9001" },
      { scheme: "hmdb", value: "" },
    ]),
  ) === JSON.stringify([{ scheme: "wikidata", value: "Q9001" }]),
);

console.log("dates");
check("year spans the calendar year", daySpan("1869-01-01", "year").end === dayNumber("1869-12-31"));
check("month span ends on the month's last day (leap February)", daySpan("1860-02-01", "month").end === dayNumber("1860-02-29"));
check("decade covers ten years", daySpan("1860-01-01", "decade").end === dayNumber("1869-12-31"));
check("a day inside a year overlaps it", datesOverlap("1869-05-10", "day", "1869-01-01", "year"));
check("adjacent years do not overlap", !datesOverlap("1871-01-01", "year", "1872-01-01", "year"));
check("…but are compatible (a blocking candidate)", datesCompatible("1871-01-01", "year", "1872-01-01", "year"));
check("circa 1610 overlaps 1609", datesOverlap("1610-01-01", "circa", "1609-01-01", "year"));
check("circa 1610 does not overlap 1607", !datesOverlap("1610-01-01", "circa", "1607-01-01", "year"));
check("a season overlaps a day six weeks later", datesOverlap("1847-04-15", "season", "1847-05-20", "day"));
check("days a month apart do not overlap", !datesOverlap("1847-04-15", "day", "1847-05-15", "day"));

console.log("certain matches");
{
  // A Wikidata-sourced record and an HMdb marker naming the same Wikidata item:
  // different titles, and the marker stands a few km from where Wikidata puts it.
  const r = matchEvent(
    subject("Driving of the Last Spike", "1869-05-10", "day", "", [{ scheme: "wikidata", value: "q9001" }]),
    [
      candidate("ev-hmdb", subject("Golden Spike Ceremony", "1869-01-01", "year", "", [{ scheme: "wikidata", value: "Q9001" }])),
    ],
  );
  check("shared Wikidata id → same, whatever the titles", r.kind === "same" && r.method === "external-id", JSON.stringify(r));
}
{
  // A book extraction (year only) and a National Register record (exact day).
  // Plan 11 gap 3: a more precise later record must merge, not fork.
  const r = matchEvent(subject("The Golden Spike Ceremony", "1869-05-10", "day"), [
    candidate("ev-book", subject("Golden spike ceremony.", "1869-01-01", "year")),
  ]);
  check("same title, year vs exact day inside it → same", r.kind === "same" && r.method === "exact-title", JSON.stringify(r));
}
{
  const r = matchEvent(subject("Fundación de Tenochtitlan", "1325-01-01", "year"), [
    candidate("ev-a", subject("Fundacion de Tenochtitlán", "1325-01-01", "year")),
  ]);
  check("same title up to accents → same", r.kind === "same", JSON.stringify(r));
}
{
  const r = matchEvent(subject("Founding of Santa Fe", "1610-01-01", "circa"), [
    candidate("ev-a", subject("Founding of Santa Fe", "1609-01-01", "year")),
  ]);
  check("circa date absorbs a year inside its span → same", r.kind === "same", JSON.stringify(r));
}
{
  // Nearest-first input; the identifier wins over a nearer same-titled event.
  const r = matchEvent(
    subject("Battle of Glorieta Pass", "1862-03-26", "day", "", [{ scheme: "wikidata", value: "Q9002" }]),
    [
      candidate("ev-near", subject("Battle of Glorieta Pass", "1862-01-01", "year")),
      candidate("ev-far", subject("Glorieta Pass engagement", "1862-03-28", "day", "", [{ scheme: "wikidata", value: "Q9002" }])),
    ],
  );
  check("an identifier match beats a title match", r.kind === "same" && r.candidate.id === "ev-far", JSON.stringify(r));
}

console.log("never merged by the rules");
{
  // First and Second Bull Run share a common name and a place, a year apart.
  const r = matchEvent(subject("Battle of Bull Run", "1862-01-01", "year"), [
    candidate("ev-1861", subject("Battle of Bull Run", "1861-01-01", "year")),
  ]);
  check("same title, adjacent years → not certain", r.kind === "possible", JSON.stringify(r));
}
{
  const r = matchEvent(subject("Great Fire", "1874-07-14", "day"), [
    candidate("ev-1871", subject("Great Fire", "1871-10-08", "day")),
  ]);
  check("same title, different years → not certain", r.kind === "possible", JSON.stringify(r));
}
{
  // Two different Wikidata items: different events even with the same title and year.
  const r = matchEvent(
    subject("Battle of Bull Run", "1861-07-21", "day", "", [{ scheme: "wikidata", value: "Q9003" }]),
    [candidate("ev-x", subject("Battle of Bull Run", "1861-01-01", "year", "", [{ scheme: "wikidata", value: "Q9004" }]))],
  );
  check("conflicting Wikidata ids → ruled out entirely", r.kind === "none", JSON.stringify(r));
}
{
  // An id in a different scheme is no conflict.
  const r = matchEvent(
    subject("Battle of Bull Run", "1861-07-21", "day", "", [{ scheme: "wikidata", value: "Q9003" }]),
    [candidate("ev-x", subject("Battle of Bull Run", "1861-01-01", "year", "", [{ scheme: "hmdb", value: "12345" }]))],
  );
  check("ids in different schemes do not conflict", r.kind === "same" && r.method === "exact-title", JSON.stringify(r));
}
{
  // Plan 11/13's two known-answer pairs, from one real book. Tula is the same
  // event (must eventually merge); 1527 is two events (must never merge). Word
  // overlap cannot be trusted to tell them apart, so the rules decide neither.
  const tula = matchEvent(
    subject("Rebellion that overthrew the Toltec government", "1103-01-01", "year", "The Toltec rulers at Tula were overthrown by rebellion."),
    [candidate("ev-tula", subject("Overthrow of Tula", "1103-01-01", "year", "Tula, the Toltec capital, fell to a revolt."))],
  );
  const inquisition = matchEvent(
    subject("Extension of the Spanish Inquisition to Mexico", "1527-01-01", "year", "The Inquisition's authority was extended to New Spain."),
    [candidate("ev-bishopric", subject("Mexico erected as a bishopric", "1527-01-01", "year", "Mexico became the seat of a bishop in New Spain."))],
  );
  check("Tula pair (same event, other words) → left to Jev/review", tula.kind === "possible", JSON.stringify(tula));
  check("1527 pair (different events) → never merged", inquisition.kind === "possible", JSON.stringify(inquisition));
}

console.log("ranking");
{
  const r = matchEvent(subject("Opening of the Village Mill", "1860-04-10", "day", "The mill opened."), [
    candidate("ev-school", subject("The Schoolhouse Raised", "1860-04-12", "day", "A school was built.")),
    candidate("ev-mill", subject("The Mill Opening", "1860-04-10", "day", "The village mill opened.")),
  ]);
  check(
    "possible matches come back most similar first",
    r.kind === "possible" && r.ranked[0]?.candidate.id === "ev-mill",
    JSON.stringify(r),
  );
}
check("title similarity of identical titles is 1", titleSimilarity("Battle of Otumba", "the battle of otumba") === 1);
check("word overlap of unrelated text is 0", wordOverlap("Golden spike", "Cholera outbreak") === 0);
check("no candidates → none", matchEvent(subject("Anything", "1900-01-01", "year"), []).kind === "none");

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll deduplication checks passed.");
