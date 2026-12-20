"use client";

// Dual dates on year pages (plan 75): the Gregorian date the map stores,
// with the same day read through the Hijri, Hebrew, and Chinese lunar
// calendars beside it. Conversion is lib/calendars.ts (Intl/ICU); this
// file is only the reader's preference and the rendering.
//
// The preference is device-local (localStorage), the same anonymous
// pattern as FollowButton: which calendars to show beside the Gregorian
// date, defaulting to all three — plan 75's dual-dates-everywhere design,
// with the toggle as the reader's way to quiet it. An event whose source
// dated it in a non-Gregorian calendar always shows the source's own
// wording first, whatever the preference: the source date is the fact and
// the Gregorian date is the conversion.

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  ALTERNATE_CALENDARS,
  CALENDAR_INFO,
  convertDate,
  type AlternateCalendar,
  type ConvertedDate,
} from "../../../lib/calendars";
import { formatDate } from "../../map/utils/date-utils";
import type {
  ConversionMethod,
  DatePrecision,
  SourceCalendar,
} from "../../map/types";

export type CalendarPreference = "gregorian" | "all" | AlternateCalendar;

const STORAGE_KEY = "historical-map:calendar-preference";
const DEFAULT_PREFERENCE: CalendarPreference = "all";

const CalendarPreferenceContext = createContext<{
  preference: CalendarPreference;
  setPreference: (next: CalendarPreference) => void;
}>({ preference: DEFAULT_PREFERENCE, setPreference: () => {} });

function isPreference(value: string | null): value is CalendarPreference {
  return (
    value === "gregorian" ||
    value === "all" ||
    (ALTERNATE_CALENDARS as readonly string[]).includes(value ?? "")
  );
}

export function CalendarPreferenceProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  // Server and first client render agree on the default; the stored
  // preference applies after mount, so hydration never mismatches.
  const [preference, setPreferenceState] =
    useState<CalendarPreference>(DEFAULT_PREFERENCE);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (isPreference(stored)) setPreferenceState(stored);
    } catch {
      // Storage unavailable (private mode): the default stands.
    }
  }, []);

  const setPreference = (next: CalendarPreference) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The toggle still works for this visit rather than pretending it saved.
    }
  };

  return (
    <CalendarPreferenceContext.Provider value={{ preference, setPreference }}>
      {children}
    </CalendarPreferenceContext.Provider>
  );
}

export function CalendarToggle(): JSX.Element {
  const { preference, setPreference } = useContext(CalendarPreferenceContext);
  return (
    <label className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
      Dates also in
      <select
        value={preference}
        onChange={(event) => {
          const next = event.target.value;
          if (isPreference(next)) setPreference(next);
        }}
        className="rounded-full border border-slate-300 bg-transparent px-3 py-1.5 text-sm font-medium text-slate-700 dark:border-slate-600 dark:text-slate-200"
      >
        <option value="all">Hijri, Hebrew, and Chinese lunar</option>
        <option value="hijri">Hijri</option>
        <option value="hebrew">Hebrew</option>
        <option value="chinese-lunar">Chinese lunar</option>
        <option value="gregorian">Gregorian only</option>
      </select>
    </label>
  );
}

function AlternateReading({
  converted,
}: {
  converted: ConvertedDate;
}): JSX.Element {
  // The Hijri variant is named inline — variants disagree by a day, so an
  // unnamed Hijri date is a claim without its method. A conversion that
  // is not plain calculated (approximate, proleptic) says so inline too;
  // the full caveat rides in the title.
  const qualifiers = [
    converted.calendar === "hijri" ? converted.variant : null,
    converted.confidence !== "calculated" ? converted.confidence : null,
  ].filter((q): q is string => q !== null);
  return (
    <span
      dir="auto"
      title={`${CALENDAR_INFO[converted.calendar].label} (${converted.variant}): ${converted.note}`}
      // Server ICU and browser ICU can legitimately differ by a day on a
      // converted date; that is the calendar data differing, not a bug to
      // warn about. The reader's browser reading wins after hydration.
      suppressHydrationWarning
    >
      {converted.display}
      {qualifiers.length > 0 && ` (${qualifiers.join(", ")})`}
    </span>
  );
}

export interface DualDateProps {
  date: string;
  datePrecision?: DatePrecision;
  dateText?: string;
  sourceCalendar?: SourceCalendar;
  sourceDateString?: string;
  conversionMethod?: ConversionMethod;
}

/**
 * One event's date line: Gregorian primary, alternate readings beside it
 * per the reader's preference — or the source's own non-Gregorian wording
 * first, with the Gregorian conversion after it, when the source dated
 * the event that way.
 */
export function DualDate(props: DualDateProps): JSX.Element {
  const { preference } = useContext(CalendarPreferenceContext);
  const gregorian = formatDate(props.date, props.datePrecision, props.dateText);
  const originalFirst =
    props.sourceCalendar !== undefined &&
    props.sourceCalendar !== "gregorian" &&
    props.sourceCalendar !== "julian" &&
    Boolean(props.sourceDateString?.trim());

  const wanted: AlternateCalendar[] =
    preference === "gregorian"
      ? []
      : preference === "all"
        ? [...ALTERNATE_CALENDARS]
        : [preference];
  const alternates = wanted
    // The source calendar is already shown verbatim; converting it again
    // would present our reading as if it were a second fact.
    .filter((calendar) => !originalFirst || calendar !== props.sourceCalendar)
    .map((calendar) => convertDate(props.date, props.datePrecision, calendar))
    .filter((converted): converted is ConvertedDate => converted !== null);

  return (
    <>
      {originalFirst ? (
        <>
          <span dir="auto">{props.sourceDateString}</span>
          {" / "}
          {gregorian}
        </>
      ) : (
        gregorian
      )}
      {alternates.length > 0 && (
        <span className="text-slate-400 dark:text-slate-500">
          {" · "}
          {alternates.map((converted, i) => (
            <span key={converted.calendar}>
              {i > 0 && " · "}
              <AlternateReading converted={converted} />
            </span>
          ))}
        </span>
      )}
    </>
  );
}
