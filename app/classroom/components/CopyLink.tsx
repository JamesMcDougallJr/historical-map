"use client";

// Copy-an-absolute-link button for the teacher panel on a lesson page.
// The path is relative; the origin is only known in the browser.

import { useState } from "react";

export function CopyLink({
  label,
  path,
}: {
  label: string;
  path: string;
}): JSX.Element {
  const [status, setStatus] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium dark:border-slate-600"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(
              `${window.location.origin}${path}`,
            );
            setStatus("Copied");
          } catch {
            setStatus("Copy blocked; open the link and copy its address");
          }
        }}
      >
        {label}
      </button>
      <span role="status" className="text-sm text-slate-500 dark:text-slate-400">
        {status}
      </span>
    </span>
  );
}
