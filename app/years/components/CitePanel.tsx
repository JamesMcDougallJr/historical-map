"use client";

// Cite panel (plan 66, plan 62 pattern): the snapshot version this computed
// view was taken from, plus the retrieval date, in the five plan 62 styles.
// Copy buttons copy the plain text per style (BibTeX and CSL-JSON copy the
// raw text); there is no download in v1.

import { useState } from "react";
import type { CitationStyles } from "../../../lib/citations";

const STYLE_LABELS: Array<{ key: keyof CitationStyles; label: string }> = [
  { key: "chicago", label: "Chicago" },
  { key: "mla", label: "MLA" },
  { key: "apa", label: "APA" },
  { key: "bibtex", label: "BibTeX" },
  { key: "cslJson", label: "CSL-JSON" },
];

export function CitePanel({
  styles,
  snapshotVersion,
  retrievedAt,
}: {
  styles: CitationStyles;
  snapshotVersion: string;
  retrievedAt: string;
}): JSX.Element {
  const [active, setActive] = useState<keyof CitationStyles>("chicago");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(styles[active]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="cite-heading" className="mt-10">
      <h2 id="cite-heading" className="text-lg font-semibold">
        Cite this page
      </h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Computed from snapshot version {snapshotVersion}, retrieved{" "}
        {retrievedAt}. The citation pins that version, so it stays true as
        the map gains events.
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Citation style">
        {STYLE_LABELS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active === key}
            onClick={() => setActive(key)}
            className={
              active === key
                ? "rounded-full bg-slate-900 px-3 py-1 text-sm font-medium text-white dark:bg-slate-100 dark:text-slate-900"
                : "rounded-full border border-slate-300 px-3 py-1 text-sm dark:border-slate-600"
            }
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={copy}
          className="rounded-full border border-slate-300 px-3 py-1 text-sm dark:border-slate-600"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800">
        {styles[active]}
      </pre>
    </section>
  );
}
