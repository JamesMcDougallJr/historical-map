/**
 * Date logic for deciding whether two records can describe one event.
 *
 * `events.date` is `date NOT NULL`, so every event stores a representative day
 * even when the source gave only a year ("1103" is stored as `1103-01-01`).
 * `date_precision` says how much of that day to believe, and every comparison
 * here goes through it: comparing stored days directly would call "1547" and
 * "2 December 1547" different, which is backwards (plan 11, gap 3).
 *
 * Two rules, deliberately of different strictness:
 *
 * - `datesCompatible` is the **wide** blocking filter: could these possibly be
 *   the same event? It lets adjacent years through, because a year-only date
 *   from one book and an exact date from another often straddle a new year.
 *   Pairs that pass it are only *candidates*.
 * - `datesOverlap` is the **strict** rule an automatic merge needs: the spans
 *   each date actually covers must overlap. "1845" and "1846" never overlap.
 */

type Coarse = "year" | "month" | "day";

const DAY_MS = 86_400_000;

function coarse(value: string | null | undefined): Coarse {
  // Older rows have no `date_precision`; treat them as the coarsest, so they
  // are compared generously rather than ruled out on a precision nobody knows.
  return value === "day" || value === "month" ? value : "year";
}

const RANK: Record<Coarse, number> = { year: 0, month: 1, day: 2 };

/** Days since the epoch for a `YYYY-MM-DD` (or longer ISO) string. */
export function dayNumber(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / DAY_MS);
}

/**
 * Could two events with these dates be the same event?
 *
 * The window is set by the **coarser** of the two precisions: a year-only date
 * (stored as `YYYY-01-01`) says nothing about the day, so an exact-date match
 * would miss "1850" against "1850-06-02". Year → same or adjacent calendar
 * year; month → within 45 days; day → within 14 days.
 */
export function datesCompatible(
  a: string,
  aPrecision: string | null | undefined,
  b: string,
  bPrecision: string | null | undefined,
): boolean {
  const pa = coarse(aPrecision);
  const pb = coarse(bPrecision);
  const coarser = RANK[pa] <= RANK[pb] ? pa : pb;

  if (coarser === "year") {
    return Math.abs(Number(a.slice(0, 4)) - Number(b.slice(0, 4))) <= 1;
  }
  const gap = Math.abs(dayNumber(a) - dayNumber(b));
  return gap <= (coarser === "month" ? 45 : 14);
}

/** Inclusive span of days, as day numbers. */
export interface DaySpan {
  start: number;
  end: number;
}

function yearSpan(fromYear: number, toYear: number): DaySpan {
  return {
    start: dayNumber(`${pad(fromYear)}-01-01`),
    end: dayNumber(`${pad(toYear)}-12-31`),
  };
}

function pad(year: number): string {
  // Date.parse wants four digits; years before 1000 are common here.
  return String(year).padStart(4, "0");
}

/**
 * The span of days a stored date actually claims, given its precision.
 *
 * - `day` → that day; `month` → that calendar month
 * - `season` → about six weeks either side of the stored day
 * - `year` (and unknown) → the calendar year
 * - `decade` → the stored year and the nine after it ("1860s" → 1860–1869)
 * - `circa` → two years either side
 */
export function daySpan(isoDate: string, precision: string | null | undefined): DaySpan {
  const day = dayNumber(isoDate);
  const year = Number(isoDate.slice(0, 4));
  switch (precision) {
    case "day":
      return { start: day, end: day };
    case "month": {
      const month = isoDate.slice(0, 7);
      const start = dayNumber(`${month}-01`);
      const next = new Date(`${month}-01T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      return { start, end: Math.floor(next.getTime() / DAY_MS) - 1 };
    }
    case "season":
      return { start: day - 46, end: day + 46 };
    case "decade":
      return yearSpan(year, year + 9);
    case "circa":
      return yearSpan(year - 2, year + 2);
    default:
      return yearSpan(year, year);
  }
}

/** Do the spans two dates claim overlap? The strict rule automatic merges need. */
export function datesOverlap(
  a: string,
  aPrecision: string | null | undefined,
  b: string,
  bPrecision: string | null | undefined,
): boolean {
  const x = daySpan(a, aPrecision);
  const y = daySpan(b, bPrecision);
  return x.start <= y.end && y.start <= x.end;
}
