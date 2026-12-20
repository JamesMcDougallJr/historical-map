// Plan 72 endpoint management. Auth: bearer key (plan 59 stand-in, see
// lib/webhooks/service.ts). Creation returns the secret exactly once.
import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/cors";
import { errorResponse, jsonBody, requireOwner } from "@/lib/webhooks/http";
import { createEndpoint, listEndpoints } from "@/lib/webhooks/service";

export const OPTIONS = corsPreflight;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json({ endpoints: await listEndpoints(auth.ownerKeyId) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const auth = requireOwner(req);
  if ("response" in auth) return auth.response;
  try {
    const body = await jsonBody(req);
    const result = await createEndpoint(auth.ownerKeyId, body);
    return NextResponse.json(
      {
        endpoint: result.endpoint,
        // Shown once. Store it now; only its hash is kept server-side.
        secret: result.secret,
        matchedExistingEvents: result.matchedExistingEvents,
        coverageNote: result.coverageNote,
      },
      { status: 201 },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
