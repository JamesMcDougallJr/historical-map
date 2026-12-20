// Plan 72 (change notifications): pure core. Types, signing, SSRF guards,
// retry schedule, and filter matching. No I/O except DNS resolution in
// validateEndpointUrl, so scripts/verify-webhooks.ts can exercise all of it
// against a local stub without a database or a server.
//
// Signing note (plan 72 says secrets are "stored hashed"): an HMAC signer
// normally has to retain the raw secret, which contradicts hashed storage.
// This slice resolves that by defining the signing key as SHA-256(secret):
// the server stores only that digest (hex) and signs with the digest bytes,
// and the receiver derives the same key by hashing the secret it was shown
// once. The wire format is otherwise Standard Webhooks (signed content
// "id.timestamp.payload", HMAC-SHA256, base64, "v1,<sig>" header). The
// honest cost: a leaked endpoint row lets an attacker forge deliveries to
// that one endpoint (they cannot recover the secret itself). If that is not
// acceptable, the upgrade is envelope encryption under a KMS key, which
// would also let the secret be re-shown; it is not built here.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const WEBHOOK_EVENT_TYPES = [
  "event.published",
  "event.updated",
  "event.merged",
  "event.split",
  "event.tombstoned",
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/**
 * Optional subscription filter, the plan 30 query shape minus free text and
 * groups: `q` would need prose matching at fan-out time and `groupId` needs
 * membership lookups the change snapshot does not carry. Both are refused
 * loudly at creation rather than silently ignored.
 */
export interface WebhookFilter {
  /** [minLon, minLat, maxLon, maxLat] in EPSG:4326. */
  bbox?: [number, number, number, number];
  /** Inclusive, astronomical year numbering (1 BCE = 0). */
  fromYear?: number;
  toYear?: number;
  sourceIds?: string[];
}

/** What fan-out knows about the changed event. Never prose. */
export interface ChangeSnapshot {
  /** ISO date of the event, e.g. "1945-05-08" or "-0043-03-15". */
  date?: string;
  locationId?: string;
  coordinates?: [number, number];
  sourceId?: string;
}

export interface WebhookChange {
  id: string;
  type: WebhookEventType;
  eventId: string;
  /**
   * Plan 37 version rows and plan 62 version ids are not built, so this is
   * the change-log id itself. When plan 37 lands, producers pass the real
   * version id here and nothing else changes.
   */
  versionId: string;
  /** Field names only, never values. */
  changedFields: string[];
  occurredAt: string;
  snapshot: ChangeSnapshot;
  /** True only for the on-demand test ping. */
  test?: boolean;
}

export interface WebhookEndpoint {
  id: string;
  /** Plan 59 API keys are not built; this is a hash of the owner's key. */
  ownerKeyId: string;
  url: string;
  /** Hex SHA-256 of the secret. The secret itself is shown once, never stored. */
  secretHash: string;
  prevSecretHash: string | null;
  prevSecretExpiresAt: string | null;
  eventTypes: WebhookEventType[];
  filter: WebhookFilter | null;
  enabled: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  /** Start of the current run of failures with no success since. */
  failingSince: string | null;
  lastSuccessAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DeliveryState = "pending" | "delivered" | "dead";

export interface WebhookDelivery {
  /** Stable across every retry and replay of this delivery. */
  id: string;
  changeId: string;
  endpointId: string;
  ownerKeyId: string;
  eventType: WebhookEventType;
  eventId: string;
  versionId: string;
  /** The exact body that is signed and sent, stored so replays are identical. */
  payload: Record<string, unknown>;
  state: DeliveryState;
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  lastLatencyMs: number | null;
  nextRetryAt: string | null;
  createdAt: string;
  updatedAt: string;
  deliveredAt: string | null;
  deadAt: string | null;
}

/**
 * Svix schedule from plan 72: attempt immediately, then after 5 s, 5 min,
 * 30 min, 2 h, 5 h, 10 h, 10 h. Eight attempts over about 27 hours, then
 * the delivery is dead-lettered. Index n is the delay before attempt n+1.
 */
export const RETRY_DELAYS_MS = [
  0, 5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 36_000_000,
];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;
export const DELIVERY_TIMEOUT_MS = 10_000;
export const DISABLE_AFTER_FAILING_MS = 5 * 24 * 60 * 60 * 1000;
export const REPLAY_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
export const SECRET_ROTATION_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_ENDPOINTS_PER_OWNER = 10;

/** Full jitter: a recovering endpoint must not get a synchronised wave. */
export function retryDelayMs(attemptsSoFar: number, rng: () => number): number {
  const base = RETRY_DELAYS_MS[attemptsSoFar] ?? 0;
  return Math.floor(rng() * base);
}

// ── Secrets and signing ─────────────────────────────────────────────────────

export function generateSecret(): string {
  return `whsec_${randomBytes(32).toString("base64")}`;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function signingKeyFromHash(secretHashHex: string): Buffer {
  return Buffer.from(secretHashHex, "hex");
}

export function signPayload(
  secretHashHex: string,
  deliveryId: string,
  timestampSec: number,
  rawBody: string,
): string {
  const signed = `${deliveryId}.${timestampSec}.${rawBody}`;
  const sig = createHmac("sha256", signingKeyFromHash(secretHashHex))
    .update(signed, "utf8")
    .digest("base64");
  return `v1,${sig}`;
}

/**
 * Receiver-side verification, exported for the docs and the verify script.
 * Derives the key as SHA-256(secret) per the note at the top of this file,
 * compares in constant time, and enforces a timestamp tolerance
 * (five minutes by default, plan 72 open question 126's neighbour).
 */
export function verifyWebhookSignature(
  secret: string,
  headers: { id: string; timestamp: string; signature: string },
  rawBody: string,
  opts?: { toleranceSec?: number; nowSec?: number },
): boolean {
  const tolerance = opts?.toleranceSec ?? 300;
  const now = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > tolerance) return false;
  const expected = signPayload(hashSecret(secret), headers.id, ts, rawBody);
  // During rotation the header carries two space-separated v1 values.
  return headers.signature.split(" ").some((candidate) => {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/** Deterministic per (change, endpoint): a fan-out re-run cannot double-send. */
export function deliveryIdFor(changeId: string, endpointId: string): string {
  const digest = createHash("sha256")
    .update(`${changeId}:${endpointId}`, "utf8")
    .digest("hex");
  return `msg_${digest.slice(0, 32)}`;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

// ── Payload ─────────────────────────────────────────────────────────────────

/**
 * Minimal payload that points, per plan 72: ids, changed field names, and
 * links. Never title or description prose, for any source, so the plan 33
 * link-only rule for Britannica rows holds by construction. The detail-page
 * link is the map for now because plan 38 detail pages are not built; the
 * record link is the plan 59-shaped read route built alongside this plan.
 */
export function buildPayload(
  change: WebhookChange,
  deliveryId: string,
  siteBase: string,
): Record<string, unknown> {
  const linkOnly = /britannica/i.test(change.snapshot.sourceId ?? "");
  const data: Record<string, unknown> = {
    eventId: change.eventId,
    versionId: change.versionId,
    changeId: change.id,
    changedFields: linkOnly ? [] : change.changedFields,
    links: {
      record: `${siteBase}/api/v1/events/${encodeURIComponent(change.eventId)}`,
      map: `${siteBase}/map`,
    },
  };
  if (change.snapshot.date) data["date"] = change.snapshot.date;
  if (change.snapshot.sourceId) data["sourceId"] = change.snapshot.sourceId;
  if (change.test) data["test"] = true;
  return {
    id: deliveryId,
    type: change.type,
    timestamp: change.occurredAt,
    data,
  };
}

// ── Filter matching ─────────────────────────────────────────────────────────

/** Astronomical year from an ISO date, including negative (BCE) years. */
export function snapshotYear(date: string): number | null {
  const m = /^(-?\d+)-\d{2}-\d{2}/.exec(date);
  return m ? Number(m[1]) : null;
}

export function filterMatches(
  filter: WebhookFilter | null,
  snapshot: ChangeSnapshot,
): boolean {
  if (!filter) return true;
  if (filter.bbox) {
    if (!snapshot.coordinates) return false;
    const [lon, lat] = snapshot.coordinates;
    const [minLon, minLat, maxLon, maxLat] = filter.bbox;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat)
      return false;
  }
  if (filter.fromYear !== undefined || filter.toYear !== undefined) {
    if (!snapshot.date) return false;
    const year = snapshotYear(snapshot.date);
    if (year === null) return false;
    if (filter.fromYear !== undefined && year < filter.fromYear) return false;
    if (filter.toYear !== undefined && year > filter.toYear) return false;
  }
  if (filter.sourceIds?.length) {
    if (!snapshot.sourceId || !filter.sourceIds.includes(snapshot.sourceId))
      return false;
  }
  return true;
}

export function validateFilter(input: unknown): WebhookFilter | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== "object" || Array.isArray(input))
    throw new Error("filter must be an object");
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!["bbox", "fromYear", "toYear", "sourceIds"].includes(key))
      throw new Error(
        `unsupported filter field "${key}": v1 supports bbox, fromYear, toYear, sourceIds`,
      );
  }
  const filter: WebhookFilter = {};
  if (raw["bbox"] !== undefined) {
    const bbox = raw["bbox"];
    if (
      !Array.isArray(bbox) ||
      bbox.length !== 4 ||
      !bbox.every((n) => typeof n === "number" && Number.isFinite(n))
    )
      throw new Error("filter.bbox must be [minLon, minLat, maxLon, maxLat]");
    const [minLon, minLat, maxLon, maxLat] = bbox as number[];
    if (
      minLon! < -180 || maxLon! > 180 || minLat! < -90 || maxLat! > 90 ||
      minLon! > maxLon! || minLat! > maxLat!
    )
      throw new Error("filter.bbox is out of range or inverted");
    filter.bbox = bbox as [number, number, number, number];
  }
  for (const key of ["fromYear", "toYear"] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== "number" || !Number.isInteger(raw[key]))
        throw new Error(`filter.${key} must be an integer year`);
      filter[key] = raw[key] as number;
    }
  }
  if (
    filter.fromYear !== undefined &&
    filter.toYear !== undefined &&
    filter.fromYear > filter.toYear
  )
    throw new Error("filter.fromYear is after filter.toYear");
  if (raw["sourceIds"] !== undefined) {
    const ids = raw["sourceIds"];
    if (
      !Array.isArray(ids) ||
      ids.length > 50 ||
      !ids.every((s) => typeof s === "string" && s.length > 0 && s.length <= 200)
    )
      throw new Error("filter.sourceIds must be an array of up to 50 strings");
    filter.sourceIds = ids as string[];
  }
  return filter;
}

export function validateEventTypes(input: unknown): WebhookEventType[] {
  if (input === undefined) return [...WEBHOOK_EVENT_TYPES];
  if (!Array.isArray(input) || input.length === 0)
    throw new Error("eventTypes must be a non-empty array");
  for (const t of input) {
    if (!WEBHOOK_EVENT_TYPES.includes(t as WebhookEventType))
      throw new Error(`unknown event type "${String(t)}"`);
  }
  return Array.from(new Set(input)) as WebhookEventType[];
}

// ── SSRF guards ─────────────────────────────────────────────────────────────

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ? parts
    : null;
}

export function isPrivateIp(ip: string): boolean {
  const v4 = ipv4Parts(ip);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    return (
      a === 0 || // "this network"
      a === 10 ||
      a === 127 || // loopback
      (a === 169 && b === 254) || // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) || // 192.0.0.0/24 + TEST-NET-1 192.0.2.0/24
      (a === 192 && b === 88) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      (a === 198 && b === 51) || // TEST-NET-2
      (a === 203 && b === 0) || // TEST-NET-3
      a >= 224 // multicast + reserved + broadcast
    );
  }
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::1" || lower === "::") return true;
  // IPv4-mapped / compatible forms: judge the embedded address.
  const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPrivateIp(mapped[1]!);
  // URL parsing normalises ::ffff:127.0.0.1 to ::ffff:7f00:1.
  const mappedHex = /::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1]!, 16);
    const lo = parseInt(mappedHex[2]!, 16);
    return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const firstHextet = lower.split(":")[0] ?? "";
  const first = firstHextet === "" ? 0 : parseInt(firstHextet, 16);
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (lower.startsWith("2001:db8:")) return true; // documentation
  return false;
}

export interface UrlGuardOptions {
  /**
   * Test-only escape hatches, reachable only by calling the library
   * directly (the verify script's local stub). The HTTP API never sets
   * these, and there is deliberately no env flag for them.
   */
  allowHttp?: boolean;
  allowPrivate?: boolean;
  /** Resolve DNS and check every answer. On at creation and at delivery. */
  resolveDns?: boolean;
}

/**
 * Refuses non-HTTPS URLs, embedded credentials, localhost-style names, and
 * private/loopback/link-local/reserved addresses, at creation and again at
 * delivery time because DNS can change. Residual risk, stated plainly: the
 * fetch re-resolves the name after this check, so a fast-flux rebinding
 * between check and connect is not fully excluded without IP pinning,
 * which would break TLS SNI/certificate validation.
 */
export async function validateEndpointUrl(
  raw: string,
  opts: UrlGuardOptions = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("url is not a valid URL");
  }
  if (url.protocol !== "https:" && !(opts.allowHttp && url.protocol === "http:"))
    throw new Error("url must be https");
  if (url.username || url.password)
    throw new Error("url must not contain credentials");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) throw new Error("url has no host");
  if (!opts.allowPrivate) {
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".home.arpa")
    )
      throw new Error("url host is not a public name");
    if (isIP(host) && isPrivateIp(host))
      throw new Error("url host is a private or reserved address");
    if (opts.resolveDns && !isIP(host)) {
      let answers: { address: string }[];
      try {
        answers = await lookup(host, { all: true });
      } catch {
        throw new Error("url host does not resolve");
      }
      if (answers.length === 0) throw new Error("url host does not resolve");
      if (answers.some((a) => isPrivateIp(a.address)))
        throw new Error("url host resolves to a private or reserved address");
    }
  }
  url.hash = "";
  return url;
}
