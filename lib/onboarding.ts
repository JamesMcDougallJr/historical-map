// First-visit onboarding (plan 79): teach the map without a tour.
//
// The default tour length is zero. A bare first visit opens on a populated
// view derived from whatever is published (never a hardcoded curated
// event - the 44 curated events are slated for elimination), at most
// three just-in-time coach marks appear one at a time, empty states name
// the next action, and the five-step tour exists only when a reader asks
// for it. No accounts, no cookies, no permission prompts.
//
// Seen-state is one device-local store under the `hm-onboarding`
// localStorage key, shared by the map and the front-door pages, keyed by
// mark/tour id plus version: a materially new step (version bump) may
// re-show, a cosmetic copy edit (same version) must not. Dismissal is
// permanent. If storage is unavailable the caller degrades to no marks
// and no tour prompt; the smart default still opens populated.
//
// Foundations that do not exist yet, and the honest slice taken here:
// - plan 44 (analytics): counts are kept in this same device-local store
//   and never sent anywhere. The shape (first visits, first event open,
//   mark show/dismiss per id, tour start/complete/skip per step) is what
//   a plan 44 aggregate reporter would read; nothing is counted
//   server-side and no per-reader data leaves the device.
// - plan 47 (i18n): copy lives in one table keyed by locale with an
//   English fallback, so a missing translation shows English rather
//   than nothing. Only English exists today.
// - plan 41 (journeys) / plan 68 (search): the tour's journey step points
//   at Sequences (the EventGroups already in Layers) and its find step
//   points at the year pages, because those are the controls that exist.
//   A mark never points at an absent control.
//
// No React, no DOM: every rule here is verifiable by
// scripts/verify-onboarding.ts. Storage access is injected by the caller.

import type { HistoricalLocation } from "../app/map/types";
import {
  astroYearFromIso,
  compareIsoDates,
  decadeWindow,
  formatYear,
} from "./years";

/** The one seen-state store. Every surface reads and writes this key. */
export const ONBOARDING_STORAGE_KEY = "hm-onboarding";

/**
 * MapView's persisted camera (app/map/utils/storage.ts VIEW_KEY). A
 * reader who saved a default view has already chosen where the map
 * opens; the smart default must not override it. The verify script
 * asserts this string still matches storage.ts.
 */
export const MAP_VIEW_STORAGE_KEY = "map-view-settings";

/** Current store schema version. Bump only with a migration below. */
export const STORE_VERSION = 2;

// ── Copy (plan 47 slice: one table, English fallback) ───────────────────

export interface OnboardingCopy {
  marks: Record<CoachMarkId, string>;
  tourButton: string;
  skipTour: string;
  next: string;
  back: string;
  finish: string;
  dismiss: string;
  tipLabel: string;
}

const COPY: Record<string, OnboardingCopy> = {
  en: {
    marks: {
      // Coach-mark copy stays under 60 characters, one sentence, one
      // action, tied to a control the reader can see (plan 79).
      pin: "Tap a pin to open the events at that place.",
      timeline: "Open Layers, then Timeline, to filter by year.",
      sequence: "Sequences in Layers tell one story in order.",
    },
    tourButton: "Take the tour",
    skipTour: "Skip tour",
    next: "Next",
    back: "Back",
    finish: "Finish",
    dismiss: "Dismiss",
    tipLabel: "Tip",
  },
};

/**
 * Copy for a locale, falling back to English (plan 47's fallback chain,
 * minimal slice). "en-GB" resolves to "en"; an unknown locale gets
 * English rather than nothing.
 */
export function resolveCopy(locale: string | null | undefined): OnboardingCopy {
  if (locale) {
    const exact = COPY[locale.toLowerCase()];
    if (exact) return exact;
    const base = COPY[locale.toLowerCase().split("-")[0] ?? ""];
    if (base) return base;
  }
  return COPY["en"]!;
}

// ── Coach marks and tour config ─────────────────────────────────────────

export type CoachMarkId = "pin" | "timeline" | "sequence";

export interface CoachMark {
  id: CoachMarkId;
  /**
   * Bump only when the step materially changes and readers who dismissed
   * the old one should see the new one. Copy edits keep the version.
   */
  version: number;
  /** Where the control lives, in words - never colour alone. */
  anchorLabel: string;
}

/** At most three, in the order they become due. One on screen at a time. */
export const COACH_MARKS: readonly CoachMark[] = [
  { id: "pin", version: 1, anchorLabel: "Pins on the map" },
  { id: "timeline", version: 1, anchorLabel: "Layers button, bottom-right" },
  { id: "sequence", version: 1, anchorLabel: "Layers button, bottom-right" },
];

export const TOUR_ID = "tour";
export const TOUR_VERSION = 1;

export interface TourStep {
  id: "timeline" | "find" | "event" | "follow" | "journey";
  title: string;
  body: string;
  anchorLabel: string;
}

/**
 * The opt-in tour: at most five steps. Search (plan 68) and journeys
 * (plan 41) are not built, so "find" points at the year pages and
 * "journey" at Sequences - the controls that exist today. The final
 * step lands on a real published event (see deriveSmartDefault), so the
 * tour ends in the activation event, not on a completion screen.
 */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "timeline",
    title: "Filter by year",
    body: "Open Layers, then Timeline, to narrow the map to a span of years. Pins outside the span hide until you widen it again.",
    anchorLabel: "Layers button, bottom-right",
  },
  {
    id: "find",
    title: "Browse by year",
    body: "Year pages list published events in chronological order, with decade, century and millennium rollups for thinner years.",
    anchorLabel: "Years index, linked from every year page",
  },
  {
    id: "event",
    title: "Open an event",
    body: "Tap any pin to open the events at that place, with the date each source supports and where it came from.",
    anchorLabel: "Pins on the map",
  },
  {
    id: "follow",
    title: "Follow a period",
    body: "On a year page, Follow keeps that period on this device - no account, nothing to sign up for.",
    anchorLabel: "Follow button on a year page",
  },
  {
    id: "journey",
    title: "Follow a sequence",
    body: "Sequences in Layers pick out one story's events in order, so a narrative does not fight the rest of the map.",
    anchorLabel: "Layers button, bottom-right, then Sequences",
  },
];

// ── Seen-state store ────────────────────────────────────────────────────

export interface SeenEntry {
  /** Version of the mark/tour the reader saw. */
  version: number;
  dismissedAt: string;
  outcome: "dismissed" | "used" | "completed" | "skipped" | "expired";
}

/** Plan 44 slice: aggregate-shaped counts, device-local, never sent. */
export interface OnboardingCounts {
  firstVisits: number;
  firstEventOpens: number;
  markShows: Record<string, number>;
  markDismissals: Record<string, number>;
  tourStarts: number;
  tourCompletions: number;
  tourSkipsByStep: Record<string, number>;
}

export interface OnboardingStore {
  version: number;
  seen: Record<string, SeenEntry>;
  firstVisitAt: string | null;
  firstEventOpenedAt: string | null;
  counts: OnboardingCounts;
}

export function emptyStore(): OnboardingStore {
  return {
    version: STORE_VERSION,
    seen: {},
    firstVisitAt: null,
    firstEventOpenedAt: null,
    counts: {
      firstVisits: 0,
      firstEventOpens: 0,
      markShows: {},
      markDismissals: {},
      tourStarts: 0,
      tourCompletions: 0,
      tourSkipsByStep: {},
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSeenEntry(value: unknown): SeenEntry | null {
  // v1 shape: seen[id] was the bare version number.
  if (typeof value === "number" && Number.isFinite(value)) {
    return { version: value, dismissedAt: "", outcome: "dismissed" };
  }
  if (!isRecord(value)) return null;
  const version = value["version"];
  if (typeof version !== "number" || !Number.isFinite(version)) return null;
  const outcome = value["outcome"];
  return {
    version,
    dismissedAt:
      typeof value["dismissedAt"] === "string" ? value["dismissedAt"] : "",
    outcome:
      outcome === "used" ||
      outcome === "completed" ||
      outcome === "skipped" ||
      outcome === "expired"
        ? outcome
        : "dismissed",
  };
}

function parseCounts(value: unknown): OnboardingCounts {
  const counts = emptyStore().counts;
  if (!isRecord(value)) return counts;
  const num = (v: unknown): number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
  const numRecord = (v: unknown): Record<string, number> => {
    if (!isRecord(v)) return {};
    const out: Record<string, number> = {};
    for (const [k, entry] of Object.entries(v)) out[k] = num(entry);
    return out;
  };
  counts.firstVisits = num(value["firstVisits"]);
  counts.firstEventOpens = num(value["firstEventOpens"]);
  counts.markShows = numRecord(value["markShows"]);
  counts.markDismissals = numRecord(value["markDismissals"]);
  counts.tourStarts = num(value["tourStarts"]);
  counts.tourCompletions = num(value["tourCompletions"]);
  counts.tourSkipsByStep = numRecord(value["tourSkipsByStep"]);
  return counts;
}

/**
 * Parse whatever is in storage into the current store shape.
 *
 * Migrations, oldest first:
 * - v0: a flat `{ [id]: true }` map, or `{ seen: [id, ...] }`.
 * - v1: `{ version: 1, seen: { [id]: versionNumber } }`.
 * - v2: the current shape.
 * A future version's seen entries are still honoured (a reader who
 * dismissed a mark in a newer build must not see it again here), and
 * anything unparseable degrades to an empty store rather than throwing:
 * onboarding failure is silent and local.
 */
export function parseStore(raw: string | null | undefined): OnboardingStore {
  const store = emptyStore();
  if (!raw) return store;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return store;
  }
  if (!isRecord(parsed)) return store;

  const seenRaw = parsed["seen"];
  if (Array.isArray(seenRaw)) {
    // v0 list shape.
    for (const id of seenRaw) {
      if (typeof id === "string") {
        store.seen[id] = { version: 1, dismissedAt: "", outcome: "dismissed" };
      }
    }
    return store;
  }
  if (isRecord(seenRaw)) {
    for (const [id, entry] of Object.entries(seenRaw)) {
      const seen = parseSeenEntry(entry);
      if (seen) store.seen[id] = seen;
    }
  } else if (parsed["version"] === undefined) {
    // v0 flat shape: { [id]: true } with no version field.
    for (const [id, entry] of Object.entries(parsed)) {
      if (entry === true) {
        store.seen[id] = { version: 1, dismissedAt: "", outcome: "dismissed" };
      }
    }
    return store;
  }

  store.firstVisitAt =
    typeof parsed["firstVisitAt"] === "string" ? parsed["firstVisitAt"] : null;
  store.firstEventOpenedAt =
    typeof parsed["firstEventOpenedAt"] === "string"
      ? parsed["firstEventOpenedAt"]
      : null;
  store.counts = parseCounts(parsed["counts"]);
  return store;
}

export function serializeStore(store: OnboardingStore): string {
  return JSON.stringify({ ...store, version: STORE_VERSION });
}

/** Minimal storage surface, so callers can inject localStorage or a fake. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Read the store; null means storage is unavailable (degrade silently). */
export function readStore(
  storage: KeyValueStorage | null | undefined,
): OnboardingStore | null {
  if (!storage) return null;
  try {
    return parseStore(storage.getItem(ONBOARDING_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Write the store; false means storage refused (private mode, full). */
export function writeStore(
  storage: KeyValueStorage | null | undefined,
  store: OnboardingStore,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, serializeStore(store));
    return true;
  } catch {
    return false;
  }
}

// ── Store transitions (pure; the caller persists the result) ────────────

function bump(
  record: Record<string, number>,
  key: string,
): Record<string, number> {
  return { ...record, [key]: (record[key] ?? 0) + 1 };
}

/** Record the first visit once. Later visits return the store unchanged. */
export function recordFirstVisit(
  store: OnboardingStore,
  nowIso: string,
): OnboardingStore {
  if (store.firstVisitAt) return store;
  return {
    ...store,
    firstVisitAt: nowIso,
    counts: { ...store.counts, firstVisits: store.counts.firstVisits + 1 },
  };
}

export function isFirstVisit(store: OnboardingStore): boolean {
  return store.firstVisitAt === null;
}

/**
 * The activation event: the first event opened. Counted once; also
 * dismisses the pin mark as "used", because the reader just did the
 * thing it teaches.
 */
export function recordFirstEventOpened(
  store: OnboardingStore,
  nowIso: string,
): OnboardingStore {
  const pin = COACH_MARKS.find((m) => m.id === "pin")!;
  const seen =
    store.seen["pin"] && store.seen["pin"].version >= pin.version
      ? store.seen
      : {
          ...store.seen,
          pin: {
            version: pin.version,
            dismissedAt: nowIso,
            outcome: "used" as const,
          },
        };
  if (store.firstEventOpenedAt) return { ...store, seen };
  return {
    ...store,
    seen,
    firstEventOpenedAt: nowIso,
    counts: {
      ...store.counts,
      firstEventOpens: store.counts.firstEventOpens + 1,
    },
  };
}

export function recordMarkShown(
  store: OnboardingStore,
  id: CoachMarkId,
): OnboardingStore {
  return {
    ...store,
    counts: { ...store.counts, markShows: bump(store.counts.markShows, id) },
  };
}

/** Dismissal is permanent for this version of the mark. */
export function dismissMark(
  store: OnboardingStore,
  id: CoachMarkId,
  outcome: SeenEntry["outcome"],
  nowIso: string,
): OnboardingStore {
  const mark = COACH_MARKS.find((m) => m.id === id)!;
  return {
    ...store,
    seen: {
      ...store.seen,
      [id]: { version: mark.version, dismissedAt: nowIso, outcome },
    },
    counts: {
      ...store.counts,
      markDismissals: bump(store.counts.markDismissals, id),
    },
  };
}

export function recordTourStart(store: OnboardingStore): OnboardingStore {
  return {
    ...store,
    counts: { ...store.counts, tourStarts: store.counts.tourStarts + 1 },
  };
}

export function recordTourEnd(
  store: OnboardingStore,
  outcome: "completed" | "skipped",
  stepIndex: number,
  nowIso: string,
): OnboardingStore {
  const counts =
    outcome === "completed"
      ? { ...store.counts, tourCompletions: store.counts.tourCompletions + 1 }
      : {
          ...store.counts,
          tourSkipsByStep: bump(
            store.counts.tourSkipsByStep,
            String(stepIndex),
          ),
        };
  return {
    ...store,
    counts,
    seen: {
      ...store.seen,
      [TOUR_ID]: { version: TOUR_VERSION, dismissedAt: nowIso, outcome },
    },
  };
}

// ── Coach-mark eligibility ──────────────────────────────────────────────

export interface MarkContext {
  /** Published events are on the map to point at. */
  hasEvents: boolean;
  /** At least one non-empty sequence exists in Layers. */
  hasSequences: boolean;
  /** The opt-in tour is running; marks stand down. */
  tourActive: boolean;
}

/**
 * The one mark due now, or null. Rules:
 * - one at a time, in COACH_MARKS order;
 * - a mark seen at its current version never re-shows; a version bump
 *   (materially new step) makes it due again;
 * - never point at an absent control: no events, no pin mark; no
 *   sequences, no sequence mark;
 * - just-in-time: the pin mark teaches the first action, the timeline
 *   mark waits until the pin mark is done, the sequence mark waits for
 *   the timeline mark. Each concept arrives when the reader reaches it,
 *   not in a pre-use overview.
 */
export function dueCoachMark(
  store: OnboardingStore,
  context: MarkContext,
): CoachMark | null {
  if (context.tourActive || !context.hasEvents) return null;
  for (const mark of COACH_MARKS) {
    const seen = store.seen[mark.id];
    if (seen && seen.version >= mark.version) continue;
    if (mark.id === "sequence" && !context.hasSequences) return null;
    return mark;
  }
  return null;
}

// ── Bare arrival ────────────────────────────────────────────────────────

/**
 * A bare arrival carries no destination: no share state, no refresh
 * key, no tour request. Marketing params (utm_*) carry no destination
 * either. Anything else means the reader arrived somewhere on purpose
 * and keeps that destination - the smart default does not apply.
 */
export function isBareArrival(search: string): boolean {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  let bare = true;
  params.forEach((_value, key) => {
    if (!key.startsWith("utm_")) bare = false;
  });
  return bare;
}

/** True when the reader asked for the tour (front-door button). */
export function isTourRequested(search: string): boolean {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  return params.get("tour") === "1";
}

// ── Smart default: a populated first landing ────────────────────────────

export interface SmartDefault {
  /** Camera for the first landing. */
  view: { center: [number, number]; zoom: number };
  /** Busiest published decade, e.g. "1860s". */
  decadeLabel: string;
  decadeHref: string;
  /** Published events in that decade. */
  eventCount: number;
  /** Place with the most events in that decade. */
  placeName: string;
  /** A real published event there - the tour's final landing. */
  eventTitle: string;
  eventYearLabel: string;
}

/**
 * Derive the first landing from published data: the busiest decade
 * (plan 60 coverage in spirit - chosen from what is published, never a
 * thin window and never a hardcoded curated event), centred on its
 * events weighted by place. Future-dated events never count, matching
 * the year pages. Ties break deterministically: more distinct places,
 * then the earlier decade. Returns null when nothing is published, so
 * the caller shows the teaching empty state instead of inventing a
 * landing.
 */
export function deriveSmartDefault(
  locations: HistoricalLocation[],
  todayIso: string,
): SmartDefault | null {
  const todayYear = astroYearFromIso(todayIso) ?? Number.MAX_SAFE_INTEGER;

  interface DecadeBucket {
    startYear: number;
    eventCount: number;
    placeIds: Set<string>;
    byPlace: Map<string, { name: string; count: number }>;
    weightedLon: number;
    weightedLat: number;
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  }
  const buckets = new Map<number, DecadeBucket>();
  // Representative event per (decade, place): earliest in the busiest
  // year of that decade at that place, resolved after the winner is
  // known so the choice stays a published row.
  const eventsByDecadePlace = new Map<
    string,
    { title: string; year: number; date: string }[]
  >();

  for (const location of locations) {
    const [lon, lat] = location.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    for (const event of location.events) {
      const year = astroYearFromIso(event.date);
      if (year === null || year > todayYear) continue;
      const decade = decadeWindow(year);
      let bucket = buckets.get(decade.startYear);
      if (!bucket) {
        bucket = {
          startYear: decade.startYear,
          eventCount: 0,
          placeIds: new Set(),
          byPlace: new Map(),
          weightedLon: 0,
          weightedLat: 0,
          minLon: lon,
          maxLon: lon,
          minLat: lat,
          maxLat: lat,
        };
        buckets.set(decade.startYear, bucket);
      }
      bucket.eventCount += 1;
      bucket.placeIds.add(location.id);
      const place = bucket.byPlace.get(location.id) ?? {
        name: location.name,
        count: 0,
      };
      place.count += 1;
      bucket.byPlace.set(location.id, place);
      bucket.weightedLon += lon;
      bucket.weightedLat += lat;
      bucket.minLon = Math.min(bucket.minLon, lon);
      bucket.maxLon = Math.max(bucket.maxLon, lon);
      bucket.minLat = Math.min(bucket.minLat, lat);
      bucket.maxLat = Math.max(bucket.maxLat, lat);

      const key = `${decade.startYear}:${location.id}`;
      const list = eventsByDecadePlace.get(key) ?? [];
      list.push({ title: event.title, year, date: event.date });
      eventsByDecadePlace.set(key, list);
    }
  }

  const ranked = Array.from(buckets.values()).sort(
    (a, b) =>
      b.eventCount - a.eventCount ||
      b.placeIds.size - a.placeIds.size ||
      a.startYear - b.startYear,
  );
  const winner = ranked[0];
  if (!winner) return null;

  const topPlace = Array.from(winner.byPlace.entries()).sort(
    (a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name),
  )[0]!;
  const placeEvents = (
    eventsByDecadePlace.get(`${winner.startYear}:${topPlace[0]}`) ?? []
  ).sort(
    (a, b) => compareIsoDates(a.date, b.date) || a.title.localeCompare(b.title),
  );
  const representative = placeEvents[0];
  if (!representative) return null;

  // Zoom from the decade's spread: a tight cluster opens closer, a
  // continent-wide decade stays wide. Clamped so the landing is always
  // populated but never a single rooftop.
  const spread = Math.max(
    winner.maxLon - winner.minLon,
    winner.maxLat - winner.minLat,
  );
  const zoom =
    spread <= 2 ? 7 : spread <= 8 ? 6 : spread <= 25 ? 5 : spread <= 70 ? 4 : 3;

  const decade = decadeWindow(winner.startYear);
  return {
    view: {
      center: [
        winner.weightedLon / winner.eventCount,
        winner.weightedLat / winner.eventCount,
      ],
      zoom,
    },
    decadeLabel: decade.label,
    decadeHref: decade.href,
    eventCount: winner.eventCount,
    placeName: topPlace[1].name,
    eventTitle: representative.title,
    eventYearLabel: formatYear(representative.year),
  };
}
