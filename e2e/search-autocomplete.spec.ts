// Plan 68 search autocomplete: combobox keyboard contract and sections.
// The suggest endpoint is mocked, like the map data, so the spec is
// deterministic against whatever backend happens to be running.

import { expect, test } from "@playwright/test";
import { mockMapData } from "./fixtures";

const SUGGEST_RESPONSE = {
  query: "salt",
  suggestions: [
    {
      kind: "place",
      label: "Salt Lake City, Utah",
      detail: "3 events",
      href: "/search?q=Salt%20Lake%20City%2C%20Utah",
      match: "prefix",
      score: 1,
      eventCount: 3,
    },
  ],
  directMatches: [
    {
      kind: "event",
      label: "Salt Lake Temple Completed",
      detail: "Salt Lake City, Utah · 1893",
      href: "/search?q=Salt%20Lake%20Temple%20Completed#event-e2",
      match: "prefix",
      score: 1,
      eventCount: 1,
    },
  ],
  didYouMean: null,
};

test.beforeEach(async ({ page }) => {
  await mockMapData(page);
  await page.route("**/api/search/suggest**", (route) =>
    route.fulfill({ json: SUGGEST_RESPONSE }),
  );
  await page.goto("/map");
});

test("typing opens two labelled sections; arrows move the virtual highlight", async ({
  page,
}) => {
  const box = page.getByRole("combobox", { name: /search the historical map/i });
  await box.fill("salt");

  const listbox = page.getByRole("listbox", { name: /search suggestions/i });
  await expect(listbox).toBeVisible();
  await expect(page.getByText("Suggestions", { exact: true })).toBeVisible();
  await expect(page.getByText("Direct matches")).toBeVisible();
  await expect(box).toHaveAttribute("aria-expanded", "true");

  await box.press("ArrowDown");
  await expect(box).toBeFocused(); // focus never leaves the input
  const firstId = await box.getAttribute("aria-activedescendant");
  expect(firstId).toBeTruthy();
  await expect(page.locator(`#${firstId}`)).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await box.press("ArrowDown");
  const secondId = await box.getAttribute("aria-activedescendant");
  expect(secondId).not.toEqual(firstId);

  // Escape dismisses without clearing the input.
  await box.press("Escape");
  await expect(listbox).toBeHidden();
  await expect(box).toHaveValue("salt");
});

test("Enter on a highlighted suggestion runs that search and records it", async ({
  page,
}) => {
  const box = page.getByRole("combobox", { name: /search the historical map/i });
  await box.fill("salt");
  await expect(page.getByRole("listbox")).toBeVisible();
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=Salt%20Lake%20City/);
  const recents = await page.evaluate(() =>
    localStorage.getItem("historical-map:recent-searches"),
  );
  expect(JSON.parse(recents ?? "[]")).toEqual(["Salt Lake City, Utah"]);
});

test("recent searches show on empty focus and clear in one action", async ({
  page,
}) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "historical-map:recent-searches",
      JSON.stringify(["Golden Spike", "1847"]),
    ),
  );
  await page.reload();
  const box = page.getByRole("combobox", { name: /search the historical map/i });
  await box.focus();
  await expect(page.getByText("Recent searches", { exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: /Golden Spike/ })).toBeVisible();

  await page.getByRole("button", { name: /clear recent searches/i }).click();
  await expect(page.getByText("Recent searches", { exact: true })).toBeHidden();
  const recents = await page.evaluate(() =>
    localStorage.getItem("historical-map:recent-searches"),
  );
  expect(recents).toBeNull();
});
