// Event version history (plan 77, reading the plan 37 version rows).
//
// One append-only row per publish of an event: what the event said after
// that publish (a full snapshot, not only the changed fields), when it was
// published, which change class it was, and a one-sentence reason. The
// snapshot is full because two later plans materialize an event as of a
// version: plan 62 version permalinks render it, and plan 76 verify-now
// re-executes a stored query against it. Plan 72 webhooks fan out from
// these rows, so the shape here is a contract: fields are added, never
// renamed or removed, and a row is never updated or deleted once written.
//
// No author field, by design (plan 77): reader corrections are anonymous
// and the pipeline has no human author to name. `origin` is the internal
// pipeline-run marker used only to coalesce rapid re-publishes in the
// history list; it is stripped from every reader-facing response.

import type { HistoricalEvent } from "./events";

/** Plan 37 change classes, as shown to readers (plan 77). */
export type EventChangeClass =
  | "first-publish"
  | "correction"
  | "source-update"
  | "merge"
  | "split"
  | "tombstone"
  | "re-publish";

/**
 * The reader-facing fields a diff compares, in detail-page order. Fields
 * with no home in the event model yet (participants, confidence, hero
 * image licence) join this list when their plans land; until then they
 * are absent, never faked.
 */
export type EventFieldName =
  | "title"
  | "date"
  | "description"
  | "place"
  | "tags"
  | "image"
  | "source"
  | "document";

/**
 * The full state of one event at one version, including where it was
 * pinned. `event` omits derived fields (`groupIds` is computed at read
 * time, so pinning it would freeze a value that was never published).
 * Source text is stored exactly as published; a link-only source (for
 * example Britannica On This Day, plan 28) stays a link and a short
 * citation here, never copied page text.
 */
export interface EventSnapshot {
  event: Omit<HistoricalEvent, "groupIds">;
  location: {
    id: string;
    name: string;
    /** [longitude, latitude], as on HistoricalLocation. */
    coordinates: [number, number];
  };
}

/** One append-only version row. */
export interface EventVersion {
  /** Stable id, used in plan 62 permalinks: /events/<id>?v=<version id>. */
  id: string;
  eventId: string;
  /** Monotonic per event, starting at 1. Distinct even when the history
   *  list coalesces rapid re-publishes into one entry. */
  versionNumber: number;
  /** ISO 8601 timestamp of the publish that wrote this row. */
  publishedAt: string;
  changeClass: EventChangeClass;
  /** One sentence, written at publish time. Never empty: a reasonless
   *  version is a bug in the publish path, and the store rejects it. */
  reason: string;
  /** Fields whose published value changed in this version. For a first
   *  publish, the fields the event was published with. */
  fieldsTouched: EventFieldName[];
  snapshot: EventSnapshot;
  /** The version this one superseded, or null for the first recorded. */
  previousVersionId: string | null;
  /** For merge/split versions: the other event involved. */
  relatedEventId?: string;
  relatedEventTitle?: string;
  /** Internal pipeline-run marker for coalescing. Never reader-facing. */
  origin?: string;
}

/**
 * What a publish path may say about the version it is about to write.
 * Every field is optional because the storage layer can derive an honest
 * default (first publish, or a correction naming the fields that moved);
 * a caller that knows more (an approved correction, a merge) passes the
 * real class and reason instead.
 */
export interface EventVersionMeta {
  changeClass?: EventChangeClass;
  /** One sentence. If given it must be non-empty; the write is rejected
   *  before any mutation when it is blank. */
  reason?: string;
  relatedEventId?: string;
  relatedEventTitle?: string;
  /** Internal pipeline-run marker; see EventVersion.origin. */
  origin?: string;
}

/** One field that differs between two versions, labelled in text. */
export interface EventFieldChange {
  field: EventFieldName;
  label: string;
  /** Display value in the older version, or null when it had none. */
  before: string | null;
  /** Display value in the newer version, or null when it has none. */
  after: string | null;
  /** For list fields (tags): values present only in the newer version. */
  added?: string[];
  /** For list fields (tags): values present only in the older version. */
  removed?: string[];
}
