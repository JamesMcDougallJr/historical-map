import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { attachAttestation, type Attestation } from "@app/database";
import type { ExternalId } from "@app/dedup";
import {
  DEDUP_POOL_DAYS,
  DEDUP_POOL_LIMIT,
  DEDUP_RADIUS_M,
  type NearbyEvent,
} from "./jev-dedup";

/**
 * Writes into the **map** tables (`sources`, `locations`, `events`).
 *
 * Raw SQL on purpose. Those tables belong to the web app's `ensureSchema()`;
 * giving TypeORM entities for them would put two tools in charge of one schema
 * and risk `synchronize` ever touching them. Explicit statements make the
 * boundary visible at every call site.
 *
 * Writes go straight to Postgres rather than through `/api/data/*` because that
 * route silently drops `sourceId` — and `event_pins` in `db/martin-functions.sql`
 * groups by `source_id`, so an event without one produces a pin that no layer
 * toggle can ever show.
 */
@Injectable()
export class MapWriterService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Holds Postgres advisory locks on `keys` until the returned function is
   * called. Publish runs several documents at once (`PUBLISH_CONCURRENCY`), so
   * without this two records of one event, published side by side, each look
   * for the other before either is written and both reach the map. The keys
   * name what a certain match needs to share (a normalized title, an external
   * id), so only records that could be the same event wait for each other.
   * Session locks on one pooled connection, taken in sorted order (no deadlock),
   * released with the connection even if the worker dies.
   */
  async lockForDedup(keys: string[]): Promise<() => Promise<void>> {
    const sorted = [...new Set(keys)].sort();
    if (sorted.length === 0) return async () => {};
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      for (const key of sorted) {
        await runner.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [
          key,
        ]);
      }
    } catch (error) {
      await runner.release();
      throw error;
    }
    return async () => {
      try {
        await runner.query(`SELECT pg_advisory_unlock_all()`);
      } finally {
        await runner.release();
      }
    };
  }

  /** Upserts the `EventSource` row backing a map layer. */
  async ensureSource(source: {
    id: string;
    name: string;
    description?: string | null;
    homepageUrl?: string | null;
    attribution?: string | null;
    color?: string | null;
  }): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO sources (id, name, description, homepage_url, attribution, color)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             homepage_url = EXCLUDED.homepage_url,
             attribution = EXCLUDED.attribution,
             color = EXCLUDED.color`,
      [
        source.id,
        source.name,
        source.description ?? null,
        source.homepageUrl ?? null,
        source.attribution ?? null,
        source.color ?? "#3b82f6",
      ],
    );
  }

  /**
   * Finds a location within `radiusMeters` of the point, or creates one.
   *
   * Snapping to a nearby existing location stops a corpus generating dozens of
   * near-identical pins for one place — "Salt Lake Valley" and "Salt Lake City"
   * geocode a few hundred metres apart and should share a pin.
   */
  async findOrCreateLocation(
    name: string,
    lon: number,
    lat: number,
    radiusMeters = 1000,
  ): Promise<string> {
    const near: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM locations
       WHERE ST_DWithin(
         geom::geography,
         ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
         $3
       )
       ORDER BY geom::geography <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
       LIMIT 1`,
      [lon, lat, radiusMeters],
    );
    if (near[0]) return near[0].id;

    const id = locationId(name, lon, lat);
    await this.dataSource.query(
      `INSERT INTO locations (id, name, lon, lat)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [id, name, lon, lat],
    );
    return id;
  }

  /**
   * Published events that could be the same event as one about to be written:
   * within `DEDUP_RADIUS_M` of the point and within `DEDUP_POOL_DAYS` of the
   * date, nearest first. Deliberately a **wide** net — the precision-aware date
   * filter (`datesCompatible`) and Jev do the narrowing.
   *
   * Excludes the event's own id and anything from the same document (a
   * document's own duplicates are `validate`'s concern). Every source is
   * included: cross-source is the whole point. Rows with no `document_id`
   * (web-created) are kept.
   */
  async findNearbyEvents(params: {
    lon: number;
    lat: number;
    /** `YYYY-MM-DD`. */
    date: string;
    excludeEventId: string;
    excludeDocumentId: string;
  }): Promise<NearbyEvent[]> {
    return this.dataSource.query(
      `SELECT e.id,
              e.title,
              e.description,
              to_char(e.date, 'YYYY-MM-DD') AS date,
              e.date_precision AS "datePrecision",
              e.date_text AS "dateText",
              e.source_id AS "sourceId",
              l.name AS "placeName",
              e.source AS quote,
              ${EXTERNAL_IDS_OF_E} AS "externalIds"
       FROM events e
       JOIN locations l ON l.id = e.location_id
       WHERE ST_DWithin(
               l.geom::geography,
               ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
               $3
             )
         AND e.date BETWEEN ($4::date - $5::int) AND ($4::date + $5::int)
         AND e.id <> $6
         AND (e.document_id IS NULL OR e.document_id <> $7::uuid)
       ORDER BY l.geom::geography <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
       LIMIT $8`,
      [
        params.lon,
        params.lat,
        DEDUP_RADIUS_M,
        params.date,
        DEDUP_POOL_DAYS,
        params.excludeEventId,
        params.excludeDocumentId,
        DEDUP_POOL_LIMIT,
      ],
    );
  }

  /**
   * Published events carrying any of these identifiers, anywhere on the map.
   * An identifier names one event, so no place or date filter applies: this is
   * how a record that geocodes badly still finds the event it is. Excludes the
   * record's own event, which a re-run after a crash may already have written.
   */
  async findEventsByExternalIds(
    ids: ExternalId[],
    excludeEventId: string,
  ): Promise<NearbyEvent[]> {
    if (ids.length === 0) return [];
    return this.dataSource.query(
      `SELECT DISTINCT ON (e.id)
              e.id,
              e.title,
              e.description,
              to_char(e.date, 'YYYY-MM-DD') AS date,
              e.date_precision AS "datePrecision",
              e.date_text AS "dateText",
              e.source_id AS "sourceId",
              l.name AS "placeName",
              e.source AS quote,
              ${EXTERNAL_IDS_OF_E} AS "externalIds"
       FROM event_external_ids x
       JOIN events e ON e.id = x.event_id
       JOIN locations l ON l.id = e.location_id
       WHERE (x.scheme, x.value) IN (
         SELECT * FROM unnest($1::text[], $2::text[])
       )
         AND e.id <> $3`,
      [ids.map((i) => i.scheme), ids.map((i) => i.value), excludeEventId],
    );
  }

  /** Records which source record an event came from, or was matched with. */
  async attest(attestation: Attestation): Promise<void> {
    await attachAttestation(this.dataSource, attestation);
  }

  /**
   * Inserts an event. Returns false when the id already existed.
   *
   * `ON CONFLICT DO NOTHING` plus a content-derived id is what makes publishing
   * idempotent: re-running produces the same ids, so nothing duplicates. Note
   * this means an event is never *corrected* by re-publishing — matching the
   * existing behaviour of the web app's own insert path.
   */
  async insertEvent(event: {
    id: string;
    locationId: string;
    sourceId: string;
    title: string;
    date: string;
    description: string;
    source?: string | null;
    tags?: string[] | null;
    datePrecision?: string | null;
    dateText?: string | null;
    documentId?: string | null;
    anchor?: string | null;
  }): Promise<boolean> {
    const result: unknown[] = await this.dataSource.query(
      `INSERT INTO events (
         id, location_id, source_id, title, date, description,
         source, tags, date_precision, date_text, document_id, anchor
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        event.id,
        event.locationId,
        event.sourceId,
        event.title,
        event.date,
        event.description,
        event.source ?? null,
        event.tags ?? null,
        event.datePrecision ?? null,
        event.dateText ?? null,
        event.documentId ?? null,
        event.anchor ?? null,
      ],
    );
    return result.length > 0;
  }
}

/** Every identifier on event `e`, as a JSON array of `{ scheme, value }`. */
const EXTERNAL_IDS_OF_E = `COALESCE(
  (SELECT json_agg(json_build_object('scheme', x.scheme, 'value', x.value))
     FROM event_external_ids x WHERE x.event_id = e.id),
  '[]'::json)`;

/** Readable slug plus a coordinate-derived suffix, so ids stay debuggable. */
function locationId(name: string, lon: number, lat: number): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "place";
  const digest = createHash("sha256")
    .update(`${lon.toFixed(4)},${lat.toFixed(4)}`)
    .digest("hex")
    .slice(0, 8);
  return `${slug}-${digest}`;
}
