import { defineConfig, devices } from "@playwright/test";

// Smoke test for a *deployed* site: loads the real pages in a real browser,
// takes screenshots, and fails on the breakage a visitor would see. Nothing is
// mocked, so it can point at any build:
//
//   SMOKE_BASE_URL=https://historical-map-omega.vercel.app npm run test:smoke
//   npm run build && npm run test:smoke        # starts `next start` itself
//
// A protected Vercel preview needs VERCEL_AUTOMATION_BYPASS_SECRET (Project
// Settings > Deployment Protection > Protection Bypass for Automation). It is
// only ever sent to the site under test, never to tile servers (smoke/fixtures.ts).
//
// Screenshots land in smoke-results/ (one folder per test) and CI uploads it.
// Separate from playwright.config.ts (mocked) and e2e-real/ (real backend):
// those test code paths, this tests a deployment.
const BASE_URL = process.env["SMOKE_BASE_URL"]?.replace(/\/$/, "");

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.smoke\.ts/,
  outputDir: "../smoke-results",
  fullyParallel: false,
  workers: 1,
  // One retry absorbs a cold-start or a slow tile server; a page that never
  // hydrates fails both tries.
  retries: process.env["CI"] ? 1 : 0,
  timeout: 90_000,
  reporter: process.env["CI"]
    ? [["list"], ["html", { outputFolder: "../smoke-report", open: "never" }]]
    : "list",
  use: {
    baseURL: BASE_URL ?? "http://localhost:3000",
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  // With no SMOKE_BASE_URL, test a local production build (`npm run build`
  // first). Not `next dev`: dev mode serves different scripts and CSP
  // behaviour, which is exactly where the live site broke.
  ...(BASE_URL
    ? {}
    : {
        webServer: {
          command: "npm run start",
          url: "http://localhost:3000/map",
          reuseExistingServer: !process.env["CI"],
          timeout: 120_000,
          env: { POSTGRES_URL: "" },
        },
      }),
});
