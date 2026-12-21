// POST /api/data/near — the radius query behind /near (plan 71).
//
// Coordinates arrive in the POST body, never in a URL: a URL leaks into
// browser history, server logs and referers, and plan 71's whole privacy
// posture is that the feature which asks for a reader's position never
// keeps it. So this route logs nothing, stores nothing, and echoes no
// coordinate back — the center is a query parameter in memory for the
// length of one request. (The one exception is a manually typed place:
// its coordinates are the published pin's, already on the map, and the
// client needs them to draw that pin.)
//
// It is deliberately not gated on MAP_API_KEY the way the CRUD routes are:
// this is a public read surface for readers standing somewhere, and the
// plan 43 protection is the per-IP rate limit in middleware.ts (tighter
// than the plain map query), the three fixed radius steps, and the
// nearest-first result cap in lib/near.ts — a radius query cannot be used
// to enumerate the database one circle at a time.
//
// The candidate set comes from plan 30's viewport query (searchEvents with
// a bounding box around the circle) when a box can represent it; the exact
// cut is haversine in lib/near.ts. Same published rows either way.

import { NextRequest, NextResponse } from "next/server";
import * as storage from "@/lib/server-storage";
import {
  bboxForRadius,
  isRadiusStep,
  isValidPoint,
  nearSearch,
  nextRadiusStep,
  resolvePlace,
  type GeoPoint,
  type NearSearch,
} from "@/lib/near";
import type { HistoricalLocation } from "@/app/map/types";

interface NearRequestBody {
  /** The reader's fix. Body only, never a URL, never logged. */
  center?: unknown;
  /** A typed place name (the manual fallback). */
  placeQuery?: unknown;
  /** A published place id, when the reader picked from candidates. */
  placeId?: unknown;
  radiusMeters?: unknown;
}

function searchResponse(
  search: NearSearch,
  centerLabel: string,
  centerKind: "location" | "place",
  place?: HistoricalLocation,
) {
  return NextResponse.json({
    centerLabel,
    centerKind,
    // A typed place is a published pin; returning its coordinates lets the
    // client draw it. A reader's own fix is never echoed back.
    ...(place
      ? {
          place: {
            id: place.id,
            name: place.name,
            coordinates: place.coordinates,
          },
        }
      : {}),
    requestedRadiusMeters: search.requestedRadiusMeters,
    radiusMeters: search.radiusMeters,
    widenedFromMeters: search.widenedFromMeters,
    totalWithinRadius: search.totalWithinRadius,
    thinCoverage: search.thinCoverage,
    results: search.results.map(({ event, location, distanceMeters }) => ({
      event,
      location: { id: location.id, name: location.name, coordinates: location.coordinates },
      distanceMeters: Math.round(distanceMeters),
    })),
    nearestBeyond: search.nearestBeyond
      ? {
          eventTitle: search.nearestBeyond.event.title,
          locationName: search.nearestBeyond.location.name,
          distanceMeters: Math.round(search.nearestBeyond.distanceMeters),
        }
      : null,
  });
}

/**
 * Locations that could hold an event inside the circle, via plan 30's
 * bbox query. Falls back to the full published set where no box fits
 * (antimeridian, poles) and for the nearest-beyond distance, which by
 * definition lives outside the box.
 */
async function candidateLocations(
  center: GeoPoint,
  radiusMeters: number,
): Promise<HistoricalLocation[]> {
  const bbox = bboxForRadius(center, radiusMeters);
  if (!bbox) return storage.getLocations();
  const hits = await storage.searchEvents({ bbox });
  const byId = new Map<string, HistoricalLocation>();
  for (const { location, event } of hits) {
    const existing = byId.get(location.id);
    if (existing) existing.events.push(event);
    else byId.set(location.id, { ...location, events: [event] });
  }
  return Array.from(byId.values());
}

export async function POST(req: NextRequest) {
  let body: NearRequestBody;
  try {
    body = (await req.json()) as NearRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!isRadiusStep(body.radiusMeters)) {
    return NextResponse.json(
      { error: "radiusMeters must be one of 1000, 5000, 25000" },
      { status: 400 },
    );
  }
  const radiusMeters = body.radiusMeters;

  // Manual fallback: a typed place, or a pick from the candidates.
  if (typeof body.placeId === "string" || typeof body.placeQuery === "string") {
    const locations = await storage.getLocations();
    let place: HistoricalLocation | undefined;
    if (typeof body.placeId === "string") {
      place = locations.find((l) => l.id === body.placeId);
      if (!place) {
        return NextResponse.json({ error: "Unknown place" }, { status: 404 });
      }
    } else {
      const resolution = resolvePlace(locations, body.placeQuery as string);
      if (resolution.status === "ambiguous") {
        return NextResponse.json(
          {
            error: "ambiguous-place",
            candidates: resolution.candidates.map((l) => ({
              id: l.id,
              name: l.name,
            })),
          },
          { status: 409 },
        );
      }
      if (resolution.status === "not-found") {
        return NextResponse.json(
          {
            error: "place-not-found",
            suggestions: resolution.suggestions.map((l) => ({
              id: l.id,
              name: l.name,
            })),
          },
          { status: 404 },
        );
      }
      place = resolution.location;
    }
    const [lon, lat] = place.coordinates;
    const center = { lon, lat };
    // The full published set: the manual center is a published pin, and
    // the nearest-beyond distance needs rows outside the circle anyway.
    const search = nearSearch(locations, center, radiusMeters);
    return searchResponse(search, place.name, "place", place);
  }

  // The reader's own position.
  if (!isValidPoint(body.center)) {
    return NextResponse.json(
      { error: "center, placeQuery, or placeId required" },
      { status: 400 },
    );
  }
  const center = body.center;
  // One step of widening is possible, so prefilter at the wider radius;
  // nearSearch still decides whether the widening actually happens. When
  // even that is empty, the nearest-beyond distance needs the full set —
  // fetched then, and only then.
  const candidates = await candidateLocations(
    center,
    nextRadiusStep(radiusMeters) ?? radiusMeters,
  );
  let search = nearSearch(candidates, center, radiusMeters);
  if (search.results.length === 0) {
    search = nearSearch(await storage.getLocations(), center, radiusMeters);
  }
  // Reverse naming (plan 36's cache) does not exist yet, so the label
  // degrades to "your location" rather than guessing a town from the
  // nearest pin (plan 71: a failed reverse lookup is not an error).
  return searchResponse(search, "your location", "location");
}
