// Plan 72 persistence. Two backends chosen the same way lib/server-storage.ts
// chooses: Postgres when POSTGRES_URL is set (additive tables created on
// demand, the ensureSchema pattern from lib/postgres-storage.ts, kept in
// this file so plan 72 does not edit that shared file), otherwise a JSON
// file beside the map data for local dev. The JSON backend rewrites the
// whole file per mutation; that is fine at local-dev scale and is not the
// deployed path.
//
// Tables: webhook_endpoints, webhook_deliveries, webhook_changes. The
// change log is the minimal honest stand-in for plan 37 version rows: a
// delivery is only ever created from a recorded change row, and the
// delivery id is deterministic per (change, endpoint), so re-running
// fan-out cannot double-enqueue.

import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import type {
  DeliveryState,
  WebhookChange,
  WebhookDelivery,
  WebhookEndpoint,
} from "./core";

export interface WebhookStore {
  createEndpoint(e: WebhookEndpoint): Promise<void>;
  getEndpoint(id: string): Promise<WebhookEndpoint | null>;
  listEndpoints(ownerKeyId?: string): Promise<WebhookEndpoint[]>;
  updateEndpoint(e: WebhookEndpoint): Promise<void>;
  deleteEndpoint(id: string): Promise<boolean>;
  /** Returns false when the change was already recorded. */
  insertChange(c: WebhookChange): Promise<boolean>;
  /** Returns false when the delivery already exists (fan-out re-run). */
  insertDelivery(d: WebhookDelivery): Promise<boolean>;
  getDelivery(id: string): Promise<WebhookDelivery | null>;
  listDeliveries(filter: {
    ownerKeyId?: string;
    endpointId?: string;
    state?: DeliveryState;
    limit?: number;
  }): Promise<WebhookDelivery[]>;
  updateDelivery(d: WebhookDelivery): Promise<void>;
  listDueDeliveries(nowIso: string, limit: number): Promise<WebhookDelivery[]>;
}

function usePostgres(): boolean {
  return Boolean(process.env["POSTGRES_URL"]);
}

// ── JSON file backend ───────────────────────────────────────────────────────

interface FileState {
  endpoints: WebhookEndpoint[];
  deliveries: WebhookDelivery[];
  changes: WebhookChange[];
}

function filePath(): string {
  return (
    process.env["WEBHOOK_DATA_PATH"] ??
    path.resolve("data/webhooks.json")
  );
}

function readState(): FileState {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath(), "utf-8")) as Partial<FileState>;
    return {
      endpoints: parsed.endpoints ?? [],
      deliveries: parsed.deliveries ?? [],
      changes: parsed.changes ?? [],
    };
  } catch {
    return { endpoints: [], deliveries: [], changes: [] };
  }
}

function writeState(state: FileState): void {
  const target = filePath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf-8");
  fs.renameSync(tmp, target);
}

const fileStore: WebhookStore = {
  async createEndpoint(e) {
    const s = readState();
    s.endpoints.push(e);
    writeState(s);
  },
  async getEndpoint(id) {
    return readState().endpoints.find((e) => e.id === id) ?? null;
  },
  async listEndpoints(ownerKeyId) {
    const all = readState().endpoints;
    return ownerKeyId ? all.filter((e) => e.ownerKeyId === ownerKeyId) : all;
  },
  async updateEndpoint(e) {
    const s = readState();
    const i = s.endpoints.findIndex((x) => x.id === e.id);
    if (i >= 0) s.endpoints[i] = e;
    writeState(s);
  },
  async deleteEndpoint(id) {
    const s = readState();
    const before = s.endpoints.length;
    s.endpoints = s.endpoints.filter((e) => e.id !== id);
    s.deliveries = s.deliveries.filter((d) => d.endpointId !== id);
    writeState(s);
    return s.endpoints.length < before;
  },
  async insertChange(c) {
    const s = readState();
    if (s.changes.some((x) => x.id === c.id)) return false;
    s.changes.push(c);
    writeState(s);
    return true;
  },
  async insertDelivery(d) {
    const s = readState();
    if (s.deliveries.some((x) => x.id === d.id)) return false;
    s.deliveries.push(d);
    writeState(s);
    return true;
  },
  async getDelivery(id) {
    return readState().deliveries.find((d) => d.id === id) ?? null;
  },
  async listDeliveries(filter) {
    let rows = readState().deliveries;
    if (filter.ownerKeyId) rows = rows.filter((d) => d.ownerKeyId === filter.ownerKeyId);
    if (filter.endpointId) rows = rows.filter((d) => d.endpointId === filter.endpointId);
    if (filter.state) rows = rows.filter((d) => d.state === filter.state);
    rows = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 100);
  },
  async updateDelivery(d) {
    const s = readState();
    const i = s.deliveries.findIndex((x) => x.id === d.id);
    if (i >= 0) s.deliveries[i] = d;
    writeState(s);
  },
  async listDueDeliveries(nowIso, limit) {
    return readState()
      .deliveries.filter(
        (d) => d.state === "pending" && d.nextRetryAt !== null && d.nextRetryAt <= nowIso,
      )
      .sort((a, b) => (a.nextRetryAt ?? "").localeCompare(b.nextRetryAt ?? ""))
      .slice(0, limit);
  },
};

// ── Postgres backend ────────────────────────────────────────────────────────

let client: ReturnType<typeof postgres> | null = null;
function sql() {
  if (!client) {
    const url = process.env["POSTGRES_URL"];
    if (!url) throw new Error("POSTGRES_URL is not set");
    client = postgres(url, { max: 5 });
  }
  return client;
}

let schemaReady: Promise<void> | null = null;
function ensureWebhookSchema(): Promise<void> {
  schemaReady ??= (async () => {
    const db = sql();
    await db`
      CREATE TABLE IF NOT EXISTS webhook_endpoints (
        id text PRIMARY KEY,
        owner_key_id text NOT NULL,
        url text NOT NULL,
        secret_hash text NOT NULL,
        prev_secret_hash text,
        prev_secret_expires_at timestamptz,
        event_types text[] NOT NULL,
        filter jsonb,
        enabled boolean NOT NULL DEFAULT true,
        disabled_at timestamptz,
        disabled_reason text,
        failing_since timestamptz,
        last_success_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      )`;
    await db`CREATE INDEX IF NOT EXISTS webhook_endpoints_owner_idx
             ON webhook_endpoints (owner_key_id)`;
    await db`
      CREATE TABLE IF NOT EXISTS webhook_changes (
        id text PRIMARY KEY,
        type text NOT NULL,
        event_id text NOT NULL,
        version_id text NOT NULL,
        changed_fields text[] NOT NULL,
        occurred_at timestamptz NOT NULL,
        snapshot jsonb NOT NULL,
        test boolean NOT NULL DEFAULT false
      )`;
    await db`
      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id text PRIMARY KEY,
        change_id text NOT NULL REFERENCES webhook_changes(id) ON DELETE CASCADE,
        endpoint_id text NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
        owner_key_id text NOT NULL,
        event_type text NOT NULL,
        event_id text NOT NULL,
        version_id text NOT NULL,
        payload jsonb NOT NULL,
        state text NOT NULL,
        attempts int NOT NULL DEFAULT 0,
        last_status int,
        last_error text,
        last_latency_ms int,
        next_retry_at timestamptz,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        delivered_at timestamptz,
        dead_at timestamptz
      )`;
    await db`CREATE INDEX IF NOT EXISTS webhook_deliveries_due_idx
             ON webhook_deliveries (state, next_retry_at)`;
    await db`CREATE INDEX IF NOT EXISTS webhook_deliveries_owner_idx
             ON webhook_deliveries (owner_key_id, created_at DESC)`;
  })();
  return schemaReady;
}

type Row = Record<string, unknown>;
const iso = (v: unknown): string | null =>
  v === null || v === undefined ? null : new Date(v as string).toISOString();

function toEndpoint(r: Row): WebhookEndpoint {
  return {
    id: r["id"] as string,
    ownerKeyId: r["owner_key_id"] as string,
    url: r["url"] as string,
    secretHash: r["secret_hash"] as string,
    prevSecretHash: (r["prev_secret_hash"] as string | null) ?? null,
    prevSecretExpiresAt: iso(r["prev_secret_expires_at"]),
    eventTypes: r["event_types"] as WebhookEndpoint["eventTypes"],
    filter: (r["filter"] as WebhookEndpoint["filter"]) ?? null,
    enabled: r["enabled"] as boolean,
    disabledAt: iso(r["disabled_at"]),
    disabledReason: (r["disabled_reason"] as string | null) ?? null,
    failingSince: iso(r["failing_since"]),
    lastSuccessAt: iso(r["last_success_at"]),
    createdAt: iso(r["created_at"])!,
    updatedAt: iso(r["updated_at"])!,
  };
}

function toDelivery(r: Row): WebhookDelivery {
  return {
    id: r["id"] as string,
    changeId: r["change_id"] as string,
    endpointId: r["endpoint_id"] as string,
    ownerKeyId: r["owner_key_id"] as string,
    eventType: r["event_type"] as WebhookDelivery["eventType"],
    eventId: r["event_id"] as string,
    versionId: r["version_id"] as string,
    payload: r["payload"] as Record<string, unknown>,
    state: r["state"] as DeliveryState,
    attempts: r["attempts"] as number,
    lastStatus: (r["last_status"] as number | null) ?? null,
    lastError: (r["last_error"] as string | null) ?? null,
    lastLatencyMs: (r["last_latency_ms"] as number | null) ?? null,
    nextRetryAt: iso(r["next_retry_at"]),
    createdAt: iso(r["created_at"])!,
    updatedAt: iso(r["updated_at"])!,
    deliveredAt: iso(r["delivered_at"]),
    deadAt: iso(r["dead_at"]),
  };
}

const pgStore: WebhookStore = {
  async createEndpoint(e) {
    await ensureWebhookSchema();
    await sql()`
      INSERT INTO webhook_endpoints (id, owner_key_id, url, secret_hash,
        prev_secret_hash, prev_secret_expires_at, event_types, filter, enabled,
        disabled_at, disabled_reason, failing_since, last_success_at,
        created_at, updated_at)
      VALUES (${e.id}, ${e.ownerKeyId}, ${e.url}, ${e.secretHash},
        ${e.prevSecretHash}, ${e.prevSecretExpiresAt}, ${e.eventTypes},
        ${e.filter ? sql().json(e.filter as never) : null}, ${e.enabled},
        ${e.disabledAt}, ${e.disabledReason}, ${e.failingSince},
        ${e.lastSuccessAt}, ${e.createdAt}, ${e.updatedAt})`;
  },
  async getEndpoint(id) {
    await ensureWebhookSchema();
    const rows = await sql()<Row[]>`SELECT * FROM webhook_endpoints WHERE id = ${id}`;
    return rows[0] ? toEndpoint(rows[0]) : null;
  },
  async listEndpoints(ownerKeyId) {
    await ensureWebhookSchema();
    const rows = ownerKeyId
      ? await sql()<Row[]>`SELECT * FROM webhook_endpoints
                           WHERE owner_key_id = ${ownerKeyId} ORDER BY created_at`
      : await sql()<Row[]>`SELECT * FROM webhook_endpoints ORDER BY created_at`;
    return rows.map(toEndpoint);
  },
  async updateEndpoint(e) {
    await ensureWebhookSchema();
    await sql()`
      UPDATE webhook_endpoints SET url = ${e.url}, secret_hash = ${e.secretHash},
        prev_secret_hash = ${e.prevSecretHash},
        prev_secret_expires_at = ${e.prevSecretExpiresAt},
        event_types = ${e.eventTypes},
        filter = ${e.filter ? sql().json(e.filter as never) : null},
        enabled = ${e.enabled}, disabled_at = ${e.disabledAt},
        disabled_reason = ${e.disabledReason}, failing_since = ${e.failingSince},
        last_success_at = ${e.lastSuccessAt}, updated_at = ${e.updatedAt}
      WHERE id = ${e.id}`;
  },
  async deleteEndpoint(id) {
    await ensureWebhookSchema();
    const result = await sql()`DELETE FROM webhook_endpoints WHERE id = ${id}`;
    return result.count > 0;
  },
  async insertChange(c) {
    await ensureWebhookSchema();
    const result = await sql()`
      INSERT INTO webhook_changes (id, type, event_id, version_id,
        changed_fields, occurred_at, snapshot, test)
      VALUES (${c.id}, ${c.type}, ${c.eventId}, ${c.versionId},
        ${c.changedFields}, ${c.occurredAt}, ${sql().json(c.snapshot as never)},
        ${c.test ?? false})
      ON CONFLICT (id) DO NOTHING`;
    return result.count > 0;
  },
  async insertDelivery(d) {
    await ensureWebhookSchema();
    const result = await sql()`
      INSERT INTO webhook_deliveries (id, change_id, endpoint_id, owner_key_id,
        event_type, event_id, version_id, payload, state, attempts, last_status,
        last_error, last_latency_ms, next_retry_at, created_at, updated_at,
        delivered_at, dead_at)
      VALUES (${d.id}, ${d.changeId}, ${d.endpointId}, ${d.ownerKeyId},
        ${d.eventType}, ${d.eventId}, ${d.versionId},
        ${sql().json(d.payload as never)}, ${d.state}, ${d.attempts},
        ${d.lastStatus}, ${d.lastError}, ${d.lastLatencyMs}, ${d.nextRetryAt},
        ${d.createdAt}, ${d.updatedAt}, ${d.deliveredAt}, ${d.deadAt})
      ON CONFLICT (id) DO NOTHING`;
    return result.count > 0;
  },
  async getDelivery(id) {
    await ensureWebhookSchema();
    const rows = await sql()<Row[]>`SELECT * FROM webhook_deliveries WHERE id = ${id}`;
    return rows[0] ? toDelivery(rows[0]) : null;
  },
  async listDeliveries(filter) {
    await ensureWebhookSchema();
    const rows = await sql()<Row[]>`
      SELECT * FROM webhook_deliveries
      WHERE (${filter.ownerKeyId ?? null}::text IS NULL OR owner_key_id = ${filter.ownerKeyId ?? null})
        AND (${filter.endpointId ?? null}::text IS NULL OR endpoint_id = ${filter.endpointId ?? null})
        AND (${filter.state ?? null}::text IS NULL OR state = ${filter.state ?? null})
      ORDER BY created_at DESC
      LIMIT ${filter.limit ?? 100}`;
    return rows.map(toDelivery);
  },
  async updateDelivery(d) {
    await ensureWebhookSchema();
    await sql()`
      UPDATE webhook_deliveries SET state = ${d.state}, attempts = ${d.attempts},
        last_status = ${d.lastStatus}, last_error = ${d.lastError},
        last_latency_ms = ${d.lastLatencyMs}, next_retry_at = ${d.nextRetryAt},
        updated_at = ${d.updatedAt}, delivered_at = ${d.deliveredAt},
        dead_at = ${d.deadAt}
      WHERE id = ${d.id}`;
  },
  async listDueDeliveries(nowIso, limit) {
    await ensureWebhookSchema();
    const rows = await sql()<Row[]>`
      SELECT * FROM webhook_deliveries
      WHERE state = 'pending' AND next_retry_at IS NOT NULL AND next_retry_at <= ${nowIso}
      ORDER BY next_retry_at ASC LIMIT ${limit}`;
    return rows.map(toDelivery);
  },
};

export function webhookStore(): WebhookStore {
  return usePostgres() ? pgStore : fileStore;
}
