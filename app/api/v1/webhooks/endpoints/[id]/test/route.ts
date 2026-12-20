// On-demand test ping: a signed event.published marked test:true, so a
// consumer can verify its signature check before any real event flows.
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, requireOwner } from "@/lib/webhooks/http";
import { sendTestPing } from "@/lib/webhooks/service";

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
    const delivery = await sendTestPing(auth.ownerKeyId, id);
    return NextResponse.json({ delivery }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
