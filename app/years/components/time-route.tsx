// Shared route behaviour for the four time-page routes (plan 66).
//
// A window below the gate (or rolled up by a depth cutoff) permanently
// redirects to its parent rollup; a millennium below the gate is a 404,
// never a soft redirect home. Next's permanentRedirect issues 308, the
// permanent-redirect successor to the plan's 301 — search engines treat
// both as permanent moves, and it is the only permanent redirect the App
// Router offers a page.

import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTimePageData } from "../../../lib/year-pages";
import type { TimeWindow } from "../../../lib/years";
import { TimePageView } from "./TimePageView";

export async function renderTimePage(
  win: TimeWindow,
  notice?: string,
): Promise<JSX.Element> {
  const data = await getTimePageData(win);
  // The 0s BCE decade always renders: it is the explainer page a /years/0
  // request lands on ("there is no year 0"), and the plan's redirect target
  // has to exist for the note to be readable. It is never listed on the
  // index or sitemap while below the gate — those read gatedWindows, which
  // still applies the gate to it.
  const isYearZeroExplainer = win.kind === "decade" && win.slug === "0s-bce";
  if (!isYearZeroExplainer) {
    if (data.resolution.status === "redirect") {
      permanentRedirect(data.resolution.target.href);
    }
    if (data.resolution.status === "not-found") {
      notFound();
    }
  }
  return (
    <TimePageView
      data={data}
      notice={
        notice ??
        (isYearZeroExplainer
          ? "There is no year 0: 1 BCE is followed directly by 1 CE. This is the decade that boundary sits in."
          : undefined)
      }
    />
  );
}

export function timePageMetadata(win: TimeWindow): Metadata {
  return {
    title: `${win.label} | Historical Map`,
    description: `Events, map, births, deaths and key topics for ${win.label} (${win.spanLabel}) on the Historical Map.`,
    alternates: { canonical: win.href },
  };
}
