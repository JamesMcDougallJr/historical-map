// /events/<id>/history (plan 77): what changed, when, and why.
//
// Newest-first version list with date, change class, one-sentence reason
// and fields-touched badges; rapid re-publishes from one pipeline run
// coalesce into one expandable entry; any two versions compare in a
// field-by-field diff with old and new values labelled in text, never
// colour alone. Every row links to its version permalink
// (/events/<id>?v=<version-id>). No author names and no restore button,
// by design: a reader who thinks an old value was right files a
// correction (plan 39), which publishes forward as a new version.
//
// Events are addressed by id because plan 38 slugs do not exist yet.
// The page is noindex with canonical to the event page (plan 67 rule for
// parameterized views), and it renders for removed events too: a
// withdrawn event's history is the record of why it was withdrawn.
// Seed and bulk-imported events have no recorded versions; the page says
// so plainly instead of inventing a backdated first version.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEventWithLocation } from "../../../../lib/server-storage";
import {
  getEventVersion,
  listEventVersions,
} from "../../../../lib/event-history-store";
import {
  CHANGE_CLASS_LABELS,
  FIELD_LABELS,
  coalesceVersions,
  diffSnapshots,
} from "../../../../lib/event-history";
import type { EventVersion } from "../../../map/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "History of this event - Historical Map",
    robots: { index: false, follow: true },
    alternates: { canonical: `/events/${id}` },
  };
}

function VersionRow({
  version,
  eventId,
}: {
  version: EventVersion;
  eventId: string;
}): JSX.Element {
  return (
    <li className="border-l-2 border-slate-200 py-3 pl-4 dark:border-slate-700">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Version {version.versionNumber} -{" "}
        {version.publishedAt.replace("T", " ").slice(0, 16)} UTC -{" "}
        {CHANGE_CLASS_LABELS[version.changeClass]}
        {version.snapshot.event.sourceId
          ? ` - source: ${version.snapshot.event.sourceId}`
          : ""}
      </p>
      <p className="mt-0.5">{version.reason}</p>
      {version.fieldsTouched.length > 0 && (
        <p className="mt-1 flex flex-wrap gap-1 text-xs">
          {version.fieldsTouched.map((field) => (
            <span
              key={field}
              className="rounded-full border border-slate-300 px-2 py-0.5 dark:border-slate-600"
            >
              {FIELD_LABELS[field]}
            </span>
          ))}
        </p>
      )}
      {version.relatedEventId && (
        <p className="mt-1 text-sm">
          Related event:{" "}
          <Link
            href={`/events/${version.relatedEventId}/history`}
            className="underline"
          >
            {version.relatedEventTitle ?? version.relatedEventId}
          </Link>
        </p>
      )}
      <p className="mt-1 text-sm">
        <Link
          href={`/events/${eventId}?v=${version.id}`}
          className="underline"
        >
          View this version
        </Link>
      </p>
    </li>
  );
}

export default async function EventHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ before?: string; from?: string; to?: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const { before, from, to } = await searchParams;

  const current = await getEventWithLocation(id);
  const page = await listEventVersions(id, { before, limit: 20 });
  if (!current && page.versions.length === 0 && !before) notFound();

  const title =
    current?.event.title ??
    page.versions[0]?.snapshot.event.title ??
    "Removed event";
  const entries = coalesceVersions(page.versions);

  // Compare: explicit ?from=&to= wins; otherwise the newest version
  // against its predecessor, when both are on this page of the list.
  let fromVersion: EventVersion | null = null;
  let toVersion: EventVersion | null = null;
  if (from && to) {
    fromVersion = await getEventVersion(id, from);
    toVersion = await getEventVersion(id, to);
  } else if (page.versions.length >= 2) {
    toVersion = page.versions[0] ?? null;
    fromVersion = page.versions[1] ?? null;
  }
  const diff =
    fromVersion && toVersion && fromVersion.id !== toVersion.id
      ? diffSnapshots(fromVersion.snapshot, toVersion.snapshot)
      : null;

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href={`/events/${id}`} className="underline">
          {title}
        </Link>
        {" / "}
        <span>History</span>
      </nav>
      <header className="mt-4">
        <h1 className="text-4xl font-bold tracking-tight">
          History of this event
        </h1>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          What changed, when, and why, newest first. Each version links to
          the event exactly as it was published then.
        </p>
        {!current && page.versions.length > 0 && (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            This event is no longer on the map. Its history stays here as
            the record of why.
          </p>
        )}
      </header>

      {page.versions.length === 0 ? (
        <section className="mt-8">
          <p>
            No recorded versions. This event predates version recording,
            or arrived through a bulk import, so there is no earlier
            version to show and no change history on record. The current
            text is the only version there is; the next edit will start
            its history.
          </p>
          <p className="mt-3 text-sm">
            <Link href={`/events/${id}`} className="underline">
              View the current event
            </Link>
          </p>
        </section>
      ) : (
        <>
          <ol className="mt-6 space-y-1">
            {entries.map((entry) =>
              entry.versions.length === 1 ? (
                <VersionRow
                  key={entry.head.id}
                  version={entry.head}
                  eventId={id}
                />
              ) : (
                <li
                  key={entry.head.id}
                  className="border-l-2 border-slate-200 py-3 pl-4 dark:border-slate-700"
                >
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {entry.versions.length} re-publishes -{" "}
                    {CHANGE_CLASS_LABELS[entry.head.changeClass]} - latest{" "}
                    {entry.head.publishedAt.slice(0, 10)}
                  </p>
                  <p className="mt-0.5">{entry.head.reason}</p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm underline">
                      Show all {entry.versions.length} versions
                    </summary>
                    <ol className="mt-2 space-y-1">
                      {entry.versions.map((version) => (
                        <VersionRow
                          key={version.id}
                          version={version}
                          eventId={id}
                        />
                      ))}
                    </ol>
                  </details>
                </li>
              ),
            )}
          </ol>
          {page.nextBefore && (
            <p className="mt-4 text-sm">
              <Link
                href={`/events/${id}/history?before=${page.nextBefore}`}
                className="underline"
              >
                Older versions
              </Link>
            </p>
          )}

          <section aria-labelledby="compare-heading" className="mt-10">
            <h2 id="compare-heading" className="text-lg font-semibold">
              Compare versions
            </h2>
            <form
              method="get"
              action={`/events/${id}/history`}
              className="mt-3 flex flex-wrap items-end gap-3 text-sm"
            >
              <label className="flex flex-col gap-1">
                Older version
                <select
                  name="from"
                  defaultValue={fromVersion?.id}
                  className="rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
                >
                  {page.versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      Version {version.versionNumber} (
                      {version.publishedAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                Newer version
                <select
                  name="to"
                  defaultValue={toVersion?.id}
                  className="rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
                >
                  {page.versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      Version {version.versionNumber} (
                      {version.publishedAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="rounded-full bg-slate-900 px-3 py-1 font-medium text-white dark:bg-slate-100 dark:text-slate-900"
              >
                Compare
              </button>
            </form>

            {diff && fromVersion && toVersion && (
              <div className="mt-4">
                <h3 className="font-medium">
                  Version {fromVersion.versionNumber} to version{" "}
                  {toVersion.versionNumber}
                </h3>
                {diff.changes.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                    No published field differs between these versions.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-4">
                    {diff.changes.map((change) => (
                      <li key={change.field}>
                        <p className="font-medium">{change.label} changed</p>
                        <p className="mt-1 text-sm">
                          <span className="font-medium">Was:</span>{" "}
                          {change.before ?? "(none)"}
                        </p>
                        <p className="mt-0.5 text-sm">
                          <span className="font-medium">Now:</span>{" "}
                          {change.after ?? "(none)"}
                        </p>
                        {change.added && change.added.length > 0 && (
                          <p className="mt-0.5 text-sm">
                            Added: {change.added.join(", ")}
                          </p>
                        )}
                        {change.removed && change.removed.length > 0 && (
                          <p className="mt-0.5 text-sm">
                            Removed: {change.removed.join(", ")}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {diff.unchanged.length > 0 && (
                  <div className="mt-5">
                    <h4 className="font-medium">Unchanged</h4>
                    <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                      {diff.unchanged.map((field) => (
                        <li key={field.field}>
                          {field.label}: {field.value ?? "(none)"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
