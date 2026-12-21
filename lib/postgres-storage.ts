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
  ConversionMethod,
  DatePrecision,
  EventChangeClass,
  EventFieldName,
  EventGroup,
  EventSnapshot,
  EventSource,
  EventVersion,
  HistoricalEventsData,
  HistoricalEvent,
  HistoricalLocation,
  SourceCalendar,
} from "../app/map/types";
import type { EventQuery } from "../app/map/utils/event-query";

let client: ReturnType<typeof postgres> | null = null;

function sql() {
  if (!client) {
    const url = process.env["POSTGRES_URL"];
    if (!url) throw new Error("POSTGRES_URL is not set");
    client = postgres(url, {
      max: 5,
      // Hand `date` columns back as Postgres's own text ("1850-01-01",
      // "0490-09-12 BC") instead of a JS Date: postgres.js can't parse BC
      // dates, so any BC event made every read that touched it throw.
      types: {
        date: {
          to: 1082,
          from: [1082],
          serialize: (value: string) => value,
          parse: (value: string) => value,
        },
      },
    });
  }
  return client;
}

const ISO_DATE = /^([+-]?)(\d{1,6})-(\d{2})-(\d{2})$/;
const PG_DATE = /^(\d{1,6})-(\d{2})-(\d{2})( BC)?$/;

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

/**
 * An ISO date the app uses ("1850-01-01", "-0490-09-12", astronomical years,
 * so year 0 = 1 BC) as Postgres date input. Postgres has no signed years: it
 * reads "-0490-09-12" as 490 AD, so BC years are written with " BC".
 * Anything else is passed through for Postgres to parse or reject.
 */
export function isoToPgDate(iso: string): string {
  const m = ISO_DATE.exec(iso.trim());
  if (!m) return iso;
  const year = Number(m[2]) * (m[1] === "-" ? -1 : 1);
  return year <= 0
    ? `${pad4(1 - year)}-${m[3]}-${m[4]} BC`
    : `${pad4(year)}-${m[3]}-${m[4]}`;
}

/** The reverse of isoToPgDate: Postgres date text back to an ISO date. */
export function pgDateToIso(text: string): string {
  const m = PG_DATE.exec(text.trim());
  if (!m) return text;
  const year = Number(m[1]);
  if (!m[4]) return `${pad4(year)}-${m[2]}-${m[3]}`;
  const astronomical = 1 - year;
  const sign = astronomical < 0 ? "-" : "";
  return `${sign}${pad4(Math.abs(astronomical))}-${m[2]}-${m[3]}`;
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
  source_calendar: SourceCalendar | null;
  source_date_string: string | null;
  conversion_method: ConversionMethod | null;
  document_id: string | null;
  anchor: string | null;
  published_at: Date | string | null;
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
    // Plan 75: the calendar the source dated the event in, its verbatim
    // date string, and how that was converted to the stored Gregorian
    // day. Null on every pre-existing row, which reads as Gregorian.
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS source_calendar text`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS source_date_string text`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS conversion_method text`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS document_id uuid`;
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS anchor text`;
    await db`CREATE INDEX IF NOT EXISTS events_document_id_idx ON events (document_id)`;

    // First-published timestamp (plan 73). Nullable with no default and no
    // backfill: rows that predate tracking (the curated seed) stay NULL =
    // unknown, and are never shown as new. Stamped by lib/server-storage.ts
    // on first write; insertEvent below stores what it is given, so the
    // seed path (which calls this module directly) stamps nothing.
    await db`ALTER TABLE events ADD COLUMN IF NOT EXISTS published_at timestamptz`;
    await db`CREATE INDEX IF NOT EXISTS events_published_at_idx ON events (published_at DESC)`;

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

    // Event version history (plan 77 over the plan 37 rows): append-only,
    // one row per publish, full snapshot so a version permalink (plan 62)
    // and verify-now (plan 76) can materialize the event as it was, and
    // webhooks (plan 72) can fan out from the row. Deliberately no foreign
    // key to events: a tombstoned or merged-away event is deleted from
    // `events` while its history must survive, so event_id is plain text.
    // The reason check enforces plan 77's rule in the store itself: no
    // reasonless version rows, ever.
    await db`
      CREATE TABLE IF NOT EXISTS event_versions (
        id                  text PRIMARY KEY,
        event_id            text NOT NULL,
        version_number      int  NOT NULL,
        published_at        timestamptz NOT NULL DEFAULT now(),
        change_class        text NOT NULL,
        reason              text NOT NULL CHECK (length(btrim(reason)) > 0),
        fields_touched      text[] NOT NULL DEFAULT '{}',
        snapshot            jsonb NOT NULL,
        previous_version_id text,
        related_event_id    text,
        related_event_title text,
        origin              text,
        UNIQUE (event_id, version_number)
      )`;
    await db`CREATE INDEX IF NOT EXISTS event_versions_event_idx ON event_versions (event_id, version_number DESC)`;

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
  })().catch((err: unknown) => {
    // Forget a failed attempt. Kept, it would fail every later call in this
    // process — on serverless, every request a warm instance serves — over
    // one dropped connection or a database waking from sleep.
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

function toEvent(row: EventRow, groupIds?: string[]): HistoricalEvent {
  const event: HistoricalEvent = {
    id: row.id,
    title: row.title,
    // `date` comes back as Postgres text (see sql()); the app wants ISO.
    date: pgDateToIso(row.date),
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
  if (row.source_calendar) event.sourceCalendar = row.source_calendar;
  if (row.source_date_string) event.sourceDateString = row.source_date_string;
  if (row.conversion_method) event.conversionMethod = row.conversion_method;
  // Both needed to build the "view source" link: which document, and which
  // page of it. `document_id` has existed since publish started writing it;
  // it was never selected here, so it never reached the client either.
  if (row.document_id) event.documentId = row.document_id;
  if (row.anchor) event.anchor = row.anchor;
  if (row.published_at)
    event.publishedAt = new Date(row.published_at).toISOString();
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
    INSERT INTO events (id, location_id, source_id, title, date, description, image_url, source, tags, date_precision, date_text, source_calendar, source_date_string, conversion_method, published_at)
    VALUES (${e.id}, ${locationId}, ${e.sourceId ?? null}, ${e.title}, ${isoToPgDate(e.date)},
            ${e.description}, ${e.imageUrl ?? null}, ${e.source ?? null},
            ${e.tags ?? null}, ${e.datePrecision ?? null}, ${e.dateText ?? null},
            ${e.sourceCalendar ?? null}, ${e.sourceDateString ?? null},
            ${e.conversionMethod ?? null}, ${e.publishedAt ?? null})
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
      | "sourceCalendar"
      | "sourceDateString"
      | "conversionMethod"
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
        date = COALESCE(${patch.date ? isoToPgDate(patch.date) : null}, date),
        description = COALESCE(${patch.description ?? null}, description),
        date_precision = COALESCE(${patch.datePrecision ?? null}, date_precision),
        date_text = COALESCE(${patch.dateText ?? null}, date_text),
        source_calendar = COALESCE(${patch.sourceCalendar ?? null}, source_calendar),
        source_date_string = COALESCE(${patch.sourceDateString ?? null}, source_date_string),
        conversion_method = COALESCE(${patch.conversionMethod ?? null}, conversion_method),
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
 * Turns an astronomical year (0 = 1 BC, -1 = 2 BC), as eventYear returns, into
 * the year Postgres's make_date expects, which has no year 0 and counts BC
 * years as negatives (-1 = 1 BC).
 */
export function pgYear(year: number): number {
  const whole = Math.trunc(year);
  return whole <= 0 ? whole - 1 : whole;
}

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

  // Escape LIKE's own wildcards so a search for "50%" or "a_b" matches that
  // text literally. Backslash is Postgres's default LIKE escape character.
  const like = query.q ? `%${query.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  // Build the bounds with make_date: a string like "79-01-01" is rejected as an
  // ambiguous two-digit year, and "-490-01-01" doesn't parse at all.
  const from = query.fromYear !== undefined ? pgYear(query.fromYear) : null;
  const to = query.toYear !== undefined ? pgYear(query.toYear) : null;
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
      AND (${from}::int IS NULL OR e.date >= make_date(${from}::int, 1, 1))
      AND (${to}::int IS NULL OR e.date <= make_date(${to}::int, 12, 31))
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

// ── Event version history (plan 77) ─────────────────────────────────────────

interface EventVersionRow {
  id: string;
  event_id: string;
  version_number: number;
  published_at: Date;
  change_class: EventChangeClass;
  reason: string;
  fields_touched: EventFieldName[];
  snapshot: EventSnapshot;
  previous_version_id: string | null;
  related_event_id: string | null;
  related_event_title: string | null;
  origin: string | null;
}

function toEventVersion(row: EventVersionRow): EventVersion {
  const version: EventVersion = {
    id: row.id,
    eventId: row.event_id,
    versionNumber: row.version_number,
    publishedAt: new Date(row.published_at).toISOString(),
    changeClass: row.change_class,
    reason: row.reason,
    fieldsTouched: row.fields_touched ?? [],
    snapshot: row.snapshot,
    previousVersionId: row.previous_version_id,
  };
  if (row.related_event_id) version.relatedEventId = row.related_event_id;
  if (row.related_event_title)
    version.relatedEventTitle = row.related_event_title;
  if (row.origin) version.origin = row.origin;
  return version;
}

/**
 * Appends one version row. The per-event version number and the previous
 * version link are computed in the same statement, so concurrent
 * publishers cannot both claim the same number (the unique constraint is
 * the backstop). Rows are never updated or deleted after this insert.
 */
export async function insertEventVersion(input: {
  id: string;
  eventId: string;
  publishedAt: string;
  changeClass: EventChangeClass;
  reason: string;
  fieldsTouched: EventFieldName[];
  snapshot: EventSnapshot;
  relatedEventId?: string;
  relatedEventTitle?: string;
  origin?: string;
}): Promise<EventVersion> {
  await ensureSchema();
  const db = sql();
  const rows = await db<EventVersionRow[]>`
    INSERT INTO event_versions (
      id, event_id, version_number, published_at, change_class, reason,
      fields_touched, snapshot, previous_version_id,
      related_event_id, related_event_title, origin)
    SELECT ${input.id}, ${input.eventId},
           COALESCE((SELECT MAX(version_number) FROM event_versions
                     WHERE event_id = ${input.eventId}), 0) + 1,
           ${input.publishedAt}, ${input.changeClass}, ${input.reason},
           ${input.fieldsTouched}, ${db.json(input.snapshot as never)},
           (SELECT id FROM event_versions WHERE event_id = ${input.eventId}
            ORDER BY version_number DESC LIMIT 1),
           ${input.relatedEventId ?? null},
           ${input.relatedEventTitle ?? null},
           ${input.origin ?? null}
    RETURNING *`;
  const row = rows[0];
  if (!row) throw new Error("insertEventVersion returned no row");
  return toEventVersion(row);
}

/** Newest-first version list, cursor-paginated by version id (plan 77). */
export async function listEventVersions(
  eventId: string,
  opts?: { before?: string; limit?: number },
): Promise<EventVersion[]> {
  await ensureSchema();
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 100);
  const before = opts?.before ?? null;
  const rows = await sql()<EventVersionRow[]>`
    SELECT * FROM event_versions
    WHERE event_id = ${eventId}
      AND (${before}::text IS NULL
           OR version_number < (SELECT version_number FROM event_versions
                                WHERE id = ${before} AND event_id = ${eventId}))
    ORDER BY version_number DESC
    LIMIT ${limit}`;
  return rows.map(toEventVersion);
}

/** One version by id, or by its per-event number as a string ("3"). */
export async function getEventVersion(
  eventId: string,
  ref: string,
): Promise<EventVersion | null> {
  await ensureSchema();
  // version_number is an int column: a longer digit string such as
  // "99999999999" made Postgres throw "out of range for type integer",
  // which surfaced as a 500 on the public history diff route.
  const asNumber =
    /^\d{1,10}$/.test(ref) && Number(ref) <= 2_147_483_647 ? Number(ref) : null;
  const rows = await sql()<EventVersionRow[]>`
    SELECT * FROM event_versions
    WHERE event_id = ${eventId}
      AND (id = ${ref} OR version_number = ${asNumber})
    LIMIT 1`;
  const row = rows[0];
  return row ? toEventVersion(row) : null;
}

/**
 * One currently published event with its location, without assembling the
 * whole dataset. The history recording hooks and the event pages read
 * through this; readData() stays the bulk path.
 */
export async function getEventWithLocation(
  eventId: string,
): Promise<{ event: HistoricalEvent; location: HistoricalLocation } | null> {
  await ensureSchema();
  const rows = await sql()<
    (EventRow & { loc_name: string; lon: number; lat: number })[]
  >`
    SELECT e.*, l.name AS loc_name, l.lon, l.lat
    FROM events e
    JOIN locations l ON l.id = e.location_id
    WHERE e.id = ${eventId}
    LIMIT 1`;
  const row = rows[0];
  if (!row) return null;
  const event = toEvent(row);
  return {
    event,
    location: {
      id: row.location_id,
      name: row.loc_name,
      coordinates: [row.lon, row.lat] as [number, number],
      events: [event],
    },
  };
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
