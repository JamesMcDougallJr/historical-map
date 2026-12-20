import { NextRequest, NextResponse } from "next/server";
import * as storage from "@/lib/server-storage";
import { generateLocationId } from "@/app/map/utils/storage";
import { corsPreflight } from "@/lib/cors";
import type { HistoricalLocation } from "@/app/map/types";
import { checkApiKey, canWrite } from "@/lib/api-auth";

export const OPTIONS = corsPreflight;

export async function GET(req: NextRequest) {
  if (!checkApiKey(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const locations = await storage.getLocations();
  const data = await storage.readData();
  return NextResponse.json({ locations, lastUpdated: data.lastUpdated });
}

export async function POST(req: NextRequest) {
  if (!(await canWrite(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as Partial<HistoricalLocation> & {
      name: string;
      coordinates: [number, number];
    };

    if (!body.name || !body.coordinates) {
      return NextResponse.json(
        { error: "name and coordinates required" },
        { status: 400 },
      );
    }

    const location: HistoricalLocation = {
      id: body.id ?? generateLocationId(body.name),
      name: body.name,
      coordinates: body.coordinates,
      events: body.events ?? [],
    };

    await storage.upsertLocation(location);
    return NextResponse.json({ location }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }
}
