// Verifies lib/years.ts against plan 66's rules — the gate, the rollup,
// the depth cutoffs, the decade convention, and the year-zero rule.
//
//   npm run years:verify
//
// No database, no server: pure functions over synthetic events plus the
// real data/map-data.json invariants (every gated window has five events;
// no gated year sits at or below a depth cutoff).

import fs from "node:fs";
import path from "node:path";
import {
  GATE,
  astroYearFromIso,
  centuryWindow,
  decadeWindow,
  eventsInWindow,
  formatYear,
  gatedWindows,
  millenniumWindow,
  parseCenturySlug,
  parseDecadeSlug,
  parseMillenniumSlug,
  parseYearSlug,
  resolveWindow,
  yearSlug,
  yearWindow,
} from "../lib/years";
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

console.log("year slugs and display");
eq('"1945" parses', parseYearSlug("1945"), 1945);
eq('"44-bce" parses to astronomical -43', parseYearSlug("44-bce"), -43);
eq('"1-bce" parses to astronomical 0', parseYearSlug("1-bce"), 0);
eq('"0" is not a year', parseYearSlug("0"), null);
eq('garbage is not a year', parseYearSlug("last-year"), null);
eq('formatYear(1945)', formatYear(1945), "1945");
eq('formatYear(0) is 1 BCE, never 0', formatYear(0), "1 BCE");
eq('formatYear(-43)', formatYear(-43), "44 BCE");
eq('yearSlug(-43)', yearSlug(-43), "44-bce");
eq('astroYearFromIso BCE (ISO -43 = 44 BCE)', astroYearFromIso("-0043-03-15"), -43);
eq('astroYearFromIso padded', astroYearFromIso("0900-01-01"), 900);

console.log("decade convention (common usage)");
const d1940s = decadeWindow(1945);
eq("1945 is in the 1940s", d1940s.slug, "1940s");
eq("1940s starts 1940", d1940s.startYear, 1940);
eq("1940s ends 1949", d1940s.endYear, 1949);
eq("1940s span is stated", d1940s.spanLabel, "1940-1949");
const d40sBce = decadeWindow(-43);
eq("44 BCE is in the 40s BCE", d40sBce.slug, "40s-bce");
eq("40s BCE starts 49 BCE", d40sBce.startYear, -48);
eq("40s BCE ends 40 BCE", d40sBce.endYear, -39);
const d0sBce = decadeWindow(0);
eq("1 BCE is in the 0s BCE", d0sBce.slug, "0s-bce");
eq("0s BCE is 9-1 BCE", `${d0sBce.startYear}..${d0sBce.endYear}`, "-8..0");
eq("decade slug round-trips", parseDecadeSlug("1940s")?.href, "/decades/1940s");
eq("BCE decade slug round-trips", parseDecadeSlug("0s-bce")?.href, "/decades/0s-bce");
eq("the 0s CE does not exist", parseDecadeSlug("0s"), null);
eq("non-decade slug rejected", parseDecadeSlug("1945s"), null);

console.log("centuries and millennia (ordinal)");
eq("1945 is 20th century", centuryWindow(1945).label, "20th century");
eq("20th century is 1901-2000", centuryWindow(1945).spanLabel, "1901-2000");
eq("1900 is 19th century", centuryWindow(1900).label, "19th century");
eq("44 BCE is 1st century BCE", centuryWindow(-43).label, "1st century BCE");
eq("1st century BCE is 100-1 BCE", centuryWindow(-43).spanLabel, "100-1 BCE");
eq("century slug round-trips", parseCenturySlug("20th-century")?.href, "/centuries/20th-century");
eq("bad ordinal rejected", parseCenturySlug("20st-century"), null);
eq("1945 is 2nd millennium", millenniumWindow(1945).label, "2nd millennium");
eq("900 is 1st millennium", millenniumWindow(900).spanLabel, "1-1000");
eq("millennium slug round-trips", parseMillenniumSlug("2nd-millennium")?.href, "/millennia/2nd-millennium");

console.log("the gate and the rollup");
eq("gate is five", GATE, 5);
eq("year with five events gets a page", resolveWindow(yearWindow(1945), 5).status, "page");
const thin = resolveWindow(yearWindow(1945), 4);
eq("year with four events redirects", thin.status, "redirect");
eq(
  "thin year rolls to its decade",
  thin.status === "redirect" ? thin.target.href : "",
  "/decades/1940s",
);
const thinDecade = resolveWindow(decadeWindow(1945), 4);
eq(
  "thin decade rolls to its century",
  thinDecade.status === "redirect" ? thinDecade.target.href : "",
  "/centuries/20th-century",
);
const thinCentury = resolveWindow(centuryWindow(1945), 4);
eq(
  "thin century rolls to its millennium",
  thinCentury.status === "redirect" ? thinCentury.target.href : "",
  "/millennia/2nd-millennium",
);
eq(
  "thin millennium is a 404, not a redirect home",
  resolveWindow(millenniumWindow(1945), 4).status,
  "not-found",
);

console.log("depth cutoffs apply even when the gate clears");
const y999 = resolveWindow(yearWindow(999), 50);
eq(
  "AD 999 rolls to its decade despite 50 events",
  y999.status === "redirect" ? y999.target.href : "",
  "/decades/990s",
);
eq("AD 1000 with five events gets a page", resolveWindow(yearWindow(1000), 5).status, "page");
const y1700bce = resolveWindow(yearWindow(-1699), 50);
eq(
  "1700 BCE rolls straight to its century",
  y1700bce.status === "redirect" ? y1700bce.target.href : "",
  "/centuries/17th-century-bce",
);
const y4000bce = resolveWindow(yearWindow(-3999), 50);
eq(
  "4000 BCE rolls straight to its millennium",
  y4000bce.status === "redirect" ? y4000bce.target.href : "",
  "/millennia/4th-millennium-bce",
);

console.log("event bucketing");
const loc = (events: HistoricalEvent[]): HistoricalLocation => ({
  id: "test-place",
  name: "Test Place",
  coordinates: [0, 0],
  events,
});
const ev = (
  id: string,
  date: string,
  datePrecision?: HistoricalEvent["datePrecision"],
): HistoricalEvent => ({
  id,
  title: `Event ${id}`,
  description: "",
  date,
  ...(datePrecision ? { datePrecision } : {}),
});
const today = "2026-12-13";
const bucketed = eventsInWindow(
  [
    loc([
      ev("a", "1945-05-08"),
      ev("b", "1945-09-02"),
      ev("c", "1945-01-01", "year"),
      ev("d", "1945-03-01", "month"),
      ev("e", "1945-01-01", "circa"),
      ev("f", "1945-06-01", "season"),
      ev("g", "1944-06-06"),
      ev("h", "2999-01-01"),
    ]),
  ],
  yearWindow(1945),
  today,
);
eq("dated bucket holds day+month precision", bucketed.dated.length, 3);
eq("dated is chronological", bucketed.dated.map((e) => e.event.id).join(","), "d,a,b");
eq("year-only sits in undated", bucketed.undated.map((e) => e.event.id).join(","), "c");
eq("circa+season sit in around", bucketed.around.length, 2);
eq("gate count is the window total", bucketed.total, 6);
const future = eventsInWindow([loc([ev("x", "2027-01-01")])], yearWindow(2027), today);
eq("future-dated events never appear", future.total, 0);

console.log("gated windows from synthetic data");
const fiveIn1945 = gatedWindows(
  [loc([1, 2, 3, 4, 5].map((i) => ev(`y${i}`, `1945-0${i}-15`)))],
  "year",
  today,
);
eq("five events gate the year", fiveIn1945.map((g) => g.window.slug).join(","), "1945");
const fourIn1945 = gatedWindows(
  [loc([1, 2, 3, 4].map((i) => ev(`y${i}`, `1945-0${i}-15`)))],
  "year",
  today,
);
eq("four events do not gate the year", fourIn1945.length, 0);

console.log("real data invariants");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
for (const kind of ["year", "decade", "century", "millennium"] as const) {
  const gated = gatedWindows(data.locations, kind, today);
  check(
    `every gated ${kind} clears the gate`,
    gated.every((g) => g.eventCount >= GATE),
    gated.map((g) => `${g.window.slug}:${g.eventCount}`).join(" "),
  );
  console.log(
    `       gated ${kind}s: ${gated.map((g) => `${g.window.label} (${g.eventCount})`).join(", ") || "none"}`,
  );
}
check(
  "no gated year sits at or below AD 999",
  gatedWindows(data.locations, "year", today).every(
    (g) => g.window.startYear > 999,
  ),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall year-page checks passed");
