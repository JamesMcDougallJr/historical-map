import type { Metadata } from "next";
import Link from "next/link";

// Plan 67: /map is the home page's redirect target and the static
// sitemap segment's first entry, so it carries its own canonical. Query
// variants (/map?t=..., filter state) canonicalise here and are
// disallowed in robots.txt.
export const metadata: Metadata = {
  title: "Historical Map",
  description: "An interactive historical map viewer",
  alternates: { canonical: "/map" },
};

export default function MapLayout({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  // Break out of any parent container constraints using CSS
  // Fill full viewport height (standalone app — no navbar offset)
  // No overflow restriction so OpenLayers popups can render outside bounds
  return (
    <div className="w-screen relative left-1/2 -translate-x-1/2 h-screen overflow-hidden">
      {children}
      {/* Plan 67 link graph: the years index must be reachable from home
          by following links, in the raw HTML a first-wave crawl reads.
          This layout is a server component, so the link is server-rendered
          even though the map itself is client-rendered behind Suspense.
          It sits on the row under the search box (top-4, 44px tall), with
          the tour button beside it; the map has no zoom buttons. */}
      <nav aria-label="Site" className="absolute top-20 left-4 z-20">
        <Link
          href="/years"
          className="block rounded-lg bg-black/60 px-3 py-2 text-sm text-white shadow-lg backdrop-blur-sm hover:bg-black/80"
        >
          Years
        </Link>
      </nav>
    </div>
  );
}
