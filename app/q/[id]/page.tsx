// /q/<short-id> (plan 76): the landing page that makes a stored query
// checkable. Server-rendered: the question in plain language, the count
// and hash at citation time, the citation text in five styles, the
// current result set paginated, and a Verify now check that reports
// drift plainly.
//
// Indexing: noindex with canonical to /map, per plan 67's rule for
// parameterized views (stated in plan 76's Done when). Plan 67 owns the
// sitemap segments; this route must never appear in any of them.
//
// Verify now honesty: plan 77's version rows exist, but re-running the
// question as of the citation date from them is not wired yet (TODO
// 2026-12-21, plan 77), so there is no as-of re-execution to run. The page checks the
// stored record's own hash (integrity) and re-executes live (drift), and
// says exactly that. It never claims the past was re-run.
//
// Tiers: the cited record shows to everyone. Live results and Verify now
// run only where this reader's data is the dataset the record was minted
// on; a free-preview reader of a database citation sees the cited set and
// a note that comparing needs a signed-in account.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { describeSpec } from "../../../lib/citable-query-spec";
import {
  citationAccess,
  executeSpec,
  getStoredQuery,
  verifyStoredQuery,
  type ResultEntry,
} from "../../../lib/stored-queries";
import { CitationStylesPanel } from "../../components/citable/CitationStylesPanel";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const CHANGED_TITLES_CAP = 20;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Stored query ${id} - History Map`,
    robots: { index: false, follow: false },
    alternates: { canonical: "/map" },
  };
}

function EntryList({ entries }: { entries: ResultEntry[] }) {
  return (
    <ul className="mt-3 space-y-2">
      {entries.map((entry) => (
        <li
          key={`${entry.side ?? ""}:${entry.eventId}`}
          className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
        >
          <span className="font-medium">{entry.title}</span>{" "}
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {entry.date} - {entry.locationName}
            {entry.side ? ` - ${entry.side} side` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function StoredQueryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; verify?: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const { page: pageParam, verify: verifyParam } = await searchParams;
  const record = await getStoredQuery(id);
  if (!record) notFound();

  console.info(
    JSON.stringify({ event: "stored_query_viewed", kind: record.spec.kind }),
  );

  const { liveMatchesStore: live } = await citationAccess();
  const verifying = live && verifyParam === "1";
  const verification = verifying ? await verifyStoredQuery(record) : null;
  const currentEntries = !live
    ? record.entries
    : verification
      ? verification.currentEntries
      : await executeSpec(record.spec);

  const pageCount = Math.max(1, Math.ceil(currentEntries.length / PAGE_SIZE));
  const page = Math.min(
    pageCount,
    Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1),
  );
  const pageEntries = currentEntries.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );
  const pageHref = (p: number) =>
    `/q/${id}?page=${p}${verifying ? "&verify=1" : ""}`;

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Stored query {record.id}
      </p>
      <h1 className="mt-1 text-2xl font-semibold">
        {describeSpec(record.spec)}
      </h1>

      <dl className="mt-6 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Executed</dt>
          <dd>{record.executedAt}</dd>
        </div>
        <div>
          <dt className="font-medium">Events at citation time</dt>
          <dd>{record.resultCount}</dd>
        </div>
        <div>
          <dt className="font-medium">Dataset version</dt>
          <dd>
            {record.dataVersion} (data last updated {record.dataLastUpdated})
          </dd>
        </div>
        <div>
          <dt className="font-medium">Result hash (SHA-256)</dt>
          <dd className="break-all font-mono text-xs">{record.resultHash}</dd>
        </div>
      </dl>

      <section aria-labelledby="cite-heading" className="mt-10">
        <h2 id="cite-heading" className="text-lg font-semibold">
          Cite this query
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          This citation names the question, when it was executed, and the
          hash of the set it returned. The stored query never changes, so
          the citation keeps meaning what it meant.
        </p>
        <div className="mt-3">
          <CitationStylesPanel styles={record.citation} />
        </div>
      </section>

      <section aria-labelledby="verify-heading" className="mt-10">
        <h2 id="verify-heading" className="text-lg font-semibold">
          Verify
        </h2>
        {!live ? (
          <p className="mt-2 text-sm">
            Verifying re-runs this question against the full dataset, which
            comes with a signed-in account. The results as cited are listed
            below.
          </p>
        ) : !verification ? (
          <p className="mt-2 text-sm">
            <a className="underline" href={`/q/${id}?verify=1`}>
              Verify now
            </a>{" "}
            re-runs this question against the current map and reports any
            drift from the cited set.
          </p>
        ) : (
          <div className="mt-2 space-y-3 text-sm">
            <p>
              Stored record integrity:{" "}
              {verification.recordIntegrityOk
                ? "the stored entries reproduce the stored hash exactly."
                : "FAILED - the stored entries do not reproduce the stored hash. This is a data-integrity problem, not drift."}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Re-executing the question as of the citation date, from the
              event version history, is not wired yet, so that half of
              verification is not claimed here. What follows
              is the live re-execution, checked {verification.verifiedAt}.
            </p>
            {verification.drift.unchanged ? (
              <p>
                No drift: the question still returns the cited set,{" "}
                {record.resultCount} event
                {record.resultCount === 1 ? "" : "s"}, unchanged.
              </p>
            ) : (
              <>
                <p>
                  The set has changed since citation:{" "}
                  {verification.drift.added.length} added,{" "}
                  {verification.drift.removed.length} removed,{" "}
                  {verification.drift.changed.length} changed. The
                  citation is still valid for the set as executed on{" "}
                  {record.executedAt.slice(0, 10)}; the current set is
                  listed below.
                </p>
                {verification.drift.changed.length > 0 && (
                  <div>
                    <h3 className="font-medium">Changed events</h3>
                    <ul className="mt-1 list-disc pl-5">
                      {verification.drift.changed
                        .slice(0, CHANGED_TITLES_CAP)
                        .map(({ cited, current }) => (
                          <li key={cited.eventId}>
                            {cited.title}
                            {current.title !== cited.title
                              ? ` - now titled "${current.title}"`
                              : " - details corrected"}
                          </li>
                        ))}
                    </ul>
                    {verification.drift.changed.length > CHANGED_TITLES_CAP && (
                      <p className="mt-1 text-slate-500">
                        And {verification.drift.changed.length - CHANGED_TITLES_CAP}{" "}
                        more changed events.
                      </p>
                    )}
                  </div>
                )}
                {verification.drift.removed.length > 0 && (
                  <div>
                    <h3 className="font-medium">
                      No longer returned ({verification.drift.removed.length})
                    </h3>
                    <ul className="mt-1 list-disc pl-5">
                      {verification.drift.removed
                        .slice(0, CHANGED_TITLES_CAP)
                        .map((entry) => (
                          <li key={entry.eventId}>
                            {entry.title} ({entry.date})
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                {verification.drift.added.length > 0 && (
                  <p>
                    {verification.drift.added.length} event
                    {verification.drift.added.length === 1 ? " was" : "s were"}{" "}
                    added to the set; they appear in the current results
                    below.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="current-heading" className="mt-10">
        <h2 id="current-heading" className="text-lg font-semibold">
          {live ? "Current results" : "Results as cited"} ({currentEntries.length})
        </h2>
        {currentEntries.length === 0 ? (
          <p className="mt-2 text-sm">
            This question returns no events on the current map.
          </p>
        ) : (
          <>
            <EntryList entries={pageEntries} />
            {pageCount > 1 && (
              <nav
                aria-label="Current results pages"
                className="mt-4 flex items-center gap-3 text-sm"
              >
                {page > 1 && (
                  <a className="underline" href={pageHref(page - 1)}>
                    Previous
                  </a>
                )}
                <span>
                  Page {page} of {pageCount}
                </span>
                {page < pageCount && (
                  <a className="underline" href={pageHref(page + 1)}>
                    Next
                  </a>
                )}
              </nav>
            )}
          </>
        )}
      </section>

      <details className="mt-10 text-sm">
        <summary className="cursor-pointer font-medium">
          Stored query, verbatim
        </summary>
        <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-xs dark:bg-slate-800">
          {JSON.stringify(record.spec, null, 2)}
        </pre>
      </details>
    </main>
  );
}
