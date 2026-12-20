// Verifies lib/onboarding.ts against plan 79's rules — the versioned
// seen-state store and its migrations, dismissal persistence, coach-mark
// eligibility, the smart-default derivation, and the copy budget.
//
//   npm run onboarding:verify
//
// No database, no server, no browser: pure functions over synthetic
// locations plus the real data/map-data.json invariants (the smart
// default is a published event in the busiest decade, never invented).

import fs from "node:fs";
import path from "node:path";
import {
  COACH_MARKS,
  MAP_VIEW_STORAGE_KEY,
  TOUR_STEPS,
  deriveSmartDefault,
  dismissMark,
  dueCoachMark,
  emptyStore,
  isBareArrival,
  isFirstVisit,
  isTourRequested,
  parseStore,
  readStore,
  recordFirstEventOpened,
  recordFirstVisit,
  recordMarkShown,
  recordTourEnd,
  recordTourStart,
  resolveCopy,
  serializeStore,
  writeStore,
  type KeyValueStorage,
} from "../lib/onboarding";
import type {
  HistoricalEvent,
  HistoricalEventsData,
  HistoricalLocation,
} from "../app/map/types";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
function eq<T>(name: string, actual: T, expected: T): void {
  check(
    name,
    actual === expected,
    `expected ${String(expected)}, got ${String(actual)}`,
  );
}

const NOW = "2026-12-13T12:00:00.000Z";
const ctx = { hasEvents: true, hasSequences: true, tourActive: false };

console.log("budget: at most three marks, at most five tour steps");
eq("three coach marks", COACH_MARKS.length, 3);
eq("five tour steps", TOUR_STEPS.length, 5);
const copy = resolveCopy("en");
for (const mark of COACH_MARKS) {
  check(
    `mark "${mark.id}" copy under 60 characters`,
    copy.marks[mark.id].length < 60,
    `"${copy.marks[mark.id]}" is ${copy.marks[mark.id].length}`,
  );
}

console.log("copy fallback (plan 47 slice)");
eq("en-GB resolves to en", resolveCopy("en-GB").tourButton, "Take the tour");
eq(
  "unknown locale falls back to English",
  resolveCopy("fr").tourButton,
  "Take the tour",
);
eq(
  "missing locale falls back to English",
  resolveCopy(null).tourButton,
  "Take the tour",
);

console.log("seen-state parsing and migration");
eq("empty storage is a first visit", isFirstVisit(parseStore(null)), true);
eq(
  "corrupt storage degrades to empty",
  isFirstVisit(parseStore("{nope")),
  true,
);
eq(
  "non-object storage degrades to empty",
  isFirstVisit(parseStore("[1,2]")),
  true,
);

const v0Flat = parseStore(JSON.stringify({ pin: true, timeline: true }));
eq("v0 flat map migrates", v0Flat.seen["pin"]?.version, 1);
eq("v0 flat map keeps every id", v0Flat.seen["timeline"]?.version, 1);
const v0List = parseStore(JSON.stringify({ seen: ["pin", "tour"] }));
eq("v0 list migrates", v0List.seen["tour"]?.version, 1);
const v1 = parseStore(
  JSON.stringify({ version: 1, seen: { pin: 1, timeline: 2 } }),
);
eq("v1 bare versions migrate", v1.seen["timeline"]?.version, 2);
const future = parseStore(
  JSON.stringify({
    version: 99,
    seen: { pin: { version: 7, dismissedAt: NOW, outcome: "dismissed" } },
  }),
);
eq("future version's dismissals are honoured", future.seen["pin"]?.version, 7);
const garbage = parseStore(
  JSON.stringify({
    version: 2,
    seen: { pin: "yes", timeline: { version: "x" } },
  }),
);
eq("garbage entries are dropped", Object.keys(garbage.seen).length, 0);

console.log("dismissal persistence round-trip");
const fakeStorage = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};
const storage = fakeStorage();
let store = recordFirstVisit(emptyStore(), NOW);
store = dismissMark(store, "pin", "dismissed", NOW);
check("write succeeds", writeStore(storage, store));
const reread = readStore(storage)!;
eq("first visit persists", reread.firstVisitAt, NOW);
eq("dismissal persists", reread.seen["pin"]?.outcome, "dismissed");
eq("dismissal count persists", reread.counts.markDismissals["pin"], 1);
eq(
  "serialize/parse round-trips",
  parseStore(serializeStore(store)).seen["pin"]?.version,
  1,
);

const refusing: KeyValueStorage = {
  getItem: () => {
    throw new Error("private mode");
  },
  setItem: () => {
    throw new Error("private mode");
  },
};
eq("unavailable storage reads as null", readStore(refusing), null);
eq("unavailable storage writes as false", writeStore(refusing, store), false);
eq("no storage reads as null", readStore(null), null);

console.log("first visit and activation count once");
const twice = recordFirstVisit(recordFirstVisit(emptyStore(), NOW), NOW);
eq("first visit counted once", twice.counts.firstVisits, 1);
let activated = recordFirstEventOpened(emptyStore(), NOW);
activated = recordFirstEventOpened(activated, NOW);
eq("first event open counted once", activated.counts.firstEventOpens, 1);
eq(
  "opening an event uses up the pin mark",
  activated.seen["pin"]?.outcome,
  "used",
);

console.log("coach-mark eligibility");
eq(
  "fresh reader gets the pin mark",
  dueCoachMark(emptyStore(), ctx)?.id,
  "pin",
);
const pinDone = dismissMark(emptyStore(), "pin", "dismissed", NOW);
eq("then the timeline mark", dueCoachMark(pinDone, ctx)?.id, "timeline");
const timelineDone = dismissMark(pinDone, "timeline", "expired", NOW);
eq("then the sequence mark", dueCoachMark(timelineDone, ctx)?.id, "sequence");
const allDone = dismissMark(timelineDone, "sequence", "dismissed", NOW);
eq("dismissal is permanent", dueCoachMark(allDone, ctx), null);
eq(
  "no events, no mark (never point at an absent control)",
  dueCoachMark(emptyStore(), { ...ctx, hasEvents: false }),
  null,
);
eq(
  "no sequences, no sequence mark",
  dueCoachMark(timelineDone, { ...ctx, hasSequences: false }),
  null,
);
eq(
  "tour running suppresses marks",
  dueCoachMark(emptyStore(), { ...ctx, tourActive: true }),
  null,
);
// A version bump is a materially new step and may re-show; the same
// version (a cosmetic copy edit) must not.
const oldVersion = parseStore(
  JSON.stringify({
    version: 2,
    seen: { pin: { version: 0, dismissedAt: NOW, outcome: "dismissed" } },
  }),
);
eq("older seen version re-shows", dueCoachMark(oldVersion, ctx)?.id, "pin");
const shown = recordMarkShown(emptyStore(), "pin");
eq("shows are counted per mark id", shown.counts.markShows["pin"], 1);

console.log("tour counts");
let tour = recordTourStart(emptyStore());
tour = recordTourEnd(tour, "skipped", 2, NOW);
eq("tour start counted", tour.counts.tourStarts, 1);
eq("skip counted per step", tour.counts.tourSkipsByStep["2"], 1);
eq("tour seen-state recorded", tour.seen["tour"]?.outcome, "skipped");
const finished = recordTourEnd(
  recordTourStart(emptyStore()),
  "completed",
  4,
  NOW,
);
eq("completion counted", finished.counts.tourCompletions, 1);

console.log("bare arrival");
eq("no params is bare", isBareArrival(""), true);
eq("utm params carry no destination", isBareArrival("?utm_source=x"), true);
eq("refresh key is not bare", isBareArrival("?t=123"), false);
eq("tour request is not bare", isBareArrival("?tour=1"), false);
eq("share state is not bare", isBareArrival("?year=1869"), false);
eq("tour request detected", isTourRequested("?tour=1"), true);
eq("no tour request by default", isTourRequested(""), false);

console.log("smart default derivation");
const ev = (id: string, title: string, date: string): HistoricalEvent => ({
  id,
  title,
  description: "",
  date,
});
const loc = (
  id: string,
  name: string,
  coordinates: [number, number],
  events: HistoricalEvent[],
): HistoricalLocation => ({ id, name, coordinates, events });
const synthetic = [
  loc(
    "a",
    "Alpha",
    [-100, 40],
    [ev("a1", "Alpha one", "1861-01-01"), ev("a2", "Alpha two", "1869-05-10")],
  ),
  loc("b", "Beta", [-90, 38], [ev("b1", "Beta one", "1865-04-09")]),
  loc(
    "c",
    "Gamma",
    [10, 50],
    [
      ev("c1", "Gamma one", "1945-05-08"),
      ev("c2", "Gamma future", "2999-01-01"),
    ],
  ),
];
const smart = deriveSmartDefault(synthetic, "2026-12-13")!;
eq("busiest decade wins", smart.decadeLabel, "1860s");
eq("decade href is the front door", smart.decadeHref, "/decades/1860s");
eq("future events never count", smart.eventCount, 3);
eq("top place is the busiest in the decade", smart.placeName, "Alpha");
eq("representative event is published", smart.eventTitle, "Alpha one");
check(
  "centre sits inside the decade's spread",
  smart.view.center[0] >= -100 && smart.view.center[0] <= -90,
  String(smart.view.center),
);
check(
  "zoom is clamped to a populated landing",
  smart.view.zoom >= 3 && smart.view.zoom <= 7,
);
eq(
  "nothing published, no invented landing",
  deriveSmartDefault([], "2026-12-13"),
  null,
);
eq(
  "only future events, no landing",
  deriveSmartDefault(
    [loc("x", "X", [0, 0], [ev("x1", "Future", "2999-01-01")])],
    "2026-12-13",
  ),
  null,
);
const tie = deriveSmartDefault(
  [
    loc("p", "P", [0, 0], [ev("p1", "P event", "1901-01-01")]),
    loc("q", "Q", [20, 20], [ev("q1", "Q event", "1801-01-01")]),
  ],
  "2026-12-13",
)!;
eq("ties break to the earlier decade", tie.decadeLabel, "1800s");

console.log("real data invariants");
const data = JSON.parse(
  fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
) as HistoricalEventsData;
const real = deriveSmartDefault(data.locations, "2026-12-13");
check("real data yields a populated landing", real !== null);
if (real) {
  console.log(
    `       landing: ${real.decadeLabel} (${real.eventCount} events), ` +
      `${real.placeName}, "${real.eventTitle}" (${real.eventYearLabel}), ` +
      `centre ${real.view.center.map((n) => n.toFixed(2)).join(", ")} zoom ${real.view.zoom}`,
  );
  const publishedTitles = new Set(
    data.locations.flatMap((l) => l.events.map((e) => e.title)),
  );
  check(
    "representative event exists in published data",
    publishedTitles.has(real.eventTitle),
  );
  check(
    "top place exists in published data",
    data.locations.some((l) => l.name === real.placeName),
  );
}

console.log("storage key drift guard");
const storageSource = fs.readFileSync(
  path.resolve("app/map/utils/storage.ts"),
  "utf-8",
);
check(
  "MAP_VIEW_STORAGE_KEY still matches storage.ts VIEW_KEY",
  storageSource.includes(`"${MAP_VIEW_STORAGE_KEY}"`),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall onboarding checks passed");
