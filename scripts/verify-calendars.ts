// Verifies lib/calendars.ts against plan 75's pinned fixture set — known
// anchor dates in each calendar, the variant-disagreement case, and the
// rule that conversion never invents precision the source date lacks.
//
//   npm run calendars:verify
//
// No database, no server: pure functions over known dates. This is the
// fixture set the plan wants in CI — if an ICU upgrade moves a converted
// date, a check here fails, because a moved date is a data change that
// should arrive with review, not silently.

import {
  calendarDayKey,
  convertDate,
  convertDateAll,
  countBySourceCalendar,
  eventsOnCalendarDay,
  hijriVariants,
  weekdayMismatch,
} from "../lib/calendars";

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
  check(
    name,
    actual === expected,
    `expected ${String(expected)}, got ${String(actual)}`,
  );
}

console.log("Hijri anchors (Umm al-Qura inside its table range)");
// Plan 75's pinned anchor: 1 Ramadan 1447 = 18 February 2026.
const ramadan = convertDate("2026-02-18", "day", "hijri");
eq("18 Feb 2026 is 1 Ramadan 1447 AH", ramadan?.display, "1 Ramadan 1447 AH");
eq("method is named umalqura", ramadan?.method, "umalqura");
eq("variant is named for the page", ramadan?.variant, "Umm al-Qura");
eq("confidence is calculated", ramadan?.confidence, "calculated");
eq("month number is 9", ramadan?.parts.monthNumber, 9);
eq(
  "26 Jun 2025 is 1 Muharram 1447 AH (Hijri new year)",
  convertDate("2025-06-26", "day", "hijri")?.display,
  "1 Muharram 1447 AH",
);
eq(
  "11 Mar 2024 is 1 Ramadan 1445 AH",
  convertDate("2024-03-11", "day", "hijri")?.display,
  "1 Ramadan 1445 AH",
);

console.log("Hijri epoch and the named tabular fallback");
// 1 Muharram 1 AH = 16 July 622 Julian (civil epoch) = 19 July 622
// proleptic Gregorian, which is what the stored date holds.
const epoch = convertDate("0622-07-19", "day", "hijri");
eq("19 Jul 622 is 1 Muharram 1 AH", epoch?.display, "1 Muharram 1 AH");
eq(
  "outside the Umm al-Qura table the fallback is named, not silent",
  epoch?.method,
  "tabular-civil",
);
eq(
  "1800 also reads tabular civil",
  convertDate("1800-01-01", "day", "hijri")?.variant,
  "tabular civil",
);

console.log("Hijri variants disagree by a day, in the open");
// Plan 75's worked example: Monday 9 November 2026.
const variants = hijriVariants("2026-11-09");
eq(
  "Umm al-Qura: 29 Jumada I 1448",
  variants.umalqura?.display,
  "29 Jumada I 1448 AH",
);
eq("tabular civil: 28", variants.tabularCivil?.display, "28 Jumada I 1448 AH");
eq(
  "tabular astronomical: 29",
  variants.tabularAstronomical?.display,
  "29 Jumada I 1448 AH",
);
check(
  "disagreement is flagged for review, never auto-merged",
  variants.disagree,
);

console.log("Hebrew anchors");
eq(
  "23 Sep 2025 is 1 Tishri 5786 (Rosh Hashanah)",
  convertDate("2025-09-23", "day", "hebrew")?.display,
  "1 Tishri 5786",
);
eq(
  "12 Sep 2026 is 1 Tishri 5787",
  convertDate("2026-09-12", "day", "hebrew")?.display,
  "1 Tishri 5787",
);
eq(
  "2 Apr 2026 is 15 Nisan 5786 (Passover)",
  convertDate("2026-04-02", "day", "hebrew")?.display,
  "15 Nisan 5786",
);
// 5784 is a leap year: Adar I is inserted before Adar II.
eq(
  "10 Feb 2024 is 1 Adar I 5784 (leap month)",
  convertDate("2024-02-10", "day", "hebrew")?.display,
  "1 Adar I 5784",
);
eq(
  "11 Mar 2024 is 1 Adar II 5784",
  convertDate("2024-03-11", "day", "hebrew")?.display,
  "1 Adar II 5784",
);
eq(
  "method names what computed it",
  convertDate("2026-04-02", "day", "hebrew")?.method,
  "hebrew-arithmetic",
);

console.log("Chinese lunar anchors (observatory table)");
// Chinese New Year dates from the published table.
eq(
  "17 Feb 2026 is lunar new year, bing-wu",
  convertDate("2026-02-17", "day", "chinese-lunar")?.display,
  "1 First Month 2026 (bing-wu)",
);
eq(
  "29 Jan 2025 is lunar new year, yi-si",
  convertDate("2025-01-29", "day", "chinese-lunar")?.display,
  "1 First Month 2025 (yi-si)",
);
eq(
  "10 Feb 2024 is lunar new year, jia-chen",
  convertDate("2024-02-10", "day", "chinese-lunar")?.display,
  "1 First Month 2024 (jia-chen)",
);
eq(
  "5 Feb 2000 is lunar new year, geng-chen",
  convertDate("2000-02-05", "day", "chinese-lunar")?.display,
  "1 First Month 2000 (geng-chen)",
);
eq(
  "31 Jan 1900 is lunar new year, geng-zi (table range start)",
  convertDate("1900-01-31", "day", "chinese-lunar")?.display,
  "1 First Month 1900 (geng-zi)",
);
// 2025 has a leap sixth month; ICU's "Sixth Monthbis" reads as words.
const leap = convertDate("2025-07-25", "day", "chinese-lunar");
eq(
  "25 Jul 2025 opens the leap sixth month",
  leap?.display,
  "1 Leap Sixth Month 2025 (yi-si)",
);
eq("leap month is flagged in parts", leap?.parts.leapMonth, true);
eq(
  "outside 1900-2100 the conversion is labelled approximate",
  convertDate("1800-01-01", "day", "chinese-lunar")?.confidence,
  "approximate",
);

console.log("precision is never invented");
const yearOnly = convertDate("2026-01-01", "year", "hijri");
eq("year-only 2026 spans 1447-1448 AH", yearOnly?.display, "1447-1448 AH");
eq("year-only shows year precision", yearOnly?.precision, "year");
check(
  "year-only carries no day or month",
  yearOnly?.parts.day === undefined && yearOnly?.parts.monthName === undefined,
);
eq(
  "circa keeps its c.",
  convertDate("1850-01-01", "circa", "hijri")?.display.startsWith("c. "),
  true,
);
eq(
  "decade converts to the alternate years it touches",
  convertDate("2026-01-01", "decade", "hebrew")?.precision,
  "year",
);
const monthOnly = convertDate("2026-02-01", "month", "hijri");
eq(
  "month-only Feb 2026 spans Sha'ban-Ramadan, no fake day",
  monthOnly?.display,
  "Shaʻban-Ramadan 1447 AH",
);
eq("month-only shows month precision", monthOnly?.precision, "month");
check("month-only carries no day", monthOnly?.parts.day === undefined);
eq(
  "season claims no more than its year",
  convertDate("1847-04-01", "season", "hijri")?.precision,
  "year",
);

console.log("before the epoch, and unconvertible dates");
// 44 BCE in Hijri terms is proleptic: labelled, counted in BH.
const bce = convertDate("-0043-03-15", "day", "hijri");
eq("44 BCE is 686 BH, not a negative AH year", bce?.parts.yearLabel, "686 BH");
eq("and is labelled proleptic", bce?.confidence, "proleptic");
eq(
  "44 BCE in Hebrew is 3717, a real year of that calendar",
  convertDate("-0043-03-15", "day", "hebrew")?.parts.year,
  3717,
);
eq(
  "garbage converts to null, never a guess",
  convertDate("not-a-date", "day", "hijri"),
  null,
);
eq(
  "30 February does not exist",
  convertDate("2026-02-30", "day", "hijri"),
  null,
);
eq("month 13 does not exist", convertDate("2026-13-01", "day", "hebrew"), null);

console.log("all three at once, and the pipeline helpers");
const all = convertDateAll("2026-02-18", "day");
eq("convertDateAll hijri", all.hijri?.display, "1 Ramadan 1447 AH");
check("convertDateAll hebrew present", all.hebrew !== null);
check("convertDateAll chinese present", all["chinese-lunar"] !== null);

// 18 Feb 2026 is a Wednesday (3). A source claiming Friday (5) means the
// month began a day apart: review, per plan 75.
check("weekday match passes", !weekdayMismatch("2026-02-18", 3));
check("weekday mismatch flags review", weekdayMismatch("2026-02-18", 5));

// On this day in the Hijri calendar (plan 56 slice): 1 Ramadan matches in
// different Gregorian years; a year-only event has no day to match.
eq(
  "day key for 1 Ramadan",
  calendarDayKey("2026-02-18", "day", "hijri"),
  "Ramadan 1",
);
eq(
  "year-only has no day key",
  calendarDayKey("2026-01-01", "year", "hijri"),
  null,
);
const onRamadan1 = eventsOnCalendarDay(
  [
    { date: "2026-02-18", datePrecision: "day" as const },
    { date: "2024-03-11", datePrecision: "day" as const },
    { date: "2026-02-19", datePrecision: "day" as const },
    { date: "2026-01-01", datePrecision: "year" as const },
  ],
  "hijri",
  "Ramadan",
  1,
);
eq("1 Ramadan matches across Gregorian years only", onRamadan1.length, 2);

// Plan 60 slice: counting by source calendar; absent means Gregorian.
const counts = countBySourceCalendar([
  {},
  { sourceCalendar: "hijri" },
  { sourceCalendar: "hijri" },
  { sourceCalendar: "hebrew" },
]);
eq("absent source calendar counts Gregorian", counts.gregorian, 1);
eq("hijri counted", counts.hijri, 2);
eq("hebrew counted", counts.hebrew, 1);
eq("chinese-lunar zero, not missing", counts["chinese-lunar"], 0);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall calendar checks passed");
