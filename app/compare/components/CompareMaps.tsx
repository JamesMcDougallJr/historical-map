"use client";

// The two panes (plan 69): one shared OpenLayers View, one date each.
//
// Both maps are constructed with the SAME ol/View instance, so pan, zoom
// and rotation are identical by construction - there is no sync code and
// no echo to guard against (the plan's preferred shape). Each pane is a
// lightweight map in the YearMap pattern, not the full MapView with its
// app chrome. The base layer is modern OSM on both panes: plan 51 period
// base maps are not built yet, and the page says so plainly rather than
// dressing modern ground up as period ground.
//
// The viewport is written back into the URL (history.replaceState, no
// re-render) on moveend, so a copied link reopens the same two panes at
// the same place. The semantic lists on the page carry the same
// comparison without either map (plan 40).

import { useEffect, useRef, useState } from "react";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { fromLonLat, toLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style } from "ol/style";
import "ol/ol.css";
import type { HistoricalLocation } from "../../map/types";
import { formatDate } from "../../map/utils/date-utils";
import { setFeatureCursor } from "../../map/utils/map-cursor";
import type { Viewport } from "../../../lib/compare";

export interface ComparePaneData {
  label: string;
  locations: HistoricalLocation[];
  eventCount: number;
}

const PANE_COLORS = ["#2563eb", "#d97706"] as const; // blue left, amber right

function buildPane(
  target: HTMLDivElement,
  view: View,
  locations: HistoricalLocation[],
  color: string,
  onHover: (loc: HistoricalLocation | null) => void,
): { map: OlMap; source: VectorSource } {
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
        fill: new Fill({ color }),
        stroke: new Stroke({ color: "#ffffff", width: 2 }),
      }),
    }),
  });
  const map = new OlMap({
    target,
    layers: [new TileLayer({ source: new OSM() }), pins],
    view,
  });
  const byId = new Map(locations.map((l) => [l.id, l]));
  const pick = (pixel: number[], dragging = false) => {
    let found: HistoricalLocation | null = null;
    map.forEachFeatureAtPixel(pixel, (feature) => {
      const loc = byId.get(String(feature.get("locationId")));
      if (loc) found = loc;
      return true;
    });
    setFeatureCursor(map, !dragging && found !== null);
    onHover(found);
  };
  map.on("pointermove", (evt) => pick(evt.pixel, evt.dragging));
  map.on("click", (evt) => pick(evt.pixel));
  return { map, source };
}

export function CompareMaps({
  left,
  right,
  initialViewport,
}: {
  left: ComparePaneData;
  right: ComparePaneData;
  initialViewport: Viewport | null;
}): JSX.Element {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const mapsRef = useRef<OlMap[]>([]);
  const [hovered, setHovered] = useState<(HistoricalLocation | null)[]>([
    null,
    null,
  ]);
  // Narrow screens stack (plan 42) and can show one pane full-height.
  const [show, setShow] = useState<"both" | "left" | "right">("both");

  useEffect(() => {
    if (!leftRef.current || !rightRef.current) return;

    const view = new View(
      initialViewport
        ? {
            center: fromLonLat([initialViewport.lon, initialViewport.lat]),
            zoom: initialViewport.zoom,
          }
        : { center: fromLonLat([-111.9, 39.3]), zoom: 6 },
    );

    const setPaneHovered = (index: number) => (loc: HistoricalLocation | null) =>
      setHovered((prev) => {
        if (prev[index] === loc) return prev;
        const next = [...prev];
        next[index] = loc;
        return next;
      });

    const leftPane = buildPane(
      leftRef.current,
      view,
      left.locations,
      PANE_COLORS[0],
      setPaneHovered(0),
    );
    const rightPane = buildPane(
      rightRef.current,
      view,
      right.locations,
      PANE_COLORS[1],
      setPaneHovered(1),
    );
    mapsRef.current = [leftPane.map, rightPane.map];

    // No shared viewport in the link: fit both panes' pins together, so
    // the opening frame contains the whole comparison.
    if (!initialViewport) {
      const extent = leftPane.source.getExtent();
      const other = rightPane.source.getExtent();
      if (extent && other) {
        const union = [
          Math.min(extent[0]!, other[0]!),
          Math.min(extent[1]!, other[1]!),
          Math.max(extent[2]!, other[2]!),
          Math.max(extent[3]!, other[3]!),
        ];
        if (union.every((n) => Number.isFinite(n))) {
          view.fit(union, { padding: [40, 40, 40, 40], maxZoom: 10 });
        }
      }
    }

    // Share state: keep lon/lat/z in the URL without a navigation.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMoveEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const center = view.getCenter();
        const zoom = view.getZoom();
        if (!center || zoom === undefined) return;
        const [lon, lat] = toLonLat(center);
        const url = new URL(window.location.href);
        url.searchParams.set("lon", lon!.toFixed(4));
        url.searchParams.set("lat", lat!.toFixed(4));
        url.searchParams.set("z", zoom.toFixed(2));
        window.history.replaceState(null, "", url.toString());
      }, 300);
    };
    leftPane.map.on("moveend", onMoveEnd);
    rightPane.map.on("moveend", onMoveEnd);

    return () => {
      clearTimeout(timer);
      leftPane.map.un("moveend", onMoveEnd);
      rightPane.map.un("moveend", onMoveEnd);
      leftPane.map.setTarget(undefined);
      rightPane.map.setTarget(undefined);
      mapsRef.current = [];
    };
    // Panes are rebuilt when the server sends new dates (a navigation).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, right, initialViewport]);

  // A pane unhidden on a narrow screen needs its size recomputed.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      for (const map of mapsRef.current) map.updateSize();
    });
    return () => cancelAnimationFrame(raf);
  }, [show]);

  const panes = [
    { data: left, ref: leftRef, side: "Left" },
    { data: right, ref: rightRef, side: "Right" },
  ] as const;

  return (
    <div>
      <div
        className="mb-3 flex gap-2 md:hidden"
        role="group"
        aria-label="Which pane to show"
      >
        {(
          [
            ["both", "Both panes"],
            ["left", `Left: ${left.label}`],
            ["right", `Right: ${right.label}`],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={show === value}
            onClick={() => setShow(value)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${
              show === value
                ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                : "border-slate-300 dark:border-slate-600"
            }`}
          >
            {text}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {panes.map(({ data, ref, side }, i) => (
          <figure
            key={side}
            className={
              show !== "both" && show !== side.toLowerCase()
                ? "max-md:hidden"
                : undefined
            }
          >
            <figcaption className="mb-2 flex items-baseline gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 shrink-0 translate-y-0.5 rounded-full border-2 border-white shadow"
                style={{ backgroundColor: PANE_COLORS[i] }}
              />
              <span className="text-xl font-semibold">
                {side}: by {data.label}
              </span>
              <span className="text-sm text-slate-500 dark:text-slate-400">
                {data.eventCount} event{data.eventCount === 1 ? "" : "s"}
              </span>
            </figcaption>
            <div className="relative h-[320px] w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 md:h-[420px]">
              <div
                ref={ref}
                tabIndex={0}
                className="h-full w-full focus:outline-2 focus:outline-offset-2"
                role="img"
                aria-label={`Map of events by ${data.label}. Panning or zooming either pane moves both. The lists below carry the same comparison in text.`}
              />
              {data.eventCount === 0 && (
                <p className="absolute inset-x-3 top-3 z-10 rounded-lg bg-white/95 p-3 text-sm shadow dark:bg-slate-800/95">
                  No published events by {data.label} yet. That is the
                  comparison, not a broken pane: the other side shows what
                  the record holds.
                </p>
              )}
              {hovered[i] && (
                <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded-lg bg-white/95 p-3 text-sm shadow-lg dark:bg-slate-800/95">
                  <p className="font-semibold">{hovered[i]!.name}</p>
                  <ul className="mt-1 space-y-1">
                    {hovered[i]!.events.map((event) => (
                      <li key={event.id}>
                        <span className="text-slate-500 dark:text-slate-400">
                          {formatDate(
                            event.date,
                            event.datePrecision,
                            event.dateText,
                          )}
                        </span>{" "}
                        {event.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </figure>
        ))}
      </div>
    </div>
  );
}
