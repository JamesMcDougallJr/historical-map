// "New since your last visit" (plan 73): device-local only.
//
// The last-seen timestamp lives in this browser's localStorage, is never
// sent to the server and never appears in a URL — no account, no tracking.
// On open we read the previous mark, flag the rows published after it
// (text label, never colour alone), then advance the mark to now, which is
// what clears the marker on the next visit. Clearing site data simply
// makes the whole window read as new: the honest fallback.

"use client";

import { useEffect, useState } from "react";
import { countSince } from "../../lib/whats-new";

const STORAGE_KEY = "historical-map:new-last-seen";

export function LastSeen({
  publishedAts,
}: {
  publishedAts: string[];
}): JSX.Element | null {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let lastSeenMs: number | null = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw === null ? NaN : Date.parse(raw);
      lastSeenMs = Number.isFinite(parsed) ? parsed : null;
    } catch {
      lastSeenMs = null;
    }

    const count = countSince(publishedAts, lastSeenMs);
    if (lastSeenMs !== null && count > 0) {
      const markMs: number = lastSeenMs;
      setMessage(
        `${count} event${count === 1 ? "" : "s"} new since your last visit.`,
      );
      // Flag each such row in place; the server-rendered list stays the
      // semantic source of truth, this only adds the text marker.
      document
        .querySelectorAll<HTMLElement>("[data-published-at]")
        .forEach((el) => {
          const ms = Date.parse(el.dataset["publishedAt"] ?? "");
          if (!Number.isFinite(ms) || ms <= markMs) return;
          if (el.querySelector("[data-new-since]")) return;
          const marker = document.createElement("span");
          marker.dataset["newSince"] = "true";
          marker.className =
            "ml-2 rounded-full border border-emerald-600 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300";
          marker.textContent = "◆ New since your last visit";
          el.querySelector("[data-event-title]")?.appendChild(marker);
        });
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // Storage unavailable (private mode): markers simply never clear.
    }
    // Runs once per page open; publishedAts is this page's window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!message) return null;
  return (
    <p
      role="status"
      className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100"
    >
      ◆ {message}
    </p>
  );
}
