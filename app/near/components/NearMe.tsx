"use client";

// Near me (plan 71): find history where you are standing.
//
// The privacy posture is the whole design, and it lives here as much as
// on the server:
//   - Geolocation is asked for only from the button tap, after the
//     one-sentence explanation above it. Never on page load, never on
//     first visit.
//   - One-shot getCurrentPosition only. Never watchPosition: the map
//     does not follow the reader as they walk and keeps no trail.
//   - A denial is never re-triggered. Browsers remember it, so the
//     button stands down for the session and the manual place picker —
//     the same feature with a typed center — takes over.
//   - Coordinates live in this component's memory for the session only:
//     never local storage, never a URL (a shared link is /near itself,
//     which re-asks), never analytics. There is no analytics layer yet
//     (plan 44); when it lands it counts the tap and the radius step,
//     never the coordinates — there is deliberately no call here that
//     could carry them.
//   - Coordinates are posted in the request body to /api/data/near, the
//     one place they leave the browser, inside the radius query itself.
//
// Results are the plan 40 semantic list — nearest first, distance beside
// each event — with the lightweight NearMap beside it. Nothing is
// map-only: the list carries the order, the distances, the expansion
// message and the coverage note, all announced via aria-live.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  COARSE_FIX_METERS,
  DEFAULT_RADIUS_METERS,
  RADIUS_STEPS,
  formatDistance,
  formatRadius,
  nextRadiusStep,
  unitForLocale,
  type DistanceUnit,
} from "../../../lib/near";
import { formatDate } from "../../map/utils/date-utils";
import { FollowButton } from "../../years/components/FollowButton";
import { NearMap, type NearMapCenter } from "./NearMap";
import type { NearResponse, PlaceCandidate } from "./near-types";

type Status =
  | "idle"
  | "locating"
  | "searching"
  | "done"
  | "denied"
  | "unavailable"
  | "error";

interface SearchCenter extends NearMapCenter {
  kind: "location" | "place";
  placeId?: string;
}

const EXPLANATION =
  "Find events near where you are standing. Your location is used for this search only and is never stored or shared.";

export function NearMe({
  knownPlaces,
}: {
  /** Published place names for the manual picker (names only, no pins). */
  knownPlaces: string[];
}): JSX.Element {
  const [unit, setUnit] = useState<DistanceUnit>("kilometres");
  const [radiusMeters, setRadiusMeters] = useState(DEFAULT_RADIUS_METERS);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [center, setCenter] = useState<SearchCenter | null>(null);
  const [response, setResponse] = useState<NearResponse | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [candidates, setCandidates] = useState<PlaceCandidate[]>([]);
  const [copied, setCopied] = useState(false);
  const manualInputRef = useRef<HTMLInputElement>(null);
  // Guards against a slow earlier search overwriting a newer one.
  const searchSeq = useRef(0);

  useEffect(() => {
    setUnit(unitForLocale(navigator.language));
  }, []);

  async function runSearch(
    body: Record<string, unknown>,
    nextCenter: SearchCenter | null,
  ): Promise<void> {
    const seq = ++searchSeq.current;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("error");
      setMessage(
        "You appear to be offline. Near-me needs a connection for now; the offline pack (plan 57) is not built yet.",
      );
      return;
    }
    setStatus("searching");
    setMessage(null);
    setCandidates([]);
    try {
      const res = await fetch("/api/data/near", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as NearResponse & {
        error?: string;
        message?: string;
        candidates?: PlaceCandidate[];
        suggestions?: PlaceCandidate[];
      };
      if (seq !== searchSeq.current) return;

      if (res.status === 409 && data.candidates) {
        setStatus("idle");
        setCandidates(data.candidates);
        setMessage("More than one place matches. Which one did you mean?");
        return;
      }
      if (res.status === 404) {
        setStatus("idle");
        setCandidates(data.suggestions ?? []);
        setMessage(
          data.suggestions && data.suggestions.length > 0
            ? "That place is not on the map yet. Did you mean one of these?"
            : "That place is not on the map yet. Try a town the map already covers.",
        );
        return;
      }
      if (res.status === 429) {
        setStatus("error");
        setMessage(
          data.message ??
            "Too many searches. Please wait a minute and try again.",
        );
        return;
      }
      if (!res.ok) throw new Error(data.error ?? "Search failed");

      setResponse(data);
      if (data.place) {
        setCenter({
          kind: "place",
          placeId: data.place.id,
          lon: data.place.coordinates[0],
          lat: data.place.coordinates[1],
          accuracyMeters: null,
          label: data.place.name,
        });
      } else if (nextCenter) {
        setCenter(nextCenter);
      }
      setStatus("done");
    } catch {
      if (seq !== searchSeq.current) return;
      setStatus("error");
      setMessage("The search did not go through. Check your connection and try again.");
    }
  }

  function searchFromFix(
    fix: GeolocationPosition,
    radius: number,
  ): void {
    const nextCenter: SearchCenter = {
      kind: "location",
      lon: fix.coords.longitude,
      lat: fix.coords.latitude,
      accuracyMeters: fix.coords.accuracy,
      label: "your location",
    };
    // The body is the one place coordinates leave the browser, inside
    // the radius query itself. Never a URL, never a log line.
    void runSearch(
      {
        center: { lon: nextCenter.lon, lat: nextCenter.lat },
        radiusMeters: radius,
      },
      nextCenter,
    );
  }

  function onNearMeTap(): void {
    if (!("geolocation" in navigator)) {
      setStatus("unavailable");
      setMessage(
        "This browser does not offer geolocation. Type a place instead; the search is the same.",
      );
      manualInputRef.current?.focus();
      return;
    }
    setStatus("locating");
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      (fix) => searchFromFix(fix, radiusMeters),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          // Never re-trigger after a denial: the manual picker is the
          // feature now, until the reader changes their own browser
          // settings.
          setStatus("denied");
          setMessage(
            "Location is off for this site, so the button will not ask again. Type a place instead; the search is the same. To use your position later, allow location for this site in your browser settings.",
          );
          manualInputRef.current?.focus();
        } else if (err.code === err.TIMEOUT) {
          setStatus("unavailable");
          setMessage(
            "Your position did not come back in time. Try again, or type a place instead.",
          );
        } else {
          setStatus("unavailable");
          setMessage(
            "Your position is unavailable right now. Type a place instead; the search is the same.",
          );
          manualInputRef.current?.focus();
        }
      },
      // A history search does not need metre precision, and asking for
      // less is faster and kinder to the battery. One shot, no watch.
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function onManualSubmit(event: React.FormEvent): void {
    event.preventDefault();
    const query = placeQuery.trim();
    if (!query) return;
    void runSearch({ placeQuery: query, radiusMeters }, null);
  }

  function onCandidatePick(candidate: PlaceCandidate): void {
    setPlaceQuery(candidate.name);
    void runSearch({ placeId: candidate.id, radiusMeters }, null);
  }

  function onRadiusChange(next: number): void {
    setRadiusMeters(next);
    // Re-run from the same center, still in memory only.
    if (!center || status === "searching" || status === "locating") return;
    if (center.kind === "place" && center.placeId) {
      void runSearch({ placeId: center.placeId, radiusMeters: next }, null);
    } else {
      void runSearch(
        { center: { lon: center.lon, lat: center.lat }, radiusMeters: next },
        center,
      );
    }
  }

  async function onCopyShareLink(): Promise<void> {
    // A shared near search re-asks on open (open question 124): the link
    // is /near itself and never carries the reader's coordinates.
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/near`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const busy = status === "locating" || status === "searching";
  const coarseFix =
    center?.kind === "location" &&
    center.accuracyMeters !== null &&
    center.accuracyMeters > COARSE_FIX_METERS;
  const wider = response ? nextRadiusStep(response.radiusMeters) : null;

  const announcement = response
    ? [
        response.widenedFromMeters !== null
          ? `Nothing published ${formatRadius(response.widenedFromMeters, unit)}; widened to ${formatDistance(response.radiusMeters, unit)}.`
          : null,
        response.results.length > 0
          ? `${response.totalWithinRadius} event${response.totalWithinRadius === 1 ? "" : "s"} ${formatRadius(response.radiusMeters, unit)} of ${response.centerLabel}, nearest first.`
          : `No published events ${formatRadius(response.radiusMeters, unit)} of ${response.centerLabel}.`,
        response.thinCoverage
          ? "The map is thin here yet."
          : null,
      ]
        .filter(Boolean)
        .join(" ")
    : (message ?? "");

  return (
    <div>
      <section aria-labelledby="near-me-heading">
        <h2 id="near-me-heading" className="sr-only">
          Search near you
        </h2>
        <p className="text-slate-600 dark:text-slate-300">{EXPLANATION}</p>

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Search radius</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {RADIUS_STEPS.map((step) => (
              <label
                key={step.id}
                className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm font-medium transition ${
                  radiusMeters === step.meters
                    ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                    : "border-slate-300 hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
                }`}
              >
                <input
                  type="radio"
                  name="near-radius"
                  value={step.meters}
                  checked={radiusMeters === step.meters}
                  onChange={() => onRadiusChange(step.meters)}
                  className="sr-only"
                />
                {step.label} ({formatDistance(step.meters, unit)})
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onNearMeTap}
            disabled={busy || status === "denied"}
            className="rounded-full bg-blue-600 px-5 py-2 font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {status === "locating"
              ? "Finding you…"
              : status === "searching"
                ? "Searching…"
                : "Near me"}
          </button>
          {status === "denied" && (
            <span className="text-sm text-slate-500 dark:text-slate-400">
              Location is off; the place picker below is the same search.
            </span>
          )}
        </div>

        <form onSubmit={onManualSubmit} className="mt-6">
          <label htmlFor="near-place" className="text-sm font-medium">
            Or type a place
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              id="near-place"
              ref={manualInputRef}
              type="text"
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              list="near-known-places"
              placeholder="e.g. Salt Lake City"
              autoComplete="off"
              className="min-w-64 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-600"
            />
            <datalist id="near-known-places">
              {knownPlaces.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <button
              type="submit"
              disabled={busy || placeQuery.trim() === ""}
              className="rounded-full border border-slate-300 px-5 py-2 font-medium transition hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:hover:border-slate-400"
            >
              Search near this place
            </button>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Places the map already covers. A place it does not cover yet
            cannot be searched until it is published.
          </p>
        </form>

        {candidates.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Matching places">
            {candidates.map((candidate) => (
              <li key={candidate.id}>
                <button
                  type="button"
                  onClick={() => onCandidatePick(candidate)}
                  className="rounded-full border border-slate-300 px-4 py-1.5 text-sm font-medium transition hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
                >
                  {candidate.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Radius, expansion and coverage, announced without the map. */}
      <div aria-live="polite" className="mt-6">
        {message && status !== "done" && (
          <p
            role={status === "error" ? "alert" : "note"}
            className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
          >
            {message}
          </p>
        )}
        {response && status === "done" && (
          <p className="text-slate-600 dark:text-slate-300">{announcement}</p>
        )}
      </div>

      {response && center && status === "done" && (
        <section aria-labelledby="near-results-heading" className="mt-6">
          <h2 id="near-results-heading" className="text-2xl font-bold tracking-tight">
            Near {response.centerLabel}
          </h2>
          {center.kind === "location" && center.accuracyMeters !== null && (
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {coarseFix
                ? `Your browser's fix is coarse — accurate to about ${formatDistance(center.accuracyMeters, unit)} — so the circle on the map is wide and distances are approximate.`
                : `Your browser's fix is accurate to about ${formatDistance(center.accuracyMeters, unit)}; the circle on the map shows that range, not an exact spot.`}
            </p>
          )}
          {response.place && (
            <div className="mt-3">
              {/* Follow the place, never the coordinates (plan 61).
                  Device-local until plan 61's server follows land, the
                  same pattern plan 66's year pages use. */}
              <FollowButton
                kind="place"
                slug={response.place.id}
                label={response.place.name}
              />
            </div>
          )}

          <div className="mt-4">
            <NearMap
              center={center}
              radiusMeters={response.radiusMeters}
              results={response.results}
            />
          </div>

          {response.results.length > 0 ? (
            <>
              <ol className="mt-6 space-y-1">
                {response.results.map(({ event, location, distanceMeters }) => (
                  <li
                    key={event.id}
                    className="border-l-2 border-slate-200 py-2 pl-4 dark:border-slate-700"
                  >
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {formatDistance(distanceMeters, unit)} away ·{" "}
                      {formatDate(event.date, event.datePrecision, event.dateText)}
                      {" · "}
                      {location.name}
                    </p>
                    <p className="font-medium">{event.title}</p>
                    {event.description && (
                      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                        {event.description}
                      </p>
                    )}
                    {event.source && (
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                        Source: {event.source}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
              {response.totalWithinRadius > response.results.length && (
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                  Showing the nearest {response.results.length} of{" "}
                  {response.totalWithinRadius} events in this radius.
                </p>
              )}
              {response.thinCoverage && (
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                  {response.totalWithinRadius} event
                  {response.totalWithinRadius === 1 ? "" : "s"}{" "}
                  {formatRadius(response.radiusMeters, unit)}; the map is
                  thin here yet. That says more about coverage than about
                  what happened here.
                </p>
              )}
            </>
          ) : (
            <div className="mt-6">
              <p className="text-slate-600 dark:text-slate-300">
                No published events {formatRadius(response.radiusMeters, unit)}{" "}
                of {response.centerLabel}. The map is thin here yet — that
                is a gap in coverage, not proof nothing happened.
              </p>
              {response.nearestBeyond && (
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  The nearest published event is{" "}
                  {formatDistance(response.nearestBeyond.distanceMeters, unit)}{" "}
                  away: {response.nearestBeyond.eventTitle} (
                  {response.nearestBeyond.locationName}).
                </p>
              )}
              {wider !== null && (
                <button
                  type="button"
                  onClick={() => onRadiusChange(wider)}
                  className="mt-4 rounded-full border border-slate-300 px-5 py-2 font-medium transition hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
                >
                  Search {formatRadius(wider, unit)} instead
                </button>
              )}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-6 dark:border-slate-700">
            <button
              type="button"
              onClick={() => void onCopyShareLink()}
              className="rounded-full border border-slate-300 px-4 py-1.5 text-sm font-medium transition hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
            >
              {copied ? "Link copied" : "Copy a link to this page"}
            </button>
            <span className="text-sm text-slate-500 dark:text-slate-400">
              The link re-asks for location when opened. It never carries
              yours.
            </span>
            <Link href="/map" className="text-sm underline">
              Open the full map
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
