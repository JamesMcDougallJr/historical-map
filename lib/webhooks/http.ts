// Shared HTTP plumbing for the plan 72 management routes: auth, the 501
// when no key is configured, rate limiting, and error shape.

import { NextRequest, NextResponse } from "next/server";
import {
  checkManagementRate,
  ownerForKey,
  webhooksConfigured,
  WebhookError,
} from "./service";

export function requireOwner(
  req: NextRequest,
): { ownerKeyId: string } | { response: NextResponse } {
  if (!webhooksConfigured()) {
    return {
      response: NextResponse.json(
        {
          error: "webhooks_not_configured",
          message:
            "Webhook management is disabled until WEBHOOK_API_KEYS (or MAP_API_KEY) is set. Plan 59 API keys will replace this.",
        },
        { status: 501 },
      ),
    };
  }
  const auth = req.headers.get("authorization");
  const presented =
    auth?.toLowerCase().startsWith("bearer ")
      ? auth.slice(7).trim()
      : req.headers.get("x-api-key");
  const ownerKeyId = ownerForKey(presented);
  if (!ownerKeyId) {
    return {
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    };
  }
  if (!checkManagementRate(ownerKeyId)) {
    return {
      response: NextResponse.json(
        { error: "rate_limited", message: "60 management calls per minute per key." },
        { status: 429 },
      ),
    };
  }
  return { ownerKeyId };
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof WebhookError)
    return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("webhook route failed", err);
  return NextResponse.json({ error: "internal_error" }, { status: 500 });
}

export async function jsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = (await req.json()) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body))
      return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new WebhookError("request body must be a JSON object", 400);
}
