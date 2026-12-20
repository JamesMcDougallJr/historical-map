// GET /api/v1/events/<id>/history/diff?from=<v1>&to=<v2> (plan 77):
// one field-by-field diff, computed at read time from the two version
// rows. Unchanged fields are omitted from the response, not sent as
// equal pairs. Version refs accept a version id or a per-event version
// number. Read-only, like the history list; no write endpoint exists.

import { NextResponse } from "next/server";
import { getEventVersion } from "../../../../../../../lib/event-history-store";
import {
  diffSnapshots,
  publicVersion,
} from "../../../../../../../lib/event-history";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const search = new URL(request.url).searchParams;
  const from = search.get("from");
  const to = search.get("to");
  if (!from || !to) {
    return NextResponse.json(
      {
        error: "missing_versions",
        message:
          "Pass both versions: ?from=<version-id>&to=<version-id>.",
      },
      { status: 400 },
    );
  }

  const fromVersion = await getEventVersion(id, from);
  const toVersion = await getEventVersion(id, to);
  if (!fromVersion || !toVersion) {
    return NextResponse.json(
      {
        error: "version_not_found",
        message: `No such version for event "${id}": ${!fromVersion ? from : to}.`,
      },
      { status: 404 },
    );
  }

  const diff = diffSnapshots(fromVersion.snapshot, toVersion.snapshot);
  return NextResponse.json({
    eventId: id,
    from: publicVersion(fromVersion),
    to: publicVersion(toVersion),
    changes: diff.changes,
  });
}
