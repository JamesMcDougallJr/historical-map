// Verifies lib/print.ts and the print stylesheet against plan 78's rules:
// footer pins a version or honestly says there is none, the scale bar is
// a nice ground distance corrected for latitude, the printed list is the
// events in view in chronological order, link-only (Britannica) sources
// never print as text, attribution prints with the map, and global.css
// carries the @media print contract with no screen rules added.
//
//   npm run print:verify
//
// No database, no server, no browser: pure functions plus a read of
// app/global.css. Actual paper/PDF appearance still needs a human print
// preview - this checks the logic and that the rules exist.

import fs from "node:fs";
import path from "node:path";
import {
  composeAttributions,
  composeLegend,
  composePrintFooter,
  eventYear,
  eventsForPrint,
  formatPrintDate,
  groundResolution,
  isLinkOnlySource,
  mapSheetTitle,
  printSourceLine,
  scaleBar,
  windowDateLabel,
} from "../lib/print";
import type {
  HistoricalEvent,
  HistoricalLocation,
} from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
function eq<T>(name: string, actual: T, expected: T): void {
  check(
    name,
    actual === expected,
    `expected ${String(expected)}, got ${String(actual)}`,
  );
}

console.log("footer composition");
const pinned = composePrintFooter({
  citeLine: '"1945." Historical Map. Snapshot version 1.0.0.',
  url: "https://example.org/years/1945",
  versionId: "1.0.0",
  printedOn: "2026-12-13",
});
eq("cite line passes through", pinned.citeLine, '"1945." Historical Map. Snapshot version 1.0.0.');
eq("url line is the canonical", pinned.urlLine, "https://example.org/years/1945");
eq(
  "version line pins version and print date",
  pinned.versionLine,
  "Version 1.0.0. Printed December 13, 2026.",
);
const unpinned = composePrintFooter({
  citeLine: '"Historical Map" (All years). Historical Map.',
  url: "https://example.org/map",
  versionId: null,
  printedOn: "2026-12-13",
});
check(
  "no version row says so, never invents one",
  unpinned.versionLine.includes("no version row") &&
    unpinned.versionLine.includes("Printed December 13, 2026"),
  unpinned.versionLine,
);
eq("formatPrintDate", formatPrintDate("2026-01-05"), "January 5, 2026");
eq("formatPrintDate passes garbage through", formatPrintDate("soon"), "soon");

console.log("window date and sheet title");
eq("timeline off is all years", windowDateLabel(false, [1776, 2020]), "All years");
eq("timeline on is the range", windowDateLabel(true, [1776, 2020]), "1776-2020");
eq("single year range collapses", windowDateLabel(true, [1945, 1945]), "1945");
eq("no range is all years", windowDateLabel(true, null), "All years");
eq("sheet title carries window", mapSheetTitle("Historical Map", "1945"), "Historical Map - 1945");

console.log("scale bar");
eq("equator ground resolution is view resolution", groundResolution(100, 0), 100);
check(
  "Utah latitude shrinks ground resolution",
  Math.abs(groundResolution(100, 39.3) - 77.4) < 0.5,
  String(groundResolution(100, 39.3)),
);
check(
  "latitude clamps near the pole",
  groundResolution(100, 89) === groundResolution(100, 85),
);
const bar = scaleBar(38.2); // ~zoom 12 at Utah latitude
check("bar exists at city zoom", bar !== null);
if (bar) {
  check("bar is a nice distance", [1000, 2000, 5000].includes(bar.distanceMeters), String(bar.distanceMeters));
  check("bar width near target", bar.widthPx > 60 && bar.widthPx <= 200, String(bar.widthPx));
  eq("bar label matches distance", bar.label, `${bar.distanceMeters / 1000} km`);
}
const streetBar = scaleBar(0.6);
eq("street zoom bar is in metres", streetBar?.label, "50 m");
const worldBar = scaleBar(20000);
eq("world zoom bar is in km", worldBar?.label, "2000 km");
eq("degenerate resolution gives no bar", scaleBar(0), null);
eq("NaN resolution gives no bar", scaleBar(Number.NaN), null);

console.log("events in view");
const ev = (
  id: string,
  date: string,
  extra: Partial<HistoricalEvent> = {},
): HistoricalEvent => ({ id, title: `Event ${id}`, description: `About ${id}`, date, ...extra });
const loc = (
  id: string,
  coordinates: [number, number],
  events: HistoricalEvent[],
): HistoricalLocation => ({ id, name: `Place ${id}`, coordinates, events });
const locations = [
  loc("a", [-111.9, 40.7], [ev("late", "1945-09-02"), ev("early", "1945-05-08")]),
  loc("b", [-73.9, 40.7], [ev("far", "1945-06-01")]),
  loc("c", [-111.8, 40.6], [
    ev("old", "1847-07-24"),
    ev("bce", "-0043-03-15"),
    ev("brit", "1945-08-06", { source: "Encyclopaedia Britannica" }),
  ]),
];
const inView = eventsForPrint(locations, [-112.5, 40, -111, 41], [1900, 2000]);
eq(
  "extent and window filter, chronological order",
  inView.map((e) => e.event.id).join(","),
  "early,brit,late",
);
const everywhere = eventsForPrint(locations, null, null);
eq(
  "no extent/window lists all, BCE first",
  everywhere.map((e) => e.event.id).join(","),
  "bce,old,early,far,brit,late",
);
eq("eventYear BCE", eventYear("-0043-03-15"), -43);
eq("eventYear CE", eventYear("1945-05-08"), 1945);

console.log("link-only sources (Britannica)");
check("britannica is link-only", isLinkOnlySource("Encyclopaedia Britannica"));
check("other sources are not", !isLinkOnlySource("Utah Historical Events (curated)"));
check("no source is not", !isLinkOnlySource(undefined));
const brit = everywhere.find((e) => e.event.id === "brit");
eq("link-only description never prints", brit?.printableDescription, "");
check(
  "link-only source line is a reference, not text",
  Boolean(brit?.sourceLine?.includes("link only")),
  brit?.sourceLine ?? "",
);
eq(
  "ordinary source line prints",
  printSourceLine(ev("x", "1900-01-01", { source: "Some Book, p. 3" })),
  "Source: Some Book, p. 3",
);
eq("no source, no line", printSourceLine(ev("x", "1900-01-01")), null);

console.log("legend and attribution");
const legend = composeLegend(
  [
    { name: "Curated", enabled: true, color: "#3b82f6" },
    { name: "Hidden layer", enabled: false },
  ],
  [
    { name: "Curated", enabled: true },
    { name: "OpenHistoricalMap", enabled: true },
  ],
);
eq(
  "legend: pin, enabled only, deduped, text-labelled",
  legend.map((l) => l.label).join(" | "),
  "Pin: event location | Curated | OpenHistoricalMap",
);
const attributions = composeAttributions([
  { name: "Curated", enabled: true, attribution: "Utah Historical Events (curated)" },
  { name: "Off", enabled: false, attribution: "Should not print" },
  {
    name: "OHM",
    enabled: true,
    attribution: '© <a href="https://openhistoricalmap.org">OpenHistoricalMap</a> contributors',
  },
  { name: "Dup", enabled: true, attribution: "© OpenStreetMap contributors" },
]);
eq(
  "attribution: base first, enabled only, HTML stripped, deduped",
  attributions.join(" | "),
  "© OpenStreetMap contributors | Utah Historical Events (curated) | © OpenHistoricalMap contributors",
);

console.log("print stylesheet contract");
const css = fs.readFileSync(path.resolve("app/global.css"), "utf-8");
const printStart = css.indexOf("@page {");
check("stylesheet has @page", printStart >= 0);
const printCss = printStart >= 0 ? css.slice(printStart) : "";
check("stylesheet has @media print", printCss.includes("@media print"));
for (const [name, needle] of [
  ["nav hidden", "nav,"],
  ["buttons hidden", "button,"],
  ["print-hide opt-out", "[data-print-hide]"],
  ["live map hidden", "[data-print-live-map]"],
  ["footer repeats (fixed)", ".print-footer"],
  ["footer position fixed", "position: fixed"],
  ["map image styled", ".print-map-image"],
  ["scale bar styled", ".print-scale-bar"],
  ["event entries do not split", "break-inside: avoid"],
  ["headings keep with next", "break-after: avoid"],
  ["app shell flows on paper", ".h-screen"],
] as const) {
  check(`print CSS: ${name}`, printCss.includes(needle), needle);
}
check(
  "print rules are additive: nothing before @page mentions @media print",
  !css.slice(0, printStart).includes("@media print {"),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall print checks passed");
