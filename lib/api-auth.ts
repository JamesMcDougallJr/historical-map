// Access checks shared by the /api/data routes.

import type { NextRequest } from "next/server";
import { isAuthConfigured } from "./auth/config";

/**
 * Reads: the API key, when MAP_API_KEY is set. A missing key means "open",
 * which is what local dev and the same-origin map page rely on.
 */
export function checkApiKey(req: NextRequest): boolean {
  const key = process.env["MAP_API_KEY"];
  if (!key) return true; // no key configured → open
  return req.headers.get("x-api-key") === key;
}

/**
 * Writes: with login switched on, only full access (the API key or an
 * allowlisted user) may change data, even where MAP_API_KEY is unset.
 * Without login, the old API-key rule stands.
 */
export async function canWrite(req: NextRequest): Promise<boolean> {
  if (!isAuthConfigured()) return checkApiKey(req);
  const { requestHasFullAccess } = await import("./auth/access");
  return requestHasFullAccess(req);
}
