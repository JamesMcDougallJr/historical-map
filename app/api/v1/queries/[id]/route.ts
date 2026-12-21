// GET /api/v1/queries/<id> (plan 76; the plan text says /v1/queries/<id>,
// served under /api/v1 like plan 66's years endpoint until plan 59 settles
// the public API mount): the stored record, machine-readable, for a
// reference manager or a paper's reproducibility appendix.
//
// The API reads, it does not mint: POST here is a plain 405 pointing at
// the human-click path. Plan 59 keys are not built yet, so this serves
// open and read-only like the other public read routes; ids are
// unguessable and unlisted, and middleware rate limits apply.

import { NextResponse } from "next/server";
import { describeSpec } from "../../../../../lib/citable-query-spec";
import {
  citationAccess,
  getStoredQuery,
  verifyStoredQuery,
} from "../../../../../lib/stored-queries";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const record = await getStoredQuery(id);
  if (!record) {
    return NextResponse.json(
      {
        error: "not_found",
        message: `No stored query with id "${id}". Stored queries are never deleted, so check the id for a copying error.`,
      },
      { status: 404 },
    );
  }

  const url = new URL(request.url);
  const body: Record<string, unknown> = {
    id: record.id,
    url: `${url.origin}/q/${record.id}`,
    description: describeSpec(record.spec),
    query: record.spec,
    queryJson: record.queryJson,
    executedAt: record.executedAt,
    resultHash: record.resultHash,
    resultCount: record.resultCount,
    entries: record.entries,
    citation: record.citation,
    dataVersion: record.dataVersion,
    dataLastUpdated: record.dataLastUpdated,
  };

  // ?verify=1 adds the live drift report. As-of re-execution against
  // version rows is not claimed until plan 37/77 lands; recordIntegrityOk
  // is the stored-record hash check, labelled as what it is.
  const wantsVerify = url.searchParams.get("verify") === "1";
  if (wantsVerify && !(await citationAccess()).liveMatchesStore) {
    body["verification"] = {
      unavailable: "sign_in_required",
      message:
        "Verifying re-runs this question against the full dataset, which comes with a signed-in account or an API key.",
    };
  } else if (wantsVerify) {
    const verification = await verifyStoredQuery(record);
    body["verification"] = {
      verifiedAt: verification.verifiedAt,
      recordIntegrityOk: verification.recordIntegrityOk,
      asOfReexecution: "unavailable: replay from plan 77 version rows is not wired yet (TODO 2026-12-21)",
      drift: {
        unchanged: verification.drift.unchanged,
        added: verification.drift.added,
        removed: verification.drift.removed,
        changed: verification.drift.changed,
      },
      currentCount: verification.currentEntries.length,
    };
  }

  return NextResponse.json(body);
}

export async function POST(): Promise<NextResponse> {
  return NextResponse.json(
    {
      error: "minting_not_available_via_api",
      message:
        "Stored queries are minted by a human click on \"Cite this view\" " +
        "in the map, search, or compare view, not through the API.",
    },
    { status: 405, headers: { Allow: "GET" } },
  );
}
