// Verifies plan 76 citable queries: canonicalisation, hashing, drift,
// citation text, and mint/verify against the real data/map-data.json
// through the file-backed store (no Postgres in this environment; the
// Postgres path shares the same record shape and is exercised only where
// POSTGRES_URL exists).
//
//   npm run citable-queries:verify
//
// The store path is redirected to a temp file before the module loads, so
// running this never writes citations into the repo's data directory.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hm-plan76-verify-"));
process.env["STORED_QUERIES_PATH"] = path.join(tmpDir, "stored-queries.json");
process.env["STORED_QUERY_DAILY_CAP"] = "3";
delete process.env["POSTGRES_URL"];

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
  }
}
function eq<T>(name: string, actual: T, expected: T): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

async function main(): Promise<void> {
  const spec = await import("../lib/citable-query-spec");
  const core = await import("../lib/citable-queries");
  const store = await import("../lib/stored-queries");

  console.log("canonicalisation: same question, same bytes");
  const a = spec.canonicalSpecJson({
    v: 1,
    kind: "search",
    filters: { q: "  Golden   Spike ", sourceIds: ["b", "a", "a"], fromYear: 1860 },
  });
  const b = spec.canonicalSpecJson({
    filters: { fromYear: 1860, sourceIds: ["a", "b"], q: "golden spike" },
    kind: "search",
    v: 1,
  });
  eq("key order, source order, q case/space canonicalise away", a, b);
  const bbox = spec.canonicalSpec({
    v: 1,
    kind: "map",
    filters: { bbox: [-112.123456789, 40.1, -111.9, 41.2] },
  });
  check(
    "bbox rounded to 5dp",
    bbox.kind === "map" && bbox.filters.bbox?.[0] === -112.12346,
    JSON.stringify(bbox),
  );

  console.log("validation rejects nonsense plainly");
  const rejects: Array<[string, unknown]> = [
    ["unknown kind", { v: 1, kind: "collection", filters: {} }],
    ["wrong version", { v: 2, kind: "map", filters: {} }],
    ["unknown field", { v: 1, kind: "map", filters: { significance: "A" } }],
    ["inverted years", { v: 1, kind: "map", filters: { fromYear: 1900, toYear: 1800 } }],
    ["inverted bbox", { v: 1, kind: "map", filters: { bbox: [-111, 40, -112, 41] } }],
    ["bbox off world", { v: 1, kind: "map", filters: { bbox: [-181, 40, -112, 41] } }],
    ["oversize q", { v: 1, kind: "search", filters: { q: "x".repeat(201) } }],
    ["descendants without group", { v: 1, kind: "map", filters: { includeDescendants: true } }],
    ["front-door href not site-relative", { v: 1, kind: "front-door", label: "x", href: "https://example.com", filters: {} }],
    ["nested compare", { v: 1, kind: "compare", left: {}, right: {}, extra: 1 }],
  ];
  for (const [name, input] of rejects) {
    let threw = false;
    try {
      spec.canonicalSpec(input);
    } catch (err) {
      threw = err instanceof spec.SpecError;
    }
    check(`rejects ${name}`, threw);
  }

  console.log("plain language");
  eq(
    "map view description",
    spec.describeSpec(spec.mapViewSpec({ fromYear: 1500, toYear: 1600 })),
    "Events, 1500-1600, all sources (map view)",
  );
  eq("BCE year formatting", spec.formatSpecYear(-43), "44 BCE");
  eq("1 BCE is astronomical 0", spec.formatSpecYear(0), "1 BCE");
  check(
    "compare description names both sides",
    spec
      .describeSpec(spec.compareSpec({ fromYear: 1840, toYear: 1850 }, { fromYear: 1890, toYear: 1900 }))
      .startsWith("Comparison: left,"),
  );

  console.log("identifiers");
  const ids = new Set(Array.from({ length: 500 }, () => core.mintQueryId()));
  eq("500 minted ids are unique", ids.size, 500);
  check("ids are 12-char base62", Array.from(ids).every((id) => core.isQueryId(id)));
  check("short id rejected", !core.isQueryId("abc123"));
  check("id with punctuation rejected", !core.isQueryId("abc12345678!"));

  console.log("hashing and drift (synthetic entries)");
  const entry = (eventId: string, version: string, date: string, title = eventId) => ({
    eventId,
    version,
    title,
    date,
    locationId: "loc",
    locationName: "Place",
  });
  const cited = [entry("e2", "v1", "1900-01-01"), entry("e1", "v1", "1850-01-01")];
  eq(
    "hash is order-independent",
    core.resultHash(cited),
    core.resultHash([...cited].reverse()),
  );
  check(
    "changed version changes hash",
    core.resultHash(cited) !==
      core.resultHash([entry("e1", "v2", "1850-01-01"), entry("e2", "v1", "1900-01-01")]),
  );
  const drift = core.diffEntries(cited, [
    entry("e1", "v2", "1850-01-01", "Corrected title"),
    entry("e3", "v1", "1950-01-01"),
  ]);
  eq("drift added", drift.added.map((e) => e.eventId).join(","), "e3");
  eq("drift removed", drift.removed.map((e) => e.eventId).join(","), "e2");
  eq("drift changed", drift.changed.map((c) => c.cited.eventId).join(","), "e1");
  eq("drift changed title carried", drift.changed[0]?.current.title, "Corrected title");
  check("identical sets report no drift", core.diffEntries(cited, cited).unchanged);

  console.log("mint and verify against real seed data");
  const data = JSON.parse(
    fs.readFileSync(path.resolve("data/map-data.json"), "utf-8"),
  ) as { version: string; locations: Array<{ events: unknown[] }> };
  const totalEvents = data.locations.reduce((n, l) => n + l.events.length, 0);
  console.log(`       seed data: ${totalEvents} events, version ${data.version}`);

  const urlFor = (id: string) => `https://example.test/q/${id}`;
  const viewSpec = spec.mapViewSpec({ fromYear: 1840, toYear: 1900 });
  const expected = await store.executeSpec(spec.canonicalSpec(viewSpec));
  check("real query returns events", expected.length > 0, `got ${expected.length}`);

  const first = await store.mintStoredQuery(viewSpec, "203.0.113.1", urlFor);
  eq("minted count matches execution", first.resultCount, expected.length);
  eq("minted hash matches execution", first.resultHash, core.resultHash(expected));
  eq("dataset version recorded honestly", first.dataVersion, data.version);
  check("executedAt is to the second", first.executedAt.endsWith(".000Z"));
  check("permalink id in citation", first.citation.chicago.includes(first.id));
  check("hash prefix in citation", first.citation.chicago.includes(first.resultHash.slice(0, 12)));
  check("full hash in BibTeX", first.citation.bibtex.includes(first.resultHash));
  check("five styles present", Object.values(first.citation).every((s) => s.length > 20));
  const csl = JSON.parse(first.citation.cslJson) as { URL: string; type: string };
  eq("CSL-JSON resolves at permalink", csl.URL, urlFor(first.id));

  const second = await store.mintStoredQuery(viewSpec, "203.0.113.2", urlFor);
  check("second mint of same question gets a new id", second.id !== first.id);
  eq("same store state, same hash", second.resultHash, first.resultHash);

  const fetched = await store.getStoredQuery(first.id);
  eq("stored query round-trips", fetched?.resultHash, first.resultHash);
  eq("unknown id is null", await store.getStoredQuery("ZZZZZZZZZZZZ"), null);
  eq("malformed id is null", await store.getStoredQuery("../etc/passwd"), null);

  const verification = await store.verifyStoredQuery(first);
  check("record integrity reproduces hash", verification.recordIntegrityOk);
  check("no drift against unchanged data", verification.drift.unchanged);
  eq("live count matches cited count", verification.currentEntries.length, first.resultCount);

  console.log("compare and front-door specs execute");
  const compare = await store.mintStoredQuery(
    spec.compareSpec({ fromYear: 1840, toYear: 1850 }, { fromYear: 1890, toYear: 1900 }),
    "203.0.113.3",
    urlFor,
  );
  check(
    "compare entries tagged by side",
    compare.entries.every((e) => e.side === "left" || e.side === "right") &&
      compare.entries.some((e) => e.side === "left") &&
      compare.entries.some((e) => e.side === "right"),
    JSON.stringify(compare.entries.map((e) => e.side)),
  );
  const frontDoor = await store.mintStoredQuery(
    spec.frontDoorSpec("1869", "/years/1869", { fromYear: 1869, toYear: 1869 }),
    "203.0.113.4",
    urlFor,
  );
  check("front-door query executes its filter", frontDoor.resultCount >= 1);

  const empty = await store.mintStoredQuery(
    spec.searchSpec({ q: "no such event zzz" }),
    "203.0.113.5",
    urlFor,
  );
  eq("empty result set mints honestly with count 0", empty.resultCount, 0);
  eq("empty hash is sha256 of empty string", empty.resultHash, core.resultHash([]));

  console.log("daily cap");
  const capIp = "203.0.113.99";
  for (let i = 0; i < 3; i++) {
    await store.mintStoredQuery(viewSpec, capIp, urlFor);
  }
  let capError: unknown = null;
  try {
    await store.mintStoredQuery(viewSpec, capIp, urlFor);
  } catch (err) {
    capError = err;
  }
  check("fourth mint over cap of 3 is refused", capError instanceof store.MintCapError);
  if (capError instanceof store.MintCapError) {
    check("cap message names the limit", capError.message.includes("3 stored queries"));
    check("cap message names reset time", capError.message.includes(capError.status.resetsAt));
  }
  const otherIp = await store.mintStoredQuery(viewSpec, "203.0.113.100", urlFor);
  check("cap is per-IP, other creators unaffected", otherIp.id.length === 12);

  console.log("immutability surface");
  const exported = Object.keys(store);
  check(
    "no update or delete function is exported",
    !exported.some((name) => /update|delete|remove|edit/i.test(name)),
    exported.join(","),
  );
  const rows = JSON.parse(
    fs.readFileSync(process.env["STORED_QUERIES_PATH"]!, "utf-8"),
  ) as Array<Record<string, unknown>>;
  check("every mint appended exactly one row", rows.length >= 9, `rows=${rows.length}`);
  check(
    "raw IP never stored",
    !JSON.stringify(rows).includes("203.0.113."),
  );

  console.log("tiers: a deployed preview without a database refuses to mint");
  const access = await store.citationAccess();
  check("local file store may mint", access.canMint && access.liveMatchesStore);
  process.env["VERCEL"] = "1";
  let refused: unknown = null;
  try {
    await store.mintStoredQuery(viewSpec, "203.0.113.200", urlFor);
  } catch (err) {
    refused = err;
  }
  delete process.env["VERCEL"];
  check(
    "Vercel without POSTGRES_URL refuses to mint",
    refused instanceof store.MintUnavailableError,
  );
  check(
    "refusal says a signed-in account is needed",
    refused instanceof Error && refused.message.includes("signed-in account"),
  );
  const pageSrc = fs.readFileSync("app/q/[id]/page.tsx", "utf-8");
  check(
    "landing page skips live results for a reader on another tier",
    pageSrc.includes("liveMatchesStore") && pageSrc.includes("record.entries"),
  );
  const mintRouteSrc = fs.readFileSync("app/api/q/route.ts", "utf-8");
  check(
    "mint route answers 403 sign_in_required",
    mintRouteSrc.includes("MintUnavailableError") && mintRouteSrc.includes("status: 403"),
  );
  const storeSrc = fs.readFileSync("lib/stored-queries.ts", "utf-8");
  check(
    "mint and compare follow the shared tier rule",
    storeSrc.includes('from "./storage-backend"'),
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nall citable-query checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
