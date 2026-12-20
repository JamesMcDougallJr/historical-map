// Compiles every route the suite touches before the first test runs.
//
// Both apps run under `next dev`, which compiles a page or API route the first
// time it is requested. On a busy CI runner (Postgres, Redis, the S3 mock,
// Martin, two dev servers and Chromium on a few vCPUs) that first compile can
// take longer than a test's 5s expect timeout, so whichever test happens to hit
// a route first fails, and its retries can fail too while the compile is still
// running. That is the flake behind main's intermittent red runs on
// docs-only commits (Dec 10, 11 and 19 2026): the admin location, event and
// sequence specs failed on "element not found" or "still visible" and passed
// on the next push. Running the suite on a single CPU core reproduces it.
//
// Production builds would avoid compiling at all, but the specs rely on
// dev-only debug handles (window.__olMap, window.__pinEditorMap), so the suite
// stays on dev servers and pays the compile cost here instead, once, with a
// generous timeout.
import { chromium, type FullConfig, type LaunchOptions } from "@playwright/test";
import { FX_GROUP, FX_LOCATIONS, FX_SOURCES } from "./seed-data";

const MAP_URL = "http://localhost:3000";
const ROUTE_TIMEOUT_MS = 180_000;

function apiPaths(): string[] {
  const loc = FX_LOCATIONS[0]!;
  const event = loc.events[0]!;
  const source = FX_SOURCES[0]!;
  const enc = encodeURIComponent;
  // One request per route file: a GET compiles the whole file, so the
  // POST/PATCH/DELETE handlers in it are ready too. A 404 or 405 still
  // compiles the route.
  return [
    "/api/sources",
    `/api/sources/${enc(source.id)}/features`,
    "/api/data/locations",
    `/api/data/locations/${enc(loc.id)}`,
    `/api/data/locations/${enc(loc.id)}/events`,
    `/api/data/locations/${enc(loc.id)}/events/${enc(event.id)}`,
    "/api/data/groups",
    `/api/data/groups/${enc(FX_GROUP.id)}`,
    `/api/data/groups/${enc(FX_GROUP.id)}/members`,
    "/api/data/search?q=fixture",
    "/api/mcp",
    "/api/parse",
    "/api/parse-pdf",
  ];
}

function pages(adminUrl: string): string[] {
  const enc = encodeURIComponent;
  return [
    `${MAP_URL}/map`,
    `${MAP_URL}/map/import`,
    `${adminUrl}/`,
    `${adminUrl}/locations/${enc(FX_LOCATIONS[0]!.id)}`,
    `${adminUrl}/sequences`,
    `${adminUrl}/sequences/${enc(FX_GROUP.id)}`,
    `${adminUrl}/duplicates`,
  ];
}

export async function warmUpRoutes(config: FullConfig): Promise<void> {
  const admin = config.projects.find((p) => p.name === "admin");
  const adminUrl = (admin?.use.baseURL as string | undefined) ?? "http://localhost:3011";
  const launchOptions = (admin?.use.launchOptions ?? {}) as LaunchOptions;
  const apiKey = process.env["E2E_MAP_API_KEY"] ?? "test-api-key";

  const started = Date.now();
  const browser = await chromium.launch(launchOptions);
  try {
    const context = await browser.newContext();

    for (const path of apiPaths()) {
      await context.request.get(`${MAP_URL}${path}`, {
        headers: { "x-api-key": apiKey },
        timeout: ROUTE_TIMEOUT_MS,
        failOnStatusCode: false,
      });
    }

    // Pages need a real browser: their client chunks compile only when the
    // browser asks for them.
    const page = await context.newPage();
    for (const url of pages(adminUrl)) {
      await page.goto(url, { waitUntil: "load", timeout: ROUTE_TIMEOUT_MS });
      await page
        .waitForLoadState("networkidle", { timeout: 30_000 })
        .catch(() => {
          // A page that keeps requests open (map tiles) never goes idle; the
          // compile is done once it has loaded.
        });
    }
  } finally {
    await browser.close();
  }
  console.warn(
    `[e2e-real] Warmed up dev-server routes in ${Math.round((Date.now() - started) / 1000)}s.`,
  );
}
