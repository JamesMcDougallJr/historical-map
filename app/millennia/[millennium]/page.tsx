// /millennia/<millennium> (plan 66): the top of the rollup chain.
//
// Ordinal millennia: the 2nd millennium is 1001-2000, stated on the page.
// A millennium below the five-event gate has nowhere to roll to: it is a
// 404, not a soft redirect to the map home.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseMillenniumSlug } from "../../../lib/years";
import {
  renderTimePage,
  timePageMetadata,
} from "../../years/components/time-route";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ millennium: string }>;
}): Promise<Metadata> {
  const { millennium } = await params;
  const win = parseMillenniumSlug(millennium);
  if (!win) return { title: "Historical Map" };
  return timePageMetadata(win);
}

export default async function MillenniumPage({
  params,
}: {
  params: Promise<{ millennium: string }>;
}): Promise<JSX.Element> {
  const { millennium } = await params;
  const win = parseMillenniumSlug(millennium);
  if (!win) notFound();
  return renderTimePage(win);
}
