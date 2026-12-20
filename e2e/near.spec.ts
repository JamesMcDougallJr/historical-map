// Events near me (plan 71) against the seeded demo data.
//
// Geolocation cannot be exercised meaningfully headlessly, so these specs
// cover the paths that can: the explanation-before-prompt page, the
// manual place fallback (the same search with a typed center), the
// honest not-on-the-map state, and the POST radius API. The radius math
// itself is covered by scripts/verify-near.ts (npm run near:verify).

import { test, expect } from "@playwright/test";

test("the /near page explains before it asks", async ({ page }) => {
  await page.goto("/near");
  await expect(
    page.getByRole("heading", { name: "Events near me" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Your location is used for this search only and is never stored or shared.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Near me" })).toBeVisible();
  await expect(page.getByLabel("Or type a place")).toBeVisible();
});

test("the manual fallback runs the same search from a typed place", async ({
  page,
}) => {
  await page.goto("/near");
  await page.getByLabel("Or type a place").fill("Salt Lake City");
  await page
    .getByRole("button", { name: "Search near this place" })
    .click();
  // The seed also has Fort Douglas, Salt Lake City, so the typed name is
  // ambiguous and the reader picks the city from the candidates.
  await page
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", { name: "Salt Lake City, Utah" })
    .click();
  await expect(
    page.getByRole("heading", { name: /Near Salt Lake City/ }),
  ).toBeVisible();
  await expect(
    page.getByText(/events? within .* of Salt Lake City, Utah, nearest first/),
  ).toBeVisible();
  await expect(page.getByText(/away ·/).first()).toBeVisible();
});

test("an unpublished place is an honest not-on-the-map state", async ({
  page,
}) => {
  await page.goto("/near");
  await page.getByLabel("Or type a place").fill("Atlantis");
  await page
    .getByRole("button", { name: "Search near this place" })
    .click();
  await expect(page.getByText(/not on the map yet/)).toBeVisible();
});

test("the near API takes coordinates in a body and widens honestly", async ({
  request,
}) => {
  // Standing in Salt Lake City: results, nearest first, no widening.
  const here = await request.post("/api/data/near", {
    data: { center: { lon: -111.891, lat: 40.7608 }, radiusMeters: 5000 },
  });
  expect(here.ok()).toBeTruthy();
  const hereBody = await here.json();
  expect(hereBody.results.length).toBeGreaterThan(0);
  expect(hereBody.widenedFromMeters).toBeNull();
  expect(hereBody.centerLabel).toBe("your location");
  // The reader's fix is never echoed back as a center (published pins in
  // the results are the map's own coordinates, already public).
  expect(hereBody.center).toBeUndefined();
  expect(hereBody.place).toBeUndefined();

  // A free-form radius is not a step.
  const bad = await request.post("/api/data/near", {
    data: { center: { lon: -111.891, lat: 40.7608 }, radiusMeters: 7500 },
  });
  expect(bad.status()).toBe(400);

  // The middle of nowhere (Point Nemo, the ocean point farthest from any
  // land): thin coverage plus the distance to it. 0,0 is only about 620 km
  // from the seed's Accra pin, so it no longer reads as far from coverage.
  const nowhere = await request.post("/api/data/near", {
    data: { center: { lon: -123.4, lat: -48.9 }, radiusMeters: 25000 },
  });
  const nowhereBody = await nowhere.json();
  expect(nowhereBody.results).toHaveLength(0);
  expect(nowhereBody.thinCoverage).toBe(true);
  expect(nowhereBody.nearestBeyond.distanceMeters).toBeGreaterThan(1_000_000);
});
