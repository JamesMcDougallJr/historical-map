"use client";

// The lesson map (plan 70): where the stops are, numbered in lesson order
// so the map on the board and the list on the desk match.
//
// Deliberately not MapView, following plan 66's YearMap: a lesson view
// should not carry the app chrome. The numbered stop list beside it is the
// accessible equivalent (plan 40) and carries the whole lesson; nothing
// here is map-only, which is also the bad-school-wifi degradation: if the
// base tiles cannot load, the pins and the list still work and the page
// says so instead of showing a silent blank box. Offline support proper
// is plans 57/74 and is not built.

import { useEffect, useRef, useState } from "react";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { fromLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from "ol/style";
import "ol/ol.css";

export interface LessonMapStop {
  number: number;
  title: string;
  locationName: string;
  coordinates: [number, number];
  dateLabel: string;
}

export function LessonMap({
  stops,
  large,
}: {
  stops: LessonMapStop[];
  /** Board/projector mode: taller map. */
  large?: boolean;
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<LessonMapStop | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!containerRef.current || stops.length === 0) return;

    const features = stops.map((stop) => {
      const feature = new Feature({
        geometry: new Point(fromLonLat(stop.coordinates)),
      });
      feature.set("stopNumber", stop.number);
      return feature;
    });
    const source = new VectorSource({ features });
    const pins = new VectorLayer({
      source,
      style: (feature) =>
        new Style({
          image: new CircleStyle({
            radius: 13,
            fill: new Fill({ color: "#1d4ed8" }),
            stroke: new Stroke({ color: "#ffffff", width: 2 }),
          }),
          text: new Text({
            text: String(feature.get("stopNumber")),
            fill: new Fill({ color: "#ffffff" }),
            font: "bold 12px sans-serif",
          }),
        }),
    });

    const base = new OSM();
    let tileErrors = 0;
    base.on("tileloaderror", () => {
      tileErrors += 1;
      if (tileErrors >= 3) setTilesFailed(true);
    });

    const map = new OlMap({
      target: containerRef.current,
      layers: [new TileLayer({ source: base }), pins],
      view: new View({ center: fromLonLat([-111.9, 39.3]), zoom: 6 }),
    });
    const extent = source.getExtent();
    if (extent && extent.every((n) => Number.isFinite(n))) {
      map.getView().fit(extent, { padding: [48, 48, 48, 48], maxZoom: 10 });
    }

    const byNumber = new Map(stops.map((s) => [s.number, s]));
    const pick = (pixel: number[]) => {
      let found: LessonMapStop | null = null;
      map.forEachFeatureAtPixel(pixel, (feature) => {
        const stop = byNumber.get(Number(feature.get("stopNumber")));
        if (stop) found = stop;
        return true;
      });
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
  }, [stops]);

  if (stops.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-slate-200 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
        No mapped stops in this lesson yet. The stop list below is the lesson.
      </div>
    );
  }

  return (
    <div>
      <div
        className={`relative w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 ${large ? "h-[560px]" : "h-[420px]"}`}
      >
        <div
          ref={containerRef}
          className="h-full w-full"
          role="img"
          aria-label={`Map of the lesson stops, numbered 1 to ${stops.length}. The stop list below lists the same stops in the same order.`}
        />
        {hovered && (
          <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded-lg bg-white/95 p-3 text-sm shadow-lg dark:bg-slate-800/95">
            <p className="font-semibold">
              Stop {hovered.number}: {hovered.title}
            </p>
            <p className="mt-1 text-slate-500 dark:text-slate-400">
              {hovered.dateLabel} · {hovered.locationName}
            </p>
            <a href={`#stop-${hovered.number}`} className="underline">
              Go to stop {hovered.number}
            </a>
          </div>
        )}
      </div>
      {tilesFailed && (
        <p
          role="note"
          className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          The base map tiles could not load, which usually means the network
          is struggling. The numbered pins and the stop list below carry the
          whole lesson, and the printable worksheet needs no network at all
          once this page has loaded.
        </p>
      )}
    </div>
  );
}
