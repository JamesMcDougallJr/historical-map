import type { ExternalId } from "@historical-map/domain";
import { normalizeExternalIds } from "@app/dedup";
import type { Queryable } from "./duplicates";

/**
 * Writes to `event_attestations` / `event_external_ids`: which source records
 * describe each map event (see the `AddEventAttestations` migration).
 *
 * One implementation behind `publish` (a new event's own record, and a merged
 * duplicate) and the duplicate review (a person dismissing a held duplicate
 * attaches it; overturning a merge detaches it), so the two cannot drift.
 */

/** Why a record is attached to an event. Mirrors the table's CHECK constraint. */
export type AttestationMethod = "self" | "external-id" | "exact-title" | "jev" | "reviewer";

export interface Attestation {
  /** The record's own event key (`ev-<sha256>`). */
  id: string;
  /** The map event it describes. */
  eventId: string;
  sourceId: string | null;
  documentId: string | null;
  anchor?: string | null;
  title: string;
  description?: string | null;
  /** `YYYY-MM-DD`. */
  date?: string | null;
  datePrecision?: string | null;
  dateText?: string | null;
  quote?: string | null;
  method: AttestationMethod;
  /** The evidence behind the match, e.g. Jev's `P(same)`; null when certain. */
  score?: number | null;
  externalIds?: ExternalId[];
}

/**
 * Attaches a record to an event. Re-attaching the same record (a re-run, or a
 * record merged again after a reviewer overturned an earlier merge) moves it,
 * rather than failing or keeping a stale link.
 *
 * External ids are attached with it, but never stolen: an id already held by
 * another event stays there (`(scheme, value)` is the key). That case means two
 * events on the map claim one identifier, which the matcher would have merged
 * had both been visible; leaving it is the conservative choice.
 */
export async function attachAttestation(db: Queryable, a: Attestation): Promise<void> {
  await db.query(
    `INSERT INTO event_attestations (
       id, event_id, source_id, document_id, anchor, title, description,
       date, date_precision, date_text, quote, method, score
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (id) DO UPDATE
       SET event_id = EXCLUDED.event_id,
           method = EXCLUDED.method,
           score = EXCLUDED.score`,
    [
      a.id,
      a.eventId,
      a.sourceId,
      a.documentId,
      a.anchor ?? null,
      a.title,
      a.description ?? null,
      a.date ?? null,
      a.datePrecision ?? null,
      a.dateText ?? null,
      a.quote ?? null,
      a.method,
      a.score ?? null,
    ],
  );
  for (const id of normalizeExternalIds(a.externalIds)) {
    await db.query(
      `INSERT INTO event_external_ids (scheme, value, event_id, attestation_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (scheme, value) DO NOTHING`,
      [id.scheme, id.value, a.eventId, a.id],
    );
  }
}

/**
 * Detaches a merged record (a reviewer said it is a different event). Its
 * external ids leave with it. A `self` attestation is never removed here: that
 * is the event's own record, and it goes only when the event does.
 */
export async function detachAttestation(db: Queryable, id: string): Promise<void> {
  await db.query(`DELETE FROM event_attestations WHERE id = $1 AND method <> 'self'`, [id]);
}

/** The source key a document came from (`ingest_sources.key`, the map's `source_id`). */
export async function sourceKeyForDocument(
  db: Queryable,
  documentId: string,
): Promise<string | null> {
  const rows = (await db.query(
    `SELECT s.key FROM ingest_documents d JOIN ingest_sources s ON s.id = d.source_id
      WHERE d.id = $1`,
    [documentId],
  )) as Array<{ key: string }>;
  return rows[0]?.key ?? null;
}
