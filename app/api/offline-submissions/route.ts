// Plan 74 queued-submissions endpoint: the minimal honest slice until
// plans 39/53 (submissions) and 34 (review queue) exist.
//
// A submission counts as received only when it is actually stored. This
// route appends to data/offline-submissions.json on filesystems that
// allow it (local dev) and returns stored:true. Where the filesystem is
// read-only (serverless), it returns 501 stored:false and the client's
// outbox keeps the entry labelled waiting for connection. Nothing is
// ever acknowledged as sent when it was not stored, and nothing here
// publishes: a stored submission still needs the plan 34 review queue,
// which does not exist yet, so this file is a holding pen, not a queue
// anyone reviews. Rate limiting lives in middleware.ts.

import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { validateSubmission } from "@/lib/offline";

const STORE_PATH =
  process.env["OFFLINE_SUBMISSIONS_PATH"] ??
  path.resolve("data/offline-submissions.json");

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { id?: unknown; type?: unknown; text?: unknown; subjectRef?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { stored: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const type = typeof body.type === "string" ? body.type : "";
  const text = typeof body.text === "string" ? body.text : "";
  const subjectRef =
    typeof body.subjectRef === "string" ? body.subjectRef : undefined;
  const invalid = validateSubmission({
    type,
    text,
    ...(subjectRef !== undefined ? { subjectRef } : {}),
  });
  if (invalid) {
    return NextResponse.json({ stored: false, error: invalid }, { status: 400 });
  }

  const record = {
    id: typeof body.id === "string" ? body.id : crypto.randomUUID(),
    type,
    text,
    ...(subjectRef !== undefined ? { subjectRef } : {}),
    receivedAt: new Date().toISOString(),
  };

  try {
    let existing: unknown[] = [];
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8")) as unknown;
      if (Array.isArray(parsed)) existing = parsed;
    } catch {
      existing = [];
    }
    // Idempotent on the client-generated id: a retry after a lost
    // response must not duplicate the submission.
    const already = existing.some(
      (r) =>
        typeof r === "object" &&
        r !== null &&
        (r as { id?: unknown }).id === record.id,
    );
    if (!already) {
      existing.push(record);
      const tmp = STORE_PATH + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(existing, null, 2), "utf-8");
      fs.renameSync(tmp, STORE_PATH);
    }
    return NextResponse.json({ stored: true, id: record.id }, { status: 202 });
  } catch {
    return NextResponse.json(
      {
        stored: false,
        error:
          "Submission storage is not available on this deployment yet " +
          "(plans 39/53/34). Keep it in your outbox.",
      },
      { status: 501 },
    );
  }
}
