// Who may use the real database and the heavy features.
//
// Everyone gets the preview data (data/map-data.json). The live database, live
// tiles, document import and every write need "full access", which is:
//   - always, when login isn't configured (local dev, CI, scripts), or
//   - a request carrying the MAP_API_KEY (the admin app and ingest service), or
//   - a signed-in user whose verified email is in ALLOWED_EMAILS.

import type { NextRequest } from "next/server";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { getAuth0 } from "./auth0";
import { isAuthConfigured, isEmailAllowed } from "./config";

export interface Access {
  /** Whether login is switched on for this deploy. */
  authEnabled: boolean;
  signedIn: boolean;
  /** May use the database, live tiles, import and writes. */
  fullAccess: boolean;
  /** The signed-in user's email, shown back to them in the menu. */
  email?: string;
}

const OPEN: Access = { authEnabled: false, signedIn: false, fullAccess: true };

/** The current user's access, from their session cookie. */
export async function getAccess(req?: NextRequest): Promise<Access> {
  const auth0 = getAuth0();
  if (!auth0) return OPEN;

  const session = req ? await auth0.getSession(req) : await auth0.getSession();
  if (!session) {
    return { authEnabled: true, signedIn: false, fullAccess: false };
  }

  const { email, email_verified: emailVerified } = session.user;
  return {
    authEnabled: true,
    signedIn: true,
    fullAccess: isEmailAllowed(email, emailVerified),
    ...(email ? { email } : {}),
  };
}

function hasValidApiKey(apiKey: string | null): boolean {
  const key = process.env["MAP_API_KEY"];
  return Boolean(key) && apiKey === key;
}

/** Full access for a route handler that has its request in hand. */
export async function requestHasFullAccess(req: NextRequest): Promise<boolean> {
  if (!isAuthConfigured()) return true;
  if (hasValidApiKey(req.headers.get("x-api-key"))) return true;
  return (await getAccess(req)).fullAccess;
}

/**
 * Full access for code that has no request object, like server-storage.
 *
 * Outside a request there is no user to gate. A script (the stdio MCP server,
 * seed scripts) keeps using POSTGRES_URL as before. A Next build does not:
 * what it prerenders (generateStaticParams, static pages, the sitemaps) is
 * served to everyone, so it gets the preview data, never the database.
 *
 * Next signals "this page must render per request" by throwing from
 * headers() during a prerender. That signal is rethrown, so the page
 * becomes dynamic and each visitor's own access decides, instead of the
 * build baking full-access data into a public page.
 */
export async function currentRequestHasFullAccess(): Promise<boolean> {
  if (!isAuthConfigured()) return true;

  let requestHeaders: Headers;
  try {
    requestHeaders = await headers();
  } catch (error) {
    unstable_rethrow(error);
    return process.env["NEXT_PHASE"] !== "phase-production-build";
  }

  if (hasValidApiKey(requestHeaders.get("x-api-key"))) return true;
  return (await getAccess()).fullAccess;
}
