// The `test` the browser specs in this suite import instead of
// @playwright/test's.
//
// `next dev` sometimes answers a request to an API route with its own HTML
// 404 page while it recompiles that route (a cold start, or Turbopack
// invalidating a module mid-run). The route's handler never runs, so nothing
// changed on the server, but the page under test takes the 404 at face value:
// the admin shows "Location not found." or "Sequence not found." and the test
// fails on a missing element. That, together with slow first compiles, is what
// made main's real-backend E2E run fail at random on docs-only commits.
//
// Every page here routes the map app's API through a handler that retries
// such a 404, for GET, HEAD and OPTIONS (CORS preflight) only. Other methods
// pass through untouched: retrying a write could repeat it, and Playwright
// can't read a file upload's body back, so route.fetch() would resend a
// multipart POST (the PDF import) with an empty file. A 404 from a route handler itself is JSON ({"error": ...}) and
// passes straight through, so specs that check for "not found" still see it.
import { test as base, expect, type Route } from "@playwright/test";

const MAP_API = "http://localhost:3000/api/**";
const MAX_ATTEMPTS = 5;

const RETRYABLE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

async function fetchPastDevServer404(route: Route): Promise<void> {
  if (!RETRYABLE_METHODS.has(route.request().method())) {
    await route.fallback();
    return;
  }
  for (let attempt = 1; ; attempt++) {
    const response = await route.fetch();
    const isJson = (response.headers()["content-type"] ?? "").includes(
      "application/json",
    );
    if (response.status() !== 404 || isJson || attempt === MAX_ATTEMPTS) {
      await route.fulfill({ response });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
  }
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(MAP_API, fetchPastDevServer404);
    await use(context);
    // A request can still be in flight when a test ends; don't let its
    // handler fail the test.
    await context.unrouteAll({ behavior: "ignoreErrors" });
  },
});

export { expect };
