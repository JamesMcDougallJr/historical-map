// Event version history (plan 77): persistence for version rows.
//
// Two backends, chosen exactly as lib/server-storage.ts chooses them
// (lib/storage-backend.ts), so a preview visitor reads preview history and
// never reaches the database:
//   - Postgres (full access): the event_versions table, created by
//     the existing ensureSchema pattern in lib/postgres-storage.ts.
//   - JSON file (local dev): a sidecar file next to the map data file,
//     event-versions.json, append-only in practice. A sidecar rather
//     than a key inside map-data.json, so the seed file is never
//     rewritten by history recording and the curated seed events keep
//     their honest state: no sidecar, no versions, empty history.
//
// Recording happens in lib/server-storage.ts, the one layer every
// create/update path already passes through. Bulk seed/restore paths
// (writeData, scripts/seed-db.ts) deliberately bypass recording, the
// same way they bypass every other per-event side effect: events that
// arrive that way have no recorded history until they are next edited,
// and the history view says so instead of inventing a backdated
// first-publish row.

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  EventChangeClass,
  EventFieldName,
  EventSnapshot,
  EventVersion,
} from "../app/map/types";
import * as pg from "./postgres-storage";
import { usePostgres } from "./storage-backend";

/**
 * Sidecar path for the file backend. Read from the environment on every
 * call (unlike server-storage's module-level DATA_PATH) so tests and
 * verify scripts can point it at a temp directory.
 */
function versionsFilePath(): string {
  const configured = process.env["EVENT_VERSIONS_PATH"];
  if (configured) return configured;
  const dataPath =
    process.env["MAP_DATA_PATH"] ?? path.resolve("data/map-data.json");
  return path.join(path.dirname(dataPath), "event-versions.json");
}

interface VersionsFile {
  version: string;
  versions: EventVersion[];
}

function readVersionsFile(): EventVersion[] {
  try {
    const raw = fs.readFileSync(versionsFilePath(), "utf-8");
    const parsed = JSON.parse(raw) as VersionsFile;
    return Array.isArray(parsed.versions) ? parsed.versions : [];
  } catch {
    return [];
  }
}

/** Atomic write: tmp file, then rename, matching writeFileData. */
function writeVersionsFile(versions: EventVersion[]): void {
  const filePath = versionsFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const body: VersionsFile = { version: "1.0.0", versions };
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(body, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

export interface RecordVersionInput {
  eventId: string;
  snapshot: EventSnapshot;
  changeClass: EventChangeClass;
  /** One sentence, non-empty. Enforced here and by a Postgres check. */
  reason: string;
  fieldsTouched: EventFieldName[];
  relatedEventId?: string;
  relatedEventTitle?: string;
  origin?: string;
  /** Defaults to now; explicit only for tests and backfills that know
   *  the real publish time. Never used to backdate seed history. */
  publishedAt?: string;
}

/**
 * Appends one version row and returns it. This is the write half of the
 * plan 37/77 contract that plans 72 (webhooks fan out from new rows)
 * and 76 (verify-now re-executes against rows) build on: callers get
 * the full row back, including its assigned id and version number.
 */
export async function recordEventVersion(
  input: RecordVersionInput,
): Promise<EventVersion> {
  if (input.reason.trim().length === 0) {
    throw new Error(
      "Refusing to record a reasonless event version (plan 77).",
    );
  }
  const id = randomUUID();
  const publishedAt = input.publishedAt ?? new Date().toISOString();

  if (await usePostgres()) {
    return pg.insertEventVersion({ ...input, id, publishedAt });
  }

  const versions = readVersionsFile();
  const mine = versions
    .filter((v) => v.eventId === input.eventId)
    .sort((a, b) => a.versionNumber - b.versionNumber);
  const previous = mine[mine.length - 1];
  const version: EventVersion = {
    id,
    eventId: input.eventId,
    versionNumber: (previous?.versionNumber ?? 0) + 1,
    publishedAt,
    changeClass: input.changeClass,
    reason: input.reason,
    fieldsTouched: input.fieldsTouched,
    snapshot: input.snapshot,
    previousVersionId: previous?.id ?? null,
  };
  if (input.relatedEventId) version.relatedEventId = input.relatedEventId;
  if (input.relatedEventTitle)
    version.relatedEventTitle = input.relatedEventTitle;
  if (input.origin) version.origin = input.origin;
  versions.push(version);
  writeVersionsFile(versions);
  return version;
}

export interface VersionPage {
  /** Newest first. */
  versions: EventVersion[];
  /** Cursor for the next (older) page, or null when exhausted. */
  nextBefore: string | null;
}

/**
 * Newest-first version list, paginated at 20 with a ?before=<version-id>
 * cursor (plan 77). An event with no recorded versions returns an empty
 * list; that is the honest answer for seed and bulk-imported events.
 */
export async function listEventVersions(
  eventId: string,
  opts?: { before?: string; limit?: number },
): Promise<VersionPage> {
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 100);
  // Fetch one extra row to know whether an older page exists.
  let fetched: EventVersion[];
  if (await usePostgres()) {
    fetched = await pg.listEventVersions(eventId, {
      before: opts?.before,
      limit: limit + 1,
    });
  } else {
    const mine = readVersionsFile()
      .filter((v) => v.eventId === eventId)
      .sort((a, b) => b.versionNumber - a.versionNumber);
    let start = 0;
    if (opts?.before) {
      const idx = mine.findIndex((v) => v.id === opts.before);
      start = idx >= 0 ? idx + 1 : mine.length;
    }
    fetched = mine.slice(start, start + limit + 1);
  }
  const versions = fetched.slice(0, limit);
  const last = versions[versions.length - 1];
  return {
    versions,
    nextBefore: fetched.length > limit && last ? last.id : null,
  };
}

/** One version by id, or by its per-event number as a string ("3"). */
export async function getEventVersion(
  eventId: string,
  ref: string,
): Promise<EventVersion | null> {
  if (await usePostgres()) return pg.getEventVersion(eventId, ref);
  const asNumber = /^\d+$/.test(ref) ? Number(ref) : null;
  return (
    readVersionsFile().find(
      (v) =>
        v.eventId === eventId && (v.id === ref || v.versionNumber === asNumber),
    ) ?? null
  );
}

/** The newest recorded version, or null when history is empty. */
export async function latestEventVersion(
  eventId: string,
): Promise<EventVersion | null> {
  const page = await listEventVersions(eventId, { limit: 1 });
  return page.versions[0] ?? null;
}
