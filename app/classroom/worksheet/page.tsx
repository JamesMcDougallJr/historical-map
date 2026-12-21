// /classroom/worksheet (plan 70): the printable worksheet.
//
// The semantic stop list with ruled lines, black-and-white friendly, so it
// prints cleanly from a browser on a school printer with no color. Print
// styles here are the minimum this worksheet needs, scoped to this page;
// a general print system is plan 78 and is being built separately.
//
// Plan 51 static map snapshots do not exist, so each stop carries a
// schematic locator (stop positions relative to each other, inline SVG,
// no network fetch) plus its coordinates, labelled as a schematic rather
// than passed off as a map.
//
// The answer-key version requires a teacher link: a student link contains
// no key to print, whatever parameters are added.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLessonPageData } from "../../../lib/classroom-pages";
import {
  formatCoordinates,
  hasTeacherFields,
  lessonFingerprint,
  locatorPoints,
  type LocatorPoint,
} from "../../../lib/classroom";
import { citationStyles } from "../../../lib/citations";
import { siteBase } from "../../../lib/year-pages";
import { formatDate } from "../../map/utils/date-utils";

export const metadata: Metadata = {
  title: "Worksheet | Historical Map",
  description: "A printable classroom worksheet from the Historical Map.",
  alternates: { canonical: "/map" },
  robots: { index: false, follow: false },
};

function Locator({
  points,
  highlight,
  label,
}: {
  points: LocatorPoint[];
  highlight: number;
  label: string;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 100 70"
      className="h-28 w-40 border border-neutral-400 bg-white"
      role="img"
      aria-label={label}
    >
      {points.map((p) => {
        const y = (p.y / 100) * 70;
        const active = p.number === highlight;
        return (
          <g key={p.number}>
            <circle
              cx={p.x}
              cy={y}
              r={active ? 6 : 4}
              fill={active ? "#000" : "#fff"}
              stroke="#000"
              strokeWidth="1"
            />
            <text
              x={p.x}
              y={y + 2.5}
              textAnchor="middle"
              fontSize="6"
              fontWeight="bold"
              fill={active ? "#fff" : "#000"}
            >
              {p.number}
            </text>
          </g>
        );
      })}
      <text x="96" y="9" textAnchor="end" fontSize="7" fill="#000">
        N ↑
      </text>
    </svg>
  );
}

export default async function WorksheetPage({
  searchParams,
}: {
  searchParams: Promise<{ l?: string; key?: string }>;
}): Promise<JSX.Element> {
  const { l, key } = await searchParams;
  const data = await getLessonPageData(l);
  if (!data) notFound();
  const { resolved } = data;
  const { lesson } = resolved;
  const showKey = key === "1" && hasTeacherFields(lesson);
  const points = locatorPoints(resolved);

  const cite = citationStyles({
    title: lesson.title,
    site: "Historical Map",
    url: `${siteBase()}/map`,
    snapshotVersion: data.snapshotVersion,
    dataLastUpdated: data.dataLastUpdated,
    retrievedAt: data.retrievedAt,
    key: `historymap:lesson-${lessonFingerprint(lesson)}`,
  }).chicago;

  const meta = [
    lesson.gradeBand ? `Grades ${lesson.gradeBand}` : null,
    lesson.subject || null,
    lesson.standards || null,
    showKey ? "Answer key" : null,
  ].filter(Boolean);

  return (
    <main className="worksheet mx-auto max-w-3xl bg-white px-4 py-10 text-black">
      <style>{`
        @media print {
          .worksheet .no-print { display: none !important; }
          .worksheet { max-width: none; padding: 0; color: #000; background: #fff; }
          .worksheet section { break-inside: avoid; }
          @page { margin: 1.8cm; }
        }
      `}</style>

      <p className="no-print mb-6 flex flex-wrap gap-4 text-sm">
        <Link href="/classroom" className="underline">
          Classroom
        </Link>
        <span>Print this page from your browser (Ctrl+P or Cmd+P).</span>
      </p>

      {key === "1" && !showKey && (
        <p
          role="note"
          className="no-print mb-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          This link carries no answer key, so this is the student worksheet.
          Open the worksheet from your teacher link for the key version.
        </p>
      )}

      <header className="border-b-2 border-black pb-4">
        <h1 className="text-3xl font-bold">{lesson.title}</h1>
        {meta.length > 0 && <p className="mt-1">{meta.join(" · ")}</p>}
        {lesson.essentialQuestion && (
          <p className="mt-3 text-lg font-medium">
            Essential question: {lesson.essentialQuestion}
          </p>
        )}
        {!showKey && (
          <p className="mt-4">
            Name: <span className="inline-block w-64 border-b border-black" />{" "}
            Date: <span className="inline-block w-32 border-b border-black" />
          </p>
        )}
      </header>

      {resolved.missingEventIds.length > 0 && (
        <p className="no-print mt-4 text-sm">
          Note: {resolved.missingEventIds.length} stop
          {resolved.missingEventIds.length === 1 ? " is" : "s are"} no
          longer published and left out of this worksheet.
        </p>
      )}

      {resolved.stops.length === 0 ? (
        <p className="mt-6">
          None of this lesson&apos;s stops are published on the map any more,
          so this worksheet has no questions. Ask your teacher for a new
          link.
        </p>
      ) : (
        resolved.stops.map((s) => (
          <section
            key={s.event.id}
            aria-labelledby={`worksheet-stop-${s.number}`}
            className="mt-8"
          >
            <h2
              id={`worksheet-stop-${s.number}`}
              className="text-xl font-bold"
            >
              {s.number}. {s.event.title}
            </h2>
            <p className="mt-1">
              {formatDate(
                s.event.date,
                s.event.datePrecision,
                s.event.dateText,
              )}{" "}
              · {s.location.name} ·{" "}
              {formatCoordinates(s.location.coordinates)}
            </p>
            <div className="mt-3 flex flex-wrap gap-4">
              <figure>
                <Locator
                  points={points}
                  highlight={s.number}
                  label={`Schematic locator: stop ${s.number} at ${s.location.name}, shown relative to the other stops. Not to scale.`}
                />
                <figcaption className="mt-1 max-w-40 text-xs">
                  Schematic: stops relative to each other, not to scale.
                </figcaption>
              </figure>
              <div className="min-w-64 flex-1">
                {s.event.description && <p>{s.event.description}</p>}
                {s.event.source && (
                  <p className="mt-1 text-sm">Source: {s.event.source}</p>
                )}
              </div>
            </div>
            {s.stop.prompt && (
              <p className="mt-3 font-medium">{s.stop.prompt}</p>
            )}
            {showKey && s.stop.answerKey ? (
              <p className="mt-3 border border-black p-3">
                <span className="font-bold">Answer key: </span>
                {s.stop.answerKey}
              </p>
            ) : showKey ? (
              <p className="mt-3 border border-dashed border-neutral-500 p-3">
                No answer key written for this stop.
              </p>
            ) : (
              <div aria-hidden="true" className="mt-2">
                {[0, 1, 2, 3].map((line) => (
                  <div key={line} className="h-9 border-b border-neutral-400" />
                ))}
              </div>
            )}
            {showKey && s.stop.teacherNote && (
              <p className="mt-2 text-sm">
                <span className="font-bold">Teacher note: </span>
                {s.stop.teacherNote}
              </p>
            )}
          </section>
        ))
      )}

      <footer className="mt-10 border-t border-black pt-3 text-sm">
        <p>Cite this lesson: {cite}</p>
      </footer>
    </main>
  );
}
