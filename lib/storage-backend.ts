// Which backend a storage call uses, shared by lib/server-storage.ts and
// lib/event-history-store.ts so the two can never disagree about a request.
//
// Postgres only for full access once login is switched on: everyone else gets
// the preview data from the JSON file, so the database (and its bill) only
// serves signed-in, allowlisted users and API-key callers. See lib/auth/access.ts.

import { isAuthConfigured } from "./auth/config";

export async function usePostgres(): Promise<boolean> {
  if (!process.env["POSTGRES_URL"]) return false;
  if (!isAuthConfigured()) return true;
  // Loaded lazily so the stdio MCP server and scripts never import next/headers.
  const { currentRequestHasFullAccess } = await import("./auth/access");
  return currentRequestHasFullAccess();
}
