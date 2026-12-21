// Server-side storage for map data — used by the MCP server and API routes.
// API mirrors app/map/utils/storage.ts (browser), but async, because the
// Postgres backend below cannot be synchronous.
//
// Two backends, chosen by whether POSTGRES_URL is set (and, once Auth0 login
// is configured, by whether this request has full access):
//   - Postgres  (deployed): the source of truth, survives serverless restarts
//   - JSON file (local dev / stdio MCP): data/map-data.json, no infra needed
//
// Seed Postgres from the JSON file with `npm run seed:db`.

import fs from "node:fs";
import path from "node:path";
import type {
  EventChangeClass,
  EventGroup,
  EventSnapshot,
  EventSource,
  EventVersionMeta,
  HistoricalEventsData,
  HistoricalEvent,
  HistoricalLocation,
} from "../app/map/types";
import {
  eventYear,
  type EventQuery,
  type EventSearchResult,
} from "../app/map/utils/event-query";
import * as pg from "./postgres-storage";
import { usePostgres } from "./storage-backend";
import {
  defaultReason,
  diffSnapshots,
  fieldsTouched,
  publishedFields,
  snapshotEvent,
  validateVersionMeta,
} from "./event-history";
import { recordEventVersion } from "./event-history-store";

const DATA_PATH =
  process.env["MAP_DATA_PATH"] ?? path.resolve("data/map-data.json");

const DEFAULT_DATA: HistoricalEventsData = {
  version: "1.0.0",
  lastUpdated: new Date().toISOString(),
  locations: [],
};

// ── Event version recording (plan 77) ───────────────────────────────────────
//
// Every event create/update/delete that passes through this layer appends
// a version row (see lib/event-history-store.ts for the contract plans 72
// and 76 build on). Callers may pass EventVersionMeta to supply the real
// change class and one-sentence reason (an approved correction, a merge);
// without it an honest default is derived from what actually changed.
// A write that changes no published field records nothing, so the history
// never fills with no-op rows. Bulk paths (writeData here, seed-db
// against Postgres directly) bypass recording on purpose: seed and
// restored events have empty history until next edited, never a
// fabricated backdated first-publish row.

/** One currently published event with its location, or null. */
export async function getEventWithLocation(
  eventId: string,
): Promise<{ event: HistoricalEvent; location: HistoricalLocation } | null> {
  if (await usePostgres()) return pg.getEventWithLocation(eventId);
  for (const location of readFileData().locations) {
    const event = location.events.find((e) => e.id === eventId);
    if (event) return { event, location };
  }
  return null;
}

async function snapshotBefore(
  eventId: string,
): Promise<EventSnapshot | null> {
  const found = await getEventWithLocation(eventId);
  return found ? snapshotEvent(found.event, found.location) : null;
}

/**
 * Records one publish. `before` is the pre-write snapshot (null for a
 * first publish); `after` is what is now published (for a tombstone, the
 * last published snapshot). Skips no-op writes unless the class itself
 * is the news (merge, split, tombstone).
 */
async function recordPublish(
  before: EventSnapshot | null,
  after: EventSnapshot,
  meta: EventVersionMeta | undefined,
  defaultClass: EventChangeClass,
): Promise<void> {
  const changeClass = meta?.changeClass ?? defaultClass;
  const touched = before
    ? fieldsTouched(diffSnapshots(before, after))
    : publishedFields(after);
  const classIsNews =
    changeClass === "merge" ||
    changeClass === "split" ||
    changeClass === "tombstone";
  if (before && touched.length === 0 && !classIsNews) return;
  await recordEventVersion({
    eventId: after.event.id,
    snapshot: after,
    changeClass,
    reason: meta?.reason?.trim() || defaultReason(changeClass, touched),
    fieldsTouched: touched,
    relatedEventId: meta?.relatedEventId,
    relatedEventTitle: meta?.relatedEventTitle,
    origin: meta?.origin,
  });
}

// ── JSON file backend ───────────────────────────────────────────────────────

function readFileData(): HistoricalEventsData {
  try {
    const raw = fs.readFileSync(DATA_PATH, "utf-8");
    return JSON.parse(raw) as HistoricalEventsData;
  } catch {
    return { ...DEFAULT_DATA, lastUpdated: new Date().toISOString() };
  }
}

/** Atomic write: tmp file → rename, prevents corrupt reads. */
function writeFileData(data: HistoricalEventsData): void {
  const toWrite: HistoricalEventsData = {
    ...data,
    lastUpdated: new Date().toISOString(),
  };
  const json = JSON.stringify(toWrite, null, 2);
  const tmp = DATA_PATH + ".tmp";
  fs.writeFileSync(tmp, json, "utf-8");
  fs.renameSync(tmp, DATA_PATH);
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Derived/denormalized: sets `event.groupIds` from whichever groups list the
 * event's id, so plain reads (not just `searchEvents`) can show it. Mirrors
 * what `assemble()` does for the Postgres backend — never written directly.
 */
function attachGroupIds(data: HistoricalEventsData): HistoricalEventsData {
  const groups = data.groups ?? [];
  if (groups.length === 0) return data;

  const groupIdsByEvent = new Map<string, string[]>();
  for (const g of groups) {
    for (const eventId of g.memberEventIds) {
      const existing = groupIdsByEvent.get(eventId);
      if (existing) existing.push(g.id);
      else groupIdsByEvent.set(eventId, [g.id]);
    }
  }
  if (groupIdsByEvent.size === 0) return data;

  return {
    ...data,
    locations: data.locations.map((location) => ({
      ...location,
      events: location.events.map((event) => {
        const groupIds = groupIdsByEvent.get(event.id);
        return groupIds ? { ...event, groupIds } : event;
      }),
    })),
  };
}

/**
 * First-publish stamping (plan 73). An event id the store already holds
 * keeps whatever publishedAt it had — including none — so a correction or
 * re-publish never becomes "new". A genuinely new id with no valid
 * publishedAt is stamped now; a caller-supplied valid timestamp is kept
 * (an explicit backfill assertion, not something we invent).
 *
 * This lives in the server layer, not in postgres-storage's insertEvent,
 * on purpose: scripts/seed-db.ts calls the Postgres upsert directly, so
 * seeding the curated 44 never stamps them as newly published.
 */
function stampFirstPublish(
  events: HistoricalEvent[],
  existingPublishedById: Map<string, string | null | undefined>,
  nowIso: string,
): HistoricalEvent[] {
  return events.map((event) => {
    if (existingPublishedById.has(event.id)) {
      return { ...event, publishedAt: existingPublishedById.get(event.id) };
    }
    if (event.publishedAt && Number.isFinite(Date.parse(event.publishedAt))) {
      return event;
    }
    return { ...event, publishedAt: nowIso };
  });
}

function publishedById(
  locations: HistoricalLocation[],
): Map<string, string | null | undefined> {
  const map = new Map<string, string | null | undefined>();
  for (const location of locations)
    for (const event of location.events) map.set(event.id, event.publishedAt);
  return map;
}

export async function readData(): Promise<HistoricalEventsData> {
  return (await usePostgres()) ? pg.readData() : attachGroupIds(readFileData());
}

/**
 * Bulk replace (seed / restore). Deliberately records no event versions:
 * see the version-recording note above.
 */
export async function writeData(data: HistoricalEventsData): Promise<void> {
  const nowIso = new Date().toISOString();
  if (await usePostgres()) {
    // Existing rows are ON CONFLICT DO NOTHING in Postgres, so their
    // first-publish stamp survives; only new ids take the stamp below.
    return pg.writeData({
      ...data,
      locations: data.locations.map((loc) => ({
        ...loc,
        events: stampFirstPublish(loc.events, new Map(), nowIso),
      })),
    });
  }
  const existing = publishedById(readFileData().locations);
  writeFileData({
    ...data,
    locations: data.locations.map((loc) => ({
      ...loc,
      events: stampFirstPublish(loc.events, existing, nowIso),
    })),
  });
}

export async function getLocations(): Promise<HistoricalLocation[]> {
  return (await readData()).locations;
}

export async function getLocation(
  id: string,
): Promise<HistoricalLocation | undefined> {
  return (await getLocations()).find((l) => l.id === id);
}

export async function upsertLocation(
  loc: HistoricalLocation,
  meta?: EventVersionMeta,
): Promise<void> {
  validateVersionMeta(meta);
  const postgres = await usePostgres();
  const before = new Map<string, EventSnapshot | null>();
  for (const event of loc.events) {
    before.set(event.id, await snapshotBefore(event.id));
  }
  const nowIso = new Date().toISOString();
  // File backend replaces the location wholesale, so events it held that
  // the upsert omits are deleted there. Postgres insert is additive and
  // keeps them. Record tombstones only where the delete really happens.
  const omitted: EventSnapshot[] = [];
  let written: HistoricalLocation;
  if (postgres) {
    written = {
      ...loc,
      events: stampFirstPublish(loc.events, new Map(), nowIso),
    };
    await pg.upsertLocation(written);
  } else {
    const data = readFileData();
    const existing = data.locations.find((l) => l.id === loc.id);
    const kept = new Set(loc.events.map((e) => e.id));
    for (const event of existing?.events ?? []) {
      if (!kept.has(event.id) && existing) {
        omitted.push(snapshotEvent(event, existing));
      }
    }
    written = {
      ...loc,
      events: stampFirstPublish(
        loc.events,
        publishedById(data.locations),
        nowIso,
      ),
    };
    const idx = data.locations.findIndex((l) => l.id === loc.id);
    if (idx >= 0) {
      data.locations[idx] = written;
    } else {
      data.locations.push(written);
    }
    writeFileData(data);
  }

  for (const event of written.events) {
    const prior = before.get(event.id) ?? null;
    // Postgres insert is ON CONFLICT DO NOTHING, so an existing event
    // keeps its old fields there; record what is actually published
    // after the write, not what the caller asked for.
    const after =
      (await snapshotBefore(event.id)) ?? snapshotEvent(event, written);
    await recordPublish(
      prior,
      after,
      meta,
      prior ? "correction" : "first-publish",
    );
  }
  for (const snapshot of omitted) {
    await recordPublish(snapshot, snapshot, meta, "tombstone");
  }
}

export async function deleteLocation(
  id: string,
  meta?: EventVersionMeta,
): Promise<boolean> {
  validateVersionMeta(meta);
  const existing = await getLocation(id);
  const snapshots = (existing?.events ?? []).map((event) =>
    snapshotEvent(event, existing!),
  );

  let deleted: boolean;
  if (await usePostgres()) {
    deleted = await pg.deleteLocation(id);
  } else {
    const data = readFileData();
    const before = data.locations.length;
    data.locations = data.locations.filter((l) => l.id !== id);
    if (data.locations.length === before) return false;
    writeFileData(data);
    deleted = true;
  }
  if (!deleted) return false;
  for (const snapshot of snapshots) {
    await recordPublish(snapshot, snapshot, meta, "tombstone");
  }
  return true;
}

export async function updateLocation(
  id: string,
  patch: { name?: string; coordinates?: [number, number] },
  meta?: EventVersionMeta,
): Promise<HistoricalLocation | null> {
  validateVersionMeta(meta);
  const existing = await getLocation(id);
  const before = new Map(
    (existing?.events ?? []).map((event) => [
      event.id,
      snapshotEvent(event, existing!),
    ]),
  );

  let updated: HistoricalLocation | null;
  if (await usePostgres()) {
    updated = await pg.updateLocation(id, patch);
  } else {
    const data = readFileData();
    const loc = data.locations.find((l) => l.id === id);
    if (!loc) return null;
    if (patch.name !== undefined) loc.name = patch.name;
    if (patch.coordinates !== undefined) loc.coordinates = patch.coordinates;
    writeFileData(data);
    updated = loc;
  }
  if (!updated) return null;
  // A place change is a published change for every event pinned there.
  for (const event of updated.events) {
    const prior = before.get(event.id);
    if (prior) {
      await recordPublish(
        prior,
        snapshotEvent(event, updated),
        meta,
        "correction",
      );
    }
  }
  return updated;
}

export async function updateEvent(
  locationId: string,
  eventId: string,
  patch: Partial<
    Pick<
      HistoricalEvent,
      | "title"
      | "date"
      | "description"
      | "datePrecision"
      | "dateText"
      | "source"
      | "sourceId"
      | "tags"
      | "imageUrl"
    >
  >,
  meta?: EventVersionMeta,
): Promise<HistoricalEvent | null> {
  validateVersionMeta(meta);
  const before = await snapshotBefore(eventId);

  let updated: HistoricalEvent | null;
  if (await usePostgres()) {
    updated = await pg.updateEvent(locationId, eventId, patch);
  } else {
    const data = readFileData();
    const loc = data.locations.find((l) => l.id === locationId);
    const event = loc?.events.find((e) => e.id === eventId);
    if (!loc || !event) return null;
    Object.assign(event, patch);
    writeFileData(data);
    updated = event;
  }
  if (!updated) return null;
  // Record the state actually published after the write (Postgres
  // COALESCE patches cannot clear a field, for example).
  const after = await snapshotBefore(eventId);
  if (after) await recordPublish(before, after, meta, "correction");
  return updated;
}

export async function deleteEvent(
  locationId: string,
  eventId: string,
  meta?: EventVersionMeta,
): Promise<boolean> {
  validateVersionMeta(meta);
  const before = await snapshotBefore(eventId);

  let deleted: boolean;
  if (await usePostgres()) {
    deleted = await pg.deleteEvent(locationId, eventId);
  } else {
    const data = readFileData();
    const loc = data.locations.find((l) => l.id === locationId);
    if (!loc) return false;
    const count = loc.events.length;
    loc.events = loc.events.filter((e) => e.id !== eventId);
    if (loc.events.length === count) return false;
    writeFileData(data);
    deleted = true;
  }
  if (!deleted) return false;
  // The tombstone version keeps the last published snapshot, so the
  // history page can show what was removed and why.
  if (before) await recordPublish(before, before, meta, "tombstone");
  return true;
}

export async function addEventsToLocation(
  locationId: string,
  events: HistoricalEvent[],
  meta?: EventVersionMeta,
): Promise<HistoricalLocation | null> {
  validateVersionMeta(meta);
  const before = new Map<string, EventSnapshot | null>();
  for (const event of events) {
    before.set(event.id, await snapshotBefore(event.id));
  }
  const nowIso = new Date().toISOString();

  let location: HistoricalLocation | null;
  if (await usePostgres()) {
    location = await pg.addEventsToLocation(
      locationId,
      stampFirstPublish(events, new Map(), nowIso),
    );
  } else {
    const data = readFileData();
    const loc = data.locations.find((l) => l.id === locationId);
    if (!loc) return null;

    const existingIds = new Set(loc.events.map((e) => e.id));
    const newEvents = stampFirstPublish(
      events.filter((e) => !existingIds.has(e.id)),
      publishedById(data.locations),
      nowIso,
    );
    loc.events = [...loc.events, ...newEvents];
    writeFileData(data);
    location = loc;
  }
  if (!location) return null;
  for (const event of events) {
    const prior = before.get(event.id) ?? null;
    const after =
      (await snapshotBefore(event.id)) ?? snapshotEvent(event, location);
    await recordPublish(
      prior,
      after,
      meta,
      prior ? "correction" : "first-publish",
    );
  }
  return location;
}

export async function listSources(): Promise<EventSource[]> {
  if (await usePostgres()) return pg.listSources();
  return readFileData().sources ?? [];
}

/**
 * "View source" needs `ingest_documents`, which only exists under the Postgres
 * backend — the JSON file this repo's read-only demo serves has no ingestion
 * pipeline behind it, so there is nothing to look up.
 */
export async function getIngestedDocument(
  documentId: string,
): Promise<{
  title: string | null;
  originalKey: string | null;
  contentType: string | null;
} | null> {
  if (!(await usePostgres())) return null;
  return pg.getIngestedDocument(documentId);
}

/**
 * Spatial + temporal search. Under Postgres this becomes indexed SQL; on the
 * static backend the identical filters run in memory. Same results either way.
 */
export async function searchEvents(
  query: EventQuery,
): Promise<EventSearchResult[]> {
  if (await usePostgres()) return pg.searchEvents(query);

  const { q, fromYear, toYear, sourceIds, bbox, groupId, includeDescendants } =
    query;
  const lower = q?.toLowerCase();
  const sourceFilter = sourceIds?.length ? new Set(sourceIds) : null;
  const groupEventIds = groupId
    ? resolveGroupEventIdsFromFile(groupId, includeDescendants)
    : null;
  const results: EventSearchResult[] = [];

  for (const location of readFileData().locations) {
    if (bbox) {
      const [lon, lat] = location.coordinates;
      const [minLon, minLat, maxLon, maxLat] = bbox;
      if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat)
        continue;
    }

    for (const event of location.events) {
      if (sourceFilter && !sourceFilter.has(event.sourceId ?? "")) continue;
      if (groupEventIds && !groupEventIds.has(event.id)) continue;

      if (lower) {
        const matchesText =
          event.title.toLowerCase().includes(lower) ||
          event.description.toLowerCase().includes(lower) ||
          location.name.toLowerCase().includes(lower);
        if (!matchesText) continue;
      }

      if (fromYear !== undefined || toYear !== undefined) {
        const year = eventYear(event.date);
        if (fromYear !== undefined && year < fromYear) continue;
        if (toYear !== undefined && year > toYear) continue;
      }

      results.push({ location, event });
    }
  }
  return results;
}

// ── Event groups ────────────────────────────────────────────────────────────

/** Walks `parentGroupId` downward from `startId` over the in-memory group list. */
function descendantGroupIdsFromFile(
  groups: EventGroup[],
  startId: string,
): string[] {
  const all = new Set([startId]);
  let frontier = [startId];
  while (frontier.length > 0) {
    const next = groups
      .filter((g) => g.parentGroupId && frontier.includes(g.parentGroupId))
      .map((g) => g.id)
      .filter((id) => !all.has(id));
    for (const id of next) all.add(id);
    frontier = next;
  }
  return Array.from(all);
}

function resolveGroupEventIdsFromFile(
  groupId: string,
  includeDescendants?: boolean,
): Set<string> {
  const groups = readFileData().groups ?? [];
  const groupIds = includeDescendants
    ? descendantGroupIdsFromFile(groups, groupId)
    : [groupId];
  const ids = new Set<string>();
  for (const g of groups) {
    if (groupIds.includes(g.id)) {
      for (const eventId of g.memberEventIds) ids.add(eventId);
    }
  }
  return ids;
}

export async function listEventGroups(): Promise<EventGroup[]> {
  if (await usePostgres()) return pg.listEventGroups();
  return readFileData().groups ?? [];
}

export async function getEventGroup(
  id: string,
  opts?: { includeDescendants?: boolean },
): Promise<{ group: EventGroup; members: HistoricalLocation[] } | null> {
  if (await usePostgres()) return pg.getEventGroup(id, opts);

  const data = readFileData();
  const groups = data.groups ?? [];
  const group = groups.find((g) => g.id === id);
  if (!group) return null;

  const groupIds = opts?.includeDescendants
    ? descendantGroupIdsFromFile(groups, id)
    : [id];

  const memberEventIds: string[] = [];
  const seen = new Set<string>();
  for (const gid of groupIds) {
    const g = groups.find((gr) => gr.id === gid);
    if (!g) continue;
    for (const eventId of g.memberEventIds) {
      if (!seen.has(eventId)) {
        seen.add(eventId);
        memberEventIds.push(eventId);
      }
    }
  }

  const memberIdSet = new Set(memberEventIds);
  const members: HistoricalLocation[] = [];
  for (const location of data.locations) {
    const matching = location.events.filter((e) => memberIdSet.has(e.id));
    if (matching.length === 0) continue;
    // Preserve the group's member order, not the location's event order.
    const ordered = memberEventIds
      .map((eventId) => matching.find((e) => e.id === eventId))
      .filter((e): e is HistoricalEvent => Boolean(e));
    members.push({ ...location, events: ordered });
  }

  return { group, members };
}

export async function upsertEventGroup(
  group: Pick<EventGroup, "id" | "title" | "description" | "parentGroupId">,
): Promise<void> {
  if (await usePostgres()) return pg.upsertEventGroup(group);

  const data = readFileData();
  data.groups = data.groups ?? [];
  const idx = data.groups.findIndex((g) => g.id === group.id);
  if (idx >= 0) {
    data.groups[idx] = { ...data.groups[idx]!, ...group };
  } else {
    data.groups.push({ ...group, memberEventIds: [] });
  }
  writeFileData(data);
}

export async function setEventGroupMembers(
  groupId: string,
  eventIds: string[],
): Promise<void> {
  if (await usePostgres()) return pg.setEventGroupMembers(groupId, eventIds);

  const data = readFileData();
  data.groups = data.groups ?? [];
  const group = data.groups.find((g) => g.id === groupId);
  if (!group) return;
  group.memberEventIds = eventIds;
  writeFileData(data);
}

export async function deleteEventGroup(id: string): Promise<boolean> {
  if (await usePostgres()) return pg.deleteEventGroup(id);

  const data = readFileData();
  data.groups = data.groups ?? [];
  const before = data.groups.length;
  data.groups = data.groups.filter((g) => g.id !== id);
  if (data.groups.length === before) return false;
  writeFileData(data);
  return true;
}
