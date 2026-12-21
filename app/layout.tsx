import "./global.css";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { headers } from "next/headers";
import { siteBase } from "../lib/year-pages";
import { OfflineStatus } from "./components/offline-status";

const cx = (...classes: (string | boolean | undefined)[]): string =>
  classes.filter(Boolean).join(" ");

// Plan 67: one canonical system. Pages declare relative canonicals;
// metadataBase makes them absolute against the configured site URL (or
// the Vercel production domain). With no base configured (local dev) it
// stays unset rather than claiming a wrong origin. hreflang alternates
// land with plan 47; English is the only language today.
const base = siteBase();

export const metadata = {
  ...(base ? { metadataBase: new URL(base) } : {}),
  title: "Historical Map",
  description: "An interactive historical map viewer",
  // Plan 74: installable PWA. The manifest itself is app/manifest.ts.
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Historical Map" },
};

export const viewport = {
  themeColor: "#0f172a",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<JSX.Element> {
  const nonce = (await headers()).get("x-nonce") ?? "";
  return (
    <html
      lang="en"
      className={cx(GeistSans.variable, GeistMono.variable)}
      suppressHydrationWarning
    >
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                const theme = localStorage.getItem('theme-preference') || 'system';
                const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                if (theme === 'dark' || (theme === 'system' && systemDark)) {
                  document.documentElement.classList.add('dark');
                }
              })();
            `,
          }}
        />
      </head>
      <body className="antialiased bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
        {children}
        <OfflineStatus />
      </body>
    </html>
  );
}
