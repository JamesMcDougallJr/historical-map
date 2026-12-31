import { NextRequest, NextResponse } from "next/server";
import { getAuth0 } from "./lib/auth/auth0";

// ---------------------------------------------------------------------------
// Bot filtering — block scanners/scrapers that self-identify via User-Agent
// ---------------------------------------------------------------------------
const BLOCKED_UA =
  /sqlmap|nikto|masscan|curl|wget|python-requests|go-http-client/i;

// ---------------------------------------------------------------------------
// In-memory sliding-window rate limiter
// Per-edge-isolate, not distributed. Stops sequential floods and naive abuse.
// For distributed DDoS protection, Vercel Firewall (Pro) is required.
// ---------------------------------------------------------------------------
interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

const RATE_LIMITS: Record<string, RateLimitConfig> = {
  "/api/parse-pdf": { maxRequests: 3, windowMs: 60_000 },
  "/api/parse": { maxRequests: 10, windowMs: 60_000 },
  // Plan 68 suggest endpoint: fires per typing pause, so the burst
  // allowance is higher than full search but still bounded per IP.
  "/api/search/suggest": { maxRequests: 120, windowMs: 60_000 },
  // Plan 71/43: the near radius query is cheap and a bot could walk the
  // map one circle at a time, so it gets its own per-IP limit. A reader
  // tapping Near me and changing radius a few times stays far under it.
  "/api/data/near": { maxRequests: 30, windowMs: 60_000 },
  // Plan 74 queued submissions: generous for a reconnect flush, tight
  // enough to stop a flood of the holding pen.
  "/api/offline-submissions": { maxRequests: 20, windowMs: 60_000 },
  // Citable-query minting burst limit (plan 76); the durable per-IP daily
  // cap lives in lib/stored-queries.ts, this only stops a fast loop.
  "/api/q": { maxRequests: 10, windowMs: 60_000 },
};

// Bounded map to prevent unbounded memory growth
const MAX_IPS = 5000;
const ipTimestamps = new Map<string, number[]>();

function isRateLimited(ip: string, path: string): boolean {
  const config = RATE_LIMITS[path];
  if (!config) return false;

  const now = Date.now();
  const key = `${ip}:${path}`;
  const timestamps = ipTimestamps.get(key) ?? [];

  // Slide window: drop timestamps older than windowMs
  const recent = timestamps.filter((t) => now - t < config.windowMs);

  if (recent.length >= config.maxRequests) return true;

  // Evict oldest entry if at capacity (bounded map)
  if (!ipTimestamps.has(key) && ipTimestamps.size >= MAX_IPS) {
    const oldestKey = ipTimestamps.keys().next().value;
    if (oldestKey) ipTimestamps.delete(oldestKey);
  }

  recent.push(now);
  ipTimestamps.set(key, recent);
  return false;
}

// ---------------------------------------------------------------------------
// CSP nonce generation
// ---------------------------------------------------------------------------
function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...Array.from(bytes)));
}

function buildCSP(nonce: string): string {
  const directives = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'", // Tailwind v4 + OL inject styles at runtime
    "font-src 'self'", // Geist is self-hosted
    "img-src 'self' data: blob: *", // Allmaps IIIF tiles are arbitrary URLs
    "connect-src 'self' *", // User-provided tile URLs, WMS, OHM, USGS, Allmaps
    "worker-src 'self' blob:", // OL/Allmaps use blob-URL Web Workers; 'self' is the plan 74 service worker
    "manifest-src 'self'", // Plan 74 PWA manifest; without this default-src 'none' blocks it
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests",
  ];
  return directives.join("; ");
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // 0. Auth0 login (only when configured). The SDK serves /auth/login,
  // /auth/callback, /auth/logout and /auth/profile itself; on every other
  // route it only refreshes the session cookie, which is carried onto our
  // response at the end.
  const auth0 = getAuth0();
  const authResponse = auth0 ? await auth0.middleware(request) : null;
  if (authResponse && pathname.startsWith("/auth/")) return authResponse;
  const isApiRoute = pathname.startsWith("/api/");

  // The MCP connector is spoken to by MCP clients and proxies (mcp-remote, the
  // Inspector) whose User-Agents look exactly like the ones we block below.
  const isMcpRoute =
    pathname === "/api/mcp" || pathname.startsWith("/api/mcp/");

  // 1. Bot filtering (API routes only)
  if (isApiRoute && !isMcpRoute) {
    const ua = request.headers.get("user-agent") ?? "";
    if (BLOCKED_UA.test(ua)) {
      return new NextResponse("Forbidden", { status: 403 });
    }
  }

  // 2. Rate limiting (API routes only)
  if (isApiRoute && RATE_LIMITS[pathname] !== undefined) {
    const forwarded = request.headers.get("x-forwarded-for");
    const firstForwarded = forwarded
      ? (forwarded.split(",")[0] ?? "").trim()
      : "";
    const ip =
      firstForwarded || request.headers.get("x-real-ip") || "127.0.0.1";

    if (isRateLimited(ip, pathname)) {
      // JSON, not plain text: the near-me and cite buttons read the body
      // with res.json(), so a plain-text 429 looked like a lost
      // connection instead of "slow down".
      return NextResponse.json(
        {
          error: "rate_limited",
          message: "Too many requests. Please wait a minute and try again.",
        },
        { status: 429, headers: { "Retry-After": "60" } },
      );
    }
  }

  // 3. CSP nonce — apply to all non-asset routes.
  // The nonce must go on the *request* headers, not just the response: server
  // components read it via headers().get("x-nonce") (see app/layout.tsx). With
  // it only on the response, the layout rendered nonce="" — leaving the inline
  // theme script unnonced (and so blocked by script-src) and producing a
  // hydration mismatch against the nonce Next injects from the CSP header.
  //
  // The CSP itself must go on the request headers too. Next stamps the nonce
  // onto its own inline scripts (the `self.__next_f.push(...)` payload that
  // hydrates the page) only when it finds it in the *request's*
  // Content-Security-Policy header. `next start` happens to copy middleware
  // response headers onto the request, so everything worked locally and in CI;
  // Vercel does not, so on the live site every inline Next script went out
  // without a nonce, the browser blocked them, and /map sat on "Loading
  // map..." forever. scripts/verify-csp-nonce.ts guards this.
  const nonce = generateNonce();
  const csp = buildCSP(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  response.headers.set("x-nonce", nonce);
  response.headers.set("Content-Security-Policy", csp);

  for (const cookie of authResponse?.headers.getSetCookie() ?? []) {
    response.headers.append("set-cookie", cookie);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
