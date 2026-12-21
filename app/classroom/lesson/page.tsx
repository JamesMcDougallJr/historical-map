// /classroom/lesson (plan 70): one lesson, two views from two links.
//
// The teacher link encodes the full lesson; the student link encodes a
// stripped copy with teacher notes and the answer key absent, not hidden,
// so this page cannot show a student what their link never contained,
// whatever mode parameter they add. Students need no account and no
// sign-in, answers stay on their device, and the numbered stop list
// carries the whole lesson without the map (keyboard, screen reader, and
// bad school wifi all get the same lesson).
//
// Lesson URLs are unlisted: noindex, canonical to /map, no sitemap entry.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLessonPageData } from "../../../lib/classroom-pages";
import {
  encodeLesson,
  hasTeacherFields,
  lessonFingerprint,
  stripForStudent,
} from "../../../lib/classroom";
import { citationStyles } from "../../../lib/citations";
import { siteBase } from "../../../lib/year-pages";
import { formatDate } from "../../map/utils/date-utils";
import { CitePanel } from "../../years/components/CitePanel";
import { LessonMap } from "../components/LessonMap";
import { AnswerField, AnswerTools } from "../components/StudentAnswers";
import { CopyLink } from "../components/CopyLink";

export const metadata: Metadata = {
  title: "Lesson | Historical Map",
  description: "A classroom lesson on the Historical Map.",
  alternates: { canonical: "/map" },
  robots: { index: false, follow: false },
};

function yearHref(date: string): string | null {
  const match = /^(\d{4})-/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  return year > 0 ? `/years/${year}` : null;
}

export default async function LessonPage({
  searchParams,
}: {
  searchParams: Promise<{ l?: string; mode?: string; display?: string }>;
}): Promise<JSX.Element> {
  const { l, mode, display } = await searchParams;
  const data = await getLessonPageData(l);
  if (!data) notFound();
  const { resolved } = data;
  const { lesson } = resolved;
  const teacher = mode === "teacher";
  const board = teacher && display === "board";
  const fingerprint = lessonFingerprint(lesson);
  const studentCode = encodeLesson(stripForStudent(lesson));
  const teacherCode = encodeLesson(lesson);

  const styles = citationStyles({
    title: lesson.title,
    site: "Historical Map",
    url: `${siteBase()}/map`,
    snapshotVersion: data.snapshotVersion,
    dataLastUpdated: data.dataLastUpdated,
    retrievedAt: data.retrievedAt,
    key: `historymap:lesson-${fingerprint}`,
  });

  const meta = [
    lesson.gradeBand ? `Grades ${lesson.gradeBand}` : null,
    lesson.subject || null,
    teacher && lesson.standards ? lesson.standards : null,
  ].filter(Boolean);

  return (
    <main
      className={`mx-auto px-4 py-10 ${board ? "max-w-6xl text-xl" : "max-w-4xl"}`}
    >
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/map" className="underline">
          Map
        </Link>
        {" / "}
        <Link href="/classroom" className="underline">
          Classroom
        </Link>
        {` / ${teacher ? "Teacher view" : "Student view"}`}
      </nav>

      <header className="mt-4">
        <h1
          className={`font-bold tracking-tight ${board ? "text-6xl" : "text-4xl"}`}
        >
          {lesson.title}
        </h1>
        {meta.length > 0 && (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            {meta.join(" · ")}
          </p>
        )}
        {lesson.essentialQuestion && (
          <p className={`mt-3 font-medium ${board ? "text-3xl" : "text-lg"}`}>
            Essential question: {lesson.essentialQuestion}
          </p>
        )}
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          {resolved.stops.length} stop{resolved.stops.length === 1 ? "" : "s"}
          {teacher
            ? ". Teacher view: notes and the answer key are shown."
            : ". Work through the stops in order. No sign-in, and your answers stay on this device."}
        </p>
      </header>

      {teacher && !hasTeacherFields(lesson) && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          This link carries no teacher notes or answer key, so this is the
          student version of the lesson. Open your teacher link for the full
          version.
        </p>
      )}

      {resolved.missingEventIds.length > 0 && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {resolved.missingEventIds.length} stop
          {resolved.missingEventIds.length === 1 ? " is" : "s are"} no
          longer published on the map and{" "}
          {resolved.missingEventIds.length === 1 ? "is" : "are"} left out
          below.{" "}
          {teacher
            ? "Edit the lesson from your teacher link to replace them."
            : "Tell your teacher if a stop looks missing."}
        </p>
      )}

      {teacher && (
        <section
          aria-labelledby="teacher-panel"
          className="mt-6 rounded-lg border border-slate-200 p-4 dark:border-slate-700"
        >
          <h2 id="teacher-panel" className="font-semibold">
            Teacher panel
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <CopyLink
              label="Copy student link"
              path={`/classroom/lesson?l=${studentCode}&mode=student`}
            />
            <Link
              href={`/classroom/worksheet?l=${studentCode}`}
              className="underline"
            >
              Printable worksheet
            </Link>
            <Link
              href={`/classroom/worksheet?l=${teacherCode}&key=1`}
              className="underline"
            >
              Worksheet with answer key
            </Link>
            <Link
              href={`/classroom?edit=${teacherCode}`}
              className="underline"
            >
              Edit lesson
            </Link>
            {!board && (
              <Link
                href={`/classroom/lesson?l=${teacherCode}&mode=teacher&display=board`}
                className="underline"
              >
                Board view for the projector
              </Link>
            )}
          </div>
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            The student link contains no teacher notes and no answer key.
            Students answer on their own devices; answers are never sent to
            this site and you cannot see them. Grade the printed worksheet
            or the answers students copy out. Compare mode (plan 69) and
            timeline playback (plan 50) are not built yet; each stop links
            to its year page instead.
          </p>
        </section>
      )}

      <div className="mt-8">
        <LessonMap
          large={board}
          stops={resolved.stops.map((s) => ({
            number: s.number,
            title: s.event.title,
            locationName: s.location.name,
            coordinates: s.location.coordinates,
            dateLabel: formatDate(
              s.event.date,
              s.event.datePrecision,
              s.event.dateText,
            ),
          }))}
        />
      </div>

      <nav aria-label="Stops" className="mt-6">
        <ol className="flex flex-wrap gap-2">
          {resolved.stops.map((s) => (
            <li key={s.event.id}>
              <a
                href={`#stop-${s.number}`}
                className="inline-flex min-h-11 items-center rounded-full border border-slate-300 px-3 py-2 text-sm font-medium dark:border-slate-600"
              >
                Stop {s.number}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="stops-heading" className="mt-8">
        <h2 id="stops-heading" className="text-lg font-semibold">
          Stops
        </h2>
        {resolved.stops.length === 0 ? (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            None of this lesson&apos;s stops are published on the map any
            more, so there is nothing to show.{" "}
            {teacher
              ? "Edit the lesson to pick new stops."
              : "Tell your teacher."}
          </p>
        ) : (
          <ol className="mt-3 space-y-8">
            {resolved.stops.map((s, i) => {
              const href = yearHref(s.event.date);
              const prev = resolved.stops[i - 1];
              const next = resolved.stops[i + 1];
              return (
                <li
                  key={s.event.id}
                  id={`stop-${s.number}`}
                  className="scroll-mt-6 border-l-2 border-slate-200 pl-4 dark:border-slate-700"
                >
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Stop {s.number} of {lesson.stops.length} ·{" "}
                    {formatDate(
                      s.event.date,
                      s.event.datePrecision,
                      s.event.dateText,
                    )}{" "}
                    · {s.location.name}
                  </p>
                  <h3
                    className={`font-semibold ${board ? "text-3xl" : "text-xl"}`}
                  >
                    {s.event.title}
                  </h3>
                  {s.event.description && (
                    <p className="mt-1 text-slate-600 dark:text-slate-300">
                      {s.event.description}
                    </p>
                  )}
                  {s.event.source && (
                    <p className="mt-1 text-sm text-slate-400 dark:text-slate-500">
                      Source: {s.event.source}
                    </p>
                  )}
                  {href && (
                    <p className="mt-1 text-sm">
                      <Link href={href} className="underline">
                        More from this year
                      </Link>
                    </p>
                  )}
                  {s.stop.prompt && (
                    <p className="mt-3 font-medium">
                      Question: {s.stop.prompt}
                    </p>
                  )}
                  {teacher && s.stop.teacherNote && (
                    <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
                      <span className="font-semibold">Teacher note: </span>
                      {s.stop.teacherNote}
                    </p>
                  )}
                  {teacher && s.stop.answerKey && (
                    <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
                      <span className="font-semibold">Answer key: </span>
                      {s.stop.answerKey}
                    </p>
                  )}
                  {!teacher && (
                    <AnswerField
                      fingerprint={fingerprint}
                      eventId={s.event.id}
                      stopNumber={s.number}
                      prompt={s.stop.prompt}
                    />
                  )}
                  <p className="mt-3 flex gap-4 text-sm">
                    {prev && (
                      <a href={`#stop-${prev.number}`} className="underline">
                        Previous stop
                      </a>
                    )}
                    {next && (
                      <a href={`#stop-${next.number}`} className="underline">
                        Next stop
                      </a>
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        {!teacher && resolved.stops.length > 0 && (
          <AnswerTools
            fingerprint={fingerprint}
            stops={resolved.stops.map((s) => ({
              number: s.number,
              eventId: s.event.id,
              title: s.event.title,
              prompt: s.stop.prompt,
            }))}
          />
        )}
      </section>

      <section aria-labelledby="how-we-know" className="mt-10">
        <h2 id="how-we-know" className="text-lg font-semibold">
          How we know
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Every stop is a published event on the map, shown with the date its
          source supports. The lesson adds questions, not facts: titles,
          dates, places and descriptions come from the map at the moment you
          open the link.
        </p>
        {resolved.sources.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-sm text-slate-600 dark:text-slate-300">
            {resolved.sources.map((source) => (
              <li key={source}>{source}</li>
            ))}
          </ul>
        )}
      </section>

      <CitePanel
        styles={styles}
        snapshotVersion={data.snapshotVersion}
        retrievedAt={data.retrievedAt}
      />
    </main>
  );
}
