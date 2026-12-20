// Secret rotation with 24h dual validity: deliveries carry both v1
// signatures during the window. New secret is shown once.
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, requireOwner } from "@/lib/webhooks/http";
import { rotateSecret } from "@/lib/webhooks/service";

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
    const result = await rotateSecret(auth.ownerKeyId, id);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
