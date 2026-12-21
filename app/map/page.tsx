"use client";

import { useEffect, useMemo, useState, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createMapClient } from "@historical-map/api-client";
import type { EventGroup, EventLayer, HistoricalLocation } from "./types";
import { getLocations, saveEventsData } from "./utils/storage";
import type { HistoricalEventsData } from "./types";
import { MapView } from "./components/MapView";
import { SearchAutocomplete } from "./components/SearchAutocomplete";
import { eventLayersFromSources, getEventLayers } from "./utils/event-layers";
import { fetchAccess } from "./utils/access";
// Plan 79 (first-visit onboarding): additive overlay + smart default.
// Kept as its own block so plan 68's search overlay merges cleanly.
import { OnboardingOverlay } from "./components/Onboarding";
import {
  MAP_VIEW_STORAGE_KEY,
  deriveSmartDefault,
  isBareArrival,
  isFirstVisit,
  readStore,
} from "../../lib/onboarding";

// Same-origin: no baseUrl needed. `MAP_API_KEY`-gated routes treat a missing
// key as "allow", so an unset NEXT_PUBLIC_MAP_API_KEY is correct locally.
const mapClient = createMapClient({
  apiKey: process.env["NEXT_PUBLIC_MAP_API_KEY"],
});

function MapContent(): JSX.Element {
  const [locations, setLocations] = useState<HistoricalLocation[]>([]);
  const lastUpdatedRef = useRef<string | null>(null);

  // Event layers come from the server's source list, so a source the ingestion
  // pipeline published gets a layer without a code change.
  //
  // `null` means "not resolved yet" and deliberately blocks the first render:
  // MapView seeds its layer state with a lazy `useState` initializer, so a
  // layer list that arrives after mount is silently ignored. Rendering early
  // with a default would therefore pin the map to the hardcoded demo layer for
  // the rest of the session.
  const [eventLayers, setEventLayers] = useState<EventLayer[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Live tiles only for full access; see lib/auth/access.ts.
    const liveTiles = fetchAccess().then((access) => access.fullAccess);
    Promise.all([mapClient.getSources(), liveTiles])
      .then(([sources, live]) => {
        if (cancelled) return;
        const options = { liveTiles: live };
        setEventLayers(
          sources.length
            ? eventLayersFromSources(sources, options)
            : getEventLayers(options),
        );
      })
      .catch(async () => {
        // Fall back to the static registry rather than rendering no layers at
        // all — the deployed demo has no database to list sources from.
        const live = await liveTiles;
        if (!cancelled) setEventLayers(getEventLayers({ liveTiles: live }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sequences (EventGroup) come from the server, same fetch-once-on-mount
  // shape as sources. An empty array on error just means no Sequences
  // section renders — nothing depends on this arriving.
  const [eventGroups, setEventGroups] = useState<EventGroup[]>([]);

  useEffect(() => {
    let cancelled = false;
    mapClient
      .getEventGroups()
      .then((groups) => {
        if (!cancelled) setEventGroups(groups);
      })
      .catch(() => {
        if (!cancelled) setEventGroups([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reload from localStorage on mount and when returning from import
  const searchParams = useSearchParams();
  const refreshKey = searchParams.get("t");

  useEffect(() => {
    const loaded = getLocations();
    console.log(
      "[Map] Loading locations, refreshKey:",
      refreshKey,
      "found:",
      loaded.length,
    );
    if (loaded.length > 0) {
      setLocations(loaded);
      return;
    }
    // First visit: seed localStorage from server data.
    // The key must be sent here too — /api/data/locations is gated on
    // MAP_API_KEY, so an unauthenticated seed 401s wherever it is configured.
    mapClient
      .getLocations()
      .then(({ locations, lastUpdated }) => {
        if (locations.length) {
          const seed: HistoricalEventsData = {
            version: "1.0.0",
            lastUpdated,
            locations,
          };
          saveEventsData(seed);
          setLocations(locations);
        }
      })
      .catch(() => {});
  }, [refreshKey]);

  // Poll /api/data/locations every 5s to pick up changes from MCP server.
  // Pauses when tab is hidden. Falls back gracefully if API is unavailable.
  useEffect(() => {
    const apiKey = process.env["NEXT_PUBLIC_MAP_API_KEY"];
    if (!apiKey) return; // polling only when API key is configured

    let paused = false;
    const handleVisibility = () => {
      paused = document.hidden;
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const id = setInterval(async () => {
      if (paused) return;
      try {
        const { locations, lastUpdated } = await mapClient.getLocations();
        if (lastUpdated && lastUpdated !== lastUpdatedRef.current) {
          lastUpdatedRef.current = lastUpdated;
          setLocations(locations);
          // Persist, or the update is in-memory only and a reload drops back
          // to the stale localStorage copy — which is what made server-side
          // writes look like they had silently failed.
          saveEventsData({
            version: "1.0.0",
            lastUpdated,
            locations,
          });
        }
      } catch {
        // API unavailable — silently skip
      }
    }, 5000);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  // Plan 79: a bare first visit with no saved default view opens on a
  // populated landing derived from published data. Eligibility is
  // captured on first client render, before the overlay records the
  // first visit; the derived landing itself is passed to the overlay
  // on every visit so the opt-in tour can end on a real event.
  const [smartDefaultEligible] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      const store = readStore(window.localStorage);
      return (
        isBareArrival(window.location.search) &&
        !window.localStorage.getItem(MAP_VIEW_STORAGE_KEY) &&
        // Storage unavailable: still open populated (plan 79 failure
        // mode); there is no saved view to override either.
        (store === null || isFirstVisit(store))
      );
    } catch {
      return isBareArrival(window.location.search);
    }
  });
  const smartDefault = useMemo(
    () =>
      locations.length
        ? deriveSmartDefault(locations, new Date().toISOString().slice(0, 10))
        : null,
    [locations],
  );
  const [eventOpenedTick, setEventOpenedTick] = useState(0);

  const handleRefresh = () => {
    setLocations(getLocations());
  };

  if (!eventLayers) return <div>Loading map...</div>;

  return (
    <div className="relative h-full w-full">
      <MapView
        locations={locations}
        initialEventLayers={eventLayers}
        eventGroups={eventGroups}
        onRefresh={handleRefresh}
        initialView={smartDefaultEligible ? smartDefault?.view : null}
        onEventOpened={() => setEventOpenedTick((tick) => tick + 1)}
      />
      <OnboardingOverlay
        locations={locations}
        eventGroups={eventGroups}
        smartDefault={smartDefault}
        eventOpenedTick={eventOpenedTick}
      />
      {/* Plan 68 search box: overlays the map's top-left; MapView's own
          controls sit top-right (a lower row below the lg breakpoint, see
          MapView). z-40 so its suggestion list covers the Years link and
          tour button on the row below. */}
      <div className="absolute left-4 top-4 z-40 w-[min(24rem,calc(100vw-2rem))]">
        <SearchAutocomplete />
      </div>
    </div>
  );
}

export default function Page(): JSX.Element {
  return (
    <Suspense fallback={<div>Loading map...</div>}>
      <MapContent />
    </Suspense>
  );
}
