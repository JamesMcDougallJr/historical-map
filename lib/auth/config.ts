// Login settings, read straight from the environment.
//
// Kept free of imports on purpose: server-storage asks `isAuthConfigured()` on
// every call, including from the stdio MCP server and scripts that never load
// Next.js, so this file must not pull in the Auth0 SDK or `next/headers`.
//
// Login is off unless all four Auth0 settings are present. With it off, every
// request keeps today's behaviour (Postgres whenever POSTGRES_URL is set), so
// local dev and CI need no Auth0 tenant.

const REQUIRED = [
  "AUTH0_DOMAIN",
  "AUTH0_CLIENT_ID",
  "AUTH0_CLIENT_SECRET",
  "AUTH0_SECRET",
] as const;

export function isAuthConfigured(): boolean {
  return REQUIRED.every((name) => Boolean(process.env[name]));
}

/**
 * The emails allowed past the login gate, from ALLOWED_EMAILS
 * (comma-separated). Never committed: the list lives only in the deploy's
 * environment.
 */
export function allowedEmails(): Set<string> {
  return new Set(
    (process.env["ALLOWED_EMAILS"] ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Only a verified address counts. Auth0's database connection lets anyone sign
 * up with any address and leaves it unverified until they click the link, so
 * trusting an unverified claim would let a stranger register with an allowed
 * address and walk straight in.
 */
export function isEmailAllowed(
  email: string | null | undefined,
  emailVerified: unknown,
): boolean {
  if (!email || emailVerified !== true) return false;
  return allowedEmails().has(email.trim().toLowerCase());
}
