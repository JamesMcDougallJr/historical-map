"use client";

// The map on a year page (plan 66): where the year happened.
//
// Deliberately not the full MapView — that carries the app chrome (layer
// control, timeline filter, score badge) a content page should not. This is
// the same OSM base and the same pin colour, scoped to the window's events
// (the plan 30 viewport + time-window query with the window as the time
// filter), with a hover/click card per pin. The semantic timeline beside it
// is the accessible equivalent (plan 40): nothing here is map-only.

import { useCallback, useEffect, useRef, useState } from "react";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { fromLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import "ol/ol.css";
import type { HistoricalLocation } from "../../map/types";
import { formatDate } from "../../map/utils/date-utils";
import { PrintMapSheet } from "../../components/print/PrintMapSheet";
import { composeAttributions, composeLegend } from "../../../lib/print";
import { setFeatureCursor } from "../../map/utils/map-cursor";

export function YearMap({
  locations,
  label,
}: {
  locations: HistoricalLocation[];
  label: string;
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const getPrintMap = useCallback(() => mapRef.current, []);
  const [hovered, setHovered] = useState<HistoricalLocation | null>(null);

  useEffect(() => {
    if (!containerRef.current || locations.length === 0) return;

    const features = locations.map((location) => {
      const feature = new Feature({
        geometry: new Point(fromLonLat(location.coordinates)),
      });
      feature.set("locationId", location.id);
      return feature;
    });
    const source = new VectorSource({ features });
    const pins = new VectorLayer({
      source,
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
      layers: [new TileLayer({ source: new OSM() }), pins],
      view: new View({ center: fromLonLat([-111.9, 39.3]), zoom: 6 }),
    });
    mapRef.current = map;
    // Fit the window's pins; a single pin gets a readable zoom, not the world.
    const extent = source.getExtent();
    if (extent && extent.every((n) => Number.isFinite(n))) {
      map.getView().fit(extent, {
        padding: [40, 40, 40, 40],
        maxZoom: 10,
      });
    }

    const byId = new Map(locations.map((l) => [l.id, l]));
    const pick = (pixel: number[]) => {
      let found: HistoricalLocation | null = null;
      map.forEachFeatureAtPixel(pixel, (feature) => {
        const loc = byId.get(String(feature.get("locationId")));
        if (loc) found = loc;
        return true;
      });
      return found;
    };
    const onMove = (evt: { pixel: number[]; dragging: boolean }) => {
      const loc = pick(evt.pixel);
      setFeatureCursor(map, !evt.dragging && loc !== null);
      setHovered(loc);
    };
    const onClick = (evt: { pixel: number[] }) => setHovered(pick(evt.pixel));
    map.on("pointermove", onMove);
    map.on("click", onClick);

    return () => {
      map.un("pointermove", onMove);
      map.un("click", onClick);
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, [locations]);

  if (locations.length === 0) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-lg border border-slate-200 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
        No mapped locations for {label} yet.
      </div>
    );
  }

  return (
    <>
    <div
      data-print-live-map=""
      className="relative h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
    >
      <div
        ref={containerRef}
        className="h-full w-full"
        role="img"
        aria-label={`Map of events in ${label}. The timeline below lists the same events.`}
      />
      {hovered && (
        <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded-lg bg-white/95 p-3 text-sm shadow-lg dark:bg-slate-800/95">
          <p className="font-semibold">{hovered.name}</p>
          <ul className="mt-1 space-y-1">
            {hovered.events.map((event) => (
              <li key={event.id}>
                <span className="text-slate-500 dark:text-slate-400">
                  {formatDate(event.date, event.datePrecision, event.dateText)}
                </span>{" "}
                {event.title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    {/* Print (plan 78): flattened map image with scale bar, legend and
        attribution. No event list here - the page's semantic timeline
        below is the list, and it prints as itself. */}
    <PrintMapSheet
      getMap={getPrintMap}
      title="Historical Map"
      windowLabel={label}
      legend={composeLegend([], [])}
      attributions={composeAttributions([])}
      includeEventList={false}
    />
    </>
  );
}
