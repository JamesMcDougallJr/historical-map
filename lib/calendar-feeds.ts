// Calendar feeds (plan 80): history in the reader's own calendar.
//
// Pure RFC 5545 generation, no database, no React: every rule here is
// verifiable by scripts/verify-calendar-feeds.ts. The plan asked for a
// library (ical.js / ts-ics); this module is hand-rolled instead because
// the emitted subset is tiny (all-day VEVENTs, one yearly RRULE) and the
// correctness rules that actually bite -- CRLF, 75-octet folding, TEXT
// escaping, exclusive DTEND, stable UIDs -- are exactly what the verify
// script pins down. If timed events or timezones ever enter scope, that
// is the moment to adopt a library; all-day dates do not need one.
//
// Honesty rules, inherited from plans 28/58:
//   - Only day-precision events appear. A year-only, month, season, decade
//     or circa event has no month-day to recur on, and pinning it to
//     1 January would assert a day no source gave. Absent precision means
//     day (hand-curated events), matching the rest of the codebase.
//   - BCE events cannot appear: an iCalendar DATE holds years 0001-9999
//     and there is no year 0. They are excluded, never re-dated.
//   - A 29 February event recurs only in leap years (open question 152,
//     honest default): BYMONTHDAY=29 simply has no occurrence in other
//     years. We do not invent a 28 February or 1 March anniversary.
//   - Link-only sources (Britannica pattern, plan 28) stay link-only:
//     title plus link, never copied prose. In fact no event description
//     prose is copied into any calendar property for any source -- the
//     feed is a pointer to the map, not a copy of it. DESCRIPTION carries
//     the display date, the place, the source name and the link back.
//   - All-day only. Historical local times and timezones are unknowable,
//     so nothing here ever emits a timed event.

import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";

/** At most this many events per month-day in the subscription feed. */
export const MAX_EVENTS_PER_DAY = 10;

export const FEED_NAME = "Historical Map, On This Day";

/**
 * UID domain. Deliberately a fixed constant, never derived from the
 * request host or the configured site URL: a UID that changes when the
 * site moves domain (or between preview and production) duplicates every
 * event in every subscriber's calendar. `.invalid` is RFC 2606 reserved
 * and honest about there being no production domain in the repo yet; if
 * one is adopted before launch, change this once, before anyone
 * subscribes, and never again.
 */
export const UID_DOMAIN = "historical-map.invalid";

export interface CalendarDay {
  /** CE year, 1..9999 (the iCalendar DATE range). */
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface CalendarEntry {
  event: HistoricalEvent;
  location: HistoricalLocation;
  day: CalendarDay;
}

export interface CalendarOptions {
  /** Snapshot publish time; becomes DTSTAMP. Same snapshot, same bytes. */
  dtstamp: Date;
  /**
   * SEQUENCE for every VEVENT. Plan 37 version rows will supply a real
   * per-event sequence; until they exist this stays 0 and DTSTAMP (the
   * snapshot time) is what tells clients the feed moved.
   */
  sequence?: number;
  /** Absolute URL back to the map for one entry (its /events/<id> page). */
  urlFor: (entry: CalendarEntry) => string;
}

// ── Eligibility ─────────────────────────────────────────────────────────────

function isLeapYear(year: number): boolean {
  // Proleptic Gregorian, which is what an iCalendar DATE/RRULE means.
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1] ?? 0;
}

/**
 * The calendar day an event may occupy, or null if it has none: any
 * precision coarser than a day, a BCE or out-of-range year, an impossible
 * date (29 February in a non-leap year), or a date string that is not a
 * full YYYY-MM-DD. Never invents 1 January.
 */
export function calendarDayFor(event: HistoricalEvent): CalendarDay | null {
  const precision = event.datePrecision ?? "day";
  if (precision !== "day") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(event.date);
  if (!m) return null; // BCE ("-0044-03-15"), year-only, free text: no day
  const year = parseInt(m[1]!, 10);
  const month = parseInt(m[2]!, 10);
  const day = parseInt(m[3]!, 10);
  if (year < 1 || year > 9999) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** True for sources whose rows are link-only (plan 28, Britannica). */
export function isLinkOnly(event: HistoricalEvent): boolean {
  const haystack = `${event.sourceId ?? ""} ${event.source ?? ""}`.toLowerCase();
  return haystack.includes("britannica");
}

// ── The day set (plan 56's set, computed directly until plan 56 lands) ─────

/**
 * Top events per month-day, at most MAX_EVENTS_PER_DAY. Plan 56's ranking
 * (plan 46 bands) does not exist as code yet, so the order within a day
 * is chronological, then title, then id: fully deterministic across
 * rebuilds, and it invents no significance score the data does not carry.
 * Future-dated events never appear (the map is historical only, the same
 * rule lib/years.ts applies); `today` is the caller's as-of day.
 */
export function onThisDayEntries(
  locations: HistoricalLocation[],
  today: CalendarDay,
): CalendarEntry[] {
  const byMonthDay = new Map<string, CalendarEntry[]>();
  for (const location of locations) {
    for (const event of location.events) {
      const day = calendarDayFor(event);
      if (!day) continue;
      if (compareDays(day, today) > 0) continue;
      const key = `${day.month}-${day.day}`;
      const list = byMonthDay.get(key) ?? [];
      list.push({ event, location, day });
      byMonthDay.set(key, list);
    }
  }

  const entries: CalendarEntry[] = [];
  byMonthDay.forEach((list) => {
    list.sort(
      (a, b) =>
        compareDays(a.day, b.day) ||
        a.event.title.localeCompare(b.event.title) ||
        a.event.id.localeCompare(b.event.id),
    );
    entries.push(...list.slice(0, MAX_EVENTS_PER_DAY));
  });
  // Deterministic feed order: by month-day, then the within-day order.
  entries.sort(
    (a, b) =>
      a.day.month - b.day.month ||
      a.day.day - b.day.day ||
      compareDays(a.day, b.day) ||
      a.event.title.localeCompare(b.event.title) ||
      a.event.id.localeCompare(b.event.id),
  );
  return entries;
}

function compareDays(a: CalendarDay, b: CalendarDay): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

// ── RFC 5545 primitives ─────────────────────────────────────────────────────

/** TEXT escaping (RFC 5545 section 3.3.11): backslash, semicolon, comma, newline. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    // Remaining C0 controls (and DEL) have no place in a TEXT value.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

const utf8 = new TextEncoder();

function octetLength(value: string): number {
  return utf8.encode(value).length;
}

/**
 * Fold one logical line to physical lines of at most 75 octets
 * (RFC 5545 section 3.1), continuation lines starting with a single
 * space that counts toward the 75. Folding is by octet, not character:
 * a multibyte character is never split, and an escape pair (`\,`) is
 * never split across the fold either, so even a parser that unfolds
 * carelessly cannot corrupt the value.
 */
export function foldLine(line: string): string[] {
  if (octetLength(line) <= 75) return [line];
  const physical: string[] = [];
  let current = "";
  let currentOctets = 0;
  let limit = 75; // first line; continuations get 74 plus their space
  for (const char of line) {
    // Iterate code points, so surrogate pairs stay together.
    const charOctets = octetLength(char);
    if (currentOctets + charOctets > limit) {
      // Do not end a chunk on a lone escape backslash.
      let chunk = current;
      let carry = "";
      const trailingBackslashes = /\\+$/.exec(chunk)?.[0].length ?? 0;
      if (trailingBackslashes % 2 === 1) {
        chunk = chunk.slice(0, -1);
        carry = "\\";
      }
      physical.push(chunk);
      current = carry + char;
      currentOctets = octetLength(current);
      limit = 74;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }
  if (current) physical.push(current);
  return physical.map((chunk, i) => (i === 0 ? chunk : ` ${chunk}`));
}

/** Join logical lines into a document: folded, CRLF endings, final CRLF. */
export function renderCalendar(lines: string[]): string {
  return lines.flatMap(foldLine).join("\r\n") + "\r\n";
}

/** YYYYMMDD for a DATE value. */
export function formatDateValue(day: CalendarDay): string {
  const y = String(day.year).padStart(4, "0");
  const m = String(day.month).padStart(2, "0");
  const d = String(day.day).padStart(2, "0");
  return `${y}${m}${d}`;
}

/** The day after `day` -- DTEND is exclusive, so a one-day event ends here. */
export function nextDay(day: CalendarDay): CalendarDay {
  if (day.day < daysInMonth(day.year, day.month)) {
    return { ...day, day: day.day + 1 };
  }
  if (day.month < 12) return { year: day.year, month: day.month + 1, day: 1 };
  return { year: day.year + 1, month: 1, day: 1 };
}

/** UTC DATE-TIME for DTSTAMP: YYYYMMDDTHHMMSSZ. */
export function formatDtstamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * Deterministic UID from the event's stable internal id -- never its
 * title or slug, so a rename or re-publish updates the subscriber's
 * existing event instead of duplicating it.
 */
export function uidFor(eventId: string): string {
  return `hm-event-${eventId}@${UID_DOMAIN}`;
}

// ── VEVENT / VCALENDAR ──────────────────────────────────────────────────────

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "24 July 1847" -- the display date the DESCRIPTION leads with. */
export function displayDay(day: CalendarDay): string {
  return `${day.day} ${MONTH_NAMES[day.month - 1]} ${day.year}`;
}

/** SUMMARY: the short factual identifier, with its year for anniversaries. */
export function summaryFor(entry: CalendarEntry): string {
  return `${entry.event.title} (${entry.day.year})`;
}

function descriptionFor(entry: CalendarEntry, url: string): string {
  const lines = [
    `${displayDay(entry.day)} · ${entry.location.name}`,
    // Link-only rows contribute their link and nothing else; every other
    // row is held to the same pointer-only shape, so no source prose is
    // ever copied into the feed.
    entry.event.source ? `Source: ${entry.event.source}` : null,
    url,
  ].filter((line): line is string => Boolean(line));
  return lines.join("\n");
}

function veventLines(
  entry: CalendarEntry,
  options: CalendarOptions,
  recurring: boolean,
): string[] {
  const url = options.urlFor(entry);
  const lines = [
    "BEGIN:VEVENT",
    `UID:${uidFor(entry.event.id)}`,
    `DTSTAMP:${formatDtstamp(options.dtstamp)}`,
    `SEQUENCE:${options.sequence ?? 0}`,
    `DTSTART;VALUE=DATE:${formatDateValue(entry.day)}`,
    // Exclusive: the next day, even across month and year boundaries.
    `DTEND;VALUE=DATE:${formatDateValue(nextDay(entry.day))}`,
  ];
  if (recurring) {
    // Yearly on the month-day. A 29 February event therefore occurs only
    // in leap years -- the honest default, stated on /calendars.
    lines.push(
      `RRULE:FREQ=YEARLY;BYMONTH=${entry.day.month};BYMONTHDAY=${entry.day.day}`,
    );
  }
  lines.push(
    `SUMMARY:${escapeText(summaryFor(entry))}`,
    `DESCRIPTION:${escapeText(descriptionFor(entry, url))}`,
    `LOCATION:${escapeText(entry.location.name)}`,
    // URL is a URI value, not TEXT: no escaping, folding only.
    `URL:${url}`,
    // History must not block the reader's free/busy. No VALARM, no
    // ORGANIZER/ATTENDEE/STATUS: this is read-only history, not a meeting.
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  );
  return lines;
}

function calendarLines(
  name: string | null,
  events: string[][],
): string[] {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Historical Map//Calendar Feeds//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (name) {
    lines.push(
      `NAME:${escapeText(name)}`,
      `X-WR-CALNAME:${escapeText(name)}`,
      // Apple honors REFRESH-INTERVAL; X-PUBLISHED-TTL is Outlook's spelling.
      // Google polls subscribed calendars roughly daily regardless.
      "REFRESH-INTERVAL;VALUE=DURATION:PT12H",
      "X-PUBLISHED-TTL:PT12H",
    );
  }
  for (const event of events) lines.push(...event);
  lines.push("END:VCALENDAR");
  return lines;
}

/** The subscribe-once on-this-day feed: every entry recurs yearly. */
export function buildOnThisDayFeed(
  entries: CalendarEntry[],
  options: CalendarOptions,
): string {
  return renderCalendar(
    calendarLines(
      FEED_NAME,
      entries.map((entry) => veventLines(entry, options, true)),
    ),
  );
}

/** The single-event download: one VEVENT, no recurrence. */
export function buildSingleEventCalendar(
  entry: CalendarEntry,
  options: CalendarOptions,
): string {
  return renderCalendar(
    calendarLines(null, [veventLines(entry, options, false)]),
  );
}

// ── No-download deep links (same date, identifier and URL) ─────────────────

/** Google Calendar "render" URL pre-filling one all-day event. */
export function googleCalendarUrl(entry: CalendarEntry, url: string): string {
  const dates = `${formatDateValue(entry.day)}/${formatDateValue(nextDay(entry.day))}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: summaryFor(entry),
    dates,
    details: descriptionFor(entry, url),
    location: entry.location.name,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Outlook on the web deeplink pre-filling one all-day event. */
export function outlookCalendarUrl(entry: CalendarEntry, url: string): string {
  const iso = (day: CalendarDay) =>
    `${String(day.year).padStart(4, "0")}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: summaryFor(entry),
    startdt: iso(entry.day),
    enddt: iso(nextDay(entry.day)),
    allday: "true",
    body: descriptionFor(entry, url),
    location: entry.location.name,
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}
