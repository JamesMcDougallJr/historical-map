// The visitor's access, fetched once per page load from /api/access.

import { useEffect, useState } from "react";

export interface Access {
  authEnabled: boolean;
  signedIn: boolean;
  fullAccess: boolean;
  email?: string;
}

/**
 * What the app did before login existed. Used when /api/access can't be read,
 * so a failed check never hides the map; the server still enforces access on
 * every data, import and write route.
 */
const OPEN: Access = { authEnabled: false, signedIn: false, fullAccess: true };

let pending: Promise<Access> | null = null;

export function fetchAccess(): Promise<Access> {
  pending ??= fetch("/api/access", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<Access>) : OPEN))
    .catch(() => OPEN);
  return pending;
}

/** null until the check returns. */
export function useAccess(): Access | null {
  const [access, setAccess] = useState<Access | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchAccess().then((result) => {
      if (!cancelled) setAccess(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return access;
}

/** Auth0 routes are full page loads (redirects), never client navigation. */
export function signInHref(returnTo: string): string {
  return `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}

export const SIGN_OUT_HREF = "/auth/logout";
