"use client";

// Printed map sheet (plan 78): the live OpenLayers map flattened to one
// static image, with title, scale bar, legend, window date, print date
// and attribution, and - where the page has no semantic list of its own
// (the /map page) - the events in view as a chronological list below.
//
// Technique is OpenLayers' export-map example: wait for `rendercomplete`,
// composite every layer canvas into one canvas honouring opacity and
// transform, hand it out as a PNG data URL. Two print paths feed it:
//
//   - PrintButton: dispatches hm:prepare-print and waits for
//     hm:print-ready, so capture finishes (rendercomplete included)
//     before the print dialog opens. A print taken mid-pan therefore
//     never shows a half-drawn map.
//   - Ctrl+P: beforeprint cannot wait for async work, so the sheet keeps
//     a pre-captured image fresh - recaptured (debounced) after every
//     moveend/rendercomplete that changes the view - and beforeprint
//     only stamps the print date.
//
// Failure is honest, per the plan: if a layer never finishes rendering
// (one retry after rendercomplete), or the canvas is tainted by a
// cross-origin layer without CORS (user tile URLs, the home-marker icon;
// OSM tiles are CORS-enabled and OL loads them crossOrigin="anonymous",
// so the base map never taints), the sheet prints the event list with a
// note that the map image could not be captured, rather than a
// half-drawn or blank rectangle.

import { useCallback, useEffect, useRef, useState } from "react";
import type OlMap from "ol/Map";
import { toLonLat, transformExtent } from "ol/proj";
import {
  eventsForPrint,
  formatPrintDate,
  groundResolution,
  mapSheetTitle,
  scaleBar,
  type LegendEntry,
  type PrintEventEntry,
} from "../../../lib/print";
import type { HistoricalLocation } from "../../map/types";
import { formatDate } from "../../map/utils/date-utils";
import {
  PREPARE_PRINT_EVENT,
  PRINT_READY_EVENT,
  PRINT_SHEET_ATTR,
} from "./PrintButton";

interface CapturedImage {
  src: string;
  scaleLabel: string | null;
  /** Scale-bar width as a percentage of the printed image width. */
  scaleWidthPercent: number | null;
  /** View identity the image was captured at. */
  viewKey: string;
}

function viewKeyOf(map: OlMap): string {
  const view = map.getView();
  const center = view.getCenter() ?? [0, 0];
  return [
    center[0]?.toFixed(1),
    center[1]?.toFixed(1),
    view.getResolution()?.toFixed(4),
    view.getRotation().toFixed(4),
    (map.getSize() ?? []).join("x"),
  ].join("|");
}

/** Resolve true on rendercomplete, false on timeout. Forces a frame. */
function waitForRenderComplete(map: OlMap, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      map.un("rendercomplete", onDone);
      resolve(false);
    }, timeoutMs);
    const onDone = () => {
      clearTimeout(timer);
      resolve(true);
    };
    map.once("rendercomplete", onDone);
    map.render();
  });
}

/**
 * Composite the layer canvases into one PNG data URL (OL export-map
 * pattern). Throws on a tainted canvas; caller turns that into the
 * honest "could not be captured" note.
 */
function compositeMapImage(map: OlMap): string {
  const size = map.getSize();
  if (!size || !size[0] || !size[1]) throw new Error("map has no size");
  const canvas = document.createElement("canvas");
  canvas.width = size[0];
  canvas.height = size[1];
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  // Paper is white: transparent layer areas print white, not black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const layerCanvases = map
    .getViewport()
    .querySelectorAll<HTMLCanvasElement>(".ol-layer canvas, canvas.ol-layer");
  layerCanvases.forEach((layerCanvas) => {
    if (layerCanvas.width === 0) return;
    const parent = layerCanvas.parentNode as HTMLElement | null;
    const opacity = parent?.style.opacity;
    ctx.save();
    ctx.globalAlpha = opacity === "" || opacity === undefined ? 1 : Number(opacity);
    const transform = layerCanvas.style.transform;
    const matrix = transform
      .match(/^matrix\(([^)]*)\)$/)?.[1]
      ?.split(",")
      .map(Number);
    if (matrix && matrix.length === 6) {
      ctx.setTransform(
        matrix[0] ?? 1,
        matrix[1] ?? 0,
        matrix[2] ?? 0,
        matrix[3] ?? 1,
        matrix[4] ?? 0,
        matrix[5] ?? 0,
      );
    }
    const background = parent?.style.backgroundColor;
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, layerCanvas.width, layerCanvas.height);
    }
    ctx.drawImage(layerCanvas, 0, 0);
    ctx.restore();
  });
  return canvas.toDataURL("image/png");
}

export function PrintMapSheet({
  getMap,
  title,
  windowLabel,
  legend,
  attributions,
  locations,
  yearRange,
  includeEventList,
  listNote,
}: {
  /** The live OL map, or null before it mounts / after it unmounts. */
  getMap: () => OlMap | null;
  title: string;
  /** Cursor/window date label, from lib/print windowDateLabel. */
  windowLabel: string;
  legend: LegendEntry[];
  attributions: string[];
  /** Locations the event list is drawn from (in-memory data). */
  locations?: readonly HistoricalLocation[];
  /** Time window in force, or null for all years. */
  yearRange?: readonly [number, number] | null;
  /** False where the page already prints its own semantic list. */
  includeEventList: boolean;
  /** Honest caveat printed under the list heading, when one applies. */
  listNote?: string;
}): JSX.Element {
  const [image, setImage] = useState<CapturedImage | null>(null);
  const [captureFailed, setCaptureFailed] = useState(false);
  const [printedOn, setPrintedOn] = useState("");
  const [entries, setEntries] = useState<PrintEventEntry[]>(() =>
    includeEventList
      ? eventsForPrint(locations ?? [], null, yearRange ?? null)
      : [],
  );

  // Latest props for the capture closure, which is registered once.
  const propsRef = useRef({ locations, yearRange, includeEventList });
  propsRef.current = { locations, yearRange, includeEventList };
  const imageRef = useRef<CapturedImage | null>(null);
  imageRef.current = image;
  const capturingRef = useRef(false);

  const updateEntries = useCallback((map: OlMap) => {
    const { locations: locs, yearRange: range, includeEventList: list } =
      propsRef.current;
    if (!list) return;
    const size = map.getSize();
    const extent = size
      ? (transformExtent(
          map.getView().calculateExtent(size),
          "EPSG:3857",
          "EPSG:4326",
        ) as [number, number, number, number])
      : null;
    setEntries(eventsForPrint(locs ?? [], extent, range ?? null));
  }, []);

  const capture = useCallback(
    async (force: boolean): Promise<void> => {
      const map = getMap();
      if (!map || capturingRef.current) return;
      const key = viewKeyOf(map);
      if (!force && imageRef.current?.viewKey === key) return;
      capturingRef.current = true;
      try {
        // Gate on render completion; retry once, then give up honestly.
        let rendered = await waitForRenderComplete(map, 2500);
        if (!rendered) rendered = await waitForRenderComplete(map, 2500);
        if (!rendered) throw new Error("map did not finish rendering");

        const src = compositeMapImage(map);
        const view = map.getView();
        const resolution = view.getResolution();
        const center = view.getCenter();
        const size = map.getSize();
        let scaleLabel: string | null = null;
        let scaleWidthPercent: number | null = null;
        if (resolution && center && size && size[0] && size[0] > 0) {
          const latitude = toLonLat(center)[1] ?? 0;
          const bar = scaleBar(groundResolution(resolution, latitude));
          if (bar) {
            scaleLabel = bar.label;
            scaleWidthPercent = (bar.widthPx / size[0]) * 100;
          }
        }
        setImage({
          src,
          scaleLabel,
          scaleWidthPercent,
          viewKey: viewKeyOf(map),
        });
        setCaptureFailed(false);

        updateEntries(map);
      } catch {
        // Keep a previous image only if it shows this same view; a stale
        // image of somewhere else is worse than the honest note.
        if (imageRef.current?.viewKey !== key) setImage(null);
        setCaptureFailed(true);
      } finally {
        capturingRef.current = false;
      }
    },
    [getMap, updateEntries],
  );

  // Keep the pre-captured image fresh for Ctrl+P. The map instance is
  // recreated when its data changes, so poll for identity and re-attach.
  useEffect(() => {
    document.documentElement.setAttribute(PRINT_SHEET_ATTR, "");
    let attached: OlMap | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void capture(false), 700);
    };
    const poll = setInterval(() => {
      const map = getMap();
      if (map === attached) return;
      if (attached) {
        attached.un("moveend", schedule);
        attached.un("rendercomplete", schedule);
      }
      attached = map;
      if (attached) {
        attached.on("moveend", schedule);
        attached.on("rendercomplete", schedule);
        schedule();
      }
    }, 500);
    return () => {
      clearInterval(poll);
      if (debounce) clearTimeout(debounce);
      if (attached) {
        attached.un("moveend", schedule);
        attached.un("rendercomplete", schedule);
      }
      document.documentElement.removeAttribute(PRINT_SHEET_ATTR);
    };
  }, [capture, getMap]);

  // Window/locations changed under a still map: the list (and title)
  // must not describe a different window than the image.
  useEffect(() => {
    const timer = setTimeout(() => {
      const map = getMap();
      // Same view, new window/data: the image is still true, only the
      // list changes - no need to re-flatten the canvas (locations can
      // refresh every few seconds on /map).
      if (map && imageRef.current?.viewKey === viewKeyOf(map)) {
        updateEntries(map);
      } else {
        void capture(true);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [capture, getMap, locations, updateEntries, yearRange, windowLabel]);

  // PrintButton handshake + print-date stamp.
  useEffect(() => {
    const stamp = () => setPrintedOn(new Date().toISOString().slice(0, 10));
    stamp();
    const onPrepare = () => {
      stamp();
      void capture(true).then(() => {
        // Let React paint the fresh image before the dialog snapshots.
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            window.dispatchEvent(new CustomEvent(PRINT_READY_EVENT)),
          ),
        );
      });
    };
    window.addEventListener(PREPARE_PRINT_EVENT, onPrepare);
    window.addEventListener("beforeprint", stamp);
    return () => {
      window.removeEventListener(PREPARE_PRINT_EVENT, onPrepare);
      window.removeEventListener("beforeprint", stamp);
    };
  }, [capture]);

  return (
    <section
      className="print-map-sheet hidden print:block"
      aria-label="Printed map"
    >
      <h2>{mapSheetTitle(title, windowLabel)}</h2>
      <p className="print-map-dates">
        Showing: {windowLabel}
        {printedOn ? ` - Printed ${formatPrintDate(printedOn)}` : ""}
      </p>
      {image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="print-map-image"
            src={image.src}
            alt={`Map: ${mapSheetTitle(title, windowLabel)}`}
          />
          {image.scaleLabel && image.scaleWidthPercent !== null && (
            <div className="print-scale-bar" aria-label={`Scale: bar is ${image.scaleLabel}`}>
              <div
                className="print-scale-bar-line"
                style={{ width: `${image.scaleWidthPercent}%` }}
              />
              <span>{image.scaleLabel}</span>
            </div>
          )}
        </>
      ) : (
        <p className="print-map-missing">
          {captureFailed
            ? "The map image could not be captured for printing. The events in view are listed below."
            : "Map image is still rendering; the events in view are listed below."}
        </p>
      )}
      {legend.length > 0 && (
        <ul className="print-legend" aria-label="Legend">
          {legend.map((entry) => (
            <li key={entry.label}>
              {entry.color && (
                <span
                  className="print-legend-swatch"
                  style={{ backgroundColor: entry.color }}
                  aria-hidden="true"
                />
              )}
              {entry.label}
            </li>
          ))}
        </ul>
      )}
      {attributions.length > 0 && (
        <p className="print-attribution">{attributions.join(" - ")}</p>
      )}
      {includeEventList && (
        <>
          <h3>Events in view ({entries.length})</h3>
          {listNote && <p className="print-list-note">{listNote}</p>}
          {entries.length === 0 ? (
            <p>No events in the current view and time window.</p>
          ) : (
            <ol className="print-event-list">
              {entries.map(({ event, locationName, printableDescription, sourceLine }) => (
                <li key={event.id} className="print-event">
                  <p className="print-event-meta">
                    {formatDate(event.date, event.datePrecision, event.dateText)}
                    {" - "}
                    {locationName}
                  </p>
                  <p className="print-event-title">{event.title}</p>
                  {printableDescription && <p>{printableDescription}</p>}
                  {sourceLine && (
                    <p className="print-event-source">{sourceLine}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
