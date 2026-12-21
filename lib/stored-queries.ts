// Stored citable queries (plan 76): execution, minting, persistence,
// verification.
//
// Persistence decision: additive Postgres table via the existing
// ensureSchema pattern (lib/postgres-storage.ts) when POSTGRES_URL is set,
// because a citation must resolve forever and only the database survives
// serverless restarts. When it is not set, the same insert-only record
// shape goes to a JSON file (data/stored-queries.json, override with
// STORED_QUERIES_PATH), mirroring how lib/server-storage.ts falls back to
// data/map-data.json for local dev. The file backend is a local-dev
// convenience, not a durability claim: the landing page always names the
// dataset version the query executed against, so a citation minted over
// the seed file says so in its own text.
//
// Immutability: this module exposes insert and read, nothing else. A
// second click on the same view mints a second row with a new id and
// timestamp. There is no delete path, capped or otherwise.

import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import type { EventQuery } from "../app/map/utils/event-query";
import {
  canonicalSpec,
  canonicalSpecJson,
  type QueryFilters,
  type StoredQuerySpec,
} from "./citable-query-spec";
import {
  diffEntries,
  isQueryId,
  mintQueryId,
  queryCitationStyles,
  resultHash,
  sortEntries,
  toResultEntry,
  type DriftReport,
  type ResultEntry,
  type StoredQueryRecord,
} from "./citable-queries";
import { readData, searchEvents } from "./server-storage";
import * as pg from "./postgres-storage";
import { usePostgres as requestUsesDatabase } from "./storage-backend";

export type { DriftReport, ResultEntry, StoredQueryRecord };

const FILE_PATH =
  process.env["STORED_QUERIES_PATH"] ??
  path.resolve("data/stored-queries.json");

// Where a stored record lives is decided by the environment alone: a
// citation minted into the database must resolve for every reader, signed
// in or not, and reading one row by id is cheap. Who may mint, and whose
// live results a record is compared against, follow the reader's tier
// (citationAccess below), because minting writes to the database and
// re-running a question reads the full dataset.
function usePostgres(): boolean {
  return Boolean(process.env["POSTGRES_URL"]);
}

export interface CitationAccess {
  /** This request may store a new citation. */
  canMint: boolean;
  /** This request's live results come from the store the records live in,
   * so drift and current results mean something. */
  liveMatchesStore: boolean;
}

/**
 * Tier rules for citable queries. With a database, only a request the
 * database serves (signed in, or auth not configured) may mint or compare;
 * a free-preview reader still sees the cited record. Without one, the file
 * store is a local-dev convenience: Vercel does not keep files a function
 * writes, so a deployed preview refuses to mint rather than hand out a
 * permalink that 404s on the next request.
 */
export async function citationAccess(): Promise<CitationAccess> {
  if (usePostgres()) {
    const dbTier = await requestUsesDatabase();
    return { canMint: dbTier, liveMatchesStore: dbTier };
  }
  return { canMint: !process.env["VERCEL"], liveMatchesStore: true };
}

export class MintUnavailableError extends Error {
  constructor() {
    super(
      "Permanent citation links are stored in the database, which comes " +
        "with a signed-in account. The free preview can show this view but " +
        "cannot store a citation for it.",
    );
  }
}

// ── Execution ───────────────────────────────────────────────────────────────

function filtersToEventQuery(filters: QueryFilters): EventQuery {
  const query: EventQuery = {};
  if (filters.bbox) query.bbox = filters.bbox;
  if (filters.fromYear !== undefined) query.fromYear = filters.fromYear;
  if (filters.toYear !== undefined) query.toYear = filters.toYear;
  if (filters.q) query.q = filters.q;
  if (filters.sourceIds?.length) query.sourceIds = filters.sourceIds;
  if (filters.groupId) {
    query.groupId = filters.groupId;
    if (filters.includeDescendants) query.includeDescendants = true;
  }
  return query;
}

/**
 * Executes a spec against the live published store through the same
 * searchEvents path the map's search API uses (plan 30 slice). Compare
 * specs execute both sides and tag entries by side; an event returned by
 * both sides appears twice, once per side, and counts twice.
 */
export async function executeSpec(
  spec: StoredQuerySpec,
): Promise<ResultEntry[]> {
  if (spec.kind === "compare") {
    const [left, right] = await Promise.all([
      searchEvents(filtersToEventQuery(spec.left)),
      searchEvents(filtersToEventQuery(spec.right)),
    ]);
    return sortEntries([
      ...left.map((r) => toResultEntry(r.event, r.location, "left")),
      ...right.map((r) => toResultEntry(r.event, r.location, "right")),
    ]);
  }
  const results = await searchEvents(filtersToEventQuery(spec.filters));
  return sortEntries(results.map((r) => toResultEntry(r.event, r.location)));
}

// ── Creator identity and the daily cap (plan 43 slice) ─────────────────────

/**
 * HMAC of the minter's IP, for cap counting only. The raw IP is never
 * stored. Set STORED_QUERY_IP_SALT in production; without it the hash is
 * still not the raw IP, but a determined enumerator could reverse it, so
 * the salt is part of the deployment checklist, not a nicety.
 */
export function creatorIpHash(ip: string): string {
  const salt = process.env["STORED_QUERY_IP_SALT"] ?? "historical-map-plan76";
  return createHmac("sha256", salt).update(ip).digest("hex");
}

export const DAILY_MINT_CAP = (() => {
  const raw = Number(process.env["STORED_QUERY_DAILY_CAP"]);
  return Number.isInteger(raw) && raw > 0 ? raw : 20;
})();

export interface CapStatus {
  allowed: boolean;
  limit: number;
  usedToday: number;
  /** ISO timestamp when the cap resets (next UTC midnight). */
  resetsAt: string;
}

function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export async function mintCapStatus(
  ipHash: string,
  now = new Date(),
): Promise<CapStatus> {
  const since = startOfUtcDay(now).toISOString();
  const resetsAt = new Date(
    startOfUtcDay(now).getTime() + 24 * 60 * 60 * 1000,
  ).toISOString();
  const usedToday = usePostgres()
    ? await pg.countStoredQueriesByCreatorSince(ipHash, since)
    : readFileRows().filter(
        (r) => r.creatorIpHash === ipHash && r.executedAt >= since,
      ).length;
  return {
    allowed: usedToday < DAILY_MINT_CAP,
    limit: DAILY_MINT_CAP,
    usedToday,
    resetsAt,
  };
}

// ── Persistence ─────────────────────────────────────────────────────────────

interface PersistedRow extends StoredQueryRecord {
  creatorIpHash: string;
}

function readFileRows(): PersistedRow[] {
  try {
    const raw = fs.readFileSync(FILE_PATH, "utf-8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PersistedRow[]) : [];
  } catch {
    return [];
  }
}

function appendFileRow(row: PersistedRow): boolean {
  const rows = readFileRows();
  if (rows.some((r) => r.id === row.id)) return false;
  rows.push(row);
  fs.mkdirSync(path.dirname(FILE_PATH), { recursive: true });
  const tmp = FILE_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(rows, null, 2), "utf-8");
  fs.renameSync(tmp, FILE_PATH);
  return true;
}

async function insertRow(row: PersistedRow): Promise<boolean> {
  if (!usePostgres()) return appendFileRow(row);
  return pg.insertStoredQuery({
    id: row.id,
    queryJson: row.queryJson,
    executedAt: row.executedAt,
    resultHash: row.resultHash,
    resultCount: row.resultCount,
    resultEntries: row.entries,
    citation: row.citation,
    dataVersion: row.dataVersion,
    dataLastUpdated: row.dataLastUpdated,
    creatorIpHash: row.creatorIpHash,
  });
}

export async function getStoredQuery(
  id: string,
): Promise<StoredQueryRecord | null> {
  if (!isQueryId(id)) return null;
  if (!usePostgres()) {
    const row = readFileRows().find((r) => r.id === id);
    if (!row) return null;
    const { creatorIpHash: _omit, ...record } = row;
    // Re-canonicalise on read: a hand-edited file row fails loudly here
    // instead of rendering a question that was never stored.
    return { ...record, spec: canonicalSpec(record.spec) };
  }
  const row = await pg.getStoredQuery(id);
  if (!row) return null;
  return {
    id: row.id,
    spec: canonicalSpec(JSON.parse(row.queryJson) as unknown),
    queryJson: row.queryJson,
    executedAt: row.executedAt,
    resultHash: row.resultHash,
    resultCount: row.resultCount,
    entries: row.resultEntries as ResultEntry[],
    citation: row.citation as StoredQueryRecord["citation"],
    dataVersion: row.dataVersion,
    dataLastUpdated: row.dataLastUpdated,
  };
}

// ── Minting ─────────────────────────────────────────────────────────────────

export class MintCapError extends Error {
  constructor(public readonly status: CapStatus) {
    super(
      `Daily citation limit reached: ${status.limit} stored queries per ` +
        `day. The limit resets at ${status.resetsAt} (UTC).`,
    );
  }
}

/**
 * The one minting path: a human click, executed and stored in one step.
 * `urlForId` builds the permalink the citation text will carry, so the
 * stored text names the real origin it was minted on. Throws MintCapError
 * when the creator is over the daily cap; the caller renders the plain
 * message. There is deliberately no API-key or bulk path (plan 43: an API
 * that mints identifiers on demand is a spam vector).
 */
export async function mintStoredQuery(
  rawSpec: unknown,
  ip: string,
  urlForId: (id: string) => string,
  now = new Date(),
): Promise<StoredQueryRecord> {
  const spec = canonicalSpec(rawSpec);
  if (!(await citationAccess()).canMint) throw new MintUnavailableError();
  const ipHash = creatorIpHash(ip);
  const cap = await mintCapStatus(ipHash, now);
  if (!cap.allowed) throw new MintCapError(cap);

  const [entries, data] = await Promise.all([executeSpec(spec), readData()]);
  // To the second, per the plan: sub-second precision would imply a
  // ordering guarantee the store does not make.
  const executedAt = new Date(
    Math.floor(now.getTime() / 1000) * 1000,
  ).toISOString();

  for (let attempt = 0; attempt < 5; attempt++) {
    const id = mintQueryId();
    const base: Omit<StoredQueryRecord, "citation"> = {
      id,
      spec,
      queryJson: canonicalSpecJson(spec),
      executedAt,
      resultHash: resultHash(entries),
      resultCount: entries.length,
      entries,
      dataVersion: data.version,
      dataLastUpdated: data.lastUpdated,
    };
    const record: StoredQueryRecord = {
      ...base,
      citation: queryCitationStyles(base, urlForId(id)),
    };
    if (await insertRow({ ...record, creatorIpHash: ipHash })) {
      // Aggregate-count hook for plan 44: a structured log line, no reader
      // identity. Plan 44's counting surface does not exist yet.
      console.info(
        JSON.stringify({ event: "stored_query_minted", kind: spec.kind }),
      );
      return record;
    }
  }
  throw new Error("could not mint a unique stored query id");
}

// ── Verification ────────────────────────────────────────────────────────────

export interface Verification {
  /**
   * Stored-record integrity: re-hashing the stored entries reproduces the
   * stored hash. This proves the record was not altered after minting.
   * It is NOT the plan's as-of re-execution against plan 77's version
   * rows, which is not wired yet (TODO 2026-12-21, plan 77: rebuild each
   * cited event from its version row as of executedAt), so no code here
   * pretends to re-run the question against the past.
   */
  recordIntegrityOk: boolean;
  /** Live re-execution compared with the cited entries. */
  drift: DriftReport;
  /** The live result set, for the landing page's current-results list. */
  currentEntries: ResultEntry[];
  verifiedAt: string;
}

export async function verifyStoredQuery(
  record: StoredQueryRecord,
): Promise<Verification> {
  const currentEntries = await executeSpec(record.spec);
  console.info(
    JSON.stringify({ event: "stored_query_verified", kind: record.spec.kind }),
  );
  return {
    recordIntegrityOk: resultHash(record.entries) === record.resultHash,
    drift: diffEntries(record.entries, currentEntries),
    currentEntries,
    verifiedAt: new Date().toISOString(),
  };
}
