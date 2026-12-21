// Verifies lib/calendar-feeds.ts against plan 80's rules -- RFC 5545
// strictness (CRLF, 75-octet folding, TEXT escaping, exclusive DTEND),
// stable UIDs, yearly recurrence, and the honesty rules (no year-only or
// circa event, no invented 1 January, link-only stays link-only, leap
// day only in leap years).
//
//   npm run calendar-feeds:verify
//
// No database, no server: pure functions over synthetic events plus the
// real data/map-data.json invariants (feed lines within 75 octets, at
// most ten events per month-day, UIDs unique and stable across rebuilds).

import fs from "node:fs";
import path from "node:path";
import {
  MAX_EVENTS_PER_DAY,
  buildOnThisDayFeed,
  buildSingleEventCalendar,
  calendarDayFor,
  escapeText,
  foldLine,
  formatDateValue,
  formatDtstamp,
  googleCalendarUrl,
  isLinkOnly,
  nextDay,
  onThisDayEntries,
  outlookCalendarUrl,
  uidFor,
  type CalendarEntry,
} from "../lib/calendar-feeds";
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

const enc = new TextEncoder();
const octets = (s: string) => enc.encode(s).length;
/** RFC 5545 unfolding: remove CRLF immediately followed by one space. */
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const logicalLines = (ics: string) => unfold(ics).split("\r\n").filter(Boolean);

function assertWellFormed(name: string, ics: string): void {
  check(`${name}: ends with CRLF`, ics.endsWith("\r\n"));
  check(
    `${name}: no bare LF or CR`,
    !/(?<!\r)\n/.test(ics) && !/\r(?!\n)/.test(ics),
  );
  const physical = ics.split("\r\n").filter(Boolean);
  check(
    `${name}: every physical line <= 75 octets`,
    physical.every((line) => octets(line) <= 75),
    physical.filter((l) => octets(l) > 75).join(" | "),
  );
  // A continuation payload may itself start with a space (folding at a
  // word boundary), giving two leading spaces; unfolding removes exactly
  // one, so that is valid. What must never happen is an empty payload.
  check(
    `${name}: no empty continuation payload`,
    physical.every((line) => line !== " "),
  );
  const lines = logicalLines(ics);
  eq(`${name}: starts BEGIN:VCALENDAR`, lines[0], "BEGIN:VCALENDAR");
  eq(`${name}: ends END:VCALENDAR`, lines[lines.length - 1], "END:VCALENDAR");
  check(`${name}: VERSION:2.0`, lines.includes("VERSION:2.0"));
  check(`${name}: no VALARM`, !ics.includes("VALARM"));
  check(`${name}: no ORGANIZER/ATTENDEE`, !/ORGANIZER|ATTENDEE/.test(ics));
  check(`${name}: no timed DTSTART`, !/DTSTART:\d{8}T/.test(ics));
}

function ev(partial: Partial<HistoricalEvent>): HistoricalEvent {
  return {
    id: "event-1",
    title: "An Event",
    description: "Prose that must never reach the feed.",
    date: "1869-05-10",
    ...partial,
  };
}
function loc(events: HistoricalEvent[]): HistoricalLocation {
  return { id: "loc-1", name: "Promontory Summit, Utah", coordinates: [0, 0], events };
}
const entryOf = (event: HistoricalEvent): CalendarEntry => ({
  event,
  location: loc([event]),
  day: calendarDayFor(event)!,
});
const OPTS = {
  dtstamp: new Date("2026-03-24T00:00:00Z"),
  urlFor: (e: CalendarEntry) => `https://example.org/years/${e.day.year}`,
};
const TODAY = { year: 2026, month: 12, day: 13 };

console.log("TEXT escaping");
eq("comma", escapeText("a,b"), "a\\,b");
eq("semicolon", escapeText("a;b"), "a\\;b");
eq("backslash first", escapeText("a\\,b"), "a\\\\\\,b");
eq("newline", escapeText("a\nb"), "a\\nb");
eq("CRLF newline", escapeText("a\r\nb"), "a\\nb");
eq("colon untouched", escapeText("a:b"), "a:b");
eq("control chars stripped", escapeText("a\u0007b"), "ab");

console.log("75-octet folding (octets, not characters)");
eq("short line unfolded", foldLine("SUMMARY:short").join("|"), "SUMMARY:short");
{
  const line = `SUMMARY:${"x".repeat(200)}`;
  const folded = foldLine(line);
  check("long ASCII folds within 75 octets", folded.every((l) => octets(l) <= 75));
  eq("unfolding restores the line", folded.join("\r\n").replace(/\r\n /g, ""), line);
  eq("first line is exactly 75 octets", octets(folded[0]!), 75);
  eq("continuation payload is 74 octets", octets(folded[1]!), 75);
}
{
  // í is 2 octets, – is 3, the emoji is 4: a character-counting folder
  // would emit lines over 75 octets or split a character.
  const title = "Domínguez–Escalante 🎉 ".repeat(12);
  const line = `SUMMARY:${title}`;
  const folded = foldLine(line);
  check("multibyte folds within 75 octets", folded.every((l) => octets(l) <= 75),
    folded.map(octets).join(","));
  eq("multibyte unfolding restores the line",
    folded.join("\r\n").replace(/\r\n /g, ""), line);
  check("no replacement characters from split code points",
    !folded.join("").includes("\uFFFD"));
}
{
  // An escape pair must not straddle a fold.
  const line = `SUMMARY:${"x".repeat(66)}\\,${"y".repeat(50)}`;
  const folded = foldLine(line);
  check("escape pair not split",
    folded.every((l) => !/(?<!\\)\\$/.test(l) || /\\\\$/.test(l)),
    folded.join(" | "));
  eq("escape unfolding restores", folded.join("\r\n").replace(/\r\n /g, ""), line);
}

console.log("dates: DATE values, exclusive DTEND, DTSTAMP");
eq("formatDateValue pads", formatDateValue({ year: 900, month: 1, day: 5 }), "09000105");
eq("nextDay ordinary", formatDateValue(nextDay({ year: 1869, month: 5, day: 10 })), "18690511");
eq("nextDay month end", formatDateValue(nextDay({ year: 1869, month: 5, day: 31 })), "18690601");
eq("nextDay year end", formatDateValue(nextDay({ year: 1869, month: 12, day: 31 })), "18700101");
eq("nextDay Feb 29 leap", formatDateValue(nextDay({ year: 2024, month: 2, day: 29 })), "20240301");
eq("nextDay Feb 28 non-leap", formatDateValue(nextDay({ year: 2023, month: 2, day: 28 })), "20230301");
eq("nextDay Feb 28 century non-leap (1900)", formatDateValue(nextDay({ year: 1900, month: 2, day: 28 })), "19000301");
eq("nextDay Feb 28 400-year leap (2000)", formatDateValue(nextDay({ year: 2000, month: 2, day: 28 })), "20000229");
eq("DTSTAMP UTC", formatDtstamp(new Date("2026-03-24T12:34:56.789Z")), "20260324T123456Z");

console.log("eligibility: only an honest day appears");
eq("day precision", calendarDayFor(ev({ datePrecision: "day" }))?.day, 10);
eq("absent precision means day", calendarDayFor(ev({}))?.day, 10);
for (const precision of ["month", "season", "year", "decade", "circa"] as const) {
  eq(`${precision} excluded (never pinned to 1 January)`,
    calendarDayFor(ev({ datePrecision: precision, date: "1869-01-01" })), null);
}
eq("BCE excluded (DATE has no year 0 or negatives)",
  calendarDayFor(ev({ date: "-0044-03-15" })), null);
eq("year-only string excluded", calendarDayFor(ev({ date: "1869" })), null);
eq("Feb 29 in a leap year kept", calendarDayFor(ev({ date: "2024-02-29" }))?.day, 29);
eq("Feb 29 in a non-leap year rejected", calendarDayFor(ev({ date: "2023-02-29" })), null);
eq("impossible month rejected", calendarDayFor(ev({ date: "1869-13-01" })), null);
eq("impossible day rejected", calendarDayFor(ev({ date: "1869-04-31" })), null);
eq("genuine 1 January kept", calendarDayFor(ev({ date: "1896-01-01" }))?.day, 1);

console.log("UID stability");
eq("UID from stable id", uidFor("event-1"), "hm-event-event-1@historical-map.invalid");
{
  const a = buildSingleEventCalendar(entryOf(ev({ title: "Old Title" })), OPTS);
  const b = buildSingleEventCalendar(entryOf(ev({ title: "Renamed, Corrected; Title" })), OPTS);
  const uid = (ics: string) => logicalLines(ics).find((l) => l.startsWith("UID:"));
  eq("rename keeps the UID (update, not duplicate)", uid(a), uid(b));
  eq("rebuild from same snapshot is byte-identical",
    buildSingleEventCalendar(entryOf(ev({})), OPTS),
    buildSingleEventCalendar(entryOf(ev({})), OPTS));
}

console.log("single-event download");
{
  const ics = buildSingleEventCalendar(
    entryOf(ev({ title: "Golden Spike, Completed; at Promontory", source: "NPS" })),
    OPTS,
  );
  assertWellFormed("single", ics);
  const lines = logicalLines(ics);
  check("all-day DTSTART", lines.includes("DTSTART;VALUE=DATE:18690510"));
  check("DTEND is the next day (exclusive)", lines.includes("DTEND;VALUE=DATE:18690511"));
  check("SUMMARY escaped with year",
    lines.includes("SUMMARY:Golden Spike\\, Completed\\; at Promontory (1869)"));
  check("no RRULE in a download", !ics.includes("RRULE"));
  check("SEQUENCE present", lines.includes("SEQUENCE:0"));
  check("DTSTAMP present", lines.includes("DTSTAMP:20260324T000000Z"));
  check("URL back to the map", lines.includes("URL:https://example.org/years/1869"));
  check("description prose never copied", !ics.includes("must never reach"));
  check("source named", unfold(ics).includes("Source: NPS"));
  const seq = buildSingleEventCalendar(entryOf(ev({})), { ...OPTS, sequence: 3 });
  check("SEQUENCE bumps when supplied", logicalLines(seq).includes("SEQUENCE:3"));
}

console.log("link-only stays link-only");
{
  const britannica = ev({
    id: "event-brit",
    title: "A Britannica Identifier",
    description: "Britannica prose that must not be copied.",
    source: "Encyclopaedia Britannica",
    sourceId: "britannica",
  });
  check("detected as link-only", isLinkOnly(britannica));
  const ics = buildOnThisDayFeed([entryOf(britannica)], OPTS);
  check("title present", unfold(ics).includes("A Britannica Identifier (1869)"));
  check("link present", unfold(ics).includes("https://example.org/years/1869"));
  check("no Britannica prose", !ics.includes("must not be copied"));
}

console.log("the feed: recurrence, cap, order, exclusions");
{
  const leap = ev({ id: "leap", title: "Leap Day Event", date: "2024-02-29" });
  const ics = buildOnThisDayFeed([entryOf(leap)], OPTS);
  assertWellFormed("feed", ics);
  const lines = logicalLines(ics);
  check("X-WR-CALNAME", lines.includes("X-WR-CALNAME:Historical Map\\, On This Day"));
  check("REFRESH-INTERVAL 12h", lines.includes("REFRESH-INTERVAL;VALUE=DURATION:PT12H"));
  check("yearly RRULE on month-day",
    lines.includes("RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29"));
  check("leap DTEND is 1 March", lines.includes("DTEND;VALUE=DATE:20240301"));
  // Honest default for open question 152: no 28 Feb / 1 Mar substitute.
  check("no invented non-leap occurrence", !ics.includes("BYMONTHDAY=28"));
}
{
  const many = Array.from({ length: 12 }, (_, i) =>
    ev({ id: `e-${i}`, title: `Event ${i}`, date: `${1800 + i}-05-10` }));
  const entries = onThisDayEntries([loc(many)], TODAY);
  eq("capped at ten per month-day", entries.length, MAX_EVENTS_PER_DAY);
  eq("chronological within the day (earliest kept)", entries[0]?.event.id, "e-0");
  eq("latest beyond the cap dropped", entries.at(-1)?.event.id, "e-9");
}
{
  const mixed = [
    ev({ id: "day", date: "1869-05-10" }),
    ev({ id: "year-only", date: "1869-01-01", datePrecision: "year" }),
    ev({ id: "circa", date: "1869-01-01", datePrecision: "circa" }),
    ev({ id: "future", date: "2999-05-10" }),
    ev({ id: "bce", date: "-0044-03-15" }),
  ];
  const entries = onThisDayEntries([loc(mixed)], TODAY);
  eq("only the honest past day event is in the set",
    entries.map((e) => e.event.id).join(","), "day");
}

console.log("deep links carry the same date and identifier");
{
  const entry = entryOf(ev({ title: "Golden Spike, Completed" }));
  const google = googleCalendarUrl(entry, "https://example.org/years/1869");
  check("google all-day dates exclusive",
    google.includes("dates=18690510%2F18690511"), google);
  check("google title encoded", google.includes("Golden+Spike%2C+Completed"));
  const outlook = outlookCalendarUrl(entry, "https://example.org/years/1869");
  check("outlook allday", outlook.includes("allday=true"), outlook);
  check("outlook dates", outlook.includes("startdt=1869-05-10") && outlook.includes("enddt=1869-05-11"));
}

console.log("real data invariants (data/map-data.json)");
{
  const data = JSON.parse(
    fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
  ) as HistoricalEventsData;
  const entries = onThisDayEntries(data.locations, TODAY);
  const feed = buildOnThisDayFeed(entries, {
    dtstamp: new Date(data.lastUpdated),
    urlFor: OPTS.urlFor,
  });
  assertWellFormed("real feed", feed);
  const perDay = new Map<string, number>();
  for (const e of entries) {
    const key = `${e.day.month}-${e.day.day}`;
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  check("at most ten per month-day in real feed",
    Array.from(perDay.values()).every((n) => n <= MAX_EVENTS_PER_DAY));
  const uids = logicalLines(feed).filter((l) => l.startsWith("UID:"));
  eq("one VEVENT per entry", uids.length, entries.length);
  eq("UIDs unique", new Set(uids).size, uids.length);
  eq("feed rebuild byte-identical",
    buildOnThisDayFeed(entries, { dtstamp: new Date(data.lastUpdated), urlFor: OPTS.urlFor }),
    feed);
  check("every real entry recurs yearly",
    logicalLines(feed).filter((l) => l.startsWith("RRULE:FREQ=YEARLY")).length === entries.length);
  console.log(`  info  real feed: ${entries.length} events, ${octets(feed)} octets`);
}

if (failures > 0) {
  console.error(`\n${failures} calendar-feed check(s) failed`);
  process.exit(1);
}
console.log("\nall calendar-feed checks passed");
