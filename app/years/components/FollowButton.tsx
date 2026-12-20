"use client";

// Follow this year (plan 66, plan 61 pattern).
//
// Plan 61's server-side follows and digests are not built yet, so a follow
// is device-local for now — the same anonymous, no-account pattern plan 52
// uses for saved collections. The stored shape ({kind, slug, label,
// followedAt}) is what a plan 61 migration will read to claim the follow
// server-side, and a follow on a thin year is the demand signal plan 44
// records once measurement lands.

import { useEffect, useState } from "react";

const STORAGE_KEY = "historical-map:follows";

interface Follow {
  kind: string;
  slug: string;
  label: string;
  followedAt: string;
}

function readFollows(): Follow[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Follow[]) : [];
  } catch {
    return [];
  }
}

export function FollowButton({
  kind,
  slug,
  label,
}: {
  kind: string;
  slug: string;
  label: string;
}): JSX.Element {
  const [following, setFollowing] = useState(false);

  useEffect(() => {
    setFollowing(
      readFollows().some((f) => f.kind === kind && f.slug === slug),
    );
  }, [kind, slug]);

  const toggle = () => {
    const follows = readFollows();
    const next = following
      ? follows.filter((f) => !(f.kind === kind && f.slug === slug))
      : [
          ...follows,
          { kind, slug, label, followedAt: new Date().toISOString() },
        ];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode): the button still toggles for
      // this visit rather than pretending it saved.
    }
    setFollowing(!following);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={following}
      className="rounded-full border border-slate-300 px-4 py-1.5 text-sm font-medium transition hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
    >
      {following ? `Following ${label}` : `Follow ${label}`}
    </button>
  );
}
