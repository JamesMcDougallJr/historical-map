// POST /api/q (plan 76): the human-click minting path for citable
// queries. This is deliberately not under /v1: the public read API reads
// stored queries, it never mints them (an API that mints identifiers on
// demand is a spam vector, plan 43). Minting is capped per IP per day in
// lib/stored-queries.ts, with a burst limit in middleware.ts on top.
//
// There is no GET here: stored queries are unlisted (open question 139
// defaults to link-only), so there is no registry to enumerate.

import { NextRequest, NextResponse } from "next/server";
import { SpecError } from "../../../lib/citable-query-spec";
import {
  MintCapError,
  MintUnavailableError,
  mintStoredQuery,
} from "../../../lib/stored-queries";

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded ? (forwarded.split(",")[0] ?? "").trim() : "";
  return first || req.headers.get("x-real-ip") || "127.0.0.1";
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json", message: "Request body must be JSON." },
      { status: 400 },
    );
  }
  const spec =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)["spec"]
      : undefined;
  if (spec === undefined) {
    return NextResponse.json(
      { error: "missing_spec", message: "Body must be { spec: ... }." },
      { status: 400 },
    );
  }

  try {
    const record = await mintStoredQuery(
      spec,
      clientIp(req),
      (id) => `${req.nextUrl.origin}/q/${id}`,
    );
    return NextResponse.json(
      {
        id: record.id,
        url: `${req.nextUrl.origin}/q/${record.id}`,
        spec: record.spec,
        executedAt: record.executedAt,
        resultCount: record.resultCount,
        resultHash: record.resultHash,
        dataVersion: record.dataVersion,
        citation: record.citation,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof MintCapError) {
      return NextResponse.json(
        {
          error: "daily_cap_reached",
          message: err.message,
          limit: err.status.limit,
          resetsAt: err.status.resetsAt,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(
              Math.max(
                1,
                Math.ceil(
                  (new Date(err.status.resetsAt).getTime() - Date.now()) / 1000,
                ),
              ),
            ),
          },
        },
      );
    }
    if (err instanceof MintUnavailableError) {
      return NextResponse.json(
        { error: "sign_in_required", message: err.message },
        { status: 403 },
      );
    }
    if (err instanceof SpecError) {
      return NextResponse.json(
        { error: "invalid_spec", message: err.message },
        { status: 400 },
      );
    }
    throw err;
  }
}
