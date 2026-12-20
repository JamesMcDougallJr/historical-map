// Manual DLQ replay, within 15 days of dead-lettering. Same delivery id.
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, requireOwner } from "@/lib/webhooks/http";
import { replayDelivery } from "@/lib/webhooks/service";

export const OPTIONS = corsPreflight;
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    const { id } = await params;
    const delivery = await replayDelivery(auth.ownerKeyId, id);
    return NextResponse.json({ delivery }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
