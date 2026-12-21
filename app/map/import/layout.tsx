import type { Metadata } from "next";

// Plan 67: the import tool is not a front door. It is disallowed in
// robots.txt and noindexed here, and it must not inherit /map's canonical
// from the parent layout.
export const metadata: Metadata = {
  title: "Import Events | Historical Map",
  alternates: { canonical: "/map/import" },
  robots: { index: false, follow: false },
};

export default function ImportLayout({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  return <>{children}</>;
}
