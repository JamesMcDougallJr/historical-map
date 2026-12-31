import { test, expect, expectNoProblems, snap } from "./fixtures";

// What a visitor sees on the preview (signed-out) site. Each check is
// something that has actually broken, or would leave the page unusable:
// a page that never hydrates, a blank map, no events, controls that do
// nothing.

const READY_TIMEOUT = 45_000;

test.describe("preview site smoke test", () => {
  test("the home page sends visitors to the map", async ({
    page,
    problems,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/map(\?|$)/);
    await page.waitForLoadState("networkidle").catch(() => {});
    await expectNoProblems(page, problems);
  });

  test("the map loads, draws the base map and shows the preview events", async ({
    page,
    problems,
  }, testInfo) => {
    await page.goto("/map");

    // The page renders "Loading map..." on the server and replaces it once
    // the browser runs the app. If scripts are blocked or crash, it stays.
    await expect(
      page.getByText("Loading map...", { exact: true }),
      "the map never got past 'Loading map...': the page's scripts did not run",
    ).toHaveCount(0, { timeout: READY_TIMEOUT });

    // OpenLayers draws into canvases inside .ol-viewport.
    const viewport = page.locator(".ol-viewport");
    await expect(viewport, "no map on the page").toBeVisible({
      timeout: READY_TIMEOUT,
    });
    const canvasSize = await viewport.evaluate((el) => {
      const canvases = Array.from(el.querySelectorAll("canvas"));
      return canvases.reduce((max, c) => Math.max(max, c.width * c.height), 0);
    });
    expect(canvasSize, "the map has no drawn canvas").toBeGreaterThan(0);

    // Preview events: the chip counts the pins actually loaded into the map.
    const stats = page.getByTestId("pin-stats");
    await expect(stats, "no preview events reached the map").toHaveText(
      /^[1-9]\d* locations?, [1-9]\d* events?$/,
      { timeout: READY_TIMEOUT },
    );

    // Base map: at least one OpenStreetMap tile arrived.
    await expect
      .poll(
        () =>
          problems.tiles.filter(
            (t) => /openstreetmap\.org/.test(t.url) && t.status === 200,
          ).length,
        { message: "no base map tiles loaded", timeout: READY_TIMEOUT },
      )
      .toBeGreaterThan(0);

    // The search box, layer button and site navigation are on screen.
    await expect(page.getByRole("combobox", { name: /Search/ })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Toggle layer controls" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Years" })).toBeVisible();

    await page.waitForLoadState("networkidle").catch(() => {});
    await snap(page, testInfo, "map");
    await expectNoProblems(page, problems);
  });

  test("the map controls respond", async ({
    page,
    problems,
    isMobile,
  }, testInfo) => {
    test.skip(
      isMobile,
      "interactions are checked on desktop; the phone run checks the page loads",
    );

    await page.goto("/map");
    const stats = page.getByTestId("pin-stats");
    await expect(stats).toHaveText(/^[1-9]\d* locations?/, {
      timeout: READY_TIMEOUT,
    });
    await page.waitForLoadState("networkidle").catch(() => {});

    // Zoom with the scroll wheel (the map has no +/- buttons): the map
    // redraws, so the picture changes.
    const map = page.locator(".ol-viewport");
    const before = await map.screenshot();
    const box = await map.boundingBox();
    expect(box, "the map has no size").not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(0, -600);
    await expect
      .poll(async () => Buffer.compare(before, await map.screenshot()) !== 0, {
        message: "zooming in did not change the map",
        timeout: 15_000,
      })
      .toBe(true);

    // Search: typing a preview place offers suggestions.
    const search = page.getByRole("combobox", { name: /Search/ });
    await search.fill("salt");
    await expect(
      page.getByRole("option").first(),
      "search offered no suggestions for 'salt'",
    ).toBeVisible({ timeout: 15_000 });
    await snap(page, testInfo, "search");
    await search.press("Escape");
    await search.fill("");

    // Layers: the panel opens and turning an event layer off removes its pins.
    await page.getByRole("button", { name: "Toggle layer controls" }).click();
    const panel = page.getByTestId("layer-panel");
    await expect(panel, "the layer panel did not open").toBeVisible();
    const layerBoxes = panel.locator('[data-testid^="event-layer-checkbox-"]');
    expect(
      await layerBoxes.count(),
      "the layer panel lists no event layers",
    ).toBeGreaterThan(0);
    await snap(page, testInfo, "layers");

    const countBefore = await stats.textContent();
    const first = layerBoxes.first();
    await first.uncheck();
    await expect(
      stats,
      "turning an event layer off did not change the pins",
    ).not.toHaveText(countBefore ?? "");
    await first.check();
    await expect(stats).toHaveText(countBefore ?? "");

    await expectNoProblems(page, problems);
  });

  test("the Years page loads", async ({ page, problems }, testInfo) => {
    await page.goto("/years");
    await expect(
      page.getByRole("heading", { level: 1, name: "Years" }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => {});
    await snap(page, testInfo, "years");
    await expectNoProblems(page, problems);
  });
});
