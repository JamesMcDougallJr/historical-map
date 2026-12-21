// Year pages (plan 66) against the seeded demo data: the index, the gate,
// the rollup redirect chain, the year-zero rule, and the read API.
//
// These are server-rendered from data/map-data.json, so no fetch mocking is
// needed — the dev server the config starts serves the real seed (the config
// blanks POSTGRES_URL so CI's database never stands in for it). Page titles
// are matched at level 1 because the born, died and topics headings repeat
// the window's name. The seed
// has no year with five events, so the index honestly shows no year pages
// and the gated rollups (1860s, 19th/20th centuries, 2nd millennium) are
// where the pages live. The gate math itself is covered by
// scripts/verify-years.ts (npm run years:verify).

import { test, expect } from "@playwright/test";

test("the /years index lists gated rollups and no thin years", async ({
  page,
}) => {
  await page.goto("/years");
  await expect(page.getByRole("heading", { name: "Years" })).toBeVisible();
  // Plan 79 empty state: names the gate and points back to the map.
  await expect(page.getByText("No year pages yet")).toBeVisible();
  await expect(
    page.getByText("at least five published events", { exact: false }).first(),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "1860s" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "19th century" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "2nd millennium" }),
  ).toBeVisible();
});

test("a thin year rolls up to its century page", async ({ page }) => {
  // 1955 has no seeded events; the 1950s is below the gate too, so the
  // chain lands on the 20th century page rather than a stub.
  await page.goto("/years/1955");
  await expect(page).toHaveURL(/\/centuries\/20th-century$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "20th century" }),
  ).toBeVisible();
  await expect(page.getByText("The 20th century: 1901-2000")).toBeVisible();
});

test("a gated decade page states its convention and lists its events", async ({
  page,
}) => {
  await page.goto("/decades/1860s");
  await expect(page.getByRole("heading", { level: 1, name: "1860s" })).toBeVisible();
  await expect(page.getByText("The 1860s: 1860-1869")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How we know" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Cite this page" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Follow 1860s" }),
  ).toBeVisible();
});

test("there is no year 0", async ({ page }) => {
  await page.goto("/years/0");
  await expect(page).toHaveURL(/\/decades\/0s-bce\?note=no-year-zero$/);
  await expect(page.getByText("There is no year 0")).toBeVisible();
});

test("an unknown year slug is a 404, not a soft redirect home", async ({
  page,
}) => {
  const response = await page.goto("/years/garbage");
  expect(response?.status()).toBe(404);
});

test("the read API returns the year with its gate status", async ({
  request,
}) => {
  const response = await request.get("/api/v1/years/1945");
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body.year).toBe("1945");
  expect(body.page.exists).toBe(false);
  expect(body.page.rollsUpTo).toBe("/decades/1940s");
  expect(body.snapshotVersion).toBeTruthy();
});

test("the sitemap lists only gated pages", async ({ request }) => {
  // Plan 67: /sitemap.xml is an index; gated rollups live in their segment.
  const index = await request.get("/sitemap.xml");
  expect(index.ok()).toBeTruthy();
  expect(await index.text()).toContain("/sitemap/rollups.xml");

  const response = await request.get("/sitemap/rollups.xml");
  expect(response.ok()).toBeTruthy();
  const xml = await response.text();
  expect(xml).toContain("/decades/1860s");
  expect(xml).toContain("/centuries/19th-century");
  expect(xml).not.toContain("/years/1945");
});
