// Retry driver. Plan 34 BullMQ workers are not built, so a cron hits this
// to attempt due retries and sweep the five-day disable policy. Auth is
// WEBHOOK_CRON_SECRET when set, otherwise any valid management key.
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, requireOwner } from "@/lib/webhooks/http";
import { runDueDeliveries } from "@/lib/webhooks/service";

export const OPTIONS = corsPreflight;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cronSecret = process.env["WEBHOOK_CRON_SECRET"];
  if (cronSecret) {
    const presented =
      req.headers.get("x-cron-secret") ??
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (presented !== cronSecret)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  } else {
    const auth = requireOwner(req);
    if ("response" in auth) return auth.response;
  }
  try {
    const result = await runDueDeliveries();
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
