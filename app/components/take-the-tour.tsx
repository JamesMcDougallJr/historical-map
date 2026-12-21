"use client";

// "Take the tour" affordance for front-door pages (plan 79).
//
// The tour is opt-in and replayable, never automatic: this button is
// the fallback for a reader who asks for it. It is a button, not a
// link, so it adds nothing to the crawlable link graph (plan 67). It
// navigates to the map with ?tour=1, which the map's onboarding
// overlay reads as an explicit request and then strips from the URL.

import { useRouter } from "next/navigation";
import { resolveCopy } from "../../lib/onboarding";

export function TakeTheTourButton({
  className,
}: {
  className?: string;
}): JSX.Element {
  const router = useRouter();
  const copy = resolveCopy(
    typeof navigator !== "undefined" ? navigator.language : "en",
  );
  return (
    <button
      type="button"
      onClick={() => router.push("/map?tour=1")}
      className={
        className ??
        "rounded-full border border-slate-300 px-4 py-1.5 text-sm font-medium transition hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
      }
    >
      {copy.tourButton}
    </button>
  );
}
