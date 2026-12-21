// GET /api/v1/events/<id>/history (plan 77): the version list for one
// event, newest first, paginated at 20 with a ?before=<version-id>
// cursor. Plan 77 names this /v1/events/<id>/history; it lives under
// /api/v1 like the plan 66 years endpoint, the only v1 surface that
// exists. Plan 59 keys and plan 43 limits are not built yet, so this
// serves open and read-only like the other public read routes; the
// middleware bot filter already applies. There is no history-write
// endpoint: versions are written only by the publish path in
// lib/server-storage.ts.
//
// An event with no recorded versions (seed, bulk import) returns an
// empty list with recordedHistory: false. That is the honest answer;
// no backdated first version is invented. A removed event keeps its
// history here with exists: false. Internal fields (pipeline origin,
// full snapshot) never appear; see publicVersion().

import { NextResponse } from "next/server";
import { getEventWithLocation } from "../../../../../../lib/server-storage";
import { listEventVersions } from "../../../../../../lib/event-history-store";
import { publicVersion } from "../../../../../../lib/event-history";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const before =
    new URL(request.url).searchParams.get("before") ?? undefined;

  const current = await getEventWithLocation(id);
  const page = await listEventVersions(id, { before, limit: 20 });
  if (!current && page.versions.length === 0 && !before) {
    return NextResponse.json(
      { error: "event_not_found", message: `No event with id "${id}".` },
      { status: 404 },
    );
  }

  return NextResponse.json({
    event: {
      id,
      title:
        current?.event.title ??
        page.versions[0]?.snapshot.event.title ??
        null,
      exists: Boolean(current),
      href: `/events/${id}`,
      historyHref: `/events/${id}/history`,
    },
    recordedHistory: page.versions.length > 0 || Boolean(before),
    versions: page.versions.map(publicVersion),
    nextBefore: page.nextBefore,
  });
}
