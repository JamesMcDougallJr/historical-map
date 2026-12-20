// The Auth0 client, created on first use and only when login is configured.
//
// Constructing Auth0Client with settings missing logs a warning on every cold
// start, so local dev and CI (which run without a tenant) never build one.
//
// Routes the SDK mounts through middleware: /auth/login, /auth/logout,
// /auth/callback, /auth/profile. APP_BASE_URL is optional: without it the SDK
// takes the base URL from each request, which keeps Vercel preview URLs
// working; set it in production to pin the callback to the real domain.

import { Auth0Client } from "@auth0/nextjs-auth0/server";
import { isAuthConfigured } from "./config";

let client: Auth0Client | null = null;

export function getAuth0(): Auth0Client | null {
  if (!isAuthConfigured()) return null;
  client ??= new Auth0Client({
    // Keep the session to what the access check needs.
    authorizationParameters: { scope: "openid profile email" },
  });
  return client;
}
