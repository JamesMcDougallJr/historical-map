// /centuries/<century> (plan 66): the rollup a thin decade redirects to.
//
// Ordinal centuries: the 20th century is 1901-2000, stated on the page. A
// century below the five-event gate permanently redirects to its
// millennium page.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseCenturySlug } from "../../../lib/years";
import {
  renderTimePage,
  timePageMetadata,
} from "../../years/components/time-route";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ century: string }>;
}): Promise<Metadata> {
  const { century } = await params;
  const win = parseCenturySlug(century);
  if (!win) return { title: "Historical Map" };
  return timePageMetadata(win);
}

export default async function CenturyPage({
  params,
}: {
  params: Promise<{ century: string }>;
}): Promise<JSX.Element> {
  const { century } = await params;
  const win = parseCenturySlug(century);
  if (!win) notFound();
  return renderTimePage(win);
}
