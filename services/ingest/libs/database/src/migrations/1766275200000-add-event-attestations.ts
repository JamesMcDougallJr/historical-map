import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Lets one map event cite every source that describes it (plan 11, gap 6).
 *
 * `events` has a single `source_id` and `document_id`, so until now an event
 * attested by three documents had nowhere to say so: a duplicate could only be
 * published as a second pin or left off the map, losing the corroboration either
 * way. Fusion was "blocked on a schema change, not on an algorithm".
 *
 * - `event_attestations` — one row per source record, pointing at the event it
 *   was matched to. The id is the record's own event key (`ev-<sha256>`, the id
 *   it would have had as a pin of its own), so a merge is **additive and
 *   reversible**: undoing one deletes one row, and nothing about the event or
 *   any source's record is overwritten. `method` says why it is attached:
 *   `self` (it is the record the event was published from), `external-id`,
 *   `exact-title`, `jev`, or `reviewer` (a person dismissed it as a duplicate).
 * - `event_external_ids` — identifiers for the event itself (a Wikidata item,
 *   say), each owned by the attestation that supplied it, so they leave with it.
 *   The primary key on `(scheme, value)` is the point: one id, one event.
 *
 * Backfills a `self` attestation for every already-ingested event (those with a
 * `document_id`), so "how many sources describe this?" is a `COUNT(*)` from day
 * one. Events created by the web app have no attestation; readers fall back to
 * the event's own `source_id`. Additive only: no existing row changes.
 *
 * The map tables belong to the web app's `ensureSchema()`; like the anchor
 * migration, this assumes `events` exists (CI runs `db:ensure-schema` first).
 */
export class AddEventAttestations1766275200000 implements MigrationInterface {
  name = "AddEventAttestations1766275200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS event_attestations (
        id             text PRIMARY KEY,
        event_id       text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        source_id      text,
        document_id    uuid,
        anchor         text,
        title          text NOT NULL,
        description    text,
        date           date,
        date_precision text,
        date_text      text,
        quote          text,
        method         text NOT NULL,
        score          double precision,
        created_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT event_attestations_method_check CHECK (method IN (
          'self', 'external-id', 'exact-title', 'jev', 'reviewer'
        ))
      )`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS event_attestations_event_idx
        ON event_attestations (event_id)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS event_external_ids (
        scheme         text NOT NULL,
        value          text NOT NULL,
        event_id       text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        attestation_id text NOT NULL REFERENCES event_attestations(id) ON DELETE CASCADE,
        PRIMARY KEY (scheme, value)
      )`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS event_external_ids_event_idx
        ON event_external_ids (event_id)`);

    await queryRunner.query(`
      INSERT INTO event_attestations (
        id, event_id, source_id, document_id, anchor, title, description,
        date, date_precision, date_text, quote, method
      )
      SELECT id, id, source_id, document_id, anchor, title, description,
             date, date_precision, date_text, source, 'self'
        FROM events
       WHERE document_id IS NOT NULL
      ON CONFLICT (id) DO NOTHING`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS event_external_ids`);
    await queryRunner.query(`DROP TABLE IF EXISTS event_attestations`);
  }
}
