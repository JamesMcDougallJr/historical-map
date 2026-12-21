// Historical Events Types

import type { ConversionMethod, DatePrecision, SourceCalendar } from "./dates";

export interface HistoricalEvent {
  id: string;
  title: string;
  description: string;
  date: string; // ISO 8601: "1869-05-10"
  /**
   * How much of `date` the source actually supports.
   *
   * `events.date` is `date NOT NULL`, so a year-only event is stored as
   * `1103-01-01` — a representative day, not a claim. Without this field the
   * UI cannot tell that apart from a genuine 1 January and renders
   * "January 1, 1103", inventing a precision no source ever gave. Absent means
   * day precision, which is the right default for hand-curated events.
   */
  datePrecision?: DatePrecision;
  /** The date exactly as the source worded it, e.g. "Spring 1847". */
  dateText?: string;
  /**
   * The calendar the source dated the event in (plan 75). `date` holds
   * the converted Gregorian day; when this is not Gregorian, the source's
   * date is the fact and `date` is the conversion, and display shows the
   * original first. Absent means Gregorian.
   */
  sourceCalendar?: SourceCalendar;
  /** The source date verbatim, e.g. "2 Ramadan 1447", "15 Nisan 5786". */
  sourceDateString?: string;
  /** How `sourceDateString` was converted to `date`; "none" if it was not. */
  conversionMethod?: ConversionMethod;
  imageUrl?: string;
  tags?: string[];
  /** Free-text citation for this specific event, e.g. a page reference. */
  source?: string;
  /** EventSource.id — which publisher this event came from. */
  sourceId?: string;
  /** `ingest_documents.id` — which document asserted this event, if ingested. */
  documentId?: string;
  /** Page/segment within that document, e.g. `"p.43"`. See `/api/events/:id/source`. */
  anchor?: string;
  /** Derived: which EventGroups list this event's id. Never written directly — storage layers populate it by scanning `memberEventIds`. */
  groupIds?: string[];
  /**
   * When this event was first published to the map (ISO 8601), stamped once
   * at first write by the server storage layer (plan 73). A correction,
   * merge or re-publish never moves it: "new" means first published only.
   *
   * Absent or null means unknown — the event predates publish tracking
   * (the curated seed events, anything seeded before this field existed).
   * Unknown is never backfilled from a file-level date: an event with no
   * publishedAt is simply never shown as new. The plan 37 version log is
   * the eventual durable source; this field is its minimal honest slice.
   */
  publishedAt?: string | null;
}

/**
 * A named, orderable, nestable sequence of events — e.g. "Mountain Meadows
 * Massacre" grouping its constituent sub-events. Membership is many-to-many
 * (an event can belong to several groups) and order is just array order:
 * `memberEventIds` IS the narrative order, with no separate sequence field.
 * Reordering means replacing the whole array in one write, never editing it
 * in place.
 */
export interface EventGroup {
  id: string;
  title: string;
  description?: string;
  /** Parent group id, for nesting. Undefined means top-level. */
  parentGroupId?: string;
  /** Canonical (post-fusion) event ids, in narrative order. */
  memberEventIds: string[];
}

/**
 * A publisher of events — one organisation or dataset, e.g. the Utah Historical
 * Society. Events are grouped by source, and each source surfaces as its own
 * toggleable layer on the map.
 *
 * Distinct from EventLayer, which describes how a source's events are *served*.
 */
export interface EventSource {
  id: string;
  name: string;
  description?: string;
  homepageUrl?: string;
  /** Rendered while this source's layer is visible. */
  attribution?: string;
  /** Pin colour, so layers are visually distinguishable. */
  color?: string;
  /**
   * Distinct locations and total events published under this source. Only the
   * Postgres store fills these. A tiled (MVT) layer streams pins per tile and has
   * no total of its own, so the map's "N locations, M events" chip and the score
   * badge's denominator read these instead — without them both showed 0.
   */
  locationCount?: number;
  eventCount?: number;
}

export interface HistoricalLocation {
  id: string;
  name: string;
  coordinates: [number, number]; // [longitude, latitude]
  events: HistoricalEvent[];
}

export interface HistoricalEventsData {
  version: string;
  lastUpdated: string;
  locations: HistoricalLocation[];
  sources?: EventSource[];
  groups?: EventGroup[];
}

/**
 * An event as it comes back from a parser or an LLM extraction pass — before
 * it has been geocoded, deduplicated, or assigned to a `HistoricalLocation`.
 * The web import flow (`/map/import`) and the `extract` worker both produce
 * this shape, which is why it lives here rather than in either one.
 */
export interface ParsedEvent {
  id: string;
  title: string;
  description: string;
  date: string;
  confidence: number; // 0-1, for AI parsing quality
  sourceText: string; // Original text snippet
}
