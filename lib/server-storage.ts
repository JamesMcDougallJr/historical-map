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
  EventGroup,
  EventSource,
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
import { isAuthConfigured } from "./auth/config";

const DATA_PATH =
  process.env["MAP_DATA_PATH"] ?? path.resolve("data/map-data.json");

const DEFAULT_DATA: HistoricalEventsData = {
  version: "1.0.0",
  lastUpdated: new Date().toISOString(),
  locations: [],
};

/**
 * Postgres only for full access once login is switched on: everyone else gets
 * the preview data from the JSON file, so the database (and its bill) only
 * serves signed-in, allowlisted users and API-key callers. See lib/auth/access.ts.
 */
async function usePostgres(): Promise<boolean> {
  if (!process.env["POSTGRES_URL"]) return false;
  if (!isAuthConfigured()) return true;
  // Loaded lazily so the stdio MCP server and scripts never import next/headers.
  const { currentRequestHasFullAccess } = await import("./auth/access");
  return currentRequestHasFullAccess();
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

export async function upsertLocation(loc: HistoricalLocation): Promise<void> {
  const nowIso = new Date().toISOString();
  if (await usePostgres()) {
    return pg.upsertLocation({
      ...loc,
      events: stampFirstPublish(loc.events, new Map(), nowIso),
    });
  }

  const data = readFileData();
  const stamped: HistoricalLocation = {
    ...loc,
    events: stampFirstPublish(
      loc.events,
      publishedById(data.locations),
      nowIso,
    ),
  };
  const idx = data.locations.findIndex((l) => l.id === loc.id);
  if (idx >= 0) {
    data.locations[idx] = stamped;
  } else {
    data.locations.push(stamped);
  }
  writeFileData(data);
}

export async function deleteLocation(id: string): Promise<boolean> {
  if (await usePostgres()) return pg.deleteLocation(id);

  const data = readFileData();
  const before = data.locations.length;
  data.locations = data.locations.filter((l) => l.id !== id);
  if (data.locations.length === before) return false;
  writeFileData(data);
  return true;
}

export async function updateLocation(
  id: string,
  patch: { name?: string; coordinates?: [number, number] },
): Promise<HistoricalLocation | null> {
  if (await usePostgres()) return pg.updateLocation(id, patch);

  const data = readFileData();
  const loc = data.locations.find((l) => l.id === id);
  if (!loc) return null;
  if (patch.name !== undefined) loc.name = patch.name;
  if (patch.coordinates !== undefined) loc.coordinates = patch.coordinates;
  writeFileData(data);
  return loc;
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
): Promise<HistoricalEvent | null> {
  if (await usePostgres()) return pg.updateEvent(locationId, eventId, patch);

  const data = readFileData();
  const loc = data.locations.find((l) => l.id === locationId);
  const event = loc?.events.find((e) => e.id === eventId);
  if (!loc || !event) return null;
  Object.assign(event, patch);
  writeFileData(data);
  return event;
}

export async function deleteEvent(
  locationId: string,
  eventId: string,
): Promise<boolean> {
  if (await usePostgres()) return pg.deleteEvent(locationId, eventId);

  const data = readFileData();
  const loc = data.locations.find((l) => l.id === locationId);
  if (!loc) return false;
  const before = loc.events.length;
  loc.events = loc.events.filter((e) => e.id !== eventId);
  if (loc.events.length === before) return false;
  writeFileData(data);
  return true;
}

export async function addEventsToLocation(
  locationId: string,
  events: HistoricalEvent[],
): Promise<HistoricalLocation | null> {
  const nowIso = new Date().toISOString();
  if (await usePostgres()) {
    return pg.addEventsToLocation(
      locationId,
      stampFirstPublish(events, new Map(), nowIso),
    );
  }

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
  return loc;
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
