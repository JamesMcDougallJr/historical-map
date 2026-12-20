import { NextRequest, NextResponse } from "next/server";
import * as storage from "@/lib/server-storage";
import { generateEventId } from "@/app/map/utils/storage";
import { corsPreflight } from "@/lib/cors";
import { recordChangeSafe } from "@/lib/webhooks/service";
import type { HistoricalEvent } from "@/app/map/types";

export const OPTIONS = corsPreflight;

function checkApiKey(req: NextRequest): boolean {
  const key = process.env["MAP_API_KEY"];
  if (!key) return true;
  return req.headers.get("x-api-key") === key;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!checkApiKey(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!(await storage.getLocation(id))) {
    return NextResponse.json({ error: "Location not found" }, { status: 404 });
  }

  try {
    const body = (await req.json()) as Partial<HistoricalEvent> & {
      title: string;
      date: string;
      description: string;
    };

    if (!body.title || !body.date || !body.description) {
      return NextResponse.json(
        { error: "title, date, and description required" },
        { status: 400 },
      );
    }

    const event: HistoricalEvent = {
      id: body.id ?? generateEventId(),
      title: body.title,
      date: body.date,
      description: body.description,
      source: body.source,
      tags: body.tags,
      imageUrl: body.imageUrl,
      datePrecision: body.datePrecision,
      dateText: body.dateText,
      sourceId: body.sourceId,
    };

    const location = await storage.addEventsToLocation(id, [event]);
    // Plan 72: a newly added event is a publish. Seed data never goes
    // through this route, so seeds are never announced as new.
    recordChangeSafe({
      type: "event.published",
      eventId: event.id,
      changedFields: ["title", "date", "description"],
      snapshot: {
        date: event.date,
        locationId: id,
        coordinates: location?.coordinates,
        sourceId: event.sourceId,
      },
    });
    return NextResponse.json({ location }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }
}
