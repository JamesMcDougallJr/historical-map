// /events/<id> and /events/<id>?v=<version-id> (plan 77 slice).
//
// Plan 38 owns the full event detail page (slugs, merged 301, tombstoned
// 410) and plan 62 owns version-pinned citations; neither exists as code
// yet, and events have ids, not slugs. This is the minimal honest page
// plan 77 needs: the current event, the event exactly as it was at a
// version permalink, a History link, an "Updated <date>" line when the
// last change is recent, a How-we-know block from the stored source
// fields, and the cite panel pinned to the version being viewed. When
// plan 38 lands, this page is what it replaces; the ?v= permalink shape
// and the history link carry over.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEventWithLocation } from "../../../lib/server-storage";
import {
  getEventVersion,
  latestEventVersion,
} from "../../../lib/event-history-store";
import {
  recentlyUpdated,
  snapshotEvent,
} from "../../../lib/event-history";
import { siteBase } from "../../../lib/year-pages";
import { citationStyles } from "../../../lib/citations";
import { formatDate } from "../../map/utils/date-utils";
import { CitePanel } from "../../years/components/CitePanel";
import type { EventSnapshot, EventVersion } from "../../map/types";

export const dynamic = "force-dynamic";

function displayDate(snapshot: EventSnapshot): string {
  const { date, datePrecision, dateText } = snapshot.event;
  if (date.startsWith("-")) return dateText?.trim() || date;
  return formatDate(date, datePrecision, dateText);
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { v } = await searchParams;
  const current = await getEventWithLocation(id);
  const version = v ? await getEventVersion(id, v) : null;
  const title =
    version?.snapshot.event.title ?? current?.event.title ?? "Event";
  return {
    title: `${title} - Historical Map`,
    // A version permalink is a parameterized view: noindex, canonical to
    // the current event page (plan 67 rule, via plan 77). The current
    // page itself is the indexable one.
    ...(v
      ? {
          robots: { index: false, follow: true },
          alternates: { canonical: `/events/${id}` },
        }
      : { alternates: { canonical: `/events/${id}` } }),
  };
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const { v } = await searchParams;

  const current = await getEventWithLocation(id);
  const latest = await latestEventVersion(id);
  let version: EventVersion | null = null;
  if (v) {
    version = await getEventVersion(id, v);
    if (!version) notFound();
  }
  if (!current && !latest) notFound();

  const snapshot: EventSnapshot = version
    ? version.snapshot
    : current
      ? snapshotEvent(current.event, current.location)
      : latest!.snapshot;
  const tombstoned = !current && !version;
  const event = snapshot.event;
  const base = siteBase();
  const pageUrl = version
    ? `${base}/events/${id}?v=${version.id}`
    : `${base}/events/${id}`;
  const styles = citationStyles({
    title: event.title,
    site: "Historical Map",
    url: pageUrl,
    snapshotVersion: version
      ? `event version ${version.versionNumber} (${version.id})`
      : latest
        ? `event version ${latest.versionNumber} (${latest.id})`
        : "current text, no recorded version",
    dataLastUpdated: (version ?? latest)?.publishedAt ?? new Date().toISOString(),
    retrievedAt: new Date().toISOString().slice(0, 10),
    key: `historymap:event-${id.replace(/[^A-Za-z0-9_-]/g, "-")}`,
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/years" className="underline">
          Years
        </Link>
        {" / "}
        <span>{event.title}</span>
      </nav>

      {version && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          Viewing version {version.versionNumber}, published{" "}
          {version.publishedAt.slice(0, 10)}: {version.reason} The current
          version may differ.{" "}
          <Link href={`/events/${id}`} className="underline">
            View current version
          </Link>
          {" - "}
          <Link href={`/events/${id}/history`} className="underline">
            History
          </Link>
        </p>
      )}
      {tombstoned && latest && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          This event was removed from the map on{" "}
          {latest.publishedAt.slice(0, 10)}: {latest.reason} What follows
          is the last recorded version.{" "}
          <Link href={`/events/${id}/history`} className="underline">
            History
          </Link>
        </p>
      )}

      <header className="mt-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {displayDate(snapshot)} - {snapshot.location.name}
        </p>
        <h1 className="mt-1 text-4xl font-bold tracking-tight">
          {event.title}
        </h1>
        <p className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Link href={`/events/${id}/history`} className="underline">
            History
          </Link>
          {!version && recentlyUpdated(latest) && latest && (
            <span className="text-slate-500 dark:text-slate-400">
              Updated {latest.publishedAt.slice(0, 10)}
            </span>
          )}
          {!latest && (
            <span className="text-slate-500 dark:text-slate-400">
              No recorded versions yet.
            </span>
          )}
        </p>
      </header>

      {event.description && <p className="mt-6">{event.description}</p>}
      {event.tags && event.tags.length > 0 && (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          Tags: {event.tags.join(", ")}
        </p>
      )}
      {event.imageUrl && (
        <p className="mt-4 text-sm">
          Image:{" "}
          <a href={event.imageUrl} className="underline">
            {event.imageUrl}
          </a>
        </p>
      )}

      <section aria-labelledby="how-we-know" className="mt-10">
        <h2 id="how-we-know" className="text-lg font-semibold">
          How we know
        </h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>
            Date: {displayDate(snapshot)} (stored as {event.date}
            {event.datePrecision
              ? `, ${event.datePrecision} precision`
              : ""}
            {event.dateText ? `, source wording "${event.dateText}"` : ""})
          </li>
          <li>
            Place: {snapshot.location.name} (
            {snapshot.location.coordinates[1]},{" "}
            {snapshot.location.coordinates[0]})
          </li>
          {event.source && <li>Source: {event.source}</li>}
          {event.sourceId && <li>Source id: {event.sourceId}</li>}
          {event.documentId && (
            <li>
              Source document: {event.documentId}
              {event.anchor ? `, ${event.anchor}` : ""}
            </li>
          )}
          {!event.source && !event.sourceId && !event.documentId && (
            <li>No source is recorded for this event.</li>
          )}
        </ul>
      </section>

      <CitePanel
        styles={styles}
        snapshotVersion={
          version
            ? `event version ${version.versionNumber}`
            : latest
              ? `event version ${latest.versionNumber}`
              : "the current text (no recorded version)"
        }
        retrievedAt={new Date().toISOString().slice(0, 10)}
      />
    </main>
  );
}
