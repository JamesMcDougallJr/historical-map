// The ingestion pipeline's vocabulary: what a *source document* is on its way
// to becoming one or more `HistoricalEvent`s.
//
// Lives in the shared package rather than inside `services/ingest` because the
// web app needs to read it too — a document's provenance is what the map cites
// on an event popup, and an operator dashboard renders `DocumentStatus`.
//
// The pipeline is the same shape as the State Affairs video pipeline this was
// modelled on — detect → fetch → transcribe becomes detect → fetch → extract:
//
//   detect   discover documents a source has published that we have not seen
//   fetch    retrieve the document bytes and park them in object storage
//   extract  turn document text into ParsedEvents via the Claude API
//   publish  geocode, deduplicate, and write HistoricalEvents to Postgres

import type { DatePrecision } from "./dates";
import type { ParsedEvent } from "./events";

/**
 * One document as a `SourceAdapter` first sees it — the listing-page view,
 * before anything has been fetched. `externalId` is the source's own stable
 * identifier for the document and is the dedupe key: the unique index on
 * (sourceId, externalId) is what actually makes detection idempotent, not any
 * control flow in the detect worker.
 */
export interface DiscoveredDocument {
  externalId: string;
  /** Where the bytes live. The `fetch` worker's only required input. */
  url: string;
  title?: string;
  /** Drives the lookback window that bounds a detection pass. */
  publishedAt?: Date;
  /** Sent back as If-None-Match so an unchanged document costs one 304. */
  etag?: string;
  /** Hint only — the `fetch` worker trusts the response, not this. */
  contentType?: string;
  /** Anything adapter-specific worth carrying through to extraction. */
  metadata?: Record<string, unknown>;
}

/**
 * A publisher the `detect` worker polls. One adapter per source; adding a
 * source is a new adapter file plus one line in the factory array, with no
 * change to the detect worker, the queue contracts, or the API.
 */
export interface SourceAdapter {
  /** Stable key, matched against the `sources` row. Never renamed casually. */
  readonly key: string;
  readonly metadata: {
    displayName: string;
    homepageUrl?: string;
    attribution?: string;
    [key: string]: unknown;
  };
  /**
   * Returns what the source currently offers. `knownExternalIds` is a
   * narrowing hint so an adapter can stop paginating early — it is not the
   * idempotency mechanism, and an adapter that ignores it is still correct.
   */
  fetchAvailableDocuments(
    knownExternalIds: Set<string>,
  ): Promise<DiscoveredDocument[]>;
}

/**
 * Where a document is in the pipeline. Only ever advanced by the worker that
 * owns that stage, and only flipped to `failed` once the queue has exhausted
 * its configured attempts — not on every transient blip.
 *
 * `skipped` is deliberately distinct from `failed`: a scanned page with no OCR
 * layer was fetched perfectly well and simply has no text to extract. Retrying
 * it can never succeed, so conflating the two would burn the whole retry budget
 * on documents that are already in their terminal, correct state.
 */
export const DOCUMENT_STATUSES = [
  "discovered",
  "fetching",
  /** Original bytes stored. Text has not been extracted yet. */
  "fetched",
  "extracting_text",
  /** Cleaned text artifact written to object storage. */
  "text_ready",
  "extracting_events",
  /** Model has produced events; they have not been judged yet. */
  "events_ready",
  "validating",
  /** Events judged; candidates written. */
  "validated",
  "published",
  "skipped",
  "failed",
] as const;

/**
 * Derived from the array rather than declared alongside it, so the runtime list
 * and the compile-time union cannot disagree.
 *
 * This is not stylistic. `verify-database.ts` asserts that the database CHECK
 * accepts every status the domain defines — a claim it can only make if it can
 * *enumerate* them at runtime. When the union was the source of truth, the
 * verifier had to restate the list by hand, and the two drifted the moment
 * stages were added: the check kept passing against `extracting`/`extracted`
 * long after both had been renamed, which is precisely the failure it exists to
 * catch.
 */
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Terminal states — nothing further will be enqueued for these documents. */
export const TERMINAL_DOCUMENT_STATUSES = [
  "published",
  "skipped",
  "failed",
] as const satisfies readonly DocumentStatus[];

// Lives in ./dates — both this module and ./events need it, and events.ts is
// already imported here, so declaring it in either would make a cycle.
export type { DatePrecision } from "./dates";

/**
 * An event as an LLM extraction pass produces it.
 *
 * Deliberately a separate type rather than extra fields on `ParsedEvent`: the
 * web import flow (`/map/import`) produces `ParsedEvent` from regex parsers
 * that cannot populate any of these, so widening the shared type would either
 * lie about what those parsers return or force every field optional and lose
 * the guarantee that extraction always sets them.
 */
export interface ExtractedEvent extends ParsedEvent {
  /**
   * The date exactly as the document wrote it — "Spring 1847", "circa 1850".
   * Preserved verbatim so the map can cite what the source actually said rather
   * than only the day we picked to represent it.
   */
  dateText: string;

  /**
   * A representative day, or null when the text gives nothing datable.
   * `events.date` is `date NOT NULL`, so `publish` derives one from
   * `datePrecision` when this is null — and sends the event to review when it
   * cannot.
   */
  dateIso: string | null;

  /** How much of `dateIso` to believe. */
  datePrecision: DatePrecision;

  /**
   * Free-text place as written, e.g. "Promontory Summit". Never coordinates —
   * geocoding is `publish`'s job, and a model guessing latitude/longitude
   * produces plausible, unverifiable, wrong pins.
   */
  placeName: string | null;

  /**
   * Which segment of the source document this event came from, e.g. `"p.43"` —
   * the first of `chunk.anchors`, set by `extract-events` after the model
   * returns, since an anchor is a property of the chunk, not something the
   * model itself reports. Null when extracted before this field existed.
   *
   * This is the whole of what "view source" needs: `publish` writes it onto
   * the event row, and the deep link parses the page number back out of it.
   */
  anchor: string | null;

  /**
   * Identifiers the source gives for **the event itself**, e.g.
   * `{ scheme: "wikidata", value: "Q193518" }`. Structured sources set them;
   * LLM extraction from prose never does (a model guessing a Wikidata id is the
   * coordinate-guessing problem again). Publishing matches on them first: two
   * records sharing one are the same event, and two different ids in one scheme
   * are two events (`@app/dedup`). Never a place's or a person's id.
   */
  externalIds?: ExternalId[];
}

/** An identifier a source gives for an event, e.g. its Wikidata item. */
export interface ExternalId {
  /** Lowercase scheme name, e.g. `wikidata`, `hmdb`, `nrhp`. */
  scheme: string;
  /** The id within that scheme, e.g. `Q193518`. */
  value: string;
}

/**
 * What the `extract` worker produces. Geocoding happens in `publish`,
 * deliberately later — it is a separate rate-limited external dependency and
 * should not be able to fail an otherwise-good extraction.
 */
export interface ExtractionResult {
  documentId: string;
  events: ExtractedEvent[];
  /** Model identifier, for reproducing or re-running an extraction. */
  model: string;
  extractedAt: string;
}

/**
 * What the `validate` stage decided about one extracted event.
 *
 * `review` is not failure — it is the honest answer when the pipeline cannot
 * vouch for something. A confidence gate whose rejects vanish is a silent
 * delete, and the failure mode is a corpus that quietly ingests half of itself.
 */
export type EventVerdict = "publish" | "review";

/** One check the validator ran, and what it found. */
export interface ValidationCheck {
  name: string;
  passed: boolean;
  /** Whether failing this check forces `review`, or is merely recorded. */
  gating: boolean;
  detail?: string;
  /**
   * Structured evidence for checks a program (not just a person) has to read
   * back — currently the cross-document duplicate decision: the matched event
   * id, both probabilities, the outcome and whether it was decided automatically.
   */
  data?: Record<string, unknown>;
}

/**
 * An event `publish` did not put on the map because Jev judged it against one
 * already there. `held`: not sure either way, waiting for a person. `auto-resolved`:
 * confident it is the same event, so it was left off without one — shown so a wrong
 * call can be overturned.
 */
export interface DuplicateItem {
  eventKey: string;
  documentId: string;
  status: "held" | "auto-resolved";
  event: {
    title: string;
    dateText: string;
    placeName: string | null;
    description: string;
    sourceText: string;
  };
  /** `P(same)` with the best match and `P(distinct from all)`, as Jev answered. */
  pSame: number | null;
  pDistinct: number | null;
  /** Jev's recorded reasoning (the check's `detail`). */
  detail: string;
  /** The published event it was compared with; null if it has since been deleted. */
  match: {
    id: string;
    title: string;
    date: string;
    dateText: string | null;
    placeName: string;
    sourceId: string;
    description: string;
    quote: string | null;
  } | null;
  createdAt: string;
}

/**
 * A place whose pin a model chose (or a person has reviewed), with what it
 * would take back. `auto`: decided without a person — shown so a wrong call
 * can be rejected. `confirmed`/`rejected`: a person's verdict, which no
 * refresh overrides.
 */
export interface GeocodeReviewItem {
  id: string;
  placeName: string;
  status: "auto" | "confirmed" | "rejected";
  /** Where the place is pinned now; null once rejected. */
  pinned: { lon: number; lat: number; displayName: string } | null;
  provider: string | null;
  confidence: number | null;
  /** The minimum the decision was held to, when a model made it. */
  threshold: number | null;
  /** The gazetteer tiers' own answer, before the model overrode or confirmed it. */
  tierAnswer: { lon: number; lat: number; displayName: string } | null;
  /** The event text the model judged the place against. */
  context: { title: string; description?: string } | null;
  /** Published events currently pinned from this place — what a rejection removes. */
  publishedEvents: number;
  reviewedAt: string | null;
  createdAt: string;
}
