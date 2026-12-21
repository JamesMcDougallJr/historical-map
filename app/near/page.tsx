// /near (plan 71): events near me — find history where you are standing.
//
// Server-rendered shell; the only client piece is NearMe, which asks for
// geolocation from the reader's tap and nowhere else. This page itself
// never sees a coordinate: the search posts to /api/data/near in a body,
// and a shared link to this page re-asks on open rather than carrying
// anyone's position in a URL.
//
// The manual picker's suggestions are the places the map already
// publishes (names only). Plan 68's autocomplete and plan 64's place
// pages do not exist yet, so a typed place resolves against those rows
// and an unpublished place is an honest "not on the map yet".

import type { Metadata } from "next";
import Link from "next/link";
import { getLocations } from "../../lib/server-storage";
import { NearMe } from "./components/NearMe";

export const metadata: Metadata = {
  title: "Events near me | Historical Map",
  description:
    "Find published historical events near where you are standing, nearest first. Your location is used for the search only and is never stored or shared.",
  alternates: { canonical: "/near" },
};

// The place list comes from the published store, which changes as events
// publish; render per request rather than baking a stale directory.
export const dynamic = "force-dynamic";

export default async function NearPage(): Promise<JSX.Element> {
  const locations = await getLocations();
  const knownPlaces = Array.from(new Set(locations.map((l) => l.name))).sort(
    (a, b) => a.localeCompare(b),
  );

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/map" className="underline">
          Map
        </Link>
        {" / "}
        <Link href="/years" className="underline">
          Years
        </Link>
      </nav>

      <header className="mt-4">
        <h1 className="text-4xl font-bold tracking-tight">Events near me</h1>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          What happened where you are standing, nearest first, as the crow
          flies. Distances are to each event&apos;s published pin.
        </p>
      </header>

      <div className="mt-8">
        <NearMe knownPlaces={knownPlaces} />
      </div>

      <section aria-labelledby="near-privacy" className="mt-12">
        <h2 id="near-privacy" className="text-lg font-semibold">
          How your location is handled
        </h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>
            Location is asked for only when you tap “Near me”, and only
            once per search. The map never follows you as you move.
          </li>
          <li>
            Your coordinates are used for that one search and kept in
            your browser&apos;s memory for the session. They are never
            stored, logged, put in a link, or sent to analytics.
          </li>
          <li>
            Deny the prompt and nothing breaks: type a place instead and
            the same search runs from there.
          </li>
          <li>
            A link to this page re-asks for location when opened. It
            never carries the sender&apos;s position.
          </li>
        </ul>
      </section>
    </main>
  );
}
