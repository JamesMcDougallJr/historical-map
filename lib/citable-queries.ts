// Citable queries (plan 76), server side: result hashing, citation text,
// drift, and identifier minting. The spec itself lives in
// lib/citable-query-spec.ts (pure, client-safe); persistence and execution
// live in lib/stored-queries.ts.
//
// Hash design, following the RDA stored-query model the plan cites: the
// result hash is SHA-256 over the sorted list of "event-id@version-id"
// strings. The version-id slot holds a content fingerprint: a truncated
// SHA-256 of the event's canonical fields. A corrected title, date or
// description changes the fingerprint, so the hash changes exactly as it
// should, and drift can tell "changed" apart from "added/removed".
//
// TODO (2026-12-21, plan 77): plan 77's event version rows now exist, but
// only in the database; the free preview reads the JSON file, which has
// none. A slot filled with version ids on one tier and fingerprints on the
// other would make every row look changed when a citation is checked
// across tiers, so the fingerprint stays the slot's value for now. Swap to
// plan 77 version ids once every tier reads versioned data, and keep the
// fingerprint path for records minted before the swap: hashes stay
// verifiable against their stored result entries (lib/stored-queries.ts).

import { createHash, randomBytes } from "node:crypto";
import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";
import type { CitationStyles } from "./citations";
import { describeSpec, type StoredQuerySpec } from "./citable-query-spec";
import { compareIsoDates } from "./years";

export type { CitationStyles };

/** One captured result row: enough to re-derive the hash and to report
 * drift (added / removed / changed, with the titles as cited) without
 * pretending a version store exists. */
export interface ResultEntry {
  /** Compare side tag; absent for single-question specs. */
  side?: "left" | "right";
  eventId: string;
  /** Content fingerprint in the version-id slot (TODO 2026-12-21: plan 77
   * version id once every tier is versioned; see the note above). */
  version: string;
  title: string;
  /** ISO date as stored (representative day for fuzzy dates). */
  date: string;
  locationId: string;
  locationName: string;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf-8").digest("hex");
}

/**
 * Fingerprint of everything about an event a citation implicitly claims:
 * its title, date and precision, description, source, and where it sits.
 * Field order is fixed; absent fields are null, never omitted, so adding a
 * field later is a deliberate fingerprint change, not an accident.
 */
export function eventFingerprint(
  event: HistoricalEvent,
  location: HistoricalLocation,
): string {
  const canonical = JSON.stringify([
    event.id,
    event.title,
    event.date,
    event.datePrecision ?? null,
    event.dateText ?? null,
    event.description,
    event.source ?? null,
    event.sourceId ?? null,
    location.id,
    location.name,
    location.coordinates[0],
    location.coordinates[1],
  ]);
  return sha256Hex(canonical).slice(0, 16);
}

export function toResultEntry(
  event: HistoricalEvent,
  location: HistoricalLocation,
  side?: "left" | "right",
): ResultEntry {
  return {
    ...(side ? { side } : {}),
    eventId: event.id,
    version: eventFingerprint(event, location),
    title: event.title,
    date: event.date,
    locationId: location.id,
    locationName: location.name,
  };
}

/**
 * Deterministic ordering, part of the hash (RDA): by side (left before
 * right), then event date, then event id. Two executions against the same
 * store state produce the same order and the same hash, always.
 */
export function sortEntries(entries: ResultEntry[]): ResultEntry[] {
  const sideRank = (e: ResultEntry) =>
    e.side === "left" ? 0 : e.side === "right" ? 1 : 0;
  return [...entries].sort(
    (a, b) =>
      sideRank(a) - sideRank(b) ||
      compareIsoDates(a.date, b.date) ||
      (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0),
  );
}

function entryKey(entry: ResultEntry): string {
  const base = `${entry.eventId}@${entry.version}`;
  return entry.side ? `${entry.side}:${base}` : base;
}

/** SHA-256 over the sorted "event-id@version-id" lines. */
export function resultHash(entries: ResultEntry[]): string {
  return sha256Hex(sortEntries(entries).map(entryKey).join("\n"));
}

// ── Identifiers ─────────────────────────────────────────────────────────────

// The plan sketches an 8-character base62 id. Stored queries are unlisted
// (open question 139 defaults to link-only), so the id is the only thing
// between a citation and enumeration; 12 base62 characters is about 71
// bits, unguessable in practice, and still short enough to paste in a
// footnote. Random, never sequential: mint order leaks nothing.
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const QUERY_ID_LENGTH = 12;
const QUERY_ID_PATTERN = /^[0-9A-Za-z]{12}$/;

export function mintQueryId(): string {
  // Rejection sampling: 248 is the largest multiple of 62 under 256, so
  // bytes at or above it are discarded instead of biasing the alphabet.
  let id = "";
  while (id.length < QUERY_ID_LENGTH) {
    for (const byte of Array.from(randomBytes(QUERY_ID_LENGTH))) {
      if (byte >= 248) continue;
      id += BASE62[byte % 62];
      if (id.length === QUERY_ID_LENGTH) break;
    }
  }
  return id;
}

export function isQueryId(value: string): boolean {
  return QUERY_ID_PATTERN.test(value);
}

// ── Drift ───────────────────────────────────────────────────────────────────

export interface DriftReport {
  /** Entries the live query returns now that were not cited. */
  added: ResultEntry[];
  /** Cited entries the live query no longer returns. */
  removed: ResultEntry[];
  /** Same event (and side), different fingerprint: the row was corrected. */
  changed: Array<{ cited: ResultEntry; current: ResultEntry }>;
  /** True when live execution reproduces the cited set exactly. */
  unchanged: boolean;
}

function identityKey(entry: ResultEntry): string {
  return entry.side ? `${entry.side}:${entry.eventId}` : entry.eventId;
}

/**
 * Compares the cited entries with a live re-execution. A merged or
 * tombstoned event shows up as removed (plan 37 merge/tombstone metadata
 * does not exist yet, so the surviving-event note the plan wants cannot be
 * named honestly today; the landing page says "no longer returned", not
 * why).
 */
export function diffEntries(
  cited: ResultEntry[],
  current: ResultEntry[],
): DriftReport {
  const citedByKey = new Map(cited.map((e) => [identityKey(e), e]));
  const currentByKey = new Map(current.map((e) => [identityKey(e), e]));
  const added: ResultEntry[] = [];
  const removed: ResultEntry[] = [];
  const changed: DriftReport["changed"] = [];

  for (const entry of sortEntries(current)) {
    const before = citedByKey.get(identityKey(entry));
    if (!before) added.push(entry);
    else if (before.version !== entry.version) {
      changed.push({ cited: before, current: entry });
    }
  }
  for (const entry of sortEntries(cited)) {
    if (!currentByKey.has(identityKey(entry))) removed.push(entry);
  }
  return {
    added,
    removed,
    changed,
    unchanged: added.length === 0 && removed.length === 0 && changed.length === 0,
  };
}

// ── Citation text ───────────────────────────────────────────────────────────

export interface StoredQueryRecord {
  id: string;
  spec: StoredQuerySpec;
  /** Canonical JSON bytes of the spec, as stored. */
  queryJson: string;
  /** ISO timestamp, to the second, when the query was executed and stored. */
  executedAt: string;
  resultHash: string;
  resultCount: number;
  entries: ResultEntry[];
  /** Citation text in the five plan 62 styles, generated at mint time and
   * stored, so the text a reader copied never changes under them. */
  citation: CitationStyles;
  /** Dataset version the query executed against (plan 54 snapshot version
   * slot; today the store's version string). */
  dataVersion: string;
  /** When the underlying data last changed, as the store reported it. */
  dataLastUpdated: string;
}

const SITE_NAME = "History Map";

function longDate(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function mlaDate(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  const months = [
    "Jan.", "Feb.", "Mar.", "Apr.", "May", "June",
    "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec.",
  ];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function bibtexEscape(text: string): string {
  return text.replace(/[{}]/g, "");
}

/**
 * The five plan 62 styles for a stored query, rendered from one record so
 * the styles cannot drift into five different facts (same approach as
 * lib/citations.ts, whose record shape is snapshot-based and does not fit
 * a stored query). No author, site as author (plan 62 open question 96).
 * The citation names the question, the execution date, the count and the
 * result hash prefix, and resolves at the /q/ permalink. It claims only
 * what was captured: the set as executed, against the named dataset
 * version. No source text is reproduced, only event titles the map itself
 * publishes.
 */
export function queryCitationStyles(
  record: Omit<StoredQueryRecord, "citation">,
  url: string,
): CitationStyles {
  const title = describeSpec(record.spec);
  const executed = longDate(record.executedAt);
  const executedIsoDate = record.executedAt.slice(0, 10);
  const year = record.executedAt.slice(0, 4);
  const hashPrefix = record.resultHash.slice(0, 12);
  const count = `${record.resultCount} event${record.resultCount === 1 ? "" : "s"}`;

  const chicago =
    `"${title}." ${SITE_NAME}. Stored query ${record.id}, executed ${executed}, ` +
    `${count}, result hash ${hashPrefix}. Dataset version ${record.dataVersion}. ${url}.`;

  const mla =
    `"${title}." ${SITE_NAME}, stored query ${record.id}, ` +
    `${mlaDate(record.executedAt)}, ${url}. ${count}, result hash ${hashPrefix}.`;

  const apa =
    `${SITE_NAME}. (${year}). ${title} [Stored query ${record.id}, executed ` +
    `${executedIsoDate}, ${count}, result hash ${hashPrefix}]. ${url}`;

  const bibtex = [
    `@misc{historymap:q-${record.id},`,
    `  title = {${bibtexEscape(title)}},`,
    `  howpublished = {${SITE_NAME}},`,
    `  year = {${year}},`,
    `  note = {Stored query ${record.id}, executed ${record.executedAt}, ${count}, result hash ${record.resultHash}, dataset version ${record.dataVersion}},`,
    `  url = {${url}}`,
    `}`,
  ].join("\n");

  const cslJson = JSON.stringify(
    {
      id: `historymap:q-${record.id}`,
      type: "dataset",
      title,
      "container-title": SITE_NAME,
      URL: url,
      version: record.dataVersion,
      abstract:
        `Stored query ${record.id}: ${count} as executed ${record.executedAt}. ` +
        `Result hash (SHA-256) ${record.resultHash}.`,
      issued: {
        "date-parts": [executedIsoDate.split("-").map(Number)],
      },
    },
    null,
    2,
  );

  return { chicago, mla, apa, bibtex, cslJson };
}
