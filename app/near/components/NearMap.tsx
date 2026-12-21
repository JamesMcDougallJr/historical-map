"use client";

// The map beside the near list (plan 71): where the nearest events are,
// relative to where the reader is standing.
//
// Deliberately not the full MapView — that carries the app chrome a
// content page should not. This mirrors plan 66's YearMap (same OSM base,
// same pin colour) and adds the two circles plan 71 asks for: the search
// radius, and the reader's position as a translucent accuracy circle
// sized by the fix the browser reported — never a pin claiming metre
// precision the fix does not have (the plan 58 confidence display in map
// form). A typed place is a published pin, so it draws as one, with no
// accuracy circle invented for it.
//
// The semantic list beside this map is the accessible equivalent
// (plan 40): nothing here is map-only, and the center coordinates live
// only in this component's memory for the session.

import { useEffect, useRef, useState } from "react";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { circular } from "ol/geom/Polygon";
import { fromLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import "ol/ol.css";
import { formatDate } from "../../map/utils/date-utils";
import type { NearResultItem } from "./near-types";

export interface NearMapCenter {
  lon: number;
  lat: number;
  /** Browser-reported fix accuracy in metres; null for a typed place. */
  accuracyMeters: number | null;
  label: string;
}

export function NearMap({
  center,
  radiusMeters,
  results,
}: {
  center: NearMapCenter;
  radiusMeters: number;
  results: NearResultItem[];
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<NearResultItem | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const centerLonLat: [number, number] = [center.lon, center.lat];

    // The search radius, as a geodesic circle so it stays honest at any
    // latitude (a projected circle would stretch with Mercator).
    const radiusFeature = new Feature({
      geometry: circular(centerLonLat, radiusMeters).transform(
        "EPSG:4326",
        "EPSG:3857",
      ),
    });
    const radiusLayer = new VectorLayer({
      source: new VectorSource({ features: [radiusFeature] }),
      style: new Style({
        fill: new Fill({ color: "rgba(59, 130, 246, 0.06)" }),
        stroke: new Stroke({ color: "rgba(59, 130, 246, 0.55)", width: 1.5 }),
      }),
    });

    const centerFeatures: Feature[] = [];
    if (center.accuracyMeters !== null && center.accuracyMeters > 0) {
      // The accuracy circle: the reader is somewhere inside it.
      centerFeatures.push(
        new Feature({
          geometry: circular(centerLonLat, center.accuracyMeters).transform(
            "EPSG:4326",
            "EPSG:3857",
          ),
        }),
      );
    }
    centerFeatures.push(
      new Feature({ geometry: new Point(fromLonLat(centerLonLat)) }),
    );
    const centerLayer = new VectorLayer({
      source: new VectorSource({ features: centerFeatures }),
      style: (feature) =>
        feature.getGeometry()?.getType() === "Point"
          ? new Style({
              image: new CircleStyle({
                radius: 5,
                fill: new Fill({ color: "#2563eb" }),
                stroke: new Stroke({ color: "#ffffff", width: 2 }),
              }),
            })
          : new Style({
              fill: new Fill({ color: "rgba(37, 99, 235, 0.18)" }),
              stroke: new Stroke({ color: "rgba(37, 99, 235, 0.6)", width: 1 }),
            }),
    });

    // One pin per place, carrying its nearest event for the hover card.
    const byLocation = new Map<string, NearResultItem>();
    for (const result of results) {
      if (!byLocation.has(result.location.id)) {
        byLocation.set(result.location.id, result);
      }
    }
    const pinFeatures = Array.from(byLocation.values()).map((result) => {
      const feature = new Feature({
        geometry: new Point(fromLonLat(result.location.coordinates)),
      });
      feature.set("locationId", result.location.id);
      return feature;
    });
    const pins = new VectorLayer({
      source: new VectorSource({ features: pinFeatures }),
      style: new Style({
        image: new CircleStyle({
          radius: 7,
          fill: new Fill({ color: "#3b82f6" }),
          stroke: new Stroke({ color: "#ffffff", width: 2 }),
        }),
      }),
    });

    const map = new OlMap({
      target: containerRef.current,
      layers: [new TileLayer({ source: new OSM() }), radiusLayer, centerLayer, pins],
      view: new View({ center: fromLonLat(centerLonLat), zoom: 11 }),
    });
    // Fit the searched circle; the pins inside it come along.
    const extent = radiusFeature.getGeometry()?.getExtent();
    if (extent && extent.every((n) => Number.isFinite(n))) {
      map.getView().fit(extent, { padding: [24, 24, 24, 24], maxZoom: 14 });
    }

    const pick = (pixel: number[]) => {
      let found: NearResultItem | null = null;
      map.forEachFeatureAtPixel(
        pixel,
        (feature) => {
          const result = byLocation.get(String(feature.get("locationId")));
          if (result) found = result;
          return true;
        },
        { layerFilter: (layer) => layer === pins },
      );
      return found;
    };
    const onMove = (evt: { pixel: number[] }) => setHovered(pick(evt.pixel));
    const onClick = (evt: { pixel: number[] }) => setHovered(pick(evt.pixel));
    map.on("pointermove", onMove);
    map.on("click", onClick);

    return () => {
      map.un("pointermove", onMove);
      map.un("click", onClick);
      map.setTarget(undefined);
    };
  }, [center, radiusMeters, results]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
      <div
        ref={containerRef}
        className="h-full w-full"
        role="img"
        aria-label={`Map of events near ${center.label}. The list below names the same events, nearest first, with distances.`}
      />
      {hovered && (
        <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded-lg bg-white/95 p-3 text-sm shadow-lg dark:bg-slate-800/95">
          <p className="font-semibold">{hovered.location.name}</p>
          <p className="mt-1">
            <span className="text-slate-500 dark:text-slate-400">
              {formatDate(
                hovered.event.date,
                hovered.event.datePrecision,
                hovered.event.dateText,
              )}
            </span>{" "}
            {hovered.event.title}
          </p>
        </div>
      )}
    </div>
  );
}

