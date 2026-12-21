import { z } from "zod";

/**
 * An optional, non-empty string — for env vars that are fine absent but
 * meaningless blank.
 *
 * Exists because `docker-compose.prod.yml`'s `${VAR}`/`${VAR:-}`
 * interpolation cannot express "absent"; an unset shell variable resolves to
 * the empty string, which then becomes a real, *present* environment value of
 * `""`. `.optional()` alone accepts a missing key but correctly rejects that
 * present-but-empty string against `.min(1)` — exactly the state compose
 * puts every one of these fields in in practice, since the values that reach
 * this schema come from container environments assembled by variable
 * substitution, not typed by a human. Treating `""` the same as absent is
 * what `.optional()` was actually trying to mean.
 */
function optionalNonEmpty() {
  return z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().min(1).optional(),
  );
}

/**
 * A feature-flag env var: "true"/"1" is on, anything else (unset, "", any
 * other string) is off. Not `z.coerce.boolean()` — that coerces *any*
 * non-empty string to `true`, so `JEV_GROUNDING_ENABLED=false` would enable
 * the feature it names.
 */
function boolFlag() {
  return z.preprocess(
    (v) => v === "true" || v === "1",
    z.boolean(),
  );
}

/**
 * One schema for all five apps.
 *
 * Anything only one app needs is `.optional()` or `.default()`ed, so the other
 * four don't refuse to boot over a variable they never read — the same
 * single-schema-many-apps pattern the pipeline this is modelled on used.
 *
 * `POSTGRES_URL` is deliberately the same variable name the web app uses. The
 * workers and the map must point at the same database; a worker aimed at a
 * different one ingests happily into a void with no error anywhere.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  // Not `.url()` — a postgres:// DSN is not a URL every zod version accepts,
  // and the connection itself fails loudly enough if this is malformed.
  POSTGRES_URL: z.string().min(1),

  REDIS_HOST: z.string().default("localhost"),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),

  /**
   * Object storage. MinIO locally, any S3 in production — only S3_ENDPOINT
   * differs. Holds the original bytes and the cleaned-text artifact; keeping
   * the original is what lets `extract-text` re-run new cleaning rules without
   * going back to the source.
   */
  S3_ENDPOINT: optionalNonEmpty(),
  S3_REGION: z.string().min(1).default("auto"),
  S3_BUCKET: z.string().min(1).default("ingest"),
  S3_ACCESS_KEY_ID: optionalNonEmpty(),
  S3_SECRET_ACCESS_KEY: optionalNonEmpty(),

  /**
   * Directory the `local-directory` source scans. Relative paths resolve
   * against the process cwd, so a worker started from the repo root picks up
   * `./corpus` without configuration.
   */
  INGEST_CORPUS_DIR: z.string().min(1).default("./corpus"),

  // Required only by `extract`; optional here so the other apps boot without it.
  GROQ_API_KEY: optionalNonEmpty(),
  GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),

  /**
   * Input-token budget per extraction chunk. Chunks are cut on segment
   * boundaries, so this is a target rather than a hard cap — a single page
   * larger than this is still sent whole rather than split mid-page.
   *
   * Sized against the free tier's 8,000 tokens/minute, and note what Groq
   * actually meters: input PLUS the output reservation. With a 1,500-token
   * completion ceiling, a 2,000-token chunk reserves ~3,900 per request, which
   * fits two requests per minute. A 3,000-token chunk reserved ~6,000 and
   * managed barely one.
   */
  EXTRACT_CHUNK_TOKENS: z.coerce.number().int().positive().default(2000),

  /** Tokens/minute to throttle against. Raise this on a paid key. */
  GROQ_TOKENS_PER_MINUTE: z.coerce.number().int().positive().default(8000),

  /**
   * Below this, an extracted event goes to the review queue instead of the map.
   * The map's value is being trustworthy about the past, so the default leans
   * toward withholding rather than publishing a guess.
   */
  PUBLISH_CONFIDENCE_MIN: z.coerce.number().min(0).max(1).default(0.6),

  /**
   * Nominatim requires a genuine identifying User-Agent and at most one request
   * per second. Both are policy, not guidance — exceeding them gets an IP
   * blocked from free public infrastructure.
   */
  GEOCODER_USER_AGENT: optionalNonEmpty(),
  GEOCODER_MIN_INTERVAL_MS: z.coerce.number().int().positive().default(1100),

  /**
   * Comma-separated ISO country codes to restrict geocoding to, e.g. "us".
   * Per-corpus knowledge and the cheapest accuracy win available — unset means
   * the whole world, which is how "Sutter's Mill" resolves to Idaho.
   */
  GEOCODER_COUNTRY_CODES: optionalNonEmpty(),

  /**
   * World Historical Gazetteer — tried before Nominatim because it indexes
   * historical names/variants instead of only what a place is called today.
   * The reconciliation API requires a token from a WHG account's Profile page.
   */
  WHG_API_TOKEN: optionalNonEmpty(),
  WHG_MIN_SCORE: z.coerce.number().min(0).max(100).default(40),
  WHG_MIN_INTERVAL_MS: z.coerce.number().int().positive().default(250),

  // Read via process.env in @Processor() options (which evaluate at module-load
  // time, before DI exists) — validated here purely so a bad value fails fast.
  DETECT_CONCURRENCY: z.coerce.number().int().positive().default(1),
  FETCH_CONCURRENCY: z.coerce.number().int().positive().default(4),
  EXTRACT_TEXT_CONCURRENCY: z.coerce.number().int().positive().default(2),
  EXTRACT_CONCURRENCY: z.coerce.number().int().positive().default(2),
  VALIDATE_CONCURRENCY: z.coerce.number().int().positive().default(4),
  PUBLISH_CONCURRENCY: z.coerce.number().int().positive().default(2),

  /**
   * How far back a detection pass considers, by document *publication* date —
   * not by when the event happened. An 1847 event can be catalogued last
   * Tuesday, so this bounds crawl volume, not historical scope.
   */
  DETECTION_LOOKBACK_DAYS: z.coerce.number().int().positive().default(365),

  /**
   * Bull Board credentials. With no password the dashboard returns 503 rather
   * than mounting openly — it exposes every job payload and a Remove button.
   */
  BULL_BOARD_USER: z.string().min(1).default("admin"),
  BULL_BOARD_PASSWORD: optionalNonEmpty(),

  PORT: z.coerce.number().int().positive().optional(),

  /**
   * TypeSafe's Jev — a fast/cheap typed-decision model (Choice/Score/yes-no),
   * used as an opt-in verification/reranking layer alongside the existing
   * deterministic checks, never in place of them. Unset means every
   * `JevClient` call site falls back to its pre-Jev behaviour untouched.
   *
   * Talks to `https://api.typesafe.ai/v1/systemone` through the official
   * `@typesafe-ai/sdk`. `JEV_BASE_URL` overrides the API root (the ingestion
   * fixture points it at a fake local server). Timeout is per attempt, so the
   * worst-case stall per call is `JEV_TIMEOUT_MS * (JEV_MAX_RETRIES + 1)`.
   */
  JEV_API_KEY: optionalNonEmpty(),
  JEV_MODEL: z.string().min(1).default("jev-latest"),
  JEV_BASE_URL: optionalNonEmpty(),
  JEV_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  JEV_MAX_RETRIES: z.coerce.number().int().min(0).default(1),

  /**
   * Each Jev-backed enhancement is its own flag, independently opt-in and
   * defaulting off — Jev is billed usage, however cheap, and a cost-conscious
   * rollout needs to turn features on one at a time, not all-or-nothing.
   */
  JEV_GROUNDING_ENABLED: boolFlag(),

  /**
   * Minimum `P(supports)` from Jev for an event whose quote the exact-match
   * grounding check missed to stay publishable. `0` (default) never holds
   * anything — `grounding-jev` is recorded, non-gating — which is also how to
   * bypass Jev's say over publication while keeping its data. Raise it (try
   * 0.5, then tune on recorded probabilities) to hold low-support events for
   * review. Has no effect unless `JEV_GROUNDING_ENABLED` is on.
   */
  JEV_GROUNDING_MIN_SUPPORT: z.coerce.number().min(0).max(1).default(0),
  JEV_GEOCODE_RERANK_ENABLED: boolFlag(),

  /**
   * Minimum Jev `confidence` (0–1) to trust its geocode pick over Nominatim's
   * own top result; below it, or when Jev says none of the results fit, the
   * unmodified top result is used. Note the direction: HIGHER is more
   * conservative here (0 always takes Jev's pick), unlike
   * `JEV_GROUNDING_MIN_SUPPORT` where 0 means "never gate". Has no effect
   * unless `JEV_GEOCODE_RERANK_ENABLED` is on.
   */
  JEV_GEOCODE_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.8),
  JEV_DEDUP_SCORING_ENABLED: boolFlag(),
  JEV_CONFIDENCE_RESCORE_ENABLED: boolFlag(),

  /**
   * At publish time, compare each event against already-published events
   * nearby in place and date (any source, other documents) and ask Jev whether
   * it is the same real-world event.
   */
  JEV_PUBLISH_DEDUP_ENABLED: boolFlag(),

  /**
   * Auto-resolve an event as a duplicate when Jev is this sure of it: `P(same)`
   * with an existing event is at least this AND `P(distinct from all of them)`
   * is at most `1 − this`. Both signals must agree. `0` (default) **never
   * auto-decides** — the evidence is still recorded and the event publishes, so
   * this is also the bypass. Direction: HIGHER resolves fewer events as
   * duplicates. A confident duplicate is left off the map but recorded (matched
   * event, probabilities, `auto`) and can be overturned from the admin panel or
   * `duplicate:review`. Tune from recorded probabilities before raising it — a
   * false positive withholds a real event. No effect unless
   * `JEV_PUBLISH_DEDUP_ENABLED` is on.
   */
  JEV_PUBLISH_DEDUP_MATCH_AT: z.coerce.number().min(0).max(1).default(0),

  /**
   * Publish an event automatically when Jev is this sure it is new:
   * `P(distinct from every existing event)` is at least this AND `P(same)` with
   * the best match is at most `1 − this`. An event that is neither a confident
   * duplicate nor confidently new — including the two answers disagreeing — is
   * held for review. `0` (default) switches the review band off: anything not
   * auto-resolved as a duplicate publishes, as before. Direction: HIGHER holds
   * MORE events for review. No effect unless `JEV_PUBLISH_DEDUP_ENABLED` is on.
   */
  JEV_PUBLISH_DEDUP_NEW_AT: z.coerce.number().min(0).max(1).default(0),
  /**
   * Free, no-Jev fallback for cross-document duplicates the deterministic rules
   * (`@app/dedup`: shared external id, or same title in the same period) cannot
   * settle. When Jev is off and a nearby, same-period event's similarity score
   * (0–1: mean of title trigram similarity and content-word overlap) reaches
   * this, the new event is **held for review** instead of published.
   *
   * Default `0`: never holds; the score is still recorded on the candidate
   * (`duplicate-similarity` check) so a bar can be chosen from real data.
   * Word overlap cannot tell "same event, different words" from "different
   * event, similar words" (plan 13's 1527 pair), so this only ever holds an
   * event for a person; it never merges one. Ignored while Jev dedup is on.
   */
  DEDUP_REVIEW_SIMILARITY: z.coerce.number().min(0).max(1).default(0),
});

export type Env = z.infer<typeof envSchema>;

/**
 * `validate` hook for `ConfigModule.forRoot`. Throws with every problem at
 * once rather than one per restart.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return parsed.data;
}
