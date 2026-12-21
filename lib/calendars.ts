// Non-Gregorian calendars (plan 75): Hijri, Hebrew, and Chinese lunar dates
// beside the Gregorian date the map already stores.
//
// The stored date stays the Gregorian (proleptic) ISO date plus its
// `datePrecision`; everything here is a derived reading of that same day
// through another calendar, computed with `Intl.DateTimeFormat`'s ICU
// calendar data — no conversion tables of our own, no new dependency. A
// conversion is a derived fact, so it is always labelled with the variant
// and method that produced it, and it never claims more precision than the
// source date has: a year-only event converts to the span of alternate
// years that Gregorian year touches, never to a fake exact day.
//
// Hijri has no single answer, so the variant is named, always. Umm al-Qura
// (`islamic-umalqura`, Saudi Arabia's official calculated calendar) is the
// default inside its table range (1300-1600 AH); outside that range ICU
// would silently fall back to the tabular civil calendar, so this module
// makes that choice explicitly and says so in the result. The tabular
// variants can disagree with Umm al-Qura by a day — `hijriVariants` exposes
// all three readings so a page can show its work instead of silently
// picking one. No converter reports a moon sighting, so nothing here
// claims a historical month began on the day shown.
//
// No database, no React: every function here is verifiable by
// scripts/verify-calendars.ts against pinned known dates. If an ICU
// upgrade moves a converted date, that script fails — a moved date is a
// data change and should arrive with review, not silently.

import type {
  ConversionMethod,
  DatePrecision,
  SourceCalendar,
} from "../app/map/types";

/** The three alternate calendars plan 75 ships in v1. Persian is a follow-up. */
export type AlternateCalendar = "hijri" | "hebrew" | "chinese-lunar";

export const ALTERNATE_CALENDARS: readonly AlternateCalendar[] = [
  "hijri",
  "hebrew",
  "chinese-lunar",
];

export interface CalendarInfo {
  id: AlternateCalendar;
  /** Reader-facing name: "Hijri", "Hebrew", "Chinese lunar". */
  label: string;
  /** Plain-words caveat shown wherever the conversion is explained. */
  note: string;
}

export const CALENDAR_INFO: Record<AlternateCalendar, CalendarInfo> = {
  hijri: {
    id: "hijri",
    label: "Hijri",
    note: "Calculated Hijri date. Historical month starts were set by moon sighting and can differ by a day from any calculation.",
  },
  hebrew: {
    id: "hebrew",
    label: "Hebrew",
    note: "Hebrew calendar date, computed by its fixed arithmetic rules (leap years insert Adar I before Adar II).",
  },
  "chinese-lunar": {
    id: "chinese-lunar",
    label: "Chinese lunar",
    note: "Chinese lunar date from the published observatory tables (1900-2100); outside that range it is an approximation.",
  },
};

/**
 * How much trust a converted date carries (plan 58's label, in the small):
 * `calculated` follows the calendar's published rule or table,
 * `approximate` is outside the table that rule comes from, and
 * `proleptic` extends a calendar before its own epoch, where no source of
 * the era would have dated anything that way.
 */
export type ConversionConfidence = "calculated" | "approximate" | "proleptic";

export interface ConvertedDateParts {
  /** Day of month. Present only at day precision. */
  day?: number;
  /** Month name as ICU gives it ("Ramadan", "Nisan", "First Month"). */
  monthName?: string;
  /** Month number where ICU reports one (Hijri, Chinese); Hebrew reports names only. */
  monthNumber?: number;
  /** Chinese leap month (ICU's "Sixth Monthbis"). */
  leapMonth?: boolean;
  /** Alternate-calendar year number of the (first) day converted. */
  year: number;
  /** Year with its era where it has one: "1447 AH", "686 BH", "5786", "2026 (bing-wu)". */
  yearLabel: string;
  /** Last alternate year touched, when a span crosses a new year. */
  endYear?: number;
  endYearLabel?: string;
  /** Chinese sexagenary year name ("bing-wu"), when applicable. */
  yearName?: string;
}

export interface ConvertedDate {
  calendar: AlternateCalendar;
  method: ConversionMethod;
  /** The named variant, for display beside the date: "Umm al-Qura", "tabular civil", ... */
  variant: string;
  /** Precision actually shown — never finer than the source date's. */
  precision: "day" | "month" | "year";
  /** "1 Ramadan 1447 AH", "Ramadan 1447 AH", "1447-1448 AH", "15 Nisan 5786". */
  display: string;
  confidence: ConversionConfidence;
  /** Plain-words caveat for this conversion (variant, fallback, range). */
  note: string;
  parts: ConvertedDateParts;
}

// ── ISO dates as instants ───────────────────────────────────────────────────

interface IsoParts {
  /** Astronomical year (0 = 1 BCE, -43 = 44 BCE), as in lib/years.ts. */
  year: number;
  month: number;
  day: number;
}

function parseIso(isoDate: string): IsoParts | null {
  const m = /^(-?\d+)(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(isoDate.trim());
  if (!m) return null;
  const year = parseInt(m[1]!, 10);
  const month = m[2] ? parseInt(m[2], 10) : 1;
  const day = m[3] ? parseInt(m[3], 10) : 1;
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31)
    return null;
  // Reject days that do not exist (30 February) instead of letting Date
  // roll them into March and converting a day nobody claimed.
  const probe = toInstant({ year, month, day });
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  )
    return null;
  return { year, month, day };
}

/** UTC noon on the day, so no timezone can shift the calendar reading. */
function toInstant(parts: IsoParts): Date {
  const date = new Date(Date.UTC(2000, parts.month - 1, parts.day, 12));
  date.setUTCFullYear(parts.year);
  return date;
}

function addDays(parts: IsoParts, days: number): IsoParts {
  const date = toInstant(parts);
  date.setUTCDate(date.getUTCDate() + days);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/**
 * The Gregorian interval a stored date actually claims, given its
 * precision. Conversion reads both ends of this interval; that is what
 * keeps a year-only date from gaining a month and day it never had.
 */
function claimedInterval(
  parts: IsoParts,
  precision: DatePrecision,
): { start: IsoParts; end: IsoParts } {
  switch (precision) {
    case "day":
      return { start: parts, end: parts };
    case "month": {
      const start = { year: parts.year, month: parts.month, day: 1 };
      const nextMonth =
        parts.month === 12
          ? { year: parts.year + 1, month: 1, day: 1 }
          : { year: parts.year, month: parts.month + 1, day: 1 };
      return { start, end: addDays(nextMonth, -1) };
    }
    case "decade": {
      const startYear = Math.floor(parts.year / 10) * 10;
      return {
        start: { year: startYear, month: 1, day: 1 },
        end: { year: startYear + 9, month: 12, day: 31 },
      };
    }
    // Year, season and circa all claim a year and no more that conversion
    // can use: a season's stored day is representative, not a bound.
    default:
      return {
        start: { year: parts.year, month: 1, day: 1 },
        end: { year: parts.year, month: 12, day: 31 },
      };
  }
}

// ── Reading one day through one calendar ────────────────────────────────────

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(
  intlCalendar: string,
  month: "long" | "numeric",
): Intl.DateTimeFormat {
  const key = `${intlCalendar}:${month}`;
  let cached = formatterCache.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat(`en-u-ca-${intlCalendar}`, {
      day: "numeric",
      month,
      year: "numeric",
      timeZone: "UTC",
    });
    formatterCache.set(key, cached);
  }
  return cached;
}

interface DayReading {
  day: number;
  monthName: string;
  monthNumber?: number;
  leapMonth: boolean;
  year: number;
  yearName?: string;
}

function readDay(intlCalendar: string, parts: IsoParts): DayReading | null {
  const instant = toInstant(parts);
  const long = formatter(intlCalendar, "long").formatToParts(instant);
  const numeric = formatter(intlCalendar, "numeric").formatToParts(instant);
  const pick = (
    list: Intl.DateTimeFormatPart[],
    type: string,
  ): string | undefined => list.find((p) => p.type === type)?.value;

  const day = parseInt(pick(long, "day") ?? "", 10);
  // Chinese years arrive as relatedYear + yearName; the others as year.
  const year = parseInt(
    pick(long, "year") ?? pick(long, "relatedYear") ?? "",
    10,
  );
  const rawMonth = pick(long, "month");
  if (!Number.isFinite(day) || !Number.isFinite(year) || !rawMonth) return null;

  // ICU marks a Chinese leap month by suffixing "bis" ("Sixth Monthbis",
  // numeric "6bis"). Say "Leap Sixth Month" instead.
  const leapMonth = /bis$/.test(rawMonth);
  const monthName = leapMonth
    ? `Leap ${rawMonth.replace(/bis$/, "").trim()}`
    : rawMonth;
  const numericMonth = pick(numeric, "month") ?? "";
  const monthNumber = /^\d+/.test(numericMonth)
    ? parseInt(numericMonth, 10)
    : undefined;

  return {
    day,
    monthName,
    monthNumber,
    leapMonth,
    year,
    yearName: pick(long, "yearName"),
  };
}

/** "1447 AH"; before the Hijra, "686 BH" (1 BH is the year before 1 AH). */
function hijriYearLabel(year: number): string {
  return year >= 1 ? `${year} AH` : `${1 - year} BH`;
}

function yearLabelFor(
  calendar: AlternateCalendar,
  reading: DayReading,
): string {
  switch (calendar) {
    case "hijri":
      return hijriYearLabel(reading.year);
    case "hebrew":
      return String(reading.year);
    case "chinese-lunar": {
      // relatedYear is the Gregorian-aligned year number, astronomical:
      // -43 is 44 BCE, as everywhere else in the app.
      const aligned =
        reading.year > 0 ? String(reading.year) : `${1 - reading.year} BCE`;
      return reading.yearName ? `${aligned} (${reading.yearName})` : aligned;
    }
  }
}

// ── Variant selection ───────────────────────────────────────────────────────

/**
 * Umm al-Qura table range in Gregorian terms (1300-1600 AH). Outside it,
 * ICU's `islamic-umalqura` silently computes the tabular civil calendar;
 * plan 75 requires the fallback to be named, so the choice is made here.
 */
export const UMALQURA_RANGE = {
  start: { year: 1882, month: 11, day: 12 },
  end: { year: 2174, month: 11, day: 25 },
} as const;

/** Observatory-table range for the Chinese lunar calendar in ICU. */
export const CHINESE_TABLE_RANGE = { startYear: 1900, endYear: 2100 } as const;

function compareParts(a: IsoParts, b: IsoParts): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

interface VariantChoice {
  intlCalendar: string;
  method: ConversionMethod;
  variant: string;
}

function variantFor(
  calendar: AlternateCalendar,
  start: IsoParts,
  end: IsoParts,
): VariantChoice {
  switch (calendar) {
    case "hijri":
      // The whole claimed interval must sit inside the table; a span that
      // straddles the boundary reads tabular throughout rather than mixing
      // two rules inside one displayed date.
      if (
        compareParts(start, UMALQURA_RANGE.start) >= 0 &&
        compareParts(end, UMALQURA_RANGE.end) <= 0
      ) {
        return {
          intlCalendar: "islamic-umalqura",
          method: "umalqura",
          variant: "Umm al-Qura",
        };
      }
      return {
        intlCalendar: "islamic-civil",
        method: "tabular-civil",
        variant: "tabular civil",
      };
    case "hebrew":
      // Computed by ICU's implementation of the fixed Hebrew arithmetic —
      // the same rules hebcal implements, but the method names what
      // actually computed it.
      return {
        intlCalendar: "hebrew",
        method: "hebrew-arithmetic",
        variant: "Hebrew arithmetic",
      };
    case "chinese-lunar":
      return {
        intlCalendar: "chinese",
        method: "lunar-table",
        variant: "lunar table",
      };
  }
}

function confidenceFor(
  calendar: AlternateCalendar,
  choice: VariantChoice,
  start: IsoParts,
  end: IsoParts,
  first: DayReading,
): { confidence: ConversionConfidence; note: string } {
  switch (calendar) {
    case "hijri": {
      if (first.year < 1) {
        return {
          confidence: "proleptic",
          note: "Before the Hijra: the Hijri calendar extended backwards. No source of the era dated events this way.",
        };
      }
      if (choice.method === "tabular-civil") {
        return {
          confidence: "calculated",
          note: "Outside the Umm al-Qura table range (1300-1600 AH), so this is the tabular civil calendar; it can differ by a day from a sighting-based date.",
        };
      }
      return {
        confidence: "calculated",
        note: CALENDAR_INFO.hijri.note,
      };
    }
    case "hebrew":
      return { confidence: "calculated", note: CALENDAR_INFO.hebrew.note };
    case "chinese-lunar": {
      const inTable =
        start.year >= CHINESE_TABLE_RANGE.startYear &&
        end.year <= CHINESE_TABLE_RANGE.endYear;
      return inTable
        ? {
            confidence: "calculated",
            note: CALENDAR_INFO["chinese-lunar"].note,
          }
        : {
            confidence: "approximate",
            note: "Outside the 1900-2100 observatory table range; this Chinese lunar date is an approximation and can be off by a month in a leap year.",
          };
    }
  }
}

// ── The conversion ──────────────────────────────────────────────────────────

/**
 * Read a stored Gregorian date through an alternate calendar, at no finer
 * precision than the source claims.
 *
 * - day precision converts to the exact alternate day;
 * - month precision converts to the alternate month, or the span of
 *   alternate months the Gregorian month touches;
 * - year, season, circa and decade convert to the span of alternate years
 *   touched ("1447-1448 AH"), circa keeping its "c.".
 *
 * Returns null for an unparseable or nonexistent date — unconvertible is
 * flagged by the caller, never guessed here.
 */
export function convertDate(
  isoDate: string,
  precision: DatePrecision | undefined,
  calendar: AlternateCalendar,
): ConvertedDate | null {
  const parts = parseIso(isoDate);
  if (!parts) return null;
  const sourcePrecision = precision ?? "day";
  const { start, end } = claimedInterval(parts, sourcePrecision);
  const choice = variantFor(calendar, start, end);
  const first = readDay(choice.intlCalendar, start);
  const last = readDay(choice.intlCalendar, end);
  if (!first || !last) return null;

  const { confidence, note } = confidenceFor(
    calendar,
    choice,
    start,
    end,
    first,
  );
  const base: Omit<ConvertedDate, "precision" | "display" | "parts"> = {
    calendar,
    method: choice.method,
    variant: choice.variant,
    confidence,
    note,
  };
  const firstYearLabel = yearLabelFor(calendar, first);
  const lastYearLabel = yearLabelFor(calendar, last);

  if (sourcePrecision === "day") {
    return {
      ...base,
      precision: "day",
      display: `${first.day} ${first.monthName} ${firstYearLabel}`,
      parts: {
        day: first.day,
        monthName: first.monthName,
        monthNumber: first.monthNumber,
        leapMonth: first.leapMonth || undefined,
        year: first.year,
        yearLabel: firstYearLabel,
        yearName: first.yearName,
      },
    };
  }

  if (sourcePrecision === "month") {
    const sameMonth =
      first.year === last.year && first.monthName === last.monthName;
    const display = sameMonth
      ? `${first.monthName} ${firstYearLabel}`
      : first.year === last.year
        ? `${first.monthName}-${last.monthName} ${firstYearLabel}`
        : `${first.monthName} ${firstYearLabel} - ${last.monthName} ${lastYearLabel}`;
    return {
      ...base,
      precision: "month",
      display,
      parts: {
        monthName: first.monthName,
        monthNumber: first.monthNumber,
        leapMonth: first.leapMonth || undefined,
        year: first.year,
        yearLabel: firstYearLabel,
        endYear: last.year !== first.year ? last.year : undefined,
        endYearLabel: last.year !== first.year ? lastYearLabel : undefined,
        yearName: first.yearName,
      },
    };
  }

  // Year-like precisions: the span of alternate years touched.
  const span =
    first.year === last.year
      ? firstYearLabel
      : calendar === "hijri"
        ? // "1447-1448 AH", not "1447 AH-1448 AH"; BH spans run the other
          // way ("686-685 BH") because the count falls toward the epoch.
          `${first.year >= 1 ? first.year : 1 - first.year}-${last.year >= 1 ? last.year : 1 - last.year} ${last.year >= 1 ? "AH" : "BH"}`
        : `${firstYearLabel} - ${lastYearLabel}`;
  return {
    ...base,
    precision: "year",
    display: sourcePrecision === "circa" ? `c. ${span}` : span,
    parts: {
      year: first.year,
      yearLabel: firstYearLabel,
      endYear: last.year !== first.year ? last.year : undefined,
      endYearLabel: last.year !== first.year ? lastYearLabel : undefined,
      yearName: first.yearName,
    },
  };
}

/** All three alternate readings of one stored date, keyed by calendar. */
export function convertDateAll(
  isoDate: string,
  precision: DatePrecision | undefined,
): Record<AlternateCalendar, ConvertedDate | null> {
  return {
    hijri: convertDate(isoDate, precision, "hijri"),
    hebrew: convertDate(isoDate, precision, "hebrew"),
    "chinese-lunar": convertDate(isoDate, precision, "chinese-lunar"),
  };
}

// ── Showing the work: Hijri variants side by side ───────────────────────────

export interface HijriVariantReadings {
  umalqura: ConvertedDate | null;
  tabularCivil: ConvertedDate | null;
  tabularAstronomical: ConvertedDate | null;
  /** True when reputable variants disagree — the review-queue signal. */
  disagree: boolean;
}

function hijriReading(
  intlCalendar: string,
  method: ConversionMethod,
  variant: string,
  parts: IsoParts,
): ConvertedDate | null {
  const reading = readDay(intlCalendar, parts);
  if (!reading) return null;
  const yearLabel = hijriYearLabel(reading.year);
  return {
    calendar: "hijri",
    method,
    variant,
    precision: "day",
    display: `${reading.day} ${reading.monthName} ${yearLabel}`,
    confidence: reading.year < 1 ? "proleptic" : "calculated",
    note: CALENDAR_INFO.hijri.note,
    parts: {
      day: reading.day,
      monthName: reading.monthName,
      monthNumber: reading.monthNumber,
      year: reading.year,
      yearLabel,
    },
  };
}

/**
 * The same Gregorian day under the three Hijri rules a reader's converter
 * might use. They disagree by a day routinely (for 9 November 2026:
 * Umm al-Qura and tabular astronomical differ by one, tabular civil by
 * another) — plan 75's rule is to name the default and show the
 * alternative, never to silently pick. Two candidate events whose Hijri
 * dates convert a day apart under different variants go to review rather
 * than auto-merging; `disagree` is that signal.
 */
export function hijriVariants(isoDate: string): HijriVariantReadings {
  const parts = parseIso(isoDate);
  if (!parts)
    return {
      umalqura: null,
      tabularCivil: null,
      tabularAstronomical: null,
      disagree: false,
    };
  const umalqura = hijriReading(
    "islamic-umalqura",
    "umalqura",
    "Umm al-Qura",
    parts,
  );
  const tabularCivil = hijriReading(
    "islamic-civil",
    "tabular-civil",
    "tabular civil",
    parts,
  );
  const tabularAstronomical = hijriReading(
    "islamic-tbla",
    "tabular-astronomical",
    "tabular astronomical",
    parts,
  );
  const displays = new Set(
    [umalqura, tabularCivil, tabularAstronomical]
      .map((r) => r?.display)
      .filter((d): d is string => Boolean(d)),
  );
  return {
    umalqura,
    tabularCivil,
    tabularAstronomical,
    disagree: displays.size > 1,
  };
}

// ── Validation helpers for the pipeline (plans 34/56) ────────────────────────

/**
 * Weekday check: if the source says the event was a Friday and the
 * converted Gregorian date is a Thursday, the month began a day apart and
 * the event belongs in the review queue. Returns true on mismatch.
 * `sourceWeekday` is 0 (Sunday) to 6 (Saturday), as in `Date.getUTCDay`.
 */
export function weekdayMismatch(
  isoDate: string,
  sourceWeekday: number,
): boolean {
  const parts = parseIso(isoDate);
  if (!parts) return false;
  return toInstant(parts).getUTCDay() !== sourceWeekday;
}

/**
 * The month-and-day key of a date in an alternate calendar ("Ramadan 1"),
 * for plan 56's "on this day in the Hijri calendar" view: events match
 * when their keys match, which is a different set every Gregorian year
 * because the Hijri year is about 11 days shorter. Null when the date is
 * not day-precise — a year-only event has no day to match.
 */
export function calendarDayKey(
  isoDate: string,
  precision: DatePrecision | undefined,
  calendar: AlternateCalendar,
): string | null {
  if ((precision ?? "day") !== "day") return null;
  const converted = convertDate(isoDate, "day", calendar);
  if (!converted?.parts.monthName || converted.parts.day === undefined)
    return null;
  return `${converted.parts.monthName} ${converted.parts.day}`;
}

/** Events (anything with a stored date) falling on an alternate-calendar day. */
export function eventsOnCalendarDay<
  T extends { date: string; datePrecision?: DatePrecision },
>(
  events: readonly T[],
  calendar: AlternateCalendar,
  monthName: string,
  day: number,
): T[] {
  const wanted = `${monthName} ${day}`;
  return events.filter(
    (event) =>
      calendarDayKey(event.date, event.datePrecision, calendar) === wanted,
  );
}

/**
 * Plan 60's counting slice: how many events each source calendar accounts
 * for. Events with no recorded source calendar count as Gregorian, which
 * is what every event on the map today is.
 */
export function countBySourceCalendar(
  events: readonly { sourceCalendar?: SourceCalendar }[],
): Record<SourceCalendar, number> {
  const counts: Record<SourceCalendar, number> = {
    gregorian: 0,
    julian: 0,
    hijri: 0,
    hebrew: 0,
    "chinese-lunar": 0,
  };
  for (const event of events) counts[event.sourceCalendar ?? "gregorian"] += 1;
  return counts;
}
