// The wire shape of POST /api/data/near (plan 71), shared by the /near
// client components. Note what is not here: the reader's coordinates are
// never echoed back by the server. A typed place carries its published
// pin's coordinates so the map can draw it; a fix does not travel.

import type { HistoricalEvent } from "../../map/types";

export interface NearResultItem {
  event: HistoricalEvent;
  location: {
    id: string;
    name: string;
    coordinates: [number, number];
  };
  distanceMeters: number;
}

export interface NearResponse {
  centerLabel: string;
  centerKind: "location" | "place";
  place?: { id: string; name: string; coordinates: [number, number] };
  requestedRadiusMeters: number;
  radiusMeters: number;
  widenedFromMeters: number | null;
  totalWithinRadius: number;
  thinCoverage: boolean;
  results: NearResultItem[];
  nearestBeyond: {
    eventTitle: string;
    locationName: string;
    distanceMeters: number;
  } | null;
}

export interface PlaceCandidate {
  id: string;
  name: string;
}
