"use client";

// First-visit onboarding overlay (plan 79): teach the map without a tour.
//
// Default tour length zero: nothing here runs before the map, there is
// no welcome modal, carousel or video, and no permission is requested.
// What exists is a visible "Take the tour" button (opt-in, replayable),
// at most three just-in-time coach marks shown one at a time, and a
// teaching empty state when nothing is published yet. The smart-default
// landing itself is computed in lib/onboarding.ts and applied by
// MapView's initialView; this overlay explains it in the pin mark.
//
// Accessibility (plan 40): focus is never trapped, Esc dismisses a mark
// or closes the tour, the map stays interactive mid-tour (no backdrop),
// marks are text with a named anchor - never colour alone - and nothing
// animates, so prefers-reduced-motion needs no special case here.
//
// Seen-state is the one hm-onboarding store (lib/onboarding.ts), shared
// with the front-door pages. Storage unavailable degrades to no marks;
// the tour button stays as plain chrome and the map still works.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { EventGroup, HistoricalLocation } from "../types";
import {
  TOUR_STEPS,
  dismissMark,
  dueCoachMark,
  emptyStore,
  isTourRequested,
  readStore,
  recordFirstEventOpened,
  recordFirstVisit,
  recordMarkShown,
  recordTourEnd,
  recordTourStart,
  resolveCopy,
  writeStore,
  type CoachMarkId,
  type OnboardingStore,
  type SmartDefault,
} from "../../../lib/onboarding";

/** A mark the reader ignores goes away on its own; dismissal is permanent. */
const MARK_AUTO_DISMISS_MS = 12_000;
/** Grace period before an empty map is called empty, not still loading. */
const EMPTY_MAP_GRACE_MS = 6_000;

export function OnboardingOverlay({
  locations,
  eventGroups,
  smartDefault,
  eventOpenedTick,
}: {
  locations: HistoricalLocation[];
  eventGroups: EventGroup[];
  /** Populated first landing, when this visit qualified for one. */
  smartDefault: SmartDefault | null;
  /** Increments each time the reader opens (pins) an event popup. */
  eventOpenedTick: number;
}): JSX.Element | null {
  const [ready, setReady] = useState(false);
  const [store, setStore] = useState<OnboardingStore>(emptyStore);
  const [locale, setLocale] = useState("en");
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [markPaused, setMarkPaused] = useState(false);
  const [emptyDismissed, setEmptyDismissed] = useState(false);
  const [emptyGraceElapsed, setEmptyGraceElapsed] = useState(false);

  const storeRef = useRef<OnboardingStore>(emptyStore());
  const persistRef = useRef(true);
  const initRef = useRef(false);
  const shownMarksRef = useRef<Set<CoachMarkId>>(new Set());
  const handledTickRef = useRef(0);
  const tourButtonRef = useRef<HTMLButtonElement>(null);
  const tourCardRef = useRef<HTMLDivElement>(null);
  const tourOpenerRef = useRef<HTMLElement | null>(null);

  const copy = resolveCopy(locale);

  /** Apply a pure store transition and persist it (best effort). */
  const updateStore = useCallback(
    (transition: (prev: OnboardingStore) => OnboardingStore) => {
      const next = transition(storeRef.current);
      storeRef.current = next;
      setStore(next);
      if (persistRef.current) writeStore(window.localStorage, next);
    },
    [],
  );

  // Read the shared store once, record the first visit, and honour an
  // explicit tour request from a front-door page (?tour=1), stripping
  // the param so a reload does not restart the tour.
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    setLocale(navigator.language || "en");
    const loaded = readStore(window.localStorage);
    persistRef.current = loaded !== null;
    const base = loaded ?? emptyStore();
    let next = recordFirstVisit(base, new Date().toISOString());
    if (isTourRequested(window.location.search)) {
      next = recordTourStart(next);
      setTourStep(0);
      const url = new URL(window.location.href);
      url.searchParams.delete("tour");
      window.history.replaceState(null, "", url.toString());
    }
    storeRef.current = next;
    setStore(next);
    if (persistRef.current) writeStore(window.localStorage, next);
    setReady(true);
  }, []);

  const hasEvents = locations.some((l) => l.events.length > 0);
  const firstSequence = eventGroups.find((g) => g.memberEventIds.length > 0);
  const dueMark =
    ready && persistRef.current
      ? dueCoachMark(store, {
          hasEvents,
          hasSequences: Boolean(firstSequence),
          tourActive: tourStep !== null,
        })
      : null;
  const dueMarkId = dueMark?.id ?? null;

  // Count each mark's show once per session (plan 44 slice, local only).
  useEffect(() => {
    if (!dueMarkId || shownMarksRef.current.has(dueMarkId)) return;
    shownMarksRef.current.add(dueMarkId);
    updateStore((prev) => recordMarkShown(prev, dueMarkId));
  }, [dueMarkId, updateStore]);

  const dismissDueMark = useCallback(
    (outcome: "dismissed" | "used" | "expired") => {
      if (!dueMarkId) return;
      updateStore((prev) =>
        dismissMark(prev, dueMarkId, outcome, new Date().toISOString()),
      );
    },
    [dueMarkId, updateStore],
  );

  // Auto-dismiss an ignored mark after a few seconds; hovering or
  // focusing it pauses the clock so it can actually be read.
  useEffect(() => {
    if (!dueMarkId || markPaused) return;
    const id = setTimeout(
      () => dismissDueMark("expired"),
      MARK_AUTO_DISMISS_MS,
    );
    return () => clearTimeout(id);
  }, [dueMarkId, markPaused, dismissDueMark]);

  // Dismiss on use: opening Layers is using the thing the timeline and
  // sequence marks point at.
  useEffect(() => {
    if (dueMarkId !== "timeline" && dueMarkId !== "sequence") return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[aria-label="Toggle layer controls"]')) {
        dismissDueMark("used");
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [dueMarkId, dismissDueMark]);

  // The activation event: first event opened, counted once, and the pin
  // mark is used up by doing the thing it teaches.
  useEffect(() => {
    if (!ready || eventOpenedTick === 0) return;
    if (handledTickRef.current >= eventOpenedTick) return;
    handledTickRef.current = eventOpenedTick;
    updateStore((prev) =>
      recordFirstEventOpened(prev, new Date().toISOString()),
    );
  }, [ready, eventOpenedTick, updateStore]);

  const endTour = useCallback(
    (outcome: "completed" | "skipped") => {
      if (tourStep === null) return;
      updateStore((prev) =>
        recordTourEnd(prev, outcome, tourStep, new Date().toISOString()),
      );
      setTourStep(null);
      // Return focus to where the reader was; never leave it on a
      // card that no longer exists.
      tourOpenerRef.current?.focus();
      tourOpenerRef.current = null;
    },
    [tourStep, updateStore],
  );

  const startTour = useCallback(() => {
    tourOpenerRef.current = tourButtonRef.current;
    updateStore((prev) => recordTourStart(prev));
    setTourStep(0);
  }, [updateStore]);

  // Focus the tour card when it opens (not on every step, and never
  // trapped: Tab moves on into the map chrome as usual).
  const tourActive = tourStep !== null;
  useEffect(() => {
    if (tourActive) tourCardRef.current?.focus();
  }, [tourActive]);

  // Esc closes the tour, or dismisses the mark. Keyboard dismissal is
  // always available and nothing here traps focus.
  useEffect(() => {
    if (!tourActive && !dueMarkId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (tourActive) endTour("skipped");
      else dismissDueMark("dismissed");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [tourActive, dueMarkId, endTour, dismissDueMark]);

  // Teaching empty state: only once loading has had its grace period
  // and the rendered pin count agrees the map is actually empty (tile
  // layers can hold pins the locations prop does not).
  useEffect(() => {
    const id = setTimeout(() => setEmptyGraceElapsed(true), EMPTY_MAP_GRACE_MS);
    return () => clearTimeout(id);
  }, []);
  const pinStatsText =
    typeof document !== "undefined"
      ? document.querySelector('[data-testid="pin-stats"]')?.textContent
      : null;
  const renderedLocations = pinStatsText
    ? parseInt(pinStatsText, 10)
    : Number.NaN;
  const showEmptyMap =
    ready &&
    emptyGraceElapsed &&
    !emptyDismissed &&
    !hasEvents &&
    tourStep === null &&
    (Number.isNaN(renderedLocations) || renderedLocations === 0);

  if (!ready) return null;

  const step = tourStep !== null ? TOUR_STEPS[tourStep] : null;
  const isLastStep = tourStep === TOUR_STEPS.length - 1;

  const stepBody = ((): string => {
    if (!step) return "";
    if (step.id === "event" && smartDefault) {
      return `${step.body} Start with "${smartDefault.eventTitle}" (${smartDefault.eventYearLabel}) at ${smartDefault.placeName}.`;
    }
    if (step.id === "journey" && firstSequence) {
      return `${step.body} Try "${firstSequence.title}".`;
    }
    if (step.id === "journey" && smartDefault) {
      return `No sequences are published yet. Start with the ${smartDefault.decadeLabel}: ${smartDefault.eventCount} published events around ${smartDefault.placeName}, including "${smartDefault.eventTitle}".`;
    }
    return step.body;
  })();

  const cardClass =
    "pointer-events-auto w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-700 bg-slate-900/95 p-4 text-white shadow-xl backdrop-blur-sm";
  const primaryButtonClass =
    "rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-300";
  const quietButtonClass =
    "rounded-md px-3 py-2 text-sm text-slate-300 underline-offset-2 hover:text-white hover:underline focus:outline-none focus:ring-2 focus:ring-slate-400";

  return (
    <>
      {/* Opt-in tour affordance in the map chrome. Always visible,
          never automatic. */}
      {tourStep === null && (
        <button
          ref={tourButtonRef}
          type="button"
          onClick={startTour}
          className="absolute left-[5.5rem] top-20 z-30 rounded-lg bg-black/60 px-3 py-2 text-sm font-medium text-white shadow-lg backdrop-blur-sm hover:bg-black/80 focus:outline-none focus:ring-2 focus:ring-white"
        >
          {copy.tourButton}
        </button>
      )}

      {/* One coach mark at a time, anchored near its control, in text. */}
      {dueMark && (
        <div
          role="note"
          aria-label={`${copy.tipLabel}: ${dueMark.anchorLabel}`}
          onMouseEnter={() => setMarkPaused(true)}
          onMouseLeave={() => setMarkPaused(false)}
          onFocus={() => setMarkPaused(true)}
          onBlur={() => setMarkPaused(false)}
          className={`${cardClass} absolute z-30 ${
            dueMark.id === "pin" ? "bottom-4 left-4" : "bottom-20 right-4"
          }`}
        >
          {dueMark.id === "pin" && smartDefault ? (
            <>
              <p className="font-medium">
                Start in the {smartDefault.decadeLabel}
              </p>
              <p aria-live="polite" className="mt-1 text-sm text-slate-200">
                {smartDefault.eventCount} published events around{" "}
                {smartDefault.placeName}. {copy.marks.pin}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href={smartDefault.decadeHref}
                  className={primaryButtonClass}
                >
                  Browse the {smartDefault.decadeLabel}
                </Link>
                <button
                  type="button"
                  onClick={() => dismissDueMark("dismissed")}
                  className={quietButtonClass}
                >
                  Explore on my own
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {copy.tipLabel} · {dueMark.anchorLabel}
              </p>
              <p aria-live="polite" className="mt-1 text-sm text-slate-100">
                {copy.marks[dueMark.id]}
              </p>
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => dismissDueMark("dismissed")}
                  className={quietButtonClass}
                >
                  {copy.dismiss}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Teaching empty state for a map with nothing published yet. */}
      {showEmptyMap && (
        <div
          role="note"
          aria-label="No events published yet"
          className={`${cardClass} absolute bottom-4 left-4 z-30`}
        >
          <p className="font-medium">No events are published yet</p>
          <p className="mt-1 text-sm text-slate-200">
            Pins appear here as events are published. Import a document to put
            the first events on the map, or browse the years the map will cover.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link href="/map/import" className={primaryButtonClass}>
              Import events
            </Link>
            <Link href="/years" className={quietButtonClass}>
              Browse years
            </Link>
            <button
              type="button"
              onClick={() => setEmptyDismissed(true)}
              className={quietButtonClass}
            >
              {copy.dismiss}
            </button>
          </div>
        </div>
      )}

      {/* The opt-in tour: five steps, Skip on every step, Esc closes,
          no backdrop, so the map stays interactive mid-tour. */}
      {step && tourStep !== null && (
        <div
          ref={tourCardRef}
          tabIndex={-1}
          role="dialog"
          aria-modal={false}
          aria-labelledby="hm-tour-title"
          className={`${cardClass} absolute bottom-4 left-4 z-30 focus:outline-none focus:ring-2 focus:ring-blue-300`}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Step {tourStep + 1} of {TOUR_STEPS.length} · {step.anchorLabel}
          </p>
          <h2 id="hm-tour-title" className="mt-1 font-medium">
            {step.title}
          </h2>
          <p aria-live="polite" className="mt-1 text-sm text-slate-200">
            {stepBody}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {isLastStep ? (
              <>
                <Link
                  href={smartDefault?.decadeHref ?? "/years"}
                  onClick={() => endTour("completed")}
                  className={primaryButtonClass}
                >
                  {smartDefault
                    ? `Open the ${smartDefault.decadeLabel} events`
                    : "Browse years"}
                </Link>
                <button
                  type="button"
                  onClick={() => endTour("completed")}
                  className={quietButtonClass}
                >
                  {copy.finish}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setTourStep(tourStep + 1)}
                className={primaryButtonClass}
              >
                {copy.next}
              </button>
            )}
            {tourStep > 0 && (
              <button
                type="button"
                onClick={() => setTourStep(tourStep - 1)}
                className={quietButtonClass}
              >
                {copy.back}
              </button>
            )}
            <button
              type="button"
              onClick={() => endTour("skipped")}
              className={quietButtonClass}
            >
              {copy.skipTour}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
