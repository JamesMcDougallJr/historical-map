// /new/random (plan 73, "Surprise me", decided Dec 6 2026): redirect to a
// uniformly random published event. Band-weighted picking (question 131)
// waits on plan 46 bands, which do not exist yet; uniform is the honest
// slice. The target is the event's year page until plan 38 detail pages
// exist. Never cached — a cached redirect would stop being a surprise.

import { NextResponse } from "next/server";
import { readData } from "../../../lib/server-storage";
import { eventHref, pickRandomEvent } from "../../../lib/whats-new";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const data = await readData();
  const pick = pickRandomEvent(data.locations, Math.random);
  const target = pick ? eventHref(pick.event) : "/new";
  const response = NextResponse.redirect(new URL(target, request.url), 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
