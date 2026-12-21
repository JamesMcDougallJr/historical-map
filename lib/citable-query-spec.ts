// Citable query spec (plan 76): the stored question, canonicalised.
//
// This module is pure and client-safe (no node imports): the "Cite this
// view" button builds a spec in the browser, the server re-canonicalises and
// validates it before executing and storing it, and the landing page renders
// it back in plain language. One definition, three consumers, so the stored
// bytes and the displayed question cannot drift apart.
//
// The filter vocabulary is exactly what the map can already execute today
// (app/map/utils/event-query.ts EventQuery: bbox, year range, source ids,
// free text, event group). Plan 31 share state, significance bands and
// language filters do not exist as code yet; when they land they extend
// QueryFilters and bump SPEC_VERSION, and old stored rows keep meaning what
// they meant because their spec version travels with them.

export const SPEC_VERSION = 1;

export interface QueryFilters {
  /** [minLon, minLat, maxLon, maxLat] in EPSG:4326. */
  bbox?: [number, number, number, number];
  /** Inclusive, astronomical year numbering (0 = 1 BCE). */
  fromYear?: number;
  /** Inclusive, astronomical year numbering. */
  toYear?: number;
  /** Free-text match. Stored trimmed and lowercased: both search backends
   * match case-insensitively, so case is not part of the question. */
  q?: string;
  /** EventSource ids. Sorted and de-duplicated; omitted means all sources. */
  sourceIds?: string[];
  /** EventGroup id. */
  groupId?: string;
  includeDescendants?: boolean;
}

export type StoredQuerySpec =
  | { v: 1; kind: "map"; filters: QueryFilters }
  | { v: 1; kind: "search"; filters: QueryFilters }
  | {
      v: 1;
      kind: "front-door";
      /** Display label of the front door, e.g. "1945" or a topic name. */
      label: string;
      /** The front door's own URL path; it keeps its own citation too. */
      href: string;
      filters: QueryFilters;
    }
  | {
      v: 1;
      kind: "compare";
      /** Two questions in one view (plan 69). Each side executes on its own;
       * result entries are tagged by side so an event moving between sides
       * changes the hash. */
      left: QueryFilters;
      right: QueryFilters;
    };

export function mapViewSpec(filters: QueryFilters): StoredQuerySpec {
  return { v: SPEC_VERSION, kind: "map", filters };
}

export function searchSpec(filters: QueryFilters): StoredQuerySpec {
  return { v: SPEC_VERSION, kind: "search", filters };
}

export function compareSpec(
  left: QueryFilters,
  right: QueryFilters,
): StoredQuerySpec {
  return { v: SPEC_VERSION, kind: "compare", left, right };
}

export function frontDoorSpec(
  label: string,
  href: string,
  filters: QueryFilters,
): StoredQuerySpec {
  return { v: SPEC_VERSION, kind: "front-door", label, href, filters };
}

// ── Canonicalisation and validation ─────────────────────────────────────────

const MAX_Q_LENGTH = 200;
const MAX_SOURCES = 50;
const MAX_ID_LENGTH = 200;
/** Bbox coordinates are rounded to 5 decimal places (about a metre) so a
 * viewport nudged by a pixel is still recognisably the same question, while
 * the stored box stays honest about what was executed. */
const BBOX_DECIMALS = 5;

export class SpecError extends Error {}

function fail(message: string): never {
  throw new SpecError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(
  obj: Record<string, unknown>,
  allowed: string[],
  where: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) fail(`unknown field "${key}" in ${where}`);
  }
}

function canonicalYear(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    fail(`${field} must be an integer year`);
  }
  if (value < -10000 || value > 10000) fail(`${field} is out of range`);
  return value;
}

function canonicalId(value: unknown, field: string): string {
  if (typeof value !== "string") fail(`${field} must be a string`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH) {
    fail(`${field} must be 1-${MAX_ID_LENGTH} characters`);
  }
  return trimmed;
}

export function canonicalFilters(input: unknown, where = "filters"): QueryFilters {
  if (!isRecord(input)) fail(`${where} must be an object`);
  rejectUnknownKeys(
    input,
    ["bbox", "fromYear", "toYear", "q", "sourceIds", "groupId", "includeDescendants"],
    where,
  );
  const out: QueryFilters = {};

  if (input["bbox"] !== undefined) {
    const bbox = input["bbox"];
    if (
      !Array.isArray(bbox) ||
      bbox.length !== 4 ||
      !bbox.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      fail("bbox must be [minLon, minLat, maxLon, maxLat] numbers");
    }
    const factor = 10 ** BBOX_DECIMALS;
    const rounded = (bbox as number[]).map(
      (n) => Math.round(n * factor) / factor,
    ) as [number, number, number, number];
    const [minLon, minLat, maxLon, maxLat] = rounded;
    if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
      fail("bbox is outside the world");
    }
    if (minLon > maxLon || minLat > maxLat) fail("bbox corners are inverted");
    out.bbox = rounded;
  }

  if (input["fromYear"] !== undefined) {
    out.fromYear = canonicalYear(input["fromYear"], "fromYear");
  }
  if (input["toYear"] !== undefined) {
    out.toYear = canonicalYear(input["toYear"], "toYear");
  }
  if (
    out.fromYear !== undefined &&
    out.toYear !== undefined &&
    out.fromYear > out.toYear
  ) {
    fail("fromYear is after toYear");
  }

  if (input["q"] !== undefined) {
    if (typeof input["q"] !== "string") fail("q must be a string");
    const q = input["q"].trim().replace(/\s+/g, " ").toLowerCase();
    if (q.length > MAX_Q_LENGTH) fail(`q is longer than ${MAX_Q_LENGTH} characters`);
    if (q) out.q = q;
  }

  if (input["sourceIds"] !== undefined) {
    if (!Array.isArray(input["sourceIds"])) fail("sourceIds must be an array");
    if (input["sourceIds"].length > MAX_SOURCES) {
      fail(`sourceIds has more than ${MAX_SOURCES} entries`);
    }
    const ids = Array.from(
      new Set(input["sourceIds"].map((s) => canonicalId(s, "sourceIds entry"))),
    ).sort();
    if (ids.length) out.sourceIds = ids;
  }

  if (input["groupId"] !== undefined) {
    out.groupId = canonicalId(input["groupId"], "groupId");
    if (input["includeDescendants"] !== undefined) {
      if (typeof input["includeDescendants"] !== "boolean") {
        fail("includeDescendants must be a boolean");
      }
      if (input["includeDescendants"]) out.includeDescendants = true;
    }
  } else if (input["includeDescendants"] !== undefined) {
    fail("includeDescendants needs a groupId");
  }

  return out;
}

/**
 * Validates and canonicalises an untrusted spec (a mint request body, or a
 * stored row being read back). Throws SpecError with a plain message.
 * Key order in the returned object is fixed, so JSON.stringify of it is the
 * canonical byte form: the same question always stores the same bytes.
 */
export function canonicalSpec(input: unknown): StoredQuerySpec {
  if (!isRecord(input)) fail("query spec must be an object");
  if (input["v"] !== SPEC_VERSION) {
    fail(`unsupported query spec version: ${String(input["v"])}`);
  }
  switch (input["kind"]) {
    case "map":
    case "search": {
      rejectUnknownKeys(input, ["v", "kind", "filters"], "spec");
      return {
        v: SPEC_VERSION,
        kind: input["kind"],
        filters: canonicalFilters(input["filters"]),
      };
    }
    case "front-door": {
      rejectUnknownKeys(input, ["v", "kind", "label", "href", "filters"], "spec");
      const label = canonicalId(input["label"], "label");
      const href = canonicalId(input["href"], "href");
      if (!href.startsWith("/") || href.startsWith("//")) {
        fail("href must be a site-relative path");
      }
      return {
        v: SPEC_VERSION,
        kind: "front-door",
        label,
        href,
        filters: canonicalFilters(input["filters"]),
      };
    }
    case "compare": {
      rejectUnknownKeys(input, ["v", "kind", "left", "right"], "spec");
      return {
        v: SPEC_VERSION,
        kind: "compare",
        left: canonicalFilters(input["left"], "left"),
        right: canonicalFilters(input["right"], "right"),
      };
    }
    default:
      return fail(`unknown query kind: ${String(input["kind"])}`);
  }
}

/** The canonical byte form stored in query_json. */
export function canonicalSpecJson(spec: StoredQuerySpec): string {
  return JSON.stringify(canonicalSpec(spec));
}

// ── Plain language ──────────────────────────────────────────────────────────

export function formatSpecYear(astronomical: number): string {
  return astronomical <= 0 ? `${1 - astronomical} BCE` : String(astronomical);
}

function describeFilters(filters: QueryFilters): string {
  const parts: string[] = ["Events"];
  if (filters.q) parts.push(`matching "${filters.q}"`);
  if (filters.fromYear !== undefined && filters.toYear !== undefined) {
    parts.push(
      filters.fromYear === filters.toYear
        ? `in ${formatSpecYear(filters.fromYear)}`
        : `${formatSpecYear(filters.fromYear)}-${formatSpecYear(filters.toYear)}`,
    );
  } else if (filters.fromYear !== undefined) {
    parts.push(`from ${formatSpecYear(filters.fromYear)} onward`);
  } else if (filters.toYear !== undefined) {
    parts.push(`up to ${formatSpecYear(filters.toYear)}`);
  }
  if (filters.bbox) {
    const [minLon, minLat, maxLon, maxLat] = filters.bbox;
    parts.push(
      `within longitude ${minLon} to ${maxLon}, latitude ${minLat} to ${maxLat}`,
    );
  }
  if (filters.sourceIds?.length) {
    parts.push(`from source${filters.sourceIds.length > 1 ? "s" : ""} ${filters.sourceIds.join(", ")}`);
  } else {
    parts.push("all sources");
  }
  if (filters.groupId) {
    parts.push(
      `in group ${filters.groupId}${filters.includeDescendants ? " (including sub-groups)" : ""}`,
    );
  }
  return parts.join(", ");
}

/** One plain sentence naming the question, for the landing page and the
 * citation title. Derived from the canonical spec only. */
export function describeSpec(spec: StoredQuerySpec): string {
  switch (spec.kind) {
    case "map":
      return `${describeFilters(spec.filters)} (map view)`;
    case "search":
      return `${describeFilters(spec.filters)} (search)`;
    case "front-door":
      return `${describeFilters(spec.filters)} (the "${spec.label}" page, ${spec.href})`;
    case "compare":
      return `Comparison: left, ${describeFilters(spec.left).toLowerCase()}; right, ${describeFilters(spec.right).toLowerCase()}`;
  }
}
