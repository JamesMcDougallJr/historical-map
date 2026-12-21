// Print and PDF (plan 78): the pure logic behind the paper surface.
//
// The print view is the same page with a stylesheet (app/global.css,
// @media print), not a parallel /print route. Pages opt into the shared
// pieces with three components in app/components/print/:
//
//   PrintButton  - screen-only affordance; prepares the map image, then
//                  calls window.print(). Browser print-to-PDF is the PDF
//                  in v1; there is no server PDF generation.
//   PrintFooter  - print-only footer repeating on every page: cite line,
//                  page URL, version id (or an honest "no version row").
//   PrintMapSheet- print-only static map image (live OpenLayers canvas
//                  flattened at print time) with title, scale bar, legend,
//                  window date, print date, attribution, and - on /map -
//                  the semantic event list below it.
//
// Future detail/collection/history pages (plans 38, 52, 63-65, 77) and
// the plan 70 classroom worksheet reuse the same stylesheet classes:
// .print-hide / [data-print-hide] for controls, .print-event for entries
// that must not split across pages, .print-footer, .print-map-sheet.
// Anything interactive (nav, button, input) is hidden by the stylesheet
// itself, so a new page that renders PrintFooter prints cleanly with no
// further work.
//
// Everything in this module is pure and covered by scripts/verify-print.ts
// (npm run print:verify): footer composition, scale-bar arithmetic, the
// events-in-view selection, legend composition, and the link-only source
// guard. The canvas compositing itself lives in PrintMapSheet.tsx.

import type { HistoricalEvent, HistoricalLocation } from "../app/map/types";

/* ------------------------------------------------------------------ */
/* Footer: cite line, URL, version                                     */
/* ------------------------------------------------------------------ */

export interface PrintFooterInput {
  /** Plan 62 cite line for the page, e.g. the Chicago style string. */
  citeLine: string;
  /** Canonical page URL. Empty string means "use the live URL at print". */
  url: string;
  /**
   * Version the print pins: plan 37 version id where the page has one,
   * plan 54 snapshot version for computed pages. Null/undefined when the
   * page has no version row - the footer then says so rather than
   * inventing one (plan 78, data model).
   */
  versionId?: string | null;
  /** ISO date (YYYY-MM-DD) the print was made. */
  printedOn: string;
}

export interface PrintFooterLines {
  citeLine: string;
  urlLine: string;
  versionLine: string;
}

/** "2026-12-13" -> "December 13, 2026". Passes garbage through unchanged. */
export function formatPrintDate(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function composePrintFooter(
  input: PrintFooterInput,
): PrintFooterLines {
  const printed = formatPrintDate(input.printedOn);
  return {
    citeLine: input.citeLine,
    urlLine: input.url,
    versionLine: input.versionId
      ? `Version ${input.versionId}. Printed ${printed}.`
      : `Live facts - this page has no version row, so no version is pinned. Printed ${printed}.`,
  };
}

/* ------------------------------------------------------------------ */
/* Map sheet title and window date                                     */
/* ------------------------------------------------------------------ */

/**
 * The cursor/window date a printed map records (plan 50's time window).
 * With the timeline filter off the map shows every year, and the sheet
 * says so instead of printing a range that is not in force.
 */
export function windowDateLabel(
  timelineEnabled: boolean,
  range: readonly [number, number] | null,
): string {
  if (!timelineEnabled || !range) return "All years";
  const [from, to] = range;
  return from === to ? `${from}` : `${from}-${to}`;
}

export function mapSheetTitle(title: string, windowLabel: string): string {
  return `${title} - ${windowLabel}`;
}

/* ------------------------------------------------------------------ */
/* Scale bar                                                           */
/* ------------------------------------------------------------------ */

/**
 * Ground metres per pixel from a Web Mercator view resolution.
 * EPSG:3857 resolution is projected metres per pixel; ground distance
 * shrinks by cos(latitude), which at Utah latitudes is ~0.77 - skipping
 * this would overstate every scale bar by ~30%.
 */
export function groundResolution(
  viewResolution: number,
  latitudeDeg: number,
): number {
  const lat = Math.max(-85, Math.min(85, latitudeDeg));
  return viewResolution * Math.cos((lat * Math.PI) / 180);
}

export interface ScaleBar {
  /** Ground distance the bar represents, in metres. */
  distanceMeters: number;
  /** Human label, e.g. "500 m", "5 km", "100 km". */
  label: string;
  /** Bar width in CSS pixels at the map's current size. */
  widthPx: number;
}

const NICE_STEPS = [1, 2, 5];

/**
 * A scale bar of a "nice" ground distance (1/2/5 x 10^n metres) whose
 * on-screen width is as close as possible to targetWidthPx without
 * exceeding maxWidthPx. Returns null for a degenerate resolution so the
 * sheet can omit the bar rather than print a wrong one.
 */
export function scaleBar(
  groundMetersPerPixel: number,
  targetWidthPx = 120,
  maxWidthPx = 200,
): ScaleBar | null {
  if (
    !Number.isFinite(groundMetersPerPixel) ||
    groundMetersPerPixel <= 0 ||
    targetWidthPx <= 0
  ) {
    return null;
  }
  const targetMeters = groundMetersPerPixel * targetWidthPx;
  const magnitude = Math.pow(10, Math.floor(Math.log10(targetMeters)));
  let best: number | null = null;
  for (const step of NICE_STEPS) {
    for (const scale of [magnitude / 10, magnitude, magnitude * 10]) {
      const candidate = step * scale;
      const width = candidate / groundMetersPerPixel;
      if (width > maxWidthPx) continue;
      if (
        best === null ||
        Math.abs(width - targetWidthPx) <
          Math.abs(best / groundMetersPerPixel - targetWidthPx)
      ) {
        best = candidate;
      }
    }
  }
  if (best === null) return null;
  const label =
    best >= 1000 ? `${trimNumber(best / 1000)} km` : `${trimNumber(best)} m`;
  return {
    distanceMeters: best,
    label,
    widthPx: best / groundMetersPerPixel,
  };
}

function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/* ------------------------------------------------------------------ */
/* Events in view: the semantic list below the printed map            */
/* ------------------------------------------------------------------ */

export interface PrintEventEntry {
  event: HistoricalEvent;
  locationName: string;
  /**
   * Description safe to print. Empty for link-only sources (Britannica):
   * those rows print as a link/reference only, never as text (plan 33).
   */
  printableDescription: string;
  /** Source line safe to print, or null when the event names no source. */
  sourceLine: string | null;
}

/** Link-only sources whose text must never print (plan 33). */
export function isLinkOnlySource(source: string | undefined): boolean {
  return Boolean(source && /britannica/i.test(source));
}

export function printSourceLine(event: HistoricalEvent): string | null {
  if (!event.source) return null;
  if (isLinkOnlySource(event.source)) {
    return "Source: Encyclopaedia Britannica (link only - see the online page for the reference).";
  }
  return `Source: ${event.source}`;
}

/** Astronomical year from an ISO date, BCE-safe ("-0043-03-15" -> -43). */
export function eventYear(isoDate: string): number | null {
  const match = /^(-?\d+)-/.exec(isoDate);
  return match ? parseInt(match[1] ?? "", 10) : null;
}

function dateSortKey(isoDate: string): number {
  const match = /^(-?\d+)(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(isoDate);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const year = parseInt(match[1] ?? "0", 10);
  const month = match[2] ? parseInt(match[2], 10) : 1;
  const day = match[3] ? parseInt(match[3], 10) : 1;
  return year * 10000 + month * 100 + day;
}

/**
 * The events a printed map sheet lists: locations inside the viewport
 * extent (lon/lat, null = everywhere), filtered to the time window when
 * one is in force, in chronological order. This is the plan 40 semantic
 * list in print form - the image is the map, the list is the evidence.
 */
export function eventsForPrint(
  locations: readonly HistoricalLocation[],
  extentLonLat: readonly [number, number, number, number] | null,
  yearRange: readonly [number, number] | null,
): PrintEventEntry[] {
  const entries: PrintEventEntry[] = [];
  for (const location of locations) {
    const [lon, lat] = location.coordinates;
    if (
      extentLonLat &&
      (lon < extentLonLat[0] ||
        lat < extentLonLat[1] ||
        lon > extentLonLat[2] ||
        lat > extentLonLat[3])
    ) {
      continue;
    }
    for (const event of location.events) {
      if (yearRange) {
        const year = eventYear(event.date);
        if (year === null || year < yearRange[0] || year > yearRange[1]) {
          continue;
        }
      }
      entries.push({
        event,
        locationName: location.name,
        printableDescription: isLinkOnlySource(event.source)
          ? ""
          : event.description,
        sourceLine: printSourceLine(event),
      });
    }
  }
  entries.sort(
    (a, b) =>
      dateSortKey(a.event.date) - dateSortKey(b.event.date) ||
      a.event.title.localeCompare(b.event.title),
  );
  return entries;
}

/* ------------------------------------------------------------------ */
/* Legend and attribution                                              */
/* ------------------------------------------------------------------ */

export interface LegendEntry {
  /** Text label - meaning is never carried by colour alone (plan 40). */
  label: string;
  /** Swatch colour when the layer has one; decorative next to the label. */
  color?: string;
}

interface LegendLayer {
  name: string;
  enabled: boolean;
  color?: string;
  attribution?: string;
}

/**
 * Legend for the printed sheet: the pin symbol first, then every enabled
 * event layer and overlay by name. Disabled layers are not on the map,
 * so they are not in the legend.
 */
export function composeLegend(
  eventLayers: readonly LegendLayer[],
  overlays: readonly LegendLayer[],
): LegendEntry[] {
  const entries: LegendEntry[] = [{ label: "Pin: event location" }];
  const seen = new Set<string>(["Pin: event location"]);
  for (const layer of [...eventLayers, ...overlays]) {
    if (!layer.enabled || seen.has(layer.name)) continue;
    seen.add(layer.name);
    entries.push(
      layer.color
        ? { label: layer.name, color: layer.color }
        : { label: layer.name },
    );
  }
  return entries;
}

/**
 * Attribution lines that must print with the map image. The live OL
 * attribution control is hidden in print, so the sheet carries the credit
 * itself - OSM's ODbL requires it, and plan 33 attribution/licence lines
 * print with the page. Deduped, base map first.
 */
export function composeAttributions(
  layers: readonly LegendLayer[],
  baseAttribution = "© OpenStreetMap contributors",
): string[] {
  const lines: string[] = [baseAttribution];
  for (const layer of layers) {
    if (!layer.enabled || !layer.attribution) continue;
    // OL attributions may carry HTML links; print shows the text.
    const text = layer.attribution.replace(/<[^>]*>/g, "").trim();
    if (text && !lines.includes(text)) lines.push(text);
  }
  return lines;
}
