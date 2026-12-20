// GET /api/v1/events/<id>: the current public record for one event. This is
// the link plan 72 webhook payloads point at ("fetch the record, do not
// trust the push"), built as the minimal plan 59 read slice. Open and
// read-only like /api/v1/years/<year>; plan 59 keys are not built yet.
// Link-only sources (Britannica, plan 33) return date + identifier + link
// fields only, never description prose.
import { NextResponse } from "next/server";
import { readData } from "@/lib/server-storage";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const data = await readData();
  for (const location of data.locations) {
    const event = location.events.find((e) => e.id === id);
    if (!event) continue;
    const linkOnly = /britannica/i.test(event.sourceId ?? event.source ?? "");
    if (linkOnly) {
      return NextResponse.json({
        id: event.id,
        date: event.date,
        sourceId: event.sourceId ?? null,
        linkOnly: true,
        source: event.source ?? null,
      });
    }
    return NextResponse.json({
      id: event.id,
      title: event.title,
      date: event.date,
      datePrecision: event.datePrecision ?? "day",
      dateText: event.dateText ?? null,
      description: event.description,
      location: {
        id: location.id,
        name: location.name,
        coordinates: location.coordinates,
      },
      source: event.source ?? null,
      sourceId: event.sourceId ?? null,
      tags: event.tags ?? [],
    });
  }
  return NextResponse.json(
    { error: "event_not_found", message: `No published event with id "${id}". It may have been merged or tombstoned.` },
    { status: 404 },
  );
}
