// Classroom and educator mode (plan 70): pure lesson logic.
//
// Foundations the plan assumed do not exist yet: plan 52 collections with
// owner tokens, plan 41 journeys, and plan 31 shareable map state. The
// honest slice that needs none of them: the lesson itself travels in the
// link. A teacher link encodes the full lesson (stops, prompts, teacher
// notes, answer key); a student link encodes a stripped copy in which the
// teacher-only fields are absent, not merely hidden, so nothing a student
// can open, view-source, or edit in the URL can reveal them. Possession of
// the teacher link is the edit credential, the same shape as plan 52's
// owner token. There is no lessons table and no server copy: if the
// teacher loses the link, the lesson is gone, and the builder says so.
//
// Student answers are never part of a lesson and never leave the device
// (see app/classroom/components/StudentAnswers.tsx).
//
// Lesson content is references only: a stop names a published event id.
// Titles, dates, places and descriptions are resolved from the event store
// at render time, so a lesson can never invent or freeze event content,
// and a stop whose event was unpublished is reported, not silently kept.

import type {
  HistoricalEvent,
  HistoricalLocation,
} from "../app/map/types";

/** Newberry grade bands, per the plan. Metadata only, never validated. */
export const GRADE_BANDS = ["K-2", "3-5", "6-8", "9-12"] as const;
export type GradeBand = (typeof GRADE_BANDS)[number];

export const MAX_STOPS = 12;
export const MAX_TITLE = 120;
export const MAX_ESSENTIAL_QUESTION = 300;
export const MAX_SUBJECT = 80;
export const MAX_STANDARDS = 160;
export const MAX_PROMPT = 300;
export const MAX_TEACHER_NOTE = 500;
export const MAX_ANSWER_KEY = 500;
/** Encoded lessons longer than this are refused: links must survive being
 *  pasted into Google Classroom, printed, and typed from a board. */
export const MAX_ENCODED_LENGTH = 6000;

export interface LessonStop {
  /** Published event id. The only content a stop carries. */
  eventId: string;
  /** One prompt question, in the teacher's own words. May be empty. */
  prompt: string;
  /** Teacher-only. Absent (not empty) in a student encoding. */
  teacherNote?: string;
  /** Teacher-only. Absent (not empty) in a student encoding. */
  answerKey?: string;
}

export interface Lesson {
  title: string;
  essentialQuestion: string;
  gradeBand: GradeBand | "";
  subject: string;
  /** Free-text standards line, e.g. "C3 Framework D2.His.1.9-12". */
  standards: string;
  stops: LessonStop[];
}

/** True when the lesson carries any teacher-only field. */
export function hasTeacherFields(lesson: Lesson): boolean {
  return lesson.stops.some(
    (s) => s.teacherNote !== undefined || s.answerKey !== undefined,
  );
}

/**
 * The student copy: same stops, same prompts, teacher-only fields removed
 * outright. This is the privacy boundary of the whole feature, so it is a
 * pure function with a verifier, not a rendering condition.
 */
export function stripForStudent(lesson: Lesson): Lesson {
  return {
    ...lesson,
    stops: lesson.stops.map((s) => ({
      eventId: s.eventId,
      prompt: s.prompt,
    })),
  };
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Coerce untrusted input (a decoded link, builder state) into a Lesson, or
 * null when there is nothing usable. Unknown fields are dropped; teacher
 * fields survive only when present as strings, so a student encoding stays
 * stripped through a decode/encode round trip.
 */
export function sanitizeLesson(raw: unknown): Lesson | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const title = clip(r["title"], MAX_TITLE);
  if (!title) return null;
  const rawStops = Array.isArray(r["stops"]) ? r["stops"] : [];
  const stops: LessonStop[] = [];
  const seen = new Set<string>();
  for (const item of rawStops) {
    if (stops.length >= MAX_STOPS) break;
    if (typeof item !== "object" || item === null) continue;
    const s = item as Record<string, unknown>;
    const eventId = clip(s["eventId"], 200);
    if (!eventId || seen.has(eventId)) continue;
    seen.add(eventId);
    const stop: LessonStop = {
      eventId,
      prompt: clip(s["prompt"], MAX_PROMPT),
    };
    if (typeof s["teacherNote"] === "string")
      stop.teacherNote = clip(s["teacherNote"], MAX_TEACHER_NOTE);
    if (typeof s["answerKey"] === "string")
      stop.answerKey = clip(s["answerKey"], MAX_ANSWER_KEY);
    stops.push(stop);
  }
  if (stops.length === 0) return null;
  const gradeBand = GRADE_BANDS.includes(r["gradeBand"] as GradeBand)
    ? (r["gradeBand"] as GradeBand)
    : "";
  return {
    title,
    essentialQuestion: clip(r["essentialQuestion"], MAX_ESSENTIAL_QUESTION),
    gradeBand,
    subject: clip(r["subject"], MAX_SUBJECT),
    standards: clip(r["standards"], MAX_STANDARDS),
    stops,
  };
}

// ── Link encoding ─────────────────────────────────────────────────────────
// Versioned compact JSON, base64url. Short keys keep links pasteable.
// Encoding is not encryption: anyone holding a teacher link can read it,
// which is exactly the owner-token possession model. Student links are
// safe because the fields were never put in.

interface EncodedStop {
  e: string;
  p?: string;
  n?: string;
  a?: string;
}
interface EncodedLesson {
  v: 1;
  t: string;
  q?: string;
  g?: string;
  s?: string;
  std?: string;
  stops: EncodedStop[];
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeLesson(lesson: Lesson): string {
  const clean = sanitizeLesson(lesson);
  if (!clean) return "";
  const encoded: EncodedLesson = {
    v: 1,
    t: clean.title,
    stops: clean.stops.map((s) => {
      const stop: EncodedStop = { e: s.eventId };
      if (s.prompt) stop.p = s.prompt;
      if (s.teacherNote !== undefined) stop.n = s.teacherNote;
      if (s.answerKey !== undefined) stop.a = s.answerKey;
      return stop;
    }),
  };
  if (clean.essentialQuestion) encoded.q = clean.essentialQuestion;
  if (clean.gradeBand) encoded.g = clean.gradeBand;
  if (clean.subject) encoded.s = clean.subject;
  if (clean.standards) encoded.std = clean.standards;
  return toBase64Url(JSON.stringify(encoded));
}

export function decodeLesson(encoded: string | undefined): Lesson | null {
  if (!encoded || encoded.length > MAX_ENCODED_LENGTH) return null;
  const text = fromBase64Url(encoded);
  if (!text) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const r = parsed as Record<string, unknown>;
  if (r["v"] !== 1) return null;
  const rawStops = Array.isArray(r["stops"]) ? r["stops"] : [];
  return sanitizeLesson({
    title: r["t"],
    essentialQuestion: r["q"],
    gradeBand: r["g"],
    subject: r["s"],
    standards: r["std"],
    stops: rawStops.map((item) => {
      if (typeof item !== "object" || item === null) return item;
      const s = item as Record<string, unknown>;
      const stop: Record<string, unknown> = {
        eventId: s["e"],
        prompt: s["p"],
      };
      if (typeof s["n"] === "string") stop["teacherNote"] = s["n"];
      if (typeof s["a"] === "string") stop["answerKey"] = s["a"];
      return stop;
    }),
  });
}

/**
 * Stable short fingerprint of a lesson's student-visible content. Keys the
 * device-local answer storage, so two lessons never share answers and an
 * edited prompt starts fresh rather than inheriting an old answer.
 * FNV-1a; an identifier, not a security primitive.
 */
export function lessonFingerprint(lesson: Lesson): string {
  const text = encodeLesson(stripForStudent(lesson));
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

// ── Resolving stops against the published store ───────────────────────────

export interface ResolvedStop {
  /** 1-based position in the lesson, counting missing stops too. */
  number: number;
  stop: LessonStop;
  event: HistoricalEvent;
  location: HistoricalLocation;
}

export interface ResolvedLesson {
  lesson: Lesson;
  stops: ResolvedStop[];
  /** Event ids the lesson names that are no longer published. */
  missingEventIds: string[];
  /** Distinct sources behind the resolved stops (How-we-know). */
  sources: string[];
}

export function resolveLesson(
  lesson: Lesson,
  locations: HistoricalLocation[],
): ResolvedLesson {
  const byEventId = new Map<
    string,
    { event: HistoricalEvent; location: HistoricalLocation }
  >();
  for (const location of locations) {
    for (const event of location.events) {
      if (!byEventId.has(event.id)) byEventId.set(event.id, { event, location });
    }
  }
  const stops: ResolvedStop[] = [];
  const missingEventIds: string[] = [];
  lesson.stops.forEach((stop, i) => {
    const found = byEventId.get(stop.eventId);
    if (!found) {
      missingEventIds.push(stop.eventId);
      return;
    }
    stops.push({ number: i + 1, stop, ...found });
  });
  const sources = Array.from(
    new Set(
      stops
        .map((s) => s.event.source)
        .filter((s): s is string => Boolean(s)),
    ),
  ).sort();
  return { lesson, stops, missingEventIds, sources };
}

/** Locations carrying only the lesson's stops, for the lesson map. */
export function lessonMapLocations(
  resolved: ResolvedLesson,
): HistoricalLocation[] {
  const byLocation = new Map<string, HistoricalLocation>();
  for (const { event, location } of resolved.stops) {
    const existing = byLocation.get(location.id);
    if (existing) existing.events.push(event);
    else byLocation.set(location.id, { ...location, events: [event] });
  }
  return Array.from(byLocation.values());
}

// ── Worksheet locator ─────────────────────────────────────────────────────
// Plan 51 static map snapshots do not exist, and hotlinking a tile server
// into a printed worksheet fails on school wifi and in print. The worksheet
// instead carries a schematic locator: stop positions plotted relative to
// each other with coordinate labels, drawn as inline SVG so it prints in
// black and white with no network fetch. It is labelled a schematic, never
// presented as a map.

export interface LocatorPoint {
  number: number;
  /** 0-100 within the plot box. */
  x: number;
  y: number;
  label: string;
}

export function locatorPoints(
  resolved: ResolvedLesson,
): LocatorPoint[] {
  const stops = resolved.stops;
  if (stops.length === 0) return [];
  const lons = stops.map((s) => s.location.coordinates[0]);
  const lats = stops.map((s) => s.location.coordinates[1]);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  // Pad degenerate spans (one stop, or stops sharing a place) so points
  // land inside the box instead of on its edge.
  const lonSpan = maxLon - minLon || 1;
  const latSpan = maxLat - minLat || 1;
  const pad = 12;
  return stops.map((s) => ({
    number: s.number,
    x: pad + ((s.location.coordinates[0] - minLon) / lonSpan) * (100 - 2 * pad),
    y:
      100 -
      (pad + ((s.location.coordinates[1] - minLat) / latSpan) * (100 - 2 * pad)),
    label: s.location.name,
  }));
}

export function formatCoordinates([lon, lat]: [number, number]): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(3)}° ${ns}, ${Math.abs(lon).toFixed(3)}° ${ew}`;
}
