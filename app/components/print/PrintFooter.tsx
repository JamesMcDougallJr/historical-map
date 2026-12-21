"use client";

// Print footer (plan 78): repeats on every printed page (position: fixed
// in the @media print rules) with the plan 62 cite line, the page URL,
// and the version the print pins - or an honest "no version row" line.
// A printout found in a drawer a year later still says what it is, where
// it came from, and which version of the facts it shows.
//
// Client component only so the print date is the date of printing, not
// the date the page was rendered: it refreshes on beforeprint. With no
// `url` prop it records the live URL (the /map view state a print came
// from); content pages pass their canonical URL.
//
// Print counting (plan 44) is aggregate-only and no analytics pipeline
// exists yet, so this dispatches a local `hm:print-invocation` event with
// the page family and nothing else - no URL, no reader data, no network.
// When plan 44 lands it listens for that event; until then nothing is
// counted or stored anywhere.

import { useEffect, useState } from "react";
import { composePrintFooter } from "../../../lib/print";

export const PRINT_INVOCATION_EVENT = "hm:print-invocation";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PrintFooter({
  citeLine,
  url,
  versionId,
  pageFamily,
}: {
  citeLine: string;
  /** Canonical URL; omit to record the live URL at print time. */
  url?: string;
  /** Version id the print pins; null/omitted = no version row. */
  versionId?: string | null;
  /** Aggregate print-count family, e.g. "map", "year". No reader data. */
  pageFamily: string;
}): JSX.Element {
  const [printedOn, setPrintedOn] = useState<string>("");
  const [liveUrl, setLiveUrl] = useState<string>("");

  useEffect(() => {
    const refresh = () => {
      setPrintedOn(todayIso());
      setLiveUrl(window.location.href);
    };
    refresh();
    const onBeforePrint = () => {
      refresh();
      window.dispatchEvent(
        new CustomEvent(PRINT_INVOCATION_EVENT, {
          detail: { pageFamily },
        }),
      );
    };
    window.addEventListener("beforeprint", onBeforePrint);
    return () => window.removeEventListener("beforeprint", onBeforePrint);
  }, [pageFamily]);

  const lines = composePrintFooter({
    citeLine,
    url: url ?? liveUrl,
    versionId,
    printedOn: printedOn || todayIso(),
  });

  return (
    <footer className="print-footer hidden print:block" aria-hidden="true">
      <p>{lines.citeLine}</p>
      <p>
        {lines.urlLine}
        {lines.urlLine ? " - " : ""}
        {lines.versionLine}
      </p>
    </footer>
  );
}
