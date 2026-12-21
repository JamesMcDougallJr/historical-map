"use client";

// The lesson builder (plan 70): a teacher assembles a lesson from
// published events (seeded from an event group when one exists, the
// closest thing to a plan 41 journey / plan 52 collection today) and gets
// two links. The lesson travels in the links; there is no account, no
// server copy, and no student data anywhere in this flow.

import { useMemo, useState } from "react";
import {
  GRADE_BANDS,
  MAX_ENCODED_LENGTH,
  MAX_STOPS,
  encodeLesson,
  stripForStudent,
  type GradeBand,
  type Lesson,
  type LessonStop,
} from "../../../lib/classroom";
import type { CatalogueEvent } from "../../../lib/classroom-pages";
import { formatDate } from "../../map/utils/date-utils";
import type { DatePrecision } from "../../map/types";

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-base text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const buttonClass =
  "min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50 dark:border-slate-600";

function CopyButton({ label, path }: { label: string; path: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(
            `${window.location.origin}${path}`,
          );
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

export function LessonBuilder({
  events,
  seed,
}: {
  events: CatalogueEvent[];
  seed: Lesson | null;
}): JSX.Element {
  const [title, setTitle] = useState(seed?.title ?? "");
  const [essentialQuestion, setEssentialQuestion] = useState(
    seed?.essentialQuestion ?? "",
  );
  const [gradeBand, setGradeBand] = useState<GradeBand | "">(
    seed?.gradeBand ?? "",
  );
  const [subject, setSubject] = useState(seed?.subject ?? "");
  const [standards, setStandards] = useState(seed?.standards ?? "");
  const [stops, setStops] = useState<LessonStop[]>(
    seed?.stops.map((s) => ({
      eventId: s.eventId,
      prompt: s.prompt,
      teacherNote: s.teacherNote ?? "",
      answerKey: s.answerKey ?? "",
    })) ?? [],
  );
  const [filter, setFilter] = useState("");

  const byId = useMemo(
    () => new Map(events.map((e) => [e.eventId, e])),
    [events],
  );
  const chosen = new Set(stops.map((s) => s.eventId));
  const visible = events.filter((e) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return (
      e.title.toLowerCase().includes(q) ||
      e.locationName.toLowerCase().includes(q)
    );
  });

  const lesson: Lesson = {
    title,
    essentialQuestion,
    gradeBand,
    subject,
    standards,
    stops,
  };
  const teacherCode = title.trim() && stops.length > 0 ? encodeLesson(lesson) : "";
  const studentCode = teacherCode
    ? encodeLesson(stripForStudent(lesson))
    : "";
  const tooLong =
    teacherCode.length > MAX_ENCODED_LENGTH ||
    studentCode.length > MAX_ENCODED_LENGTH;

  const patchStop = (index: number, patch: Partial<LessonStop>) =>
    setStops((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );
  const moveStop = (index: number, delta: -1 | 1) =>
    setStops((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      const [moved] = next.splice(index, 1);
      if (!moved) return prev;
      next.splice(target, 0, moved);
      return next;
    });

  return (
    <div>
      <section aria-labelledby="lesson-details" className="mt-8">
        <h2 id="lesson-details" className="text-lg font-semibold">
          Lesson details
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="lesson-title" className="font-medium">
              Title
            </label>
            <input
              id="lesson-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
              placeholder="e.g. Utah becomes a state"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="essential-question" className="font-medium">
              Essential question
            </label>
            <input
              id="essential-question"
              value={essentialQuestion}
              onChange={(e) => setEssentialQuestion(e.target.value)}
              className={inputClass}
              placeholder="The one question the whole lesson works on"
            />
          </div>
          <div>
            <label htmlFor="grade-band" className="font-medium">
              Grade band
            </label>
            <select
              id="grade-band"
              value={gradeBand}
              onChange={(e) => setGradeBand(e.target.value as GradeBand | "")}
              className={inputClass}
            >
              <option value="">Not set</option>
              {GRADE_BANDS.map((band) => (
                <option key={band} value={band}>
                  Grades {band}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="subject" className="font-medium">
              Subject
            </label>
            <input
              id="subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={inputClass}
              placeholder="e.g. Utah history"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="standards" className="font-medium">
              Standards alignment (free text, optional)
            </label>
            <input
              id="standards"
              value={standards}
              onChange={(e) => setStandards(e.target.value)}
              className={inputClass}
              placeholder="e.g. C3 Framework D2.His.1.9-12"
            />
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Typed by you, shown on the teacher link and worksheet. There is
              no standards database behind this field.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="lesson-stops" className="mt-10">
        <h2 id="lesson-stops" className="text-lg font-semibold">
          Stops ({stops.length} of {MAX_STOPS})
        </h2>
        {stops.length === 0 ? (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            No stops yet. Add published events from the list below; the order
            you add them is the order students meet them.
          </p>
        ) : (
          <ol className="mt-3 space-y-4">
            {stops.map((stop, i) => {
              const event = byId.get(stop.eventId);
              return (
                <li
                  key={stop.eventId}
                  className="rounded-lg border border-slate-200 p-4 dark:border-slate-700"
                >
                  <p className="font-medium">
                    Stop {i + 1}: {event?.title ?? stop.eventId}
                  </p>
                  {event && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {formatDate(
                        event.date,
                        event.datePrecision as DatePrecision | undefined,
                        event.dateText,
                      )}{" "}
                      · {event.locationName}
                    </p>
                  )}
                  <div className="mt-3 grid gap-3">
                    <div>
                      <label
                        htmlFor={`prompt-${stop.eventId}`}
                        className="text-sm font-medium"
                      >
                        Prompt question (students see this)
                      </label>
                      <input
                        id={`prompt-${stop.eventId}`}
                        value={stop.prompt}
                        onChange={(e) =>
                          patchStop(i, { prompt: e.target.value })
                        }
                        className={inputClass}
                        placeholder="One question for this stop"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`note-${stop.eventId}`}
                        className="text-sm font-medium"
                      >
                        Teacher note (teacher link only)
                      </label>
                      <input
                        id={`note-${stop.eventId}`}
                        value={stop.teacherNote ?? ""}
                        onChange={(e) =>
                          patchStop(i, { teacherNote: e.target.value })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`key-${stop.eventId}`}
                        className="text-sm font-medium"
                      >
                        Answer key (teacher link only)
                      </label>
                      <input
                        id={`key-${stop.eventId}`}
                        value={stop.answerKey ?? ""}
                        onChange={(e) =>
                          patchStop(i, { answerKey: e.target.value })
                        }
                        className={inputClass}
                        placeholder="One or two sentences"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={i === 0}
                      onClick={() => moveStop(i, -1)}
                      aria-label={`Move stop ${i + 1} earlier`}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={i === stops.length - 1}
                      onClick={() => moveStop(i, 1)}
                      aria-label={`Move stop ${i + 1} later`}
                    >
                      Move down
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() =>
                        setStops((prev) => prev.filter((_, j) => j !== i))
                      }
                      aria-label={`Remove stop ${i + 1}`}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="add-stops" className="mt-10">
        <h2 id="add-stops" className="text-lg font-semibold">
          Add stops from published events
        </h2>
        <label htmlFor="event-filter" className="mt-3 block font-medium">
          Filter events
        </label>
        <input
          id="event-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className={inputClass}
          placeholder="Search titles and places"
        />
        {visible.length === 0 ? (
          <p className="mt-3 text-slate-500 dark:text-slate-400">
            No published events match that filter.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">
            {visible.map((event) => (
              <li
                key={event.eventId}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span>
                  <span className="font-medium">{event.title}</span>{" "}
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    {formatDate(
                      event.date,
                      event.datePrecision as DatePrecision | undefined,
                      event.dateText,
                    )}{" "}
                    · {event.locationName}
                  </span>
                </span>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={chosen.has(event.eventId) || stops.length >= MAX_STOPS}
                  onClick={() =>
                    setStops((prev) => [
                      ...prev,
                      {
                        eventId: event.eventId,
                        prompt: "",
                        teacherNote: "",
                        answerKey: "",
                      },
                    ])
                  }
                  aria-label={`Add ${event.title} as a stop`}
                >
                  {chosen.has(event.eventId) ? "Added" : "Add stop"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="lesson-links" className="mt-10">
        <h2 id="lesson-links" className="text-lg font-semibold">
          Your links
        </h2>
        {!teacherCode ? (
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            Give the lesson a title and at least one stop, and the teacher
            and student links appear here.
          </p>
        ) : tooLong ? (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
          >
            This lesson is too long to travel in a link reliably. Shorten the
            prompts, notes, or answer key, or split it into two lessons.
          </p>
        ) : (
          <div className="mt-3 space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              The lesson lives in these links; there is no account and no
              server copy. Keep the teacher link somewhere safe: anyone
              holding it can see the notes and answer key, and if you lose
              it, the lesson cannot be recovered. The student link contains
              no teacher notes and no answer key at all, and students need
              no sign-in to open it.
            </p>
            {(
              [
                ["Teacher link", `/classroom/lesson?l=${teacherCode}&mode=teacher`],
                ["Student link", `/classroom/lesson?l=${studentCode}&mode=student`],
                ["Board view (projector)", `/classroom/lesson?l=${teacherCode}&mode=teacher&display=board`],
                ["Printable worksheet", `/classroom/worksheet?l=${studentCode}`],
                ["Worksheet with answer key", `/classroom/worksheet?l=${teacherCode}&key=1`],
              ] as const
            ).map(([label, path]) => (
              <div key={label} className="flex flex-wrap items-center gap-3">
                <span className="w-56 font-medium">{label}</span>
                <CopyButton label={`Copy ${label.toLowerCase()}`} path={path} />
                <a href={path} className="underline">
                  Open
                </a>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
