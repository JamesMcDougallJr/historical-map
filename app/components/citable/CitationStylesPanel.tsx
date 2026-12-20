"use client";

// Citation styles panel for a stored query (plan 76): the five plan 62
// styles with a copy button, same interaction shape as the year pages'
// CitePanel (app/years/components/CitePanel.tsx) but wording for a stored
// query instead of a snapshot-computed page. Kept separate so plan 66's
// component is untouched.

import { useState } from "react";
import type { CitationStyles } from "../../../lib/citations";

const STYLE_LABELS: Array<{ key: keyof CitationStyles; label: string }> = [
  { key: "chicago", label: "Chicago" },
  { key: "mla", label: "MLA" },
  { key: "apa", label: "APA" },
  { key: "bibtex", label: "BibTeX" },
  { key: "cslJson", label: "CSL-JSON" },
];

export function CitationStylesPanel({
  styles,
}: {
  styles: CitationStyles;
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
    <div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Citation style">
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
    </div>
  );
}
