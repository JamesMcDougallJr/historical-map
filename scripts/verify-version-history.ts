// Verifies plan 77 event version history: version recording through the
// storage layer, diff computation, coalescing, pagination, and seed
// honesty (the curated seed events have no recorded versions and none
// are fabricated for them).
//
//   npm run version-history:verify
//
// Runs against a temp data file and temp version sidecar; the real
// data/map-data.json is read only to check the seed invariant. No
// database: the Postgres path shares the same store contract but is not
// exercised here.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

async function main(): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hm-version-history-"));
  process.env["MAP_DATA_PATH"] = path.join(tmp, "map-data.json");
  process.env["EVENT_VERSIONS_PATH"] = path.join(tmp, "event-versions.json");
  delete process.env["POSTGRES_URL"];
  fs.writeFileSync(
    process.env["MAP_DATA_PATH"],
    JSON.stringify({ version: "1.0.0", lastUpdated: "", locations: [] }),
  );

  // Imported after the env is set: server-storage fixes its data path at
  // module load.
  const storage = await import("../lib/server-storage");
  const store = await import("../lib/event-history-store");
  const history = await import("../lib/event-history");

  console.log("version recording through the storage layer");
  await storage.upsertLocation({
    id: "testville",
    name: "Testville",
    coordinates: [-111.9, 40.7],
    events: [],
  });
  await storage.addEventsToLocation("testville", [
    {
      id: "evt-1",
      title: "Founding of Testville",
      date: "1850-01-01",
      datePrecision: "year",
      description: "Settlers arrive.",
      tags: ["settlement"],
      source: "County history, p. 4",
      sourceId: "county",
    },
  ]);
  let page = await store.listEventVersions("evt-1");
  check("create records one version", page.versions.length === 1);
  check(
    "first version is first-publish with a reason",
    page.versions[0]?.changeClass === "first-publish" &&
      (page.versions[0]?.reason.length ?? 0) > 0,
  );
  check(
    "first version number is 1, no previous",
    page.versions[0]?.versionNumber === 1 &&
      page.versions[0]?.previousVersionId === null,
  );

  await storage.updateEvent("testville", "evt-1", {
    date: "1851-06-15",
    datePrecision: "day",
    tags: ["settlement", "railroad"],
  });
  page = await store.listEventVersions("evt-1");
  check("update records a second version", page.versions.length === 2);
  check(
    "list is newest first",
    page.versions[0]?.versionNumber === 2 &&
      page.versions[1]?.versionNumber === 1,
  );
  check(
    "correction names the fields touched",
    page.versions[0]?.changeClass === "correction" &&
      page.versions[0].fieldsTouched.includes("date") &&
      page.versions[0].fieldsTouched.includes("tags"),
  );
  check(
    "previous version link is set",
    page.versions[0]?.previousVersionId === page.versions[1]?.id,
  );

  await storage.updateEvent("testville", "evt-1", { title: "Founding of Testville" });
  page = await store.listEventVersions("evt-1");
  check("no-op update records nothing", page.versions.length === 2);

  let rejected = false;
  try {
    await storage.updateEvent(
      "testville",
      "evt-1",
      { title: "Should not stick" },
      { reason: "   " },
    );
  } catch {
    rejected = true;
  }
  const afterReject = await storage.getEventWithLocation("evt-1");
  check("blank reason is rejected before mutation", rejected);
  check(
    "rejected write left the event unchanged",
    afterReject?.event.title === "Founding of Testville",
  );

  await storage.updateEvent(
    "testville",
    "evt-1",
    { description: "Settlers arrive by wagon." },
    {
      changeClass: "source-update",
      reason: "County history second edition adds the wagon detail.",
      origin: "run-42",
    },
  );
  page = await store.listEventVersions("evt-1");
  check(
    "caller-supplied class and reason are kept",
    page.versions[0]?.changeClass === "source-update" &&
      page.versions[0].reason.includes("second edition"),
  );
  check(
    "public projection strips origin and snapshot",
    !("origin" in history.publicVersion(page.versions[0]!)) &&
      !("snapshot" in history.publicVersion(page.versions[0]!)),
  );

  console.log("diff computation");
  const v1 = await store.getEventVersion("evt-1", "1");
  const v2 = await store.getEventVersion("evt-1", "2");
  check("version lookup by number works", Boolean(v1 && v2));
  const diff = history.diffSnapshots(v1!.snapshot, v2!.snapshot);
  const dateChange = diff.changes.find((c) => c.field === "date");
  check(
    "date diff shows was and now with precision",
    Boolean(
      dateChange?.before?.includes("1850") &&
        dateChange.before.includes("year precision") &&
        dateChange.after?.includes("June 15, 1851"),
    ),
    JSON.stringify(dateChange),
  );
  const tagChange = diff.changes.find((c) => c.field === "tags");
  check(
    "tag diff lists added and removed",
    tagChange?.added?.join() === "railroad" &&
      tagChange.removed?.length === 0,
  );
  check(
    "unchanged fields are separate, in detail-page order",
    diff.unchanged[0]?.field === "title" &&
      diff.changes.every((c) => c.field !== "title"),
  );
  const selfDiff = history.diffSnapshots(v2!.snapshot, v2!.snapshot);
  check("diff of a version with itself is empty", selfDiff.changes.length === 0);

  console.log("place changes and tombstones");
  await storage.updateLocation("testville", { name: "Testville, Utah" });
  page = await store.listEventVersions("evt-1");
  check(
    "renaming a location versions its events as a place change",
    page.versions[0]?.fieldsTouched.join() === "place",
  );
  const countBeforeDelete = page.versions.length;
  await storage.deleteEvent("testville", "evt-1", {
    reason: "Duplicate of the county founding entry.",
  });
  page = await store.listEventVersions("evt-1");
  check(
    "delete records a tombstone and history survives",
    page.versions.length === countBeforeDelete + 1 &&
      page.versions[0]?.changeClass === "tombstone" &&
      page.versions[0].snapshot.event.title === "Founding of Testville",
  );
  check(
    "event itself is gone",
    (await storage.getEventWithLocation("evt-1")) === null,
  );

  console.log("coalescing and pagination");
  const base = page.versions[0]!;
  const burst = [0, 1, 2].map((i) => ({
    ...base,
    id: `burst-${i}`,
    versionNumber: 10 + i,
    changeClass: "source-update" as const,
    origin: "run-99",
    publishedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  }));
  const grouped = history.coalesceVersions([...burst].reverse());
  check(
    "same-run re-publishes inside the settle window group into one entry",
    grouped.length === 1 && grouped[0]?.versions.length === 3,
  );
  const ungrouped = history.coalesceVersions(
    burst.map((v, i) => ({ ...v, origin: `run-${i}` })).reverse(),
  );
  check("different runs do not group", ungrouped.length === 3);
  const noOrigin = history.coalesceVersions(
    burst.map((v) => ({ ...v, origin: undefined })).reverse(),
  );
  check("versions without an origin never group", noOrigin.length === 3);

  for (let i = 0; i < 25; i += 1) {
    await store.recordEventVersion({
      eventId: "evt-many",
      snapshot: base.snapshot,
      changeClass: i === 0 ? "first-publish" : "re-publish",
      reason: `Publish ${i + 1}.`,
      fieldsTouched: [],
    });
  }
  const firstPage = await store.listEventVersions("evt-many");
  check(
    "history paginates at 20 with a cursor",
    firstPage.versions.length === 20 && firstPage.nextBefore !== null,
  );
  const secondPage = await store.listEventVersions("evt-many", {
    before: firstPage.nextBefore ?? undefined,
  });
  check(
    "cursor page returns the older remainder",
    secondPage.versions.length === 5 && secondPage.nextBefore === null,
  );

  console.log("seed honesty");
  const seed = JSON.parse(
    fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
  ) as { locations: Array<{ events: Array<{ id: string }> }> };
  const seedIds = seed.locations.flatMap((l) => l.events.map((e) => e.id));
  check("seed file still holds its events", seedIds.length > 0, `${seedIds.length}`);
  let fabricated = 0;
  for (const seedId of seedIds) {
    const seedPage = await store.listEventVersions(seedId);
    if (seedPage.versions.length > 0) fabricated += 1;
  }
  check(
    "no seed event has a fabricated version in a fresh store",
    fabricated === 0,
  );
  check(
    "no version sidecar is shipped next to the seed file",
    !fs.existsSync(path.resolve("data/event-versions.json")),
  );
  const unknown = await store.listEventVersions("no-such-event");
  check("unknown event history is empty, not an error", unknown.versions.length === 0);

  fs.rmSync(tmp, { recursive: true, force: true });
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll version-history checks passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
