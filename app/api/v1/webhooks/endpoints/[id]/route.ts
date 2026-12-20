import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, jsonBody, requireOwner } from "@/lib/webhooks/http";
import { deleteEndpoint, updateEndpoint } from "@/lib/webhooks/service";

export const OPTIONS = corsPreflight;
export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    const { id } = await params;
    const body = await jsonBody(req);
    const endpoint = await updateEndpoint(auth.ownerKeyId, id, body);
    return NextResponse.json({ endpoint });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    const { id } = await params;
    const deleted = await deleteEndpoint(auth.ownerKeyId, id);
    return NextResponse.json({ deleted });
  } catch (err) {
    return errorResponse(err);
  }
}
