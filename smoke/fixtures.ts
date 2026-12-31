import {
  test as base,
  expect,
  type Page,
  type TestInfo,
} from "@playwright/test";

/**
 * Everything a page did wrong while it was open. Each entry is a sentence a
 * person can act on; the test fails listing all of them, not just the first.
 */
export interface Problems {
  list: string[];
  /** Same-origin responses, so a test can check a data endpoint was called. */
  responses: { url: string; status: number }[];
  /** Third-party tile and image responses (base map). */
  tiles: { url: string; status: number }[];
}

const BYPASS = process.env["VERCEL_AUTOMATION_BYPASS_SECRET"];

// Console noise that is not breakage. Keep this list short and specific: an
// entry here hides a real error with the same text.
const IGNORED_CONSOLE = [
  // Chrome prints this when a tile or font request was cancelled by a newer one.
  /net::ERR_ABORTED/,
];

function sameOrigin(url: string, base: string): boolean {
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

function short(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

export const test = base.extend<{ problems: Problems }>({
  problems: async ({ page, baseURL }, use) => {
    const base = baseURL ?? "http://localhost:3000";
    const problems: Problems = { list: [], responses: [], tiles: [] };

    // The bypass secret goes only to the site under test. extraHTTPHeaders
    // would also send it to OpenStreetMap and every overlay host.
    if (BYPASS) {
      await page.route(
        (url) => sameOrigin(url.toString(), base),
        (route) =>
          route.continue({
            headers: {
              ...route.request().headers(),
              "x-vercel-protection-bypass": BYPASS,
            },
          }),
      );
    }

    // CSP violations are the failure that took the live map down: every
    // inline Next.js script was blocked, so the page never hydrated. Chrome
    // also logs them to the console, but the event names the directive.
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        (window as unknown as { __csp: string[] }).__csp.push(
          `${event.violatedDirective} blocked ${event.blockedURI || "inline code"}`,
        );
      });
    });

    page.on("pageerror", (error) => {
      problems.list.push(`Uncaught error in the page: ${error.message}`);
    });
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) return;
      problems.list.push(`Console error: ${text.slice(0, 300)}`);
    });
    page.on("requestfailed", (request) => {
      const failure = request.failure()?.errorText ?? "failed";
      if (failure.includes("ERR_ABORTED")) return;
      if (sameOrigin(request.url(), base)) {
        problems.list.push(
          `Request failed: ${short(request.url())} (${failure})`,
        );
      }
    });
    page.on("response", (response) => {
      const url = response.url();
      const status = response.status();
      if (sameOrigin(url, base)) {
        problems.responses.push({ url: short(url), status });
        if (status >= 400) {
          problems.list.push(`HTTP ${status} from ${short(url)}`);
        }
      } else if (response.request().resourceType() === "image") {
        problems.tiles.push({ url, status });
      }
    });

    await use(problems);
  },
});

export { expect };

/** Fails with every problem the page logged, CSP violations included. */
export async function expectNoProblems(
  page: Page,
  problems: Problems,
): Promise<void> {
  const csp = await page
    .evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
    .catch(() => [] as string[]);
  const all = [
    ...csp.map((v) => `Content Security Policy: ${v}`),
    ...problems.list,
  ];
  expect(all, `the page logged ${all.length} problem(s)`).toEqual([]);
}

/** A full-page screenshot kept in smoke-results/ and attached to the report. */
export async function snap(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: false });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
