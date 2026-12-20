// Delivery log for the caller's endpoints: every attempt's state, status,
// latency, and retry schedule. Retained until the endpoint is deleted
// (plan 72's 90-day retention sweep is not built; see docs/webhooks.md).
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, requireOwner } from "@/lib/webhooks/http";
import { listDeliveries } from "@/lib/webhooks/service";
import type { DeliveryState } from "@/lib/webhooks/core";

export const OPTIONS = corsPreflight;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    const params = req.nextUrl.searchParams;
    const stateParam = params.get("state");
    const state =
      stateParam === "pending" || stateParam === "delivered" || stateParam === "dead"
        ? (stateParam as DeliveryState)
        : undefined;
    const limitParam = Number(params.get("limit"));
    const deliveries = await listDeliveries(auth.ownerKeyId, {
      endpointId: params.get("endpointId") ?? undefined,
      state,
      limit: Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 100,
    });
    return NextResponse.json({ deliveries });
  } catch (err) {
    return errorResponse(err);
  }
}
