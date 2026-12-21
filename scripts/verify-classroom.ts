// Verifies lib/classroom.ts against plan 70's rules — the teacher/student
// link split above all: a student encoding must not contain teacher notes
// or the answer key in any recoverable form.
//
//   npm run classroom:verify
//
// No database, no server: pure functions over synthetic lessons plus the
// real data/map-data.json invariants (every stop resolves to a published
// event or is reported missing, never invented).

import fs from "node:fs";
import path from "node:path";
import {
  GRADE_BANDS,
  MAX_ENCODED_LENGTH,
  MAX_STOPS,
  decodeLesson,
  encodeLesson,
  formatCoordinates,
  hasTeacherFields,
  lessonFingerprint,
  lessonMapLocations,
  locatorPoints,
  resolveLesson,
  sanitizeLesson,
  stripForStudent,
  type Lesson,
} from "../lib/classroom";
import type { HistoricalEventsData } from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const publishedIds = data.locations.flatMap((l) => l.events.map((e) => e.id));
const [firstId, secondId] = publishedIds as [string, string];

const lesson: Lesson = {
  title: "Utah becomes a state — café discussion",
  essentialQuestion: "Why did statehood take so long?",
  gradeBand: "6-8",
  subject: "Utah history",
  standards: "C3 Framework D2.His.1.9-12",
  stops: [
    {
      eventId: firstId,
      prompt: "What happened here?",
      teacherNote: "SECRET NOTE: mention the manifesto",
      answerKey: "SECRET KEY: because of polygamy",
    },
    {
      eventId: secondId,
      prompt: "What changed?",
      teacherNote: "",
      answerKey: "",
    },
  ],
};

console.log("teacher/student split");
const teacherCode = encodeLesson(lesson);
const studentCode = encodeLesson(stripForStudent(lesson));
check("teacher code decodes", decodeLesson(teacherCode)?.title === lesson.title);
check(
  "teacher code keeps notes and key",
  decodeLesson(teacherCode)?.stops[0]?.teacherNote?.includes("SECRET NOTE") ===
    true &&
    decodeLesson(teacherCode)?.stops[0]?.answerKey?.includes("SECRET KEY") ===
      true,
);
const studentDecoded = decodeLesson(studentCode);
check("student code decodes", studentDecoded !== null);
check(
  "student lesson has no teacher fields",
  studentDecoded !== null && !hasTeacherFields(studentDecoded),
);
check(
  "student stops keep prompts and order",
  studentDecoded?.stops.map((s) => s.eventId).join() ===
    [firstId, secondId].join() &&
    studentDecoded?.stops[0]?.prompt === "What happened here?",
);
// The raw student payload, decoded by hand, must not contain the secrets
// anywhere — absent, not hidden.
const studentPayload = Buffer.from(
  studentCode.replace(/-/g, "+").replace(/_/g, "/"),
  "base64",
).toString("utf-8");
check(
  "student payload contains no secret text",
  !studentPayload.includes("SECRET") &&
    !studentPayload.includes("manifesto"),
  studentPayload,
);
check(
  "stripping is idempotent through a round trip",
  encodeLesson(stripForStudent(studentDecoded as Lesson)) === studentCode,
);
check(
  "unicode survives the link",
  decodeLesson(teacherCode)?.title.includes("café") === true,
);

console.log("sanitizing untrusted input");
check("garbage code is null", decodeLesson("not a code!!") === null);
check("empty code is null", decodeLesson("") === null);
check("undefined code is null", decodeLesson(undefined) === null);
check(
  "oversized code is null",
  decodeLesson("A".repeat(MAX_ENCODED_LENGTH + 1)) === null,
);
check(
  "wrong version is null",
  decodeLesson(
    Buffer.from(JSON.stringify({ v: 2, t: "x", stops: [{ e: firstId }] }))
      .toString("base64url"),
  ) === null,
);
check("no title is null", sanitizeLesson({ stops: [{ eventId: firstId }] }) === null);
check("no stops is null", sanitizeLesson({ title: "x", stops: [] }) === null);
const deduped = sanitizeLesson({
  title: "x",
  gradeBand: "college",
  stops: [
    { eventId: firstId, prompt: "a" },
    { eventId: firstId, prompt: "duplicate" },
    { eventId: "", prompt: "no id" },
    "junk",
  ],
});
check("duplicate and junk stops dropped", deduped?.stops.length === 1);
check("unknown grade band cleared", deduped?.gradeBand === "");
check(
  "grade bands are the Newberry bands",
  GRADE_BANDS.join() === "K-2,3-5,6-8,9-12",
);
const many = sanitizeLesson({
  title: "x",
  stops: Array.from({ length: MAX_STOPS + 5 }, (_, i) => ({
    eventId: `event-${i}`,
  })),
});
check(`stops capped at ${MAX_STOPS}`, many?.stops.length === MAX_STOPS);

console.log("resolving against the published store");
const resolved = resolveLesson(
  {
    ...lesson,
    stops: [
      ...lesson.stops,
      { eventId: "event-that-does-not-exist", prompt: "?" },
    ],
  },
  data.locations,
);
check("published stops resolve in order", resolved.stops.length === 2);
check(
  "missing stop reported, not invented",
  resolved.missingEventIds.join() === "event-that-does-not-exist",
);
check(
  "resolved stops carry published titles",
  resolved.stops.every((s) => publishedIds.includes(s.event.id)),
);
check("sources collected", resolved.sources.length > 0);
check(
  "map locations carry only lesson events",
  lessonMapLocations(resolved).every((l) =>
    l.events.every((e) => [firstId, secondId].includes(e.id)),
  ),
);

console.log("worksheet locator and fingerprint");
const points = locatorPoints(resolved);
check("one locator point per stop", points.length === resolved.stops.length);
check(
  "locator points inside the plot box",
  points.every((p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100),
);
check(
  "coordinates format with hemispheres",
  formatCoordinates([-111.891, 40.761]) === "40.761° N, 111.891° W",
);
check(
  "fingerprint ignores teacher fields (answers keyed to student view)",
  lessonFingerprint(lesson) ===
    lessonFingerprint(stripForStudent(lesson)),
);
check(
  "fingerprint changes when a prompt changes",
  lessonFingerprint(lesson) !==
    lessonFingerprint({
      ...lesson,
      stops: lesson.stops.map((s, i) =>
        i === 0 ? { ...s, prompt: "Different?" } : s,
      ),
    }),
);

if (failures > 0) {
  console.error(`\n${failures} classroom check(s) failed`);
  process.exit(1);
}
console.log("\nAll classroom checks passed");
