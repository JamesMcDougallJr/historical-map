// Search discoverability (plan 67) against the seeded demo data: the
// segmented sitemap index, robots.txt, canonicals, honest JSON-LD, and
// the crawlable link graph from home. The pure rules are covered by
// scripts/verify-discoverability.ts (npm run discoverability:verify);
// these specs check what a crawler actually receives.

import { test, expect } from "@playwright/test";

const SEGMENTS = [
  "static",
  "events",
  "people",
  "places",
  "topics",
  "years",
  "rollups",
  "on-this-day",
];

test("sitemap.xml is an index with one child per family", async ({
  request,
}) => {
  const response = await request.get("/sitemap.xml");
  expect(response.ok()).toBeTruthy();
  const xml = await response.text();
  expect(xml).toContain("<sitemapindex");
  for (const segment of SEGMENTS) {
    expect(xml).toContain(`/sitemap/${segment}.xml`);
  }
});

test("segments list only existing gated pages, with lastmod", async ({
  request,
}) => {
  const staticXml = await (await request.get("/sitemap/static.xml")).text();
  expect(staticXml).toContain("/map</loc>");
  expect(staticXml).toContain("/years</loc>");
  expect(staticXml).toContain("<lastmod>");

  const rollupsXml = await (await request.get("/sitemap/rollups.xml")).text();
  expect(rollupsXml).toContain("/decades/1860s");
  expect(rollupsXml).not.toContain("/years/1945");

  // Families whose pages do not exist yet are empty, not invented.
  const eventsXml = await (await request.get("/sitemap/events.xml")).text();
  expect(eventsXml).not.toContain("<url>");
});

test("robots.txt allows the front doors and disallows the rest", async ({
  request,
}) => {
  const response = await request.get("/robots.txt");
  expect(response.ok()).toBeTruthy();
  const text = await response.text();
  expect(text).toContain("Allow: /");
  expect(text).toContain("Disallow: /api/");
  expect(text).toContain("Disallow: /map?*");
  expect(text).toContain("Disallow: /search?*");
});

test("the map's raw HTML links to the years index", async ({ request }) => {
  // First-wave crawl: no JavaScript has run, so the link must be in the
  // server-rendered HTML (app/map/layout.tsx), not behind the map menu.
  const response = await request.get("/map");
  expect(response.ok()).toBeTruthy();
  const html = await response.text();
  expect(html).toContain('href="/years"');
  expect(html).toContain('rel="canonical"');
});

test("a gated page carries CollectionPage JSON-LD, never Event", async ({
  page,
}) => {
  await page.goto("/decades/1860s");
  const blocks = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  expect(blocks.length).toBeGreaterThan(0);
  const parsed = blocks.map((b) => JSON.parse(b) as { "@type": string });
  expect(parsed.map((p) => p["@type"])).toContain("CollectionPage");
  expect(parsed.map((p) => p["@type"])).toContain("BreadcrumbList");
  for (const block of blocks) {
    expect(block).not.toContain('"@type":"Event"');
    expect(block).not.toContain("EventScheduled");
  }
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute("href");
  expect(canonical).toContain("/decades/1860s");
});

test("every sitemap page is reachable by following links from home", async ({
  request,
}) => {
  // The crawl requests every reachable page, and on the dev server each new
  // route compiles on first hit, so this one test needs more than the default.
  test.setTimeout(120_000);
  // Collect the gated paths from the segments that have pages today.
  const paths = new Set<string>();
  for (const segment of ["static", "years", "rollups"]) {
    const xml = await (await request.get(`/sitemap/${segment}.xml`)).text();
    for (const match of Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g))) {
      paths.add(new URL(match[1]!, "http://localhost").pathname);
    }
  }
  expect(paths.size).toBeGreaterThan(0);

  // Breadth-first crawl of rendered hrefs, six clicks from home. Redirects
  // (thin windows) are followed the way a crawler follows them.
  const depths = new Map<string, number>([["/", 0]]);
  let frontier = ["/"];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const path of frontier) {
      const depth = depths.get(path)!;
      if (depth >= 6) continue;
      const response = await request.get(path);
      const finalPath = new URL(response.url()).pathname;
      if (!depths.has(finalPath)) depths.set(finalPath, depth);
      const html = await response.text();
      for (const match of Array.from(html.matchAll(/href="(\/[^"#]*)"/g))) {
        const href = match[1]!.split("?")[0]!;
        if (href.startsWith("/api/") || href.startsWith("/_next/")) continue;
        if (!depths.has(href)) {
          depths.set(href, depth + 1);
          next.push(href);
        }
      }
    }
    frontier = next;
  }

  for (const path of Array.from(paths)) {
    expect(depths.get(path), `${path} reachable within six clicks`).toBeLessThanOrEqual(6);
  }
});
