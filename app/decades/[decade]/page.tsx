// /decades/<decade> (plan 66): the rollup a thin year redirects to.
//
// Common usage: the 1940s is 1940-1949, stated on the page. A decade below
// the five-event gate permanently redirects to its century page.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseDecadeSlug } from "../../../lib/years";
import {
  renderTimePage,
  timePageMetadata,
} from "../../years/components/time-route";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ decade: string }>;
}): Promise<Metadata> {
  const { decade } = await params;
  const win = parseDecadeSlug(decade);
  if (!win) return { title: "Historical Map" };
  return timePageMetadata(win);
}

export default async function DecadePage({
  params,
  searchParams,
}: {
  params: Promise<{ decade: string }>;
  searchParams: Promise<{ note?: string }>;
}): Promise<JSX.Element> {
  const { decade } = await params;
  const win = parseDecadeSlug(decade);
  if (!win) notFound();
  const { note } = await searchParams;
  const notice =
    note === "no-year-zero"
      ? "There is no year 0: 1 BCE is followed directly by 1 CE. The 0s BCE (9-1 BCE) is where a year-zero request lands."
      : undefined;
  return renderTimePage(win, notice);
}
