import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import type { ExtractedEvent, ValidationCheck } from "@historical-map/domain";
import { JobLogger } from "@app/common";
import {
  IngestDocument,
  IngestEventCandidate,
  IngestSource,
  jsonb,
  type Attestation,
  type AttestationMethod,
} from "@app/database";
import { GeocodingService } from "@app/geocoding";
import {
  externalIdKey,
  matchEvent,
  normalizeExternalIds,
  normalizeTitle,
  type ExternalId,
  type MatchResult,
} from "@app/dedup";
import { JevClient, isJevFeatureEnabled } from "@app/jev";
import type { PublishJobData } from "@app/queue";
import type { Job } from "bullmq";
import { IsNull, Repository } from "typeorm";
import {
  DUPLICATE_PUBLISHED_CHECK,
  judgeDuplicateWithJev,
  selectCandidates,
  type DuplicateJudgment,
  type NearbyEvent,
} from "./jev-dedup";
import { MapWriterService } from "./map-writer.service";

/**
 * Geocodes and writes. **Nothing else.**
 *
 * The confidence gate and date checks live in `validate`, so this reads only
 * candidates already marked `publish`. The one judgment left here is
 * cross-document deduplication, because it needs the coordinate geocoding
 * produces: a duplicate becomes a source of the event already on the map
 * (`event_attestations`) instead of a second pin. That
 * split matters because judging an event and placing it are different failures:
 * a bad event should never be written, whereas a good event that cannot be
 * geocoded is still worth keeping — it just goes back to review.
 */
@Injectable()
export class PublishingService {
  private readonly jobLogger = new JobLogger(PublishingService.name);
  private readonly logger = new Logger(PublishingService.name);

  constructor(
    @InjectRepository(IngestDocument)
    private readonly documentRepo: Repository<IngestDocument>,
    @InjectRepository(IngestEventCandidate)
    private readonly candidateRepo: Repository<IngestEventCandidate>,
    @InjectRepository(IngestSource)
    private readonly sourceRepo: Repository<IngestSource>,
    // Explicit @Inject — see HealthController for why bare constructor-param-type
    // injection of a cross-file class silently resolves to undefined under tsx.
    @Inject(GeocodingService) private readonly geocoding: GeocodingService,
    @Inject(MapWriterService) private readonly mapWriter: MapWriterService,
    @Inject(JevClient) private readonly jev: JevClient,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async publish(job: Job<PublishJobData>): Promise<void> {
    const { documentId } = job.data;

    const document = await this.documentRepo.findOne({
      where: { id: documentId },
    });
    if (!document) {
      await this.jobLogger.log(job, `document ${documentId} not found`);
      return;
    }
    const source = await this.sourceRepo.findOne({
      where: { id: document.sourceId },
    });
    if (!source) {
      await this.jobLogger.log(job, "source row missing — skipping");
      return;
    }

    try {
      // The map layer this source's events belong to. Without it the events
      // would carry a dangling source_id and never appear under any toggle.
      await this.mapWriter.ensureSource({
        id: source.key,
        name: source.displayName,
        homepageUrl: source.homepageUrl,
        attribution: source.attribution,
      });

      const candidates = await this.candidateRepo.find({
        where: { documentId, verdict: "publish", publishedAt: IsNull() },
      });

      let published = 0;
      let alreadyPresent = 0;
      let demoted = 0;
      let autoDuplicates = 0;
      let merged = 0;

      for (const candidate of candidates) {
        const event = candidate.event as ExtractedEvent;

        // `validate` guarantees these, but publishing is the last stop before
        // the map and a violated invariant here is a wrong pin, so re-check.
        if (!event.dateIso || !event.placeName) {
          await this.demote(
            candidate,
            "missing date or place after validation",
          );
          demoted++;
          continue;
        }

        const externalIds = normalizeExternalIds(event.externalIds);
        const record = {
          candidate,
          event,
          sourceId: source.key,
          documentId,
          externalIds,
        };
        // Matching and writing are one step for records of the same event.
        const release = await this.mapWriter.lockForDedup(
          dedupLockKeys(record),
        );
        try {
          // Deduplication, step 1: an identifier this record shares with an event
          // already on the map (e.g. one Wikidata item). Certain, and needs no
          // place, so it runs before geocoding and saves that call.
          const byId = await this.identifierMatch(record);
          if (byId) {
            await this.merge(record, byId);
            merged++;
            continue;
          }

          // The event itself, so a same-named place can be told from the one
          // it happened at (the Jev context tier — see GeocodingService).
          const hit = await this.geocoding.resolve(event.placeName, {
            title: event.title,
            description: event.description,
          });
          if (!hit) {
            // A good event we cannot place. Back to review with its reason, not
            // discarded — `locations` requires coordinates, so it has nowhere
            // else to live.
            await this.demote(candidate, `geocode failed: ${event.placeName}`);
            demoted++;
            continue;
          }

          // Step 2: is this an event a *different* document already put on the
          // map? The only point with a coordinate and nothing written.
          const match = await this.nearbyMatch(record, hit);
          if (match.kind === "same") {
            await this.merge(record, {
              event: match.candidate,
              method: match.method,
              detail: match.detail,
            });
            merged++;
            continue;
          }
          const ranked = match.kind === "possible" ? match.ranked : [];

          // Step 3, opt-in: Jev judges what the rules could not settle.
          const judgment = await this.duplicateCheck(
            candidate,
            event,
            ranked.map((r) => r.candidate),
          );
          if (judgment) {
            if (judgment.outcome === "duplicate") {
              // Confidently the same event as one already on the map: resolved
              // without a person, attached to it as a source, and recorded so one
              // can overturn it (`duplicate:review`, the admin panel).
              await this.autoResolveDuplicate(candidate, judgment.check);
              await this.mapWriter.attest(
                this.attestationOf(
                  record,
                  judgment.matchedEventId,
                  "jev",
                  judgment.pSame,
                ),
              );
              autoDuplicates++;
              continue;
            }
            if (judgment.outcome === "review") {
              await this.hold(candidate, judgment.check);
              demoted++;
              continue;
            }
            // `new`, or nothing decided (record-only): keep the evidence on the row.
            await this.recordCheck(candidate, judgment.check);
          } else if (ranked[0]) {
            // No Jev: record the free similarity evidence, and hold for a person
            // only if DEDUP_REVIEW_SIMILARITY is set and reached (default: never).
            const top = ranked[0];
            const reviewAt =
              this.config.get<number>("DEDUP_REVIEW_SIMILARITY") ?? 0;
            const summary =
              `similarity ${top.score.toFixed(2)} (title ${top.titleSimilarity.toFixed(2)}, ` +
              `words ${top.wordOverlap.toFixed(2)}) with "${top.candidate.title}" ` +
              `(matched=${top.candidate.id}, source ${top.candidate.sourceId})`;
            if (reviewAt > 0 && top.score >= reviewAt) {
              await this.hold(candidate, {
                name: DUPLICATE_PUBLISHED_CHECK,
                passed: false,
                gating: true,
                detail: `${summary} — at or above ${reviewAt}, held for review`,
                data: {
                  outcome: "review",
                  auto: false,
                  method: "similarity",
                  matchedEventId: top.candidate.id,
                  similarity: top.score,
                },
              });
              demoted++;
              continue;
            }
            await this.recordCheck(candidate, {
              name: SIMILARITY_CHECK,
              passed: true,
              gating: false,
              detail: summary,
              data: { matchedEventId: top.candidate.id, similarity: top.score },
            });
          }

          const locationId = await this.mapWriter.findOrCreateLocation(
            event.placeName,
            hit.lon,
            hit.lat,
          );

          const inserted = await this.mapWriter.insertEvent({
            id: candidate.eventKey,
            locationId,
            sourceId: source.key,
            title: event.title,
            date: event.dateIso,
            description: event.description,
            source: event.sourceText,
            datePrecision: event.datePrecision,
            dateText: event.dateText,
            documentId,
            anchor: event.anchor,
          });

          // The event's own record, so its sources are one table whether one
          // document describes it or five.
          await this.mapWriter.attest(
            this.attestationOf(record, candidate.eventKey, "self"),
          );

          await this.candidateRepo.update(candidate.id, {
            publishedAt: new Date(),
          });
          if (inserted) published++;
          else alreadyPresent++;
        } finally {
          await release();
        }
      }

      await this.documentRepo.update(documentId, {
        status: "published",
        completedAt: new Date(),
        errorMessage: null,
      });

      await this.jobLogger.log(
        job,
        `candidates=${candidates.length} published=${published} ` +
          `already-present=${alreadyPresent} demoted-to-review=${demoted} ` +
          `merged=${merged} auto-duplicates=${autoDuplicates}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.documentRepo.update(documentId, {
        errorMessage: message,
        publishAttempts: () => '"publish_attempts" + 1',
      });
      await this.jobLogger.error(job, `failed: ${message}`);
      throw error;
    }
  }

  /**
   * The event on the map that shares an identifier with this record, if any.
   * Skipped for a candidate a person already resolved ("a different event —
   * publish it" must not be merged straight back). Fails open: a lookup error
   * publishes as before.
   */
  private async identifierMatch(record: PublishRecord): Promise<Merge | null> {
    if (record.candidate.resolvedAt || record.externalIds.length === 0)
      return null;
    try {
      const found = await this.mapWriter.findEventsByExternalIds(
        record.externalIds,
        record.candidate.eventKey,
      );
      const match = matchEvent(this.subjectOf(record), found);
      return match.kind === "same"
        ? { event: match.candidate, method: match.method, detail: match.detail }
        : null;
    } catch (error) {
      this.warnSkipped(record, error);
      return null;
    }
  }

  /**
   * Runs the deterministic rules (`@app/dedup`) against published events near
   * the geocoded point, in a compatible period, from other documents. Free:
   * SQL plus string comparison, so it runs whatever the Jev flags say.
   */
  private async nearbyMatch(
    record: PublishRecord,
    hit: { lon: number; lat: number },
  ): Promise<MatchResult<NearbyEvent>> {
    const { candidate, event, documentId } = record;
    if (candidate.resolvedAt || !event.dateIso) return { kind: "none" };
    try {
      const pool = await this.mapWriter.findNearbyEvents({
        lon: hit.lon,
        lat: hit.lat,
        date: event.dateIso,
        excludeEventId: candidate.eventKey,
        excludeDocumentId: documentId,
      });
      return matchEvent(this.subjectOf(record), selectCandidates(event, pool));
    } catch (error) {
      this.warnSkipped(record, error);
      return { kind: "none" };
    }
  }

  private subjectOf(record: PublishRecord) {
    const { event } = record;
    return {
      title: event.title,
      description: event.description,
      date: event.dateIso ?? "",
      datePrecision: event.datePrecision,
      externalIds: record.externalIds,
    };
  }

  private warnSkipped(record: PublishRecord, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `duplicate check skipped for ${record.candidate.eventKey}: ${message}`,
    );
  }

  /**
   * A certain duplicate: attached to the matched event as one of its sources,
   * and left off the map. Recorded exactly like a Jev auto-resolution (failed
   * `duplicate-published` check, `auto: true`, `resolved_at` set), so it shows
   * on the admin `/duplicates` page and a person can overturn it there.
   */
  private async merge(record: PublishRecord, merge: Merge): Promise<void> {
    await this.autoResolveDuplicate(record.candidate, {
      name: DUPLICATE_PUBLISHED_CHECK,
      passed: false,
      gating: true,
      detail:
        `${merge.detail}: "${merge.event.title}" (matched=${merge.event.id}, ` +
        `source ${merge.event.sourceId}, ${merge.event.dateText ?? merge.event.date}) — ` +
        "the same event; attached as a source, not published",
      data: {
        outcome: "duplicate",
        auto: true,
        method: merge.method,
        matchedEventId: merge.event.id,
      },
    });
    await this.mapWriter.attest(
      this.attestationOf(record, merge.event.id, merge.method),
    );
  }

  private attestationOf(
    record: PublishRecord,
    eventId: string,
    method: AttestationMethod,
    score: number | null = null,
  ): Attestation {
    const { candidate, event } = record;
    return {
      id: candidate.eventKey,
      eventId,
      sourceId: record.sourceId,
      documentId: record.documentId,
      anchor: event.anchor,
      title: event.title,
      description: event.description,
      date: event.dateIso,
      datePrecision: event.datePrecision,
      dateText: event.dateText,
      quote: event.sourceText,
      method,
      score,
      externalIds: record.externalIds,
    };
  }

  /**
   * Cross-document duplicate check with Jev, for the candidates the rules left
   * undecided. Returns `null` (publish as normal) when the flag is off, the
   * reviewer already resolved this candidate, nothing nearby is comparable, or
   * anything at all goes wrong: it is an advisory layer, and a failed call or
   * an outage must never block or newly hold an event.
   */
  private async duplicateCheck(
    candidate: IngestEventCandidate,
    event: ExtractedEvent,
    candidates: NearbyEvent[],
  ): Promise<DuplicateJudgment | null> {
    if (
      !isJevFeatureEnabled(this.config, this.jev, "JEV_PUBLISH_DEDUP_ENABLED")
    )
      return null;
    // A human approved or dismissed this one; do not second-guess them.
    if (candidate.resolvedAt) return null;
    try {
      return await judgeDuplicateWithJev(
        this.jev,
        this.config,
        event,
        candidates,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `duplicate check skipped for ${candidate.eventKey}: ${message}`,
      );
      return null;
    }
  }

  /** `checks` with `check` in place of any earlier result of the same name. */
  private withCheck(
    checks: ValidationCheck[],
    check: ValidationCheck,
  ): ValidationCheck[] {
    return [...checks.filter((c) => c.name !== check.name), check];
  }

  private async recordCheck(
    candidate: IngestEventCandidate,
    check: ValidationCheck,
  ): Promise<void> {
    await this.candidateRepo.update(candidate.id, {
      checks: jsonb(this.withCheck(candidate.checks, check)) as never,
    });
  }

  /**
   * A confident duplicate: resolved (so `validate` cannot re-derive it to
   * `publish` — its upsert is `WHERE resolved_at IS NULL`), kept out of the
   * `publish` verdict, and carrying the matched event and probabilities.
   */
  private async autoResolveDuplicate(
    candidate: IngestEventCandidate,
    check: ValidationCheck,
  ): Promise<void> {
    await this.candidateRepo.update(candidate.id, {
      verdict: "review",
      resolvedAt: new Date(),
      checks: jsonb(this.withCheck(candidate.checks, check)) as never,
    });
  }

  /** Send an uncertain or probable-duplicate event to review, with Jev's reasoning on the row. */
  private async hold(
    candidate: IngestEventCandidate,
    check: ValidationCheck,
  ): Promise<void> {
    await this.candidateRepo.update(candidate.id, {
      verdict: "review",
      checks: jsonb(this.withCheck(candidate.checks, check)) as never,
    });
  }

  /** Move a candidate back to review, recording why publishing declined it. */
  private async demote(
    candidate: IngestEventCandidate,
    detail: string,
  ): Promise<void> {
    await this.candidateRepo.update(candidate.id, {
      verdict: "review",
      checks: jsonb([
        ...candidate.checks,
        { name: "publish", passed: false, gating: true, detail },
      ]) as never,
    });
  }
}

/** Non-gating evidence recorded when no Jev judgment was made. */
export const SIMILARITY_CHECK = "duplicate-similarity";

/** One candidate on its way to the map, with what deduplication needs. */
interface PublishRecord {
  candidate: IngestEventCandidate;
  event: ExtractedEvent;
  /** The map's `source_id` (`ingest_sources.key`). */
  sourceId: string;
  documentId: string;
  externalIds: ExternalId[];
}

/** A certain match: the event this record will be attached to, and why. */
interface Merge {
  event: NearbyEvent;
  method: "external-id" | "exact-title";
  detail: string;
}

/**
 * What a certain match needs to share with another record: its normalized title
 * (the exact-title rule) and each external id. See `MapWriterService.lockForDedup`.
 */
function dedupLockKeys(record: PublishRecord): string[] {
  const keys = record.externalIds.map((id) => `dedup:id:${externalIdKey(id)}`);
  const title = normalizeTitle(record.event.title);
  if (title) keys.push(`dedup:title:${title}`);
  return keys;
}
