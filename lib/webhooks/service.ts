// Plan 72 service layer: endpoint management, fan-out from recorded
// changes, and the delivery worker.
//
// Honest-slice boundaries, because the foundation plans are docs, not code:
// - Plan 59 API keys / dashboard: not built. Management auth is a bearer
//   key from WEBHOOK_API_KEYS (comma-separated, one owner per key), falling
//   back to the existing MAP_API_KEY as a single owner. With neither set,
//   the management API answers 501 instead of running open: an open
//   endpoint-creation API would be an SSRF cannon. ownerKeyId is a hash of
//   the key, ready to become a plan 59 key id.
// - Plan 34 BullMQ queues: not built. Delivery state is the
//   webhook_deliveries table itself (the durable log), first attempts fire
//   in-process after fan-out, and retries are driven by POST
//   /api/v1/webhooks/run-due from a cron. Per-endpoint isolation is by
//   grouping: endpoints run in parallel, max two in flight per endpoint,
//   so one dead server cannot head-of-line-block the rest.
// - Plan 37 version rows / plan 62 version ids: not built. Producers record
//   a change row here; versionId carries the change id until plan 37 lands.
// - Plan 43 limits: a small in-memory per-owner management limiter only.
// - Plan 44 analytics: delivery rows are the counts; nothing aggregates yet.

import { createHash, timingSafeEqual } from "node:crypto";
import { siteBase } from "../year-pages";
import { readData } from "../server-storage";
import {
  buildPayload,
  deliveryIdFor,
  filterMatches,
  generateSecret,
  hashSecret,
  newId,
  retryDelayMs,
  signPayload,
  validateEndpointUrl,
  validateEventTypes,
  validateFilter,
  DELIVERY_TIMEOUT_MS,
  DISABLE_AFTER_FAILING_MS,
  MAX_ATTEMPTS,
  MAX_ENDPOINTS_PER_OWNER,
  REPLAY_WINDOW_MS,
  SECRET_ROTATION_WINDOW_MS,
  type UrlGuardOptions,
  type WebhookChange,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEventType,
} from "./core";
import { webhookStore, type WebhookStore } from "./store";

export class WebhookError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface ServiceOptions {
  store?: WebhookStore;
  now?: () => Date;
  rng?: () => number;
  /** Test-only, see UrlGuardOptions. The HTTP API never sets these. */
  urlGuard?: UrlGuardOptions;
  fetchFn?: typeof fetch;
  /** Await first delivery attempts instead of firing them in the background. */
  awaitDelivery?: boolean;
}

function resolve(opts: ServiceOptions) {
  return {
    store: opts.store ?? webhookStore(),
    now: opts.now ?? (() => new Date()),
    rng: opts.rng ?? Math.random,
    urlGuard: opts.urlGuard ?? {},
    fetchFn: opts.fetchFn ?? fetch,
    awaitDelivery: opts.awaitDelivery ?? false,
  };
}

// ── Auth (plan 59 stand-in) ─────────────────────────────────────────────────

function configuredKeys(): string[] {
  const multi = process.env["WEBHOOK_API_KEYS"];
  if (multi) return multi.split(",").map((k) => k.trim()).filter(Boolean);
  const single = process.env["MAP_API_KEY"];
  return single ? [single] : [];
}

export function webhooksConfigured(): boolean {
  return configuredKeys().length > 0;
}

/** Returns the owner id for a presented key, or null. Constant-time per key. */
export function ownerForKey(presented: string | null): string | null {
  if (!presented) return null;
  const presentedHash = createHash("sha256").update(presented).digest();
  for (const key of configuredKeys()) {
    const keyHash = createHash("sha256").update(key).digest();
    if (timingSafeEqual(presentedHash, keyHash))
      return `key_${keyHash.toString("hex").slice(0, 16)}`;
  }
  return null;
}

// Plan 43 stand-in: 60 management calls per owner per minute, in-memory.
const rateBuckets = new Map<string, number[]>();
export function checkManagementRate(ownerKeyId: string): boolean {
  const now = Date.now();
  const bucket = (rateBuckets.get(ownerKeyId) ?? []).filter((t) => now - t < 60_000);
  if (bucket.length >= 60) {
    rateBuckets.set(ownerKeyId, bucket);
    return false;
  }
  bucket.push(now);
  rateBuckets.set(ownerKeyId, bucket);
  return true;
}

// ── Endpoint management ─────────────────────────────────────────────────────

export function publicEndpoint(e: WebhookEndpoint) {
  return {
    id: e.id,
    url: e.url,
    eventTypes: e.eventTypes,
    filter: e.filter,
    enabled: e.enabled,
    disabledAt: e.disabledAt,
    disabledReason: e.disabledReason,
    failingSince: e.failingSince,
    lastSuccessAt: e.lastSuccessAt,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

export async function createEndpoint(
  ownerKeyId: string,
  input: { url?: unknown; eventTypes?: unknown; filter?: unknown },
  opts: ServiceOptions = {},
): Promise<{
  endpoint: ReturnType<typeof publicEndpoint>;
  secret: string;
  matchedExistingEvents: number | null;
  coverageNote: string | null;
}> {
  const { store, now, urlGuard } = resolve(opts);
  if (typeof input.url !== "string" || input.url.length > 2048)
    throw new WebhookError("url is required (max 2048 chars)", 400);
  let url: URL;
  let eventTypes: WebhookEventType[];
  let filter;
  try {
    url = await validateEndpointUrl(input.url, { ...urlGuard, resolveDns: true });
    eventTypes = validateEventTypes(input.eventTypes);
    filter = validateFilter(input.filter);
  } catch (err) {
    throw new WebhookError(err instanceof Error ? err.message : "invalid input", 400);
  }
  const existing = await store.listEndpoints(ownerKeyId);
  if (existing.length >= MAX_ENDPOINTS_PER_OWNER)
    throw new WebhookError(
      `endpoint limit reached (${MAX_ENDPOINTS_PER_OWNER} per key)`,
      409,
    );

  const secret = generateSecret();
  const ts = now().toISOString();
  const endpoint: WebhookEndpoint = {
    id: newId("whe"),
    ownerKeyId,
    url: url.toString(),
    secretHash: hashSecret(secret),
    prevSecretHash: null,
    prevSecretExpiresAt: null,
    eventTypes,
    filter,
    enabled: true,
    disabledAt: null,
    disabledReason: null,
    failingSince: null,
    lastSuccessAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  await store.createEndpoint(endpoint);

  // Plan 60 honesty, minimal slice: say how many existing published events
  // the filter matches, so a subscription over a thin area does not look
  // broken when it simply has nothing to report yet. Seed events count for
  // coverage only; they are never change events.
  let matchedExistingEvents: number | null = null;
  let coverageNote: string | null = null;
  if (filter) {
    try {
      const data = await readData();
      matchedExistingEvents = 0;
      for (const location of data.locations) {
        for (const event of location.events) {
          if (
            filterMatches(filter, {
              date: event.date,
              locationId: location.id,
              coordinates: location.coordinates,
              sourceId: event.sourceId,
            })
          )
            matchedExistingEvents += 1;
        }
      }
      if (matchedExistingEvents === 0)
        coverageNote =
          "This filter matches no currently published events. Deliveries will start when a matching event is published or changed; silence until then is expected, not a delivery failure.";
    } catch {
      matchedExistingEvents = null;
    }
  }

  return { endpoint: publicEndpoint(endpoint), secret, matchedExistingEvents, coverageNote };
}

async function ownedEndpoint(
  store: WebhookStore,
  ownerKeyId: string,
  id: string,
): Promise<WebhookEndpoint> {
  const endpoint = await store.getEndpoint(id);
  // Same 404 for missing and not-yours: do not leak other owners' ids.
  if (!endpoint || endpoint.ownerKeyId !== ownerKeyId)
    throw new WebhookError("endpoint not found", 404);
  return endpoint;
}

export async function listEndpoints(ownerKeyId: string, opts: ServiceOptions = {}) {
  const { store } = resolve(opts);
  const endpoints = await store.listEndpoints(ownerKeyId);
  const out = [];
  for (const e of endpoints) {
    const pending = await store.listDeliveries({
      endpointId: e.id,
      state: "pending",
      limit: 1000,
    });
    const dead = await store.listDeliveries({
      endpointId: e.id,
      state: "dead",
      limit: 1000,
    });
    out.push({
      ...publicEndpoint(e),
      queueDepth: pending.length,
      deadLetterCount: dead.length,
    });
  }
  return out;
}

export async function updateEndpoint(
  ownerKeyId: string,
  id: string,
  patch: { enabled?: unknown; eventTypes?: unknown; filter?: unknown },
  opts: ServiceOptions = {},
) {
  const { store, now } = resolve(opts);
  const endpoint = await ownedEndpoint(store, ownerKeyId, id);
  try {
    if (patch.eventTypes !== undefined)
      endpoint.eventTypes = validateEventTypes(patch.eventTypes);
    if (patch.filter !== undefined) endpoint.filter = validateFilter(patch.filter);
  } catch (err) {
    throw new WebhookError(err instanceof Error ? err.message : "invalid input", 400);
  }
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== "boolean")
      throw new WebhookError("enabled must be a boolean", 400);
    if (patch.enabled && !endpoint.enabled) {
      // Re-enabling replays nothing automatically (plan 72): dead-lettered
      // deliveries stay in the DLQ for manual replay.
      endpoint.enabled = true;
      endpoint.disabledAt = null;
      endpoint.disabledReason = null;
      endpoint.failingSince = null;
    } else if (!patch.enabled && endpoint.enabled) {
      await disableEndpoint(store, endpoint, "disabled_by_owner", now());
    }
  }
  endpoint.updatedAt = now().toISOString();
  await store.updateEndpoint(endpoint);
  return publicEndpoint(endpoint);
}

export async function deleteEndpoint(
  ownerKeyId: string,
  id: string,
  opts: ServiceOptions = {},
): Promise<boolean> {
  const { store } = resolve(opts);
  await ownedEndpoint(store, ownerKeyId, id);
  return store.deleteEndpoint(id);
}

/**
 * Rotation with dual validity: the old secret keeps signing (as a second
 * v1 value) for 24 hours. The new secret is shown once, like at creation.
 */
export async function rotateSecret(
  ownerKeyId: string,
  id: string,
  opts: ServiceOptions = {},
): Promise<{ secret: string; previousSecretValidUntil: string }> {
  const { store, now } = resolve(opts);
  const endpoint = await ownedEndpoint(store, ownerKeyId, id);
  const secret = generateSecret();
  const validUntil = new Date(now().getTime() + SECRET_ROTATION_WINDOW_MS);
  endpoint.prevSecretHash = endpoint.secretHash;
  endpoint.prevSecretExpiresAt = validUntil.toISOString();
  endpoint.secretHash = hashSecret(secret);
  endpoint.updatedAt = now().toISOString();
  await store.updateEndpoint(endpoint);
  return { secret, previousSecretValidUntil: validUntil.toISOString() };
}

/**
 * Disabling dead-letters pending deliveries: they stay replayable by hand
 * for 15 days, but nothing fires automatically if the endpoint returns.
 */
async function disableEndpoint(
  store: WebhookStore,
  endpoint: WebhookEndpoint,
  reason: string,
  at: Date,
): Promise<void> {
  endpoint.enabled = false;
  endpoint.disabledAt = at.toISOString();
  endpoint.disabledReason = reason;
  endpoint.updatedAt = at.toISOString();
  await store.updateEndpoint(endpoint);
  const pending = await store.listDeliveries({
    endpointId: endpoint.id,
    state: "pending",
    limit: 1000,
  });
  for (const d of pending) {
    d.state = "dead";
    d.deadAt = at.toISOString();
    d.nextRetryAt = null;
    d.lastError = d.lastError ?? `endpoint_disabled:${reason}`;
    d.updatedAt = at.toISOString();
    await store.updateDelivery(d);
  }
}

// ── Fan-out ─────────────────────────────────────────────────────────────────

export interface RecordChangeInput {
  type: WebhookEventType;
  eventId: string;
  versionId?: string;
  changedFields?: string[];
  snapshot?: WebhookChange["snapshot"];
  /** Restrict fan-out to one endpoint (test ping). */
  onlyEndpointId?: string;
  test?: boolean;
  /** Stable change id for idempotent producers; generated when omitted. */
  changeId?: string;
}

/**
 * Records a change and enqueues one delivery per matching enabled endpoint.
 * Never throws into the caller by default in the mutation routes (they wrap
 * it), because a webhook failure must not fail the publish itself; the
 * change row is written before any delivery is attempted.
 */
export async function recordChange(
  input: RecordChangeInput,
  opts: ServiceOptions = {},
): Promise<{ change: WebhookChange; deliveries: WebhookDelivery[] }> {
  const resolved = resolve(opts);
  const { store, now } = resolved;
  const change: WebhookChange = {
    id: input.changeId ?? newId("chg"),
    type: input.type,
    eventId: input.eventId,
    versionId: input.versionId ?? input.changeId ?? "",
    changedFields: input.changedFields ?? [],
    occurredAt: now().toISOString(),
    snapshot: input.snapshot ?? {},
    test: input.test ?? false,
  };
  if (!change.versionId) change.versionId = change.id;
  await store.insertChange(change);

  const endpoints = (await store.listEndpoints()).filter(
    (e) =>
      e.enabled &&
      (!input.onlyEndpointId || e.id === input.onlyEndpointId) &&
      e.eventTypes.includes(change.type) &&
      filterMatches(e.filter, change.snapshot),
  );

  const deliveries: WebhookDelivery[] = [];
  for (const endpoint of endpoints) {
    const id = deliveryIdFor(change.id, endpoint.id);
    const delivery: WebhookDelivery = {
      id,
      changeId: change.id,
      endpointId: endpoint.id,
      ownerKeyId: endpoint.ownerKeyId,
      eventType: change.type,
      eventId: change.eventId,
      versionId: change.versionId,
      payload: buildPayload(change, id, siteBase()),
      state: "pending",
      attempts: 0,
      lastStatus: null,
      lastError: null,
      lastLatencyMs: null,
      nextRetryAt: now().toISOString(),
      createdAt: now().toISOString(),
      updatedAt: now().toISOString(),
      deliveredAt: null,
      deadAt: null,
    };
    if (await store.insertDelivery(delivery)) deliveries.push(delivery);
  }

  if (deliveries.length > 0) {
    const run = runDueDeliveries(opts);
    if (resolved.awaitDelivery) await run;
    else void run.catch((err) => console.error("webhook delivery run failed", err));
  }
  return { change, deliveries };
}

/**
 * Fire-and-forget wrapper for mutation routes: a webhook failure must never
 * fail the publish itself. The change row is the durable record; if even
 * that write fails, it is logged, not hidden.
 */
export function recordChangeSafe(input: RecordChangeInput): void {
  void recordChange(input).catch((err) =>
    console.error("webhook fan-out failed", err),
  );
}

/** Test ping: a synthetic event.published to one endpoint, marked test. */
export async function sendTestPing(
  ownerKeyId: string,
  endpointId: string,
  opts: ServiceOptions = {},
): Promise<WebhookDelivery> {
  const { store } = resolve(opts);
  const endpoint = await ownedEndpoint(store, ownerKeyId, endpointId);
  if (!endpoint.enabled)
    throw new WebhookError("endpoint is disabled; re-enable it to test", 409);
  const { deliveries } = await recordChange(
    {
      type: "event.published",
      eventId: "test",
      changedFields: [],
      snapshot: {},
      onlyEndpointId: endpointId,
      test: true,
    },
    // A ping to an endpoint subscribed only to other types still goes out:
    // its job is verifying the signature check, not the subscription. The
    // eventTypes filter in recordChange would drop it, so widen temporarily
    // is wrong; instead require nothing and rely on onlyEndpointId plus a
    // direct enqueue below when filtered out.
    opts,
  );
  const delivery = deliveries[0];
  if (delivery) {
    return (await store.getDelivery(delivery.id)) ?? delivery;
  }
  // Filtered out by eventTypes/filter: enqueue directly for this endpoint.
  const resolved = resolve(opts);
  const change: WebhookChange = {
    id: newId("chg"),
    type: "event.published",
    eventId: "test",
    versionId: "",
    changedFields: [],
    occurredAt: resolved.now().toISOString(),
    snapshot: {},
    test: true,
  };
  change.versionId = change.id;
  await store.insertChange(change);
  const id = deliveryIdFor(change.id, endpoint.id);
  const direct: WebhookDelivery = {
    id,
    changeId: change.id,
    endpointId: endpoint.id,
    ownerKeyId: endpoint.ownerKeyId,
    eventType: change.type,
    eventId: change.eventId,
    versionId: change.versionId,
    payload: buildPayload(change, id, siteBase()),
    state: "pending",
    attempts: 0,
    lastStatus: null,
    lastError: null,
    lastLatencyMs: null,
    nextRetryAt: resolved.now().toISOString(),
    createdAt: resolved.now().toISOString(),
    updatedAt: resolved.now().toISOString(),
    deliveredAt: null,
    deadAt: null,
  };
  await store.insertDelivery(direct);
  const run = runDueDeliveries(opts);
  if (resolved.awaitDelivery) await run;
  else void run.catch((err) => console.error("webhook delivery run failed", err));
  return (await store.getDelivery(id)) ?? direct;
}

// ── Delivery worker ─────────────────────────────────────────────────────────

async function attemptDelivery(
  delivery: WebhookDelivery,
  opts: ServiceOptions,
): Promise<void> {
  const { store, now, rng, urlGuard, fetchFn } = resolve(opts);
  const endpoint = await store.getEndpoint(delivery.endpointId);
  if (!endpoint || !endpoint.enabled) return; // disable path dead-letters

  const rawBody = JSON.stringify(delivery.payload);
  const timestampSec = Math.floor(now().getTime() / 1000);
  const signatures = [
    signPayload(endpoint.secretHash, delivery.id, timestampSec, rawBody),
  ];
  if (
    endpoint.prevSecretHash &&
    endpoint.prevSecretExpiresAt &&
    endpoint.prevSecretExpiresAt > now().toISOString()
  ) {
    signatures.push(
      signPayload(endpoint.prevSecretHash, delivery.id, timestampSec, rawBody),
    );
  }

  delivery.attempts += 1;
  const started = Date.now();
  let status: number | null = null;
  let error: string | null = null;
  try {
    // Re-check at delivery time: DNS may have changed since creation.
    const url = await validateEndpointUrl(endpoint.url, {
      ...urlGuard,
      resolveDns: true,
    });
    const res = await fetchFn(url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "HistoricalMap-Webhooks/1.0",
        "webhook-id": delivery.id,
        "webhook-timestamp": String(timestampSec),
        "webhook-signature": signatures.join(" "),
      },
      body: rawBody,
      // Never follow a redirect: that would POST to an unvalidated URL.
      // A 3xx is a failed attempt, like any other non-2xx.
      redirect: "manual",
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    status = res.status;
    // Drain so the connection can close cleanly; body content is ignored.
    await res.text().catch(() => "");
    if (status < 200 || status >= 300) error = `http_${status}`;
  } catch (err) {
    error =
      err instanceof Error
        ? err.name === "TimeoutError" || err.name === "AbortError"
          ? "timeout"
          : err.message.slice(0, 200)
        : "delivery_failed";
  }
  delivery.lastStatus = status;
  delivery.lastError = error;
  delivery.lastLatencyMs = Date.now() - started;
  delivery.updatedAt = now().toISOString();

  if (error === null) {
    delivery.state = "delivered";
    delivery.deliveredAt = now().toISOString();
    delivery.nextRetryAt = null;
    await store.updateDelivery(delivery);
    endpoint.failingSince = null;
    endpoint.lastSuccessAt = now().toISOString();
    endpoint.updatedAt = now().toISOString();
    await store.updateEndpoint(endpoint);
    return;
  }

  endpoint.failingSince ??= now().toISOString();
  if (delivery.attempts >= MAX_ATTEMPTS) {
    delivery.state = "dead";
    delivery.deadAt = now().toISOString();
    delivery.nextRetryAt = null;
  } else {
    delivery.nextRetryAt = new Date(
      now().getTime() + retryDelayMs(delivery.attempts, rng),
    ).toISOString();
  }
  await store.updateDelivery(delivery);
  endpoint.updatedAt = now().toISOString();
  await store.updateEndpoint(endpoint);

  // Disable policy: every attempt failing for five days. Checked here and
  // in the run-due sweep, since an endpoint can cross the line while idle.
  if (
    endpoint.failingSince &&
    now().getTime() - new Date(endpoint.failingSince).getTime() >=
      DISABLE_AFTER_FAILING_MS
  ) {
    await disableEndpoint(store, endpoint, "failing_for_5_days", now());
  }
}

/**
 * Processes due deliveries: endpoints in parallel, at most two in flight
 * per endpoint (plan 72's concurrency cap), so one dead server never
 * delays another consumer. Also sweeps the five-day disable policy.
 */
export async function runDueDeliveries(
  opts: ServiceOptions = {},
): Promise<{ attempted: number; disabledEndpoints: string[] }> {
  const { store, now } = resolve(opts);
  const disabledEndpoints: string[] = [];
  for (const endpoint of await store.listEndpoints()) {
    if (
      endpoint.enabled &&
      endpoint.failingSince &&
      now().getTime() - new Date(endpoint.failingSince).getTime() >=
        DISABLE_AFTER_FAILING_MS
    ) {
      await disableEndpoint(store, endpoint, "failing_for_5_days", now());
      disabledEndpoints.push(endpoint.id);
    }
  }

  const due = await store.listDueDeliveries(now().toISOString(), 200);
  const byEndpoint = new Map<string, WebhookDelivery[]>();
  for (const d of due) {
    const list = byEndpoint.get(d.endpointId) ?? [];
    list.push(d);
    byEndpoint.set(d.endpointId, list);
  }
  let attempted = 0;
  await Promise.allSettled(
    Array.from(byEndpoint.values()).map(async (queue) => {
      const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
        for (;;) {
          const delivery = queue.shift();
          if (!delivery) return;
          attempted += 1;
          await attemptDelivery(delivery, opts);
        }
      });
      await Promise.allSettled(workers);
    }),
  );
  return { attempted, disabledEndpoints };
}

// ── Delivery log and replay ─────────────────────────────────────────────────

export async function listDeliveries(
  ownerKeyId: string,
  filter: { endpointId?: string; state?: WebhookDelivery["state"]; limit?: number },
  opts: ServiceOptions = {},
) {
  const { store } = resolve(opts);
  return store.listDeliveries({ ownerKeyId, ...filter });
}

/**
 * Manual replay from the DLQ, within 15 days of dead-lettering. Same
 * delivery id, attempt count reset. A disabled endpoint must be
 * re-enabled first; replay never happens automatically.
 */
export async function replayDelivery(
  ownerKeyId: string,
  deliveryId: string,
  opts: ServiceOptions = {},
): Promise<WebhookDelivery> {
  const resolved = resolve(opts);
  const { store, now } = resolved;
  const delivery = await store.getDelivery(deliveryId);
  if (!delivery || delivery.ownerKeyId !== ownerKeyId)
    throw new WebhookError("delivery not found", 404);
  if (delivery.state !== "dead")
    throw new WebhookError("only dead-lettered deliveries can be replayed", 409);
  const deadAt = delivery.deadAt ? new Date(delivery.deadAt).getTime() : 0;
  if (now().getTime() - deadAt > REPLAY_WINDOW_MS)
    throw new WebhookError("replay window (15 days) has passed; re-sync from the snapshot", 410);
  const endpoint = await store.getEndpoint(delivery.endpointId);
  if (!endpoint) throw new WebhookError("endpoint not found", 404);
  if (!endpoint.enabled)
    throw new WebhookError("endpoint is disabled; re-enable it before replaying", 409);
  delivery.state = "pending";
  delivery.attempts = 0;
  delivery.deadAt = null;
  delivery.nextRetryAt = now().toISOString();
  delivery.updatedAt = now().toISOString();
  await store.updateDelivery(delivery);
  const run = runDueDeliveries(opts);
  if (resolved.awaitDelivery) await run;
  else void run.catch((err) => console.error("webhook delivery run failed", err));
  return (await store.getDelivery(delivery.id)) ?? delivery;
}
