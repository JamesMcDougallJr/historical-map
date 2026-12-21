// /calendars (plan 80): the feed landing page. Lists the one
// subscription feed, per-client subscribe instructions, the refresh lags
// in plain words, and the snapshot version the current feed was built
// from. Indexed; the .ics file itself is noindex and never in the
// sitemap (plan 67: generated files are not pages).

import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { getCalendarFeedInfo } from "../../lib/calendar-feed-data";
import { siteBase } from "../../lib/year-pages";
import { FEED_NAME, MAX_EVENTS_PER_DAY } from "../../lib/calendar-feeds";

export const metadata: Metadata = {
  title: "Calendar feeds — Historical Map",
  description:
    "Subscribe once and history arrives in your own calendar: the " +
    "on-this-day anniversaries from the Historical Map, recurring yearly.",
};

export default async function CalendarsPage(): Promise<JSX.Element> {
  const info = await getCalendarFeedInfo();

  // Absolute feed URL for copy-paste subscribing: configured site URL
  // wins, otherwise the host this page was fetched from.
  let base = siteBase();
  if (!base) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    base = host ? `${proto}://${host}` : "";
  }
  const feedUrl = `${base}/calendars/on-this-day.ics`;
  const webcalUrl = feedUrl.replace(/^https?:/, "webcal:");

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/map" className="underline">
          Map
        </Link>
        {" / "}
        <Link href="/years" className="underline">
          Years
        </Link>
      </nav>

      <header className="mt-4">
        <h1 className="text-5xl font-bold tracking-tight">Calendar feeds</h1>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          History in the calendar you already check every morning. Subscribe
          once; each event arrives as an all-day anniversary on its month
          and day, every year. No account, no app, no notifications.
        </p>
      </header>

      <section aria-labelledby="feed" className="mt-10">
        <h2 id="feed" className="text-lg font-semibold">
          {FEED_NAME}
        </h2>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          {info.eventCount} events, at most {MAX_EVENTS_PER_DAY} per day,
          built from snapshot {info.snapshotVersion} (data last updated{" "}
          {info.dataLastUpdated.slice(0, 10)}). Only events dated to a
          specific day appear: a year-only or circa event has no day to
          recur on, and none is pinned to 1 January. A 29 February event
          appears only in leap years. Each entry links back to the event's
          own page on the map.
        </p>
        <p className="mt-3 break-all rounded-lg bg-slate-100 p-3 font-mono text-sm dark:bg-slate-800">
          {feedUrl}
        </p>
        <p className="mt-3 text-sm">
          <a href={webcalUrl} className="underline">
            Subscribe (webcal)
          </a>
          {" · "}
          <a href="/calendars/on-this-day.ics" className="underline">
            Download the .ics file
          </a>
        </p>
      </section>

      <section aria-labelledby="subscribe" className="mt-10">
        <h2 id="subscribe" className="text-lg font-semibold">
          How to subscribe
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>
            <strong>Google Calendar:</strong> Other calendars, then the +
            menu, From URL, and paste the feed URL above.
          </li>
          <li>
            <strong>Apple Calendar:</strong> File, New Calendar Subscription,
            and paste the feed URL above.
          </li>
          <li>
            <strong>Outlook:</strong> Add calendar, Subscribe from web, and
            paste the feed URL above.
          </li>
        </ul>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          Single events can also be added one at a time: every day-dated
          event on a year page carries an Add to calendar download, plus
          Google and Outlook links.
        </p>
      </section>

      <section aria-labelledby="refresh" className="mt-10">
        <h2 id="refresh" className="text-lg font-semibold">
          How fresh is it?
        </h2>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          The feed is rebuilt from the published events and can be cached
          for a day; your calendar app then picks it up on its own schedule
          (Apple checks about every 12 hours, Google roughly once a day).
          So a newly published or corrected event can take a day or two to
          reach your calendar. That lag is normal, not a bug. Corrections
          update the existing calendar event in place; nothing duplicates
          across re-polls.
        </p>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          A personal feed for a place or period you follow is a named
          follow-up, not part of this feed yet.
        </p>
      </section>
    </main>
  );
}
