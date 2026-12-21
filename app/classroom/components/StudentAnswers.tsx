"use client";

// Student answers (plan 70): device-local only, by design.
//
// Answers are stored in this browser's localStorage, keyed by the lesson
// fingerprint and event id. They are never sent to the server, never
// attached to a name, and never visible to the teacher; there is no
// student data on the server to protect, breach, or delete. The clear
// button exists for shared classroom devices: a student who answers on a
// shared computer can leave nothing behind.

import { useEffect, useState } from "react";

const CLEAR_EVENT = "classroom-answers-cleared";

function storageKey(fingerprint: string, eventId: string): string {
  return `classroom-answers:${fingerprint}:${eventId}`;
}

export function AnswerField({
  fingerprint,
  eventId,
  stopNumber,
  prompt,
}: {
  fingerprint: string;
  eventId: string;
  stopNumber: number;
  prompt: string;
}): JSX.Element {
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const key = storageKey(fingerprint, eventId);
  const fieldId = `answer-${fingerprint}-${eventId}`;

  useEffect(() => {
    try {
      setValue(window.localStorage.getItem(key) ?? "");
    } catch {
      // Storage unavailable (private mode, blocked cookies): answering
      // still works for the session, it just does not persist.
    }
    setLoaded(true);
    const onClear = () => setValue("");
    window.addEventListener(CLEAR_EVENT, onClear);
    return () => window.removeEventListener(CLEAR_EVENT, onClear);
  }, [key]);

  return (
    <div className="mt-3">
      <label htmlFor={fieldId} className="font-medium">
        Your answer for stop {stopNumber}
        {prompt ? `: ${prompt}` : ""}
      </label>
      <textarea
        id={fieldId}
        value={value}
        rows={4}
        disabled={!loaded}
        onChange={(e) => {
          setValue(e.target.value);
          try {
            if (e.target.value) window.localStorage.setItem(key, e.target.value);
            else window.localStorage.removeItem(key);
          } catch {
            // See above: session-only answering still works.
          }
        }}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        placeholder="Type your answer here. It stays on this device."
      />
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Saved on this device only. It is not sent anywhere and your teacher
        cannot see it.
      </p>
    </div>
  );
}

export function AnswerTools({
  fingerprint,
  stops,
}: {
  fingerprint: string;
  stops: { number: number; eventId: string; title: string; prompt: string }[];
}): JSX.Element {
  const [status, setStatus] = useState("");

  const copyAnswers = async () => {
    const lines: string[] = [];
    for (const stop of stops) {
      let answer = "";
      try {
        answer =
          window.localStorage.getItem(storageKey(fingerprint, stop.eventId)) ??
          "";
      } catch {
        answer = "";
      }
      lines.push(`Stop ${stop.number}: ${stop.title}`);
      if (stop.prompt) lines.push(stop.prompt);
      lines.push(answer || "(no answer yet)");
      lines.push("");
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setStatus("Answers copied. Paste them into your own work.");
    } catch {
      setStatus("Copying was blocked by the browser. Select your answers and copy them by hand.");
    }
  };

  const clearAnswers = () => {
    try {
      for (const stop of stops) {
        window.localStorage.removeItem(storageKey(fingerprint, stop.eventId));
      }
    } catch {
      // Nothing stored, nothing to clear.
    }
    window.dispatchEvent(new Event(CLEAR_EVENT));
    setStatus("Answers cleared from this device.");
  };

  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={copyAnswers}
        className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-medium dark:border-slate-600"
      >
        Copy my answers
      </button>
      <button
        type="button"
        onClick={clearAnswers}
        className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-medium dark:border-slate-600"
      >
        Clear answers from this device
      </button>
      <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
        {status}
      </p>
    </div>
  );
}
