// Postgres/PostGIS backend for map data. Used by lib/server-storage.ts whenever
// POSTGRES_URL is set; the JSON file backend takes over when it isn't.
//
// Uses postgres.js (plain TCP) rather than @vercel/postgres, which transports
// over WebSockets and hardcodes a "-pooler." check on the connection string —
// it cannot talk to the local PostGIS container that Martin reads from.
//
// Schema is created on demand by ensureSchema() so a fresh database works
// without a migration step. Seed it with `npm run seed:db`.

import postgres from "postgres";
import type {
  DatePrecision,
  EventGroup,
  EventSource,
  HistoricalEventsData,
  HistoricalEvent,
  HistoricalLocation,
} from "../app/map/types";
import type { EventQuery } from "../app/map/utils/event-query";

let client: ReturnType<typeof postgres> | null = null;

function sql() {
  if (!client) {
    const url = process.env["POSTGRES_URL"];
    if (!url) throw new Error("POSTGRES_URL is not set");
    client = postgres(url, { max: 5 });
  }
  return client;
}

interface LocationRow {
  id: string;
  name: string;
  lon: number;
  lat: number;
}

interface EventRow {
  id: string;
  location_id: string;
  source_id: string | null;
  title: string;
  date: string;
  description: string;
  image_url: string | null;
  source: string | null;
  tags: string[] | null;
  date_precision: DatePrecision | null;
  date_text: string | null;
  document_id: string | null;
  anchor: string | null;
}

let schemaReady: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  // Memoised per process — concurrent callers await the same round trip.
  schemaReady ??= (async () => {
    const db = sql();
    await db`CREATE EXTENSION IF NOT EXISTS postgis`;

    await db`
      CREATE TABLE IF NOT EXISTS sources (
        id           text PRIMARY KEY,
        name         text NOT NULL,
        description  text,
        homepage_url text,
        attribution  text,
        color        text
      )`;

    await db`
      CREATE TABLE IF NOT EXISTS locations (
        id   text PRIMARY KEY,
        name text NOT NULL,
        lon  double precision NOT NULL,
        lat  double precision NOT NULL
      )`;

    // Generated geometry keeps lon/lat authoritative while giving PostGIS
    // something to index — and giving Martin a discoverable geometry column.
    await db`
      ALTER TABLE locations ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326)
        GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)) STORED`;
    await db`CREATE INDEX IF NOT EXISTS locations_geom_idx ON locations USING GIST (geom)`;

    await db`
      CREATE TABLE IF NOT EXISTS events (
        id          text PRIMARY KEY,
        location_id text NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
        source_id   text REFERENCES sources(id) ON DELETE SET NULL,
        title       text NOT NULL,
        date        date NOT NULL,
        description text NOT NULL,
        image_url   text,
        source      text,
        tags        text[]
      )`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS source_id text REFERENCES sources(id) ON DELETE SET NULL`;

    // Owned by the ingest side's TypeORM migration too (map-writer writes them
    // via raw SQL there). Adding them here as well means this file's own
    // schema management is self-sufficient on a Postgres that was only ever
    // seeded via `npm run seed:db`, without depending on ingest migrations
    // having run first.
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS date_precision text`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS date_text text`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS document_id uuid`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS anchor text`;
    await db`CREATE INDEX IF NOT EXISTS events_document_id_idx ON events (document_id)`;

    // Change watermark, read by readData(). Without it `lastUpdated` was
    // regenerated on every read, so the map's poll saw a "change" every 5s and
    // re-rendered regardless of whether anything had actually happened.
    await db`ALTER TABLE locations ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`;

    await db`CREATE INDEX IF NOT EXISTS events_location_id_idx ON events (location_id)`;
    await db`CREATE INDEX IF NOT EXISTS events_date_idx ON events (date)`;
    await db`CREATE INDEX IF NOT EXISTS events_source_id_idx ON events (source_id)`;

    await db`
      CREATE TABLE IF NOT EXISTS event_groups (
        id              text PRIMARY KEY,
        title           text NOT NULL,
        description     text,
        parent_group_id text REFERENCES event_groups(id) ON DELETE SET NULL
      )`;
    await db`
      CREATE TABLE IF NOT EXISTS event_group_members (
        group_id text NOT NULL REFERENCES event_groups(id) ON DELETE CASCADE,
        event_id text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        seq      int  NOT NULL,
        PRIMARY KEY (group_id, event_id)
      )`;
    await db`CREATE INDEX IF NOT EXISTS event_group_members_event_idx ON event_group_members (event_id)`;

    // Stored citable queries (plan 76). Insert-only by design: there is no
    // update or delete path anywhere in the codebase, because a citation
    // that 404s or silently changes is worse than a large table. The
    // result_entries column is the honest-slice stand-in for plan 37
    // version rows (see lib/citable-queries.ts); creator_ip_hash is an
    // HMAC of the minter's IP for the per-IP daily cap, never the raw IP.
    await db`
      CREATE TABLE IF NOT EXISTS stored_queries (
        id                text PRIMARY KEY,
        query_json        text NOT NULL,
        executed_at       timestamptz NOT NULL,
        result_hash       text NOT NULL,
        result_count      int NOT NULL,
        result_entries    jsonb NOT NULL,
        citation_json     jsonb NOT NULL,
        data_version      text NOT NULL,
        data_last_updated text NOT NULL,
        creator_ip_hash   text NOT NULL
      )`;
    await db`CREATE INDEX IF NOT EXISTS stored_queries_creator_idx ON stored_queries (creator_ip_hash, executed_at)`;
  })();
  return schemaReady;
}

function toEvent(row: EventRow, groupIds?: string[]): HistoricalEvent {
  const event: HistoricalEvent = {
    id: row.id,
    title: row.title,
    // `date` comes back as a Date; the app wants YYYY-MM-DD.
    date: new Date(row.date).toISOString().slice(0, 10),
    description: row.description,
  };
  if (row.image_url) event.imageUrl = row.image_url;
  if (row.source) event.source = row.source;
  if (row.tags) event.tags = row.tags;
  if (row.source_id) event.sourceId = row.source_id;
  // Without these the stored representative day is indistinguishable from a
  // real one, and a year-only event renders as "January 1".
  if (row.date_precision) event.datePrecision = row.date_precision;
  if (row.date_text) event.dateText = row.date_text;
  // Both needed to build the "view source" link: which document, and which
  // page of it. `document_id` has existed since publish started writing it;
  // it was never selected here, so it never reached the client either.
  if (row.document_id) event.documentId = row.document_id;
  if (row.anchor) event.anchor = row.anchor;
  // Derived read-time convenience — never written directly, only populated
  // by scanning event_group_members.
  if (groupIds?.length) event.groupIds = groupIds;
  return event;
}

/** Batch-fetches group membership for a set of event ids, grouped by event. */
async function groupIdsByEventId(
  eventIds: string[],
): Promise<Map<string, string[]>> {
  const byEvent = new Map<string, string[]>();
  if (eventIds.length === 0) return byEvent;
  const rows = await sql()<
    { group_id: string; event_id: string }[]
  >`SELECT group_id, event_id FROM event_group_members WHERE event_id = ANY(${eventIds})`;
  for (const row of rows) {
    const list = byEvent.get(row.event_id) ?? [];
    list.push(row.group_id);
    byEvent.set(row.event_id, list);
  }
  return byEvent;
}

/** Assembles locations + their events. Two queries, joined in memory. */
async function assemble(
  locationRows: LocationRow[],
): Promise<HistoricalLocation[]> {
  if (locationRows.length === 0) return [];
  const db = sql();
  const ids = locationRows.map((l) => l.id);
  const eventRows = await db<EventRow[]>`
    SELECT * FROM events WHERE location_id = ANY(${ids}) ORDER BY date ASC`;
  const groupIds = await groupIdsByEventId(eventRows.map((r) => r.id));

  const byLocation = new Map<string, HistoricalEvent[]>();
  for (const row of eventRows) {
    const list = byLocation.get(row.location_id) ?? [];
    list.push(toEvent(row, groupIds.get(row.id)));
    byLocation.set(row.location_id, list);
  }

  return locationRows.map((l) => ({
    id: l.id,
    name: l.name,
    coordinates: [l.lon, l.lat] as [number, number],
    events: byLocation.get(l.id) ?? [],
  }));
}

/**
 * Runs a raw SQL script (multi-statement). Used by the seed script to install
 * db/martin-functions.sql; not for user input.
 */
export async function execSql(script: string): Promise<void> {
  await ensureSchema();
  await sql().unsafe(script);
}

// ── Sources ─────────────────────────────────────────────────────────────────

export async function listSources(): Promise<EventSource[]> {
  await ensureSchema();
  const rows = await sql()<
    {
      id: string;
      name: string;
      description: string | null;
      homepage_url: string | null;
      attribution: string | null;
      color: string | null;
      location_count: number;
      event_count: number;
    }[]
  >`SELECT s.*,
           COUNT(DISTINCT e.location_id)::int AS location_count,
           COUNT(e.id)::int AS event_count
    FROM sources s
    LEFT JOIN events e ON e.source_id = s.id
    GROUP BY s.id
    ORDER BY s.name ASC`;

  return rows.map((r) => {
    const s: EventSource = {
      id: r.id,
      name: r.name,
      locationCount: r.location_count,
      eventCount: r.event_count,
    };
    if (r.description) s.description = r.description;
    if (r.homepage_url) s.homepageUrl = r.homepage_url;
    if (r.attribution) s.attribution = r.attribution;
    if (r.color) s.color = r.color;
    return s;
  });
}

/**
 * Looks up what `ingest_documents` knows about a document, for the
 * "view source" link. Reads a table the ingestion side's TypeORM migrations
 * own — safe as a plain query, since the two apps already share one Postgres
 * and this file already crosses that boundary for `document_id`/`anchor` on
 * `events`. Returns null for a document that predates ingestion (hand-entered
 * events have no `documentId` in the first place) or was never fetched.
 */
export async function getIngestedDocument(
  documentId: string,
): Promise<{
  title: string | null;
  originalKey: string | null;
  contentType: string | null;
} | null> {
  const rows = await sql()<
    { title: string | null; original_key: string | null; content_type: string | null }[]
  >`SELECT title, original_key, content_type FROM ingest_documents WHERE id = ${documentId}`;
  const row = rows[0];
  if (!row) return null;
  return {
    title: row.title,
    originalKey: row.original_key,
    contentType: row.content_type,
  };
}

export async function upsertSource(source: EventSource): Promise<void> {
  await ensureSchema();
  await sql()`
    INSERT INTO sources (id, name, description, homepage_url, attribution, color)
    VALUES (${source.id}, ${source.name}, ${source.description ?? null},
            ${source.homepageUrl ?? null}, ${source.attribution ?? null},
            ${source.color ?? null})
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          description = EXCLUDED.description,
          homepage_url = EXCLUDED.homepage_url,
          attribution = EXCLUDED.attribution,
          color = EXCLUDED.color`;
}

// ── Locations & events ──────────────────────────────────────────────────────

/**
 * Newest `updated_at` across locations and events, or the epoch when both are
 * empty. This is the value `lastUpdated` reports, and the map's 5s poll uses it
 * as a change guard — so it has to actually change only when data changes.
 *
 * `GREATEST` ignores NULL arguments in Postgres and returns NULL only when
 * every argument is NULL, which is exactly the empty-database case.
 */
async function changeWatermark(): Promise<string> {
  const [row] = await sql()<{ last_updated: Date | null }[]>`
    SELECT GREATEST(
      (SELECT MAX(updated_at) FROM locations),
      (SELECT MAX(updated_at) FROM events)
    ) AS last_updated`;
  return row?.last_updated?.toISOString() ?? new Date(0).toISOString();
}

export async function readData(): Promise<HistoricalEventsData> {
  await ensureSchema();
  const rows = await sql()<
    LocationRow[]
  >`SELECT id, name, lon, lat FROM locations ORDER BY name ASC`;
  return {
    version: "1.0.0",
    lastUpdated: await changeWatermark(),
    locations: await assemble(rows),
    sources: await listSources(),
  };
}

export async function writeData(data: HistoricalEventsData): Promise<void> {
  await ensureSchema();
  for (const source of data.sources ?? []) await upsertSource(source);
  for (const location of data.locations) await upsertLocation(location);
}

export async function upsertLocation(loc: HistoricalLocation): Promise<void> {
  await ensureSchema();
  const [lon, lat] = loc.coordinates;
  await sql()`
    INSERT INTO locations (id, name, lon, lat)
    VALUES (${loc.id}, ${loc.name}, ${lon}, ${lat})
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name, lon = EXCLUDED.lon, lat = EXCLUDED.lat,
          updated_at = now()`;
  for (const e of loc.events) await insertEvent(loc.id, e);
}

async function insertEvent(
  locationId: string,
  e: HistoricalEvent,
): Promise<void> {
  await sql()`
    INSERT INTO events (id, location_id, source_id, title, date, description, image_url, source, tags, date_precision, date_text)
    VALUES (${e.id}, ${locationId}, ${e.sourceId ?? null}, ${e.title}, ${e.date},
            ${e.description}, ${e.imageUrl ?? null}, ${e.source ?? null},
            ${e.tags ?? null}, ${e.datePrecision ?? null}, ${e.dateText ?? null})
    ON CONFLICT (id) DO NOTHING`;
}

export async function deleteLocation(id: string): Promise<boolean> {
  await ensureSchema();
  // Events go with it via ON DELETE CASCADE.
  const result = await sql()`DELETE FROM locations WHERE id = ${id}`;
  return result.count > 0;
}

export async function updateLocation(
  id: string,
  patch: { name?: string; coordinates?: [number, number] },
): Promise<HistoricalLocation | null> {
  await ensureSchema();
  const rows = await sql()<LocationRow[]>`
    UPDATE locations
    SET name = COALESCE(${patch.name ?? null}, name),
        lon = COALESCE(${patch.coordinates?.[0] ?? null}, lon),
        lat = COALESCE(${patch.coordinates?.[1] ?? null}, lat),
        updated_at = now()
    WHERE id = ${id}
    RETURNING id, name, lon, lat`;
  const row = rows[0];
  if (!row) return null;
  const [updated] = await assemble([row]);
  return updated ?? null;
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
  await ensureSchema();
  const rows = await sql()<EventRow[]>`
    UPDATE events
    SET title = COALESCE(${patch.title ?? null}, title),
        date = COALESCE(${patch.date ?? null}, date),
        description = COALESCE(${patch.description ?? null}, description),
        date_precision = COALESCE(${patch.datePrecision ?? null}, date_precision),
        date_text = COALESCE(${patch.dateText ?? null}, date_text),
        source = COALESCE(${patch.source ?? null}, source),
        source_id = COALESCE(${patch.sourceId ?? null}, source_id),
        tags = COALESCE(${patch.tags ?? null}, tags),
        image_url = COALESCE(${patch.imageUrl ?? null}, image_url),
        updated_at = now()
    WHERE id = ${eventId} AND location_id = ${locationId}
    RETURNING *`;
  const row = rows[0];
  return row ? toEvent(row) : null;
}

export async function deleteEvent(
  locationId: string,
  eventId: string,
): Promise<boolean> {
  await ensureSchema();
  const result = await sql()`
    DELETE FROM events WHERE id = ${eventId} AND location_id = ${locationId}`;
  return result.count > 0;
}

export async function addEventsToLocation(
  locationId: string,
  events: HistoricalEvent[],
): Promise<HistoricalLocation | null> {
  await ensureSchema();
  const rows = await sql()<
    LocationRow[]
  >`SELECT id, name, lon, lat FROM locations WHERE id = ${locationId}`;
  const row = rows[0];
  if (!row) return null;

  for (const e of events) await insertEvent(locationId, e);
  const [updated] = await assemble([row]);
  return updated ?? null;
}

// ── Event groups ────────────────────────────────────────────────────────────

interface EventGroupRow {
  id: string;
  title: string;
  description: string | null;
  parent_group_id: string | null;
}

function toEventGroup(
  row: EventGroupRow,
  memberEventIds: string[],
): EventGroup {
  const group: EventGroup = {
    id: row.id,
    title: row.title,
    memberEventIds,
  };
  if (row.description) group.description = row.description;
  if (row.parent_group_id) group.parentGroupId = row.parent_group_id;
  return group;
}

/** Groups a member-rows query result by group_id, in seq order. */
function memberIdsByGroup(
  memberRows: { group_id: string; event_id: string }[],
): Map<string, string[]> {
  const byGroup = new Map<string, string[]>();
  for (const row of memberRows) {
    const list = byGroup.get(row.group_id) ?? [];
    list.push(row.event_id);
    byGroup.set(row.group_id, list);
  }
  return byGroup;
}

export async function listEventGroups(): Promise<EventGroup[]> {
  await ensureSchema();
  const db = sql();
  const rows = await db<
    EventGroupRow[]
  >`SELECT * FROM event_groups ORDER BY title ASC`;
  const memberRows = await db<
    { group_id: string; event_id: string }[]
  >`SELECT group_id, event_id FROM event_group_members ORDER BY group_id, seq`;
  const byGroup = memberIdsByGroup(memberRows);
  return rows.map((row) => toEventGroup(row, byGroup.get(row.id) ?? []));
}

/**
 * Walks `parent_group_id` downward from `startId`, returning `startId` plus
 * every descendant group id. Plain repeated queries rather than a recursive
 * CTE, matching this file's existing style.
 */
async function descendantGroupIds(startId: string): Promise<string[]> {
  const db = sql();
  const all = new Set([startId]);
  let frontier = [startId];
  while (frontier.length > 0) {
    const rows = await db<
      { id: string }[]
    >`SELECT id FROM event_groups WHERE parent_group_id = ANY(${frontier})`;
    const next = rows.map((r) => r.id).filter((id) => !all.has(id));
    for (const id of next) all.add(id);
    frontier = next;
  }
  return Array.from(all);
}

export async function getEventGroup(
  id: string,
  opts?: { includeDescendants?: boolean },
): Promise<{ group: EventGroup; members: HistoricalLocation[] } | null> {
  await ensureSchema();
  const db = sql();
  const rows = await db<EventGroupRow[]>`SELECT * FROM event_groups WHERE id = ${id}`;
  const row = rows[0];
  if (!row) return null;

  const groupIds = opts?.includeDescendants
    ? await descendantGroupIds(id)
    : [id];

  const memberRows = await db<
    { group_id: string; event_id: string }[]
  >`SELECT group_id, event_id FROM event_group_members WHERE group_id = ANY(${groupIds}) ORDER BY group_id, seq`;
  const byGroup = memberIdsByGroup(memberRows);

  // Union member ids across the resolved groups, in first-seen order.
  const memberEventIds: string[] = [];
  const seen = new Set<string>();
  for (const gid of groupIds) {
    for (const eventId of byGroup.get(gid) ?? []) {
      if (!seen.has(eventId)) {
        seen.add(eventId);
        memberEventIds.push(eventId);
      }
    }
  }

  const group = toEventGroup(row, byGroup.get(id) ?? []);

  if (memberEventIds.length === 0) return { group, members: [] };

  const eventRows = await db<
    (EventRow & LocationRow & { loc_name: string })[]
  >`
    SELECT e.*, l.name AS loc_name, l.lon, l.lat
    FROM events e
    JOIN locations l ON l.id = e.location_id
    WHERE e.id = ANY(${memberEventIds})`;

  const byEventId = new Map(eventRows.map((r) => [r.id, r]));
  const byLocation = new Map<string, HistoricalLocation>();
  for (const eventId of memberEventIds) {
    const r = byEventId.get(eventId);
    if (!r) continue;
    let loc = byLocation.get(r.location_id);
    if (!loc) {
      loc = {
        id: r.location_id,
        name: r.loc_name,
        coordinates: [r.lon, r.lat] as [number, number],
        events: [],
      };
      byLocation.set(r.location_id, loc);
    }
    loc.events.push(toEvent(r));
  }

  return { group, members: Array.from(byLocation.values()) };
}

export async function upsertEventGroup(
  group: Pick<EventGroup, "id" | "title" | "description" | "parentGroupId">,
): Promise<void> {
  await ensureSchema();
  await sql()`
    INSERT INTO event_groups (id, title, description, parent_group_id)
    VALUES (${group.id}, ${group.title}, ${group.description ?? null},
            ${group.parentGroupId ?? null})
    ON CONFLICT (id) DO UPDATE
      SET title = EXCLUDED.title,
          description = EXCLUDED.description,
          parent_group_id = EXCLUDED.parent_group_id`;
}

export async function setEventGroupMembers(
  groupId: string,
  eventIds: string[],
): Promise<void> {
  await ensureSchema();
  const db = sql();
  await db.begin(async (tx) => {
    await tx`DELETE FROM event_group_members WHERE group_id = ${groupId}`;
    for (let i = 0; i < eventIds.length; i++) {
      await tx`
        INSERT INTO event_group_members (group_id, event_id, seq)
        VALUES (${groupId}, ${eventIds[i]!}, ${i})`;
    }
  });
}

export async function deleteEventGroup(id: string): Promise<boolean> {
  await ensureSchema();
  const result = await sql()`DELETE FROM event_groups WHERE id = ${id}`;
  return result.count > 0;
}

// ── Query ───────────────────────────────────────────────────────────────────

/**
 * Spatial + temporal search. This is the query the GIST and date indexes exist
 * to serve: bbox via ST_Intersects, year range on events.date, plus optional
 * source and free-text filters.
 */
export async function searchEvents(
  query: EventQuery,
): Promise<Array<{ location: HistoricalLocation; event: HistoricalEvent }>> {
  await ensureSchema();
  const db = sql();

  const like = query.q ? `%${query.q}%` : null;
  const from = query.fromYear !== undefined ? `${query.fromYear}-01-01` : null;
  const to = query.toYear !== undefined ? `${query.toYear}-12-31` : null;
  const bbox = query.bbox ?? null;
  const sourceIds = query.sourceIds?.length ? query.sourceIds : null;
  const groupEventIds = query.groupId
    ? await resolveGroupEventIds(query.groupId, query.includeDescendants)
    : null;

  const rows = await db<(EventRow & LocationRow & { loc_name: string })[]>`
    SELECT e.*, l.name AS loc_name, l.lon, l.lat
    FROM events e
    JOIN locations l ON l.id = e.location_id
    WHERE (${like}::text IS NULL
           OR e.title ILIKE ${like} OR e.description ILIKE ${like} OR l.name ILIKE ${like})
      AND (${from}::date IS NULL OR e.date >= ${from}::date)
      AND (${to}::date IS NULL OR e.date <= ${to}::date)
      AND (${sourceIds}::text[] IS NULL OR e.source_id = ANY(${sourceIds}))
      AND (${groupEventIds}::text[] IS NULL OR e.id = ANY(${groupEventIds}))
      AND (${bbox}::double precision[] IS NULL
           OR ST_Intersects(
                l.geom,
                ST_MakeEnvelope(${bbox?.[0] ?? 0}, ${bbox?.[1] ?? 0},
                                ${bbox?.[2] ?? 0}, ${bbox?.[3] ?? 0}, 4326)))
    ORDER BY e.date ASC`;

  return rows.map((row) => ({
    event: toEvent(row),
    location: {
      id: row.location_id,
      name: row.loc_name,
      coordinates: [row.lon, row.lat] as [number, number],
      events: [toEvent(row)],
    },
  }));
}

/** Resolves a groupId (+ optional descendants) filter to its member event ids. */
async function resolveGroupEventIds(
  groupId: string,
  includeDescendants?: boolean,
): Promise<string[]> {
  const db = sql();
  const groupIds = includeDescendants
    ? await descendantGroupIds(groupId)
    : [groupId];
  const rows = await db<
    { event_id: string }[]
  >`SELECT DISTINCT event_id FROM event_group_members WHERE group_id = ANY(${groupIds})`;
  return rows.map((r) => r.event_id);
}

// ── Stored citable queries (plan 76) ────────────────────────────────────────
// Insert-only. The row shape is lib/citable-queries.ts StoredQueryRecord
// plus the creator IP hash; this file stays ignorant of the spec internals
// (query_json, result_entries and citation_json are opaque here), so the
// spec can evolve without touching storage.

export interface StoredQueryRow {
  id: string;
  queryJson: string;
  executedAt: string;
  resultHash: string;
  resultCount: number;
  resultEntries: unknown;
  citation: unknown;
  dataVersion: string;
  dataLastUpdated: string;
  creatorIpHash: string;
}

interface StoredQueryDbRow {
  id: string;
  query_json: string;
  executed_at: Date;
  result_hash: string;
  result_count: number;
  result_entries: unknown;
  citation_json: unknown;
  data_version: string;
  data_last_updated: string;
  creator_ip_hash: string;
}

function toStoredQueryRow(row: StoredQueryDbRow): StoredQueryRow {
  return {
    id: row.id,
    queryJson: row.query_json,
    executedAt: new Date(row.executed_at).toISOString(),
    resultHash: row.result_hash,
    resultCount: row.result_count,
    resultEntries: row.result_entries,
    citation: row.citation_json,
    dataVersion: row.data_version,
    dataLastUpdated: row.data_last_updated,
    creatorIpHash: row.creator_ip_hash,
  };
}

/** Inserts a stored query. Returns false on id collision (caller retries
 * with a fresh id); never overwrites an existing citation. */
export async function insertStoredQuery(
  row: StoredQueryRow,
): Promise<boolean> {
  await ensureSchema();
  const result = await sql()`
    INSERT INTO stored_queries
      (id, query_json, executed_at, result_hash, result_count,
       result_entries, citation_json, data_version, data_last_updated,
       creator_ip_hash)
    VALUES (${row.id}, ${row.queryJson}, ${row.executedAt}, ${row.resultHash},
            ${row.resultCount}, ${sql().json(row.resultEntries as never)},
            ${sql().json(row.citation as never)}, ${row.dataVersion},
            ${row.dataLastUpdated}, ${row.creatorIpHash})
    ON CONFLICT (id) DO NOTHING`;
  return result.count > 0;
}

export async function getStoredQuery(
  id: string,
): Promise<StoredQueryRow | null> {
  await ensureSchema();
  const rows = await sql()<StoredQueryDbRow[]>`
    SELECT * FROM stored_queries WHERE id = ${id}`;
  const row = rows[0];
  return row ? toStoredQueryRow(row) : null;
}

/** Mints by one creator since a timestamp: the per-IP daily cap input. */
export async function countStoredQueriesByCreatorSince(
  creatorIpHash: string,
  sinceIso: string,
): Promise<number> {
  await ensureSchema();
  const rows = await sql()<{ count: number }[]>`
    SELECT COUNT(*)::int AS count FROM stored_queries
    WHERE creator_ip_hash = ${creatorIpHash} AND executed_at >= ${sinceIso}`;
  return rows[0]?.count ?? 0;
}
