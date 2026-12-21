// Event history (plan 77): the pure half.
//
// Diffs are computed at read time from two version rows, never stored, so
// a diff cannot drift from the rows it describes. Everything here is a
// pure function over snapshots and version rows; persistence lives in
// lib/event-history-store.ts and recording hooks in lib/server-storage.ts.
//
// Reader-facing rules from the plan, enforced here:
//   - old and new values are labelled in text ("was" / "now" in the UI),
//     never colour alone (plan 40);
//   - no author names, and the internal `origin` marker never leaves
//     through publicVersion();
//   - a link-only source stays link-only: the diff shows the stored
//     citation string, nothing is fetched to compare against.

import type {
  EventChangeClass,
  EventFieldChange,
  EventFieldName,
  EventSnapshot,
  EventVersion,
  EventVersionMeta,
  HistoricalEvent,
  HistoricalEventsData,
  HistoricalLocation,
} from "../app/map/types";
import { formatDate } from "../app/map/utils/date-utils";

/**
 * Plan 37 settle window: rapid re-publishes from one pipeline run inside
 * this window coalesce into one history entry. Seven days is plan 37's
 * starting value, not a constant to defend.
 */
export const SETTLE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Detail-page field order; the diff follows it so fields line up. */
export const FIELD_ORDER: EventFieldName[] = [
  "title",
  "date",
  "description",
  "place",
  "tags",
  "image",
  "source",
  "document",
];

export const FIELD_LABELS: Record<EventFieldName, string> = {
  title: "Title",
  date: "Date",
  description: "Description",
  place: "Place",
  tags: "Tags",
  image: "Image",
  source: "Source",
  document: "Source document",
};

export const CHANGE_CLASS_LABELS: Record<EventChangeClass, string> = {
  "first-publish": "First published",
  correction: "Correction",
  "source-update": "Source update",
  merge: "Merge",
  split: "Split",
  tombstone: "Removed",
  "re-publish": "Re-published",
};

/** Builds the stored snapshot for an event at a location. */
export function snapshotEvent(
  event: HistoricalEvent,
  location: Pick<HistoricalLocation, "id" | "name" | "coordinates">,
): EventSnapshot {
  const { groupIds: _derived, ...published } = event;
  // Drop undefined keys so the JSONB / JSON row holds only published facts.
  const clean = Object.fromEntries(
    Object.entries(published).filter(([, v]) => v !== undefined),
  ) as EventSnapshot["event"];
  return {
    event: clean,
    location: {
      id: location.id,
      name: location.name,
      coordinates: [location.coordinates[0], location.coordinates[1]],
    },
  };
}

function dateDisplay(snapshot: EventSnapshot): string {
  const { date, datePrecision, dateText } = snapshot.event;
  const precision =
    datePrecision && datePrecision !== "day" ? `, ${datePrecision} precision` : "";
  if (date.startsWith("-")) {
    // formatDate splits on "-" and cannot render a negative (BCE) year;
    // show the source wording or the exact stored ISO value instead.
    return `${dateText?.trim() || date} (${date}${precision})`;
  }
  return `${formatDate(date, datePrecision, dateText)} (${date}${precision})`;
}

function fieldValue(
  snapshot: EventSnapshot,
  field: EventFieldName,
): string | null {
  const e = snapshot.event;
  switch (field) {
    case "title":
      return e.title || null;
    case "date":
      return dateDisplay(snapshot);
    case "description":
      return e.description || null;
    case "place": {
      const [lon, lat] = snapshot.location.coordinates;
      return `${snapshot.location.name} (${lat}, ${lon})`;
    }
    case "tags":
      return e.tags?.length ? e.tags.join(", ") : null;
    case "image":
      return e.imageUrl ?? null;
    case "source": {
      const parts = [e.source, e.sourceId ? `source id: ${e.sourceId}` : null]
        .filter(Boolean)
        .join(" - ");
      return parts || null;
    }
    case "document": {
      const parts = [
        e.documentId ? `document ${e.documentId}` : null,
        e.anchor ?? null,
      ]
        .filter(Boolean)
        .join(", ");
      return parts || null;
    }
  }
}

export interface EventDiff {
  changes: EventFieldChange[];
  /** Fields identical in both versions, shown once on the page and
   *  omitted from the API response. */
  unchanged: Array<{ field: EventFieldName; label: string; value: string | null }>;
}

/** Field-by-field diff of two snapshots, in detail-page order. */
export function diffSnapshots(
  before: EventSnapshot,
  after: EventSnapshot,
): EventDiff {
  const changes: EventFieldChange[] = [];
  const unchanged: EventDiff["unchanged"] = [];
  for (const field of FIELD_ORDER) {
    const beforeValue = fieldValue(before, field);
    const afterValue = fieldValue(after, field);
    if (beforeValue === afterValue) {
      unchanged.push({ field, label: FIELD_LABELS[field], value: afterValue });
      continue;
    }
    const change: EventFieldChange = {
      field,
      label: FIELD_LABELS[field],
      before: beforeValue,
      after: afterValue,
    };
    if (field === "tags") {
      const beforeTags = new Set(before.event.tags ?? []);
      const afterTags = new Set(after.event.tags ?? []);
      change.added = Array.from(afterTags)
        .filter((t) => !beforeTags.has(t))
        .sort();
      change.removed = Array.from(beforeTags)
        .filter((t) => !afterTags.has(t))
        .sort();
    }
    changes.push(change);
  }
  return { changes, unchanged };
}

export function fieldsTouched(diff: EventDiff): EventFieldName[] {
  return diff.changes.map((c) => c.field);
}

/** Fields an event was first published with (its first-version badges). */
export function publishedFields(snapshot: EventSnapshot): EventFieldName[] {
  return FIELD_ORDER.filter((f) => fieldValue(snapshot, f) !== null);
}

/**
 * Rejects a blank reason before any mutation happens. A version with no
 * reason is a bug in the publish path (plan 77), so the caller hears
 * about it instead of the history quietly gaining a reasonless row.
 */
export function validateVersionMeta(meta?: EventVersionMeta): void {
  if (meta?.reason !== undefined && meta.reason.trim().length === 0) {
    throw new Error(
      "Event version reason must be a non-empty sentence; refusing to publish a reasonless version.",
    );
  }
}

/** Honest default reason when the publish path does not supply one. */
export function defaultReason(
  changeClass: EventChangeClass,
  touched: EventFieldName[],
): string {
  switch (changeClass) {
    case "first-publish":
      return "First published on the map.";
    case "tombstone":
      return "Removed from the map.";
    case "merge":
      return "Merged with another event.";
    case "split":
      return "Split from another event.";
    default: {
      const names = touched.map((f) => FIELD_LABELS[f].toLowerCase());
      return names.length
        ? `Updated: ${names.join(", ")} changed.`
        : "Re-published with no field changes.";
    }
  }
}

/**
 * The reader-facing projection of a version row: everything the history
 * page and API may show. `origin` (pipeline run) and the full snapshot
 * stay internal here; the snapshot is rendered only by the version
 * permalink, and internal consumers (plans 72, 76) read the row itself.
 */
export function publicVersion(version: EventVersion): {
  id: string;
  eventId: string;
  versionNumber: number;
  publishedAt: string;
  changeClass: EventChangeClass;
  changeClassLabel: string;
  reason: string;
  fieldsTouched: EventFieldName[];
  fieldLabels: string[];
  previousVersionId: string | null;
  relatedEventId: string | null;
  relatedEventTitle: string | null;
  sourceId: string | null;
  permalink: string;
  historyUrl: string;
} {
  return {
    id: version.id,
    eventId: version.eventId,
    versionNumber: version.versionNumber,
    publishedAt: version.publishedAt,
    changeClass: version.changeClass,
    changeClassLabel: CHANGE_CLASS_LABELS[version.changeClass],
    reason: version.reason,
    fieldsTouched: version.fieldsTouched,
    fieldLabels: version.fieldsTouched.map((f) => FIELD_LABELS[f]),
    previousVersionId: version.previousVersionId,
    relatedEventId: version.relatedEventId ?? null,
    relatedEventTitle: version.relatedEventTitle ?? null,
    sourceId: version.snapshot.event.sourceId ?? null,
    permalink: `/events/${version.eventId}?v=${version.id}`,
    historyUrl: `/events/${version.eventId}/history`,
  };
}

export interface CoalescedEntry {
  /** Newest version in the group; the entry renders as this version. */
  head: EventVersion;
  /** All versions in the group, newest first. Length 1 when ungrouped. */
  versions: EventVersion[];
}

/**
 * Groups consecutive versions from the same pipeline run, with the same
 * change class, each within the settle window of the next, into one
 * history entry (AnyDB's coalesce pattern, via plan 77). Input and
 * output are newest-first. Version ids stay distinct underneath, so
 * permalinks never break; only the list presentation groups them.
 * Versions with no origin never coalesce: without a run marker there is
 * no evidence they were one burst of saves.
 */
export function coalesceVersions(
  versionsNewestFirst: EventVersion[],
  settleWindowMs: number = SETTLE_WINDOW_MS,
): CoalescedEntry[] {
  const entries: CoalescedEntry[] = [];
  for (const version of versionsNewestFirst) {
    const current = entries[entries.length - 1];
    const previousInGroup = current?.versions[current.versions.length - 1];
    const canGroup =
      current !== undefined &&
      previousInGroup !== undefined &&
      version.origin !== undefined &&
      version.origin === current.head.origin &&
      version.changeClass === current.head.changeClass &&
      version.changeClass !== "first-publish" &&
      version.changeClass !== "tombstone" &&
      Math.abs(
        Date.parse(previousInGroup.publishedAt) -
          Date.parse(version.publishedAt),
      ) <= settleWindowMs;
    if (canGroup) current.versions.push(version);
    else entries.push({ head: version, versions: [version] });
  }
  return entries;
}

/**
 * True when the latest version is a recent change worth an "Updated
 * <date>" line next to the History link: within 30 days, and not the
 * first publish (plan 77).
 */
export function recentlyUpdated(
  latest: EventVersion | null,
  now: Date = new Date(),
): boolean {
  if (!latest || latest.versionNumber <= 1) return false;
  const age = now.getTime() - Date.parse(latest.publishedAt);
  return age >= 0 && age <= 30 * 24 * 60 * 60 * 1000;
}

/** Finds a currently published event and its location in a data blob. */
export function findEventInData(
  data: HistoricalEventsData,
  eventId: string,
): { event: HistoricalEvent; location: HistoricalLocation } | null {
  for (const location of data.locations) {
    const event = location.events.find((e) => e.id === eventId);
    if (event) return { event, location };
  }
  return null;
}
