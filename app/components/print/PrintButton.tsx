"use client";

// Print affordance (plan 78). Browser print-to-PDF is the PDF in v1, so
// this button's whole job is to get the page ready and open the print
// dialog: if a PrintMapSheet is on the page it first flattens the live
// map canvas (waiting for rendercomplete, so a print taken mid-pan never
// shows a half-drawn map), then printing starts.
//
// The prepare handshake is a window CustomEvent pair so the button does
// not need to know whether a map sheet exists: pages without one (year
// index, future detail pages) print immediately after the short timeout
// race below resolves in their favour - actually no wait at all when no
// sheet has registered itself via data attribute on <html>.

import { useState } from "react";

export const PREPARE_PRINT_EVENT = "hm:prepare-print";
export const PRINT_READY_EVENT = "hm:print-ready";
/** Set on <html> by PrintMapSheet while mounted. */
export const PRINT_SHEET_ATTR = "data-hm-print-sheet";

async function preparePrint(): Promise<void> {
  if (!document.documentElement.hasAttribute(PRINT_SHEET_ATTR)) return;
  await new Promise<void>((resolve) => {
    // Never trap the reader: if the sheet does not answer (capture hung,
    // layer never finished), print anyway - the sheet prints its last
    // good image or its "could not be captured" note, never a blank.
    const timer = setTimeout(resolve, 4000);
    const onReady = () => {
      clearTimeout(timer);
      window.removeEventListener(PRINT_READY_EVENT, onReady);
      resolve();
    };
    window.addEventListener(PRINT_READY_EVENT, onReady);
    window.dispatchEvent(new CustomEvent(PREPARE_PRINT_EVENT));
  });
}

export function PrintButton({
  label = "Print",
  className,
}: {
  label?: string;
  className?: string;
}): JSX.Element {
  const [preparing, setPreparing] = useState(false);

  const onClick = async () => {
    if (preparing) return;
    setPreparing(true);
    try {
      await preparePrint();
    } finally {
      setPreparing(false);
    }
    window.print();
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={preparing}
      data-print-hide=""
      className={
        className ??
        "rounded-full border border-slate-300 px-3 py-1 text-sm dark:border-slate-600"
      }
    >
      {preparing ? "Preparing..." : label}
    </button>
  );
}
