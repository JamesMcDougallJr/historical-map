"use client";

// "Cite this view" button (plan 76): one human click stores the current
// question as executed against the published dataset and returns the
// citation text plus its /q/<id> permalink.
//
// Reusable by design: /map wires it today; search results (plans 67/68)
// and compare mode (plan 69) pass their own spec from
// lib/citable-query-spec.ts (searchSpec / compareSpec) and get the same
// minting behaviour. `getSpec` is a callback so the spec is read at click
// time (current viewport, current filters), never captured stale.

import { useState } from "react";
import type { CitationStyles } from "../../../lib/citations";
import type { StoredQuerySpec } from "../../../lib/citable-query-spec";
import { CitationStylesPanel } from "./CitationStylesPanel";

interface MintResponse {
  id: string;
  url: string;
  executedAt: string;
  resultCount: number;
  resultHash: string;
  citation: CitationStyles;
}

export function CiteThisView({
  getSpec,
  label = "Cite this view",
  className,
}: {
  getSpec: () => StoredQuerySpec;
  label?: string;
  className?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<MintResponse | null>(null);

  const mint = async () => {
    setOpen(true);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/q", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ spec: getSpec() }),
      });
      const body = (await res.json()) as MintResponse & { message?: string };
      if (!res.ok) {
        // Includes the 429 daily-cap message, which names the limit and
        // the reset time. Shown plainly, never swallowed.
        setError(body.message ?? `Could not store this citation (${res.status}).`);
        setMinted(null);
        return;
      }
      setMinted(body);
    } catch {
      setError("Could not reach the server to store this citation.");
      setMinted(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={mint}
        disabled={busy}
        className={
          className ??
          "rounded-lg bg-black/60 px-3 py-2 text-sm text-white shadow-lg backdrop-blur-sm disabled:opacity-60"
        }
      >
        {busy ? "Storing..." : label}
      </button>
      {open && (error || minted) && (
        <div className="absolute right-0 top-full z-20 mt-2 w-[min(28rem,90vw)] rounded-lg bg-white p-4 text-left shadow-xl dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-semibold">Cite this view</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="text-sm text-slate-500"
            >
              Close
            </button>
          </div>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          {minted && (
            <div className="mt-2">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Stored as executed against the published dataset:{" "}
                {minted.resultCount} event{minted.resultCount === 1 ? "" : "s"},{" "}
                {minted.executedAt}. Permalink:{" "}
                <a className="underline" href={`/q/${minted.id}`}>
                  /q/{minted.id}
                </a>
              </p>
              <div className="mt-3">
                <CitationStylesPanel styles={minted.citation} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
