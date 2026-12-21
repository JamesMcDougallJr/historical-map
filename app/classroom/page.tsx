// /classroom (plan 70): the teacher front door.
//
// A teacher builds a lesson from published events, optionally seeded from
// an event group (the closest existing thing to a plan 41 journey or plan
// 52 collection), and gets a teacher link and a student link. No teacher
// account, no student accounts, no lesson directory: lessons are unlisted
// and live in their links, so this page is noindex and canonical to /map
// per the plan.

import type { Metadata } from "next";
import Link from "next/link";
import { getBuilderData } from "../../lib/classroom-pages";
import { LessonBuilder } from "./components/LessonBuilder";

export const metadata: Metadata = {
  title: "Classroom | Historical Map",
  description:
    "Build a lesson from published map events: a teacher link with notes and an answer key, a student link with no sign-in, and a printable worksheet.",
  alternates: { canonical: "/map" },
  robots: { index: false, follow: false },
};

export default async function ClassroomPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; edit?: string }>;
}): Promise<JSX.Element> {
  const { group, edit } = await searchParams;
  const data = await getBuilderData({ groupId: group, edit });

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/map" className="underline">
          Map
        </Link>
        {" / Classroom"}
      </nav>
      <header className="mt-4">
        <h1 className="text-4xl font-bold tracking-tight">Classroom</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">
          Turn published map events into a lesson: ordered stops, one prompt
          question per stop, a teacher link with your notes and answer key,
          and a student link that opens with no account and no sign-in.
          Student answers stay on the student&apos;s device and are never
          sent to this site. A printable worksheet comes with every lesson,
          for the days the school wifi does not cooperate.
        </p>
        <p className="mt-2 text-slate-600 dark:text-slate-300">
          The map supplies the source material; you supply the pedagogy.
          Nothing here writes lesson plans, questions, or answer keys for
          you.
        </p>
      </header>

      {data.seedNote && (
        <p
          role="note"
          className="mt-4 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm dark:border-slate-600 dark:bg-slate-800"
        >
          {data.seedNote}
        </p>
      )}

      <section aria-labelledby="start-from-group" className="mt-8">
        <h2 id="start-from-group" className="text-lg font-semibold">
          Start from an event group
        </h2>
        {data.groups.length === 0 ? (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            No event groups exist on the map yet, so there is no ready-made
            sequence to start from. Pick stops from the published events
            below instead; a group, once one exists, seeds a lesson in its
            own order.
          </p>
        ) : (
          <ul className="mt-2 space-y-1">
            {data.groups.map((g) => (
              <li key={g.id}>
                <Link
                  href={`/classroom?group=${encodeURIComponent(g.id)}`}
                  className="underline"
                >
                  {g.title}
                </Link>{" "}
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  ({g.memberEventIds.length} events)
                </span>
                {g.description && (
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    {" "}
                    {g.description}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.events.length === 0 ? (
        <p className="mt-8 text-slate-500 dark:text-slate-400">
          No events are published on the map yet, so there is nothing to
          build a lesson from.
        </p>
      ) : (
        <LessonBuilder events={data.events} seed={data.seed} />
      )}
    </main>
  );
}
