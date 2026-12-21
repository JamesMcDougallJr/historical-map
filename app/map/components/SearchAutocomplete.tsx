"use client";

// Search autocomplete (plan 68): typeahead suggestions, direct matches,
// and device-local recent searches, attached to a plain search box.
//
// No plan 21 search bar existed, so this component is the bar as well as
// the dropdown; submitting runs /search?q=... (app/search/page.tsx).
//
// Behaviour contract, from the plan:
// - Suggestions after 2 characters, 200 ms debounce, AbortController plus
//   a request guard so a slow answer for an old prefix never overwrites a
//   newer one, and a 50-query / 5-minute client LRU cache.
// - Two labelled sections: query suggestions (selecting runs that search)
//   and direct matches (selecting navigates to the entity). Matched terms
//   are highlighted; kind is named in text, not colour alone.
// - APG combobox pattern: DOM focus stays in the input, Arrow keys move a
//   virtual highlight via aria-activedescendant, Enter selects, Escape
//   dismisses without clearing the input, and a polite live region
//   announces the count and the highlighted option.
// - Recent searches are localStorage only (plan 52 pattern): last 5
//   submitted queries, shown on empty-field focus, one clear action,
//   never sent to the server. Picking a direct match is navigation, not
//   a submitted search, so it is not recorded.

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LatestRequestGuard,
  MAX_RECENT_SEARCHES,
  MIN_QUERY_LENGTH,
  RECENT_SEARCHES_KEY,
  SuggestCache,
  addRecentSearch,
  highlightRange,
  normalize,
  parseRecentSearches,
  type SuggestItem,
  type SuggestResult,
} from "@/lib/search-suggest";

const DEBOUNCE_MS = 200;

type Row =
  | { section: "recent"; label: string }
  | { section: "suggestion" | "direct"; item: SuggestItem };

const KIND_LABEL: Record<SuggestItem["kind"], string> = {
  event: "Event",
  place: "Place",
  year: "Year",
};

function readRecents(): string[] {
  try {
    return parseRecentSearches(localStorage.getItem(RECENT_SEARCHES_KEY));
  } catch {
    return [];
  }
}

function Highlighted({
  label,
  query,
}: {
  label: string;
  query: string;
}): JSX.Element {
  const range = highlightRange(label, query);
  if (!range) return <>{label}</>;
  const [start, end] = range;
  return (
    <>
      {label.slice(0, start)}
      <mark className="bg-transparent font-semibold text-inherit underline decoration-2 underline-offset-2">
        {label.slice(start, end)}
      </mark>
      {label.slice(end)}
    </>
  );
}

export function SearchAutocomplete({
  initialQuery = "",
  placeholder = "Search events, places, years…",
  className = "",
}: {
  initialQuery?: string;
  placeholder?: string;
  className?: string;
}): JSX.Element {
  const router = useRouter();
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const [value, setValue] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const [result, setResult] = useState<SuggestResult | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");

  const cacheRef = useRef(new SuggestCache<SuggestResult>(50, 5 * 60_000));
  const guardRef = useRef(new LatestRequestGuard());
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showRecents = normalize(value).length < MIN_QUERY_LENGTH;
  const rows: Row[] = showRecents
    ? recents.map((label) => ({ section: "recent" as const, label }))
    : [
        ...(result?.suggestions ?? []).map(
          (item): Row => ({ section: "suggestion", item }),
        ),
        ...(result?.directMatches ?? []).map(
          (item): Row => ({ section: "direct", item }),
        ),
      ];
  const expanded = open && rows.length > 0;

  useEffect(() => {
    setRecents(readRecents());
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
      guardRef.current.invalidate();
    };
  }, []);

  function recordRecent(query: string) {
    const next = addRecentSearch(readRecents(), query).slice(
      0,
      MAX_RECENT_SEARCHES,
    );
    setRecents(next);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode): recents simply do not persist.
    }
  }

  function clearRecents() {
    setRecents([]);
    setHighlighted(-1);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // As above: nothing to clear if storage is unavailable.
    }
    setAnnouncement("Recent searches cleared.");
  }

  function submitSearch(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return;
    recordRecent(trimmed);
    setOpen(false);
    setHighlighted(-1);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  }

  function selectRow(row: Row) {
    if (row.section === "recent") {
      setValue(row.label);
      submitSearch(row.label);
    } else if (row.section === "suggestion") {
      // A query suggestion runs that search: that is the submission, so
      // the completed query is what recent searches remember.
      setValue(row.item.label);
      submitSearch(row.item.label);
    } else {
      // Direct match: navigate to the entity. Not a submitted search,
      // so nothing is recorded as a recent search.
      setOpen(false);
      setHighlighted(-1);
      router.push(row.item.href);
    }
  }

  function fetchSuggestions(query: string) {
    const cacheKey = normalize(query);
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      guardRef.current.invalidate();
      abortRef.current?.abort();
      setResult(cached);
      setOpen(true);
      setHighlighted(-1);
      announceCount(cached);
      return;
    }
    const token = guardRef.current.next();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const apiKey = process.env["NEXT_PUBLIC_MAP_API_KEY"];
    fetch(`/api/search/suggest?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: apiKey ? { "x-api-key": apiKey } : undefined,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`suggest ${res.status}`);
        return (await res.json()) as SuggestResult;
      })
      .then((data) => {
        if (!guardRef.current.isCurrent(token)) return; // stale answer
        cacheRef.current.set(cacheKey, data);
        setResult(data);
        setOpen(true);
        setHighlighted(-1);
        announceCount(data);
      })
      .catch(() => {
        // Aborted or failed: keep whatever is shown rather than flashing
        // an empty dropdown mid-typing. Enter still runs the search.
      });
  }

  function announceCount(data: SuggestResult) {
    const count = data.suggestions.length + data.directMatches.length;
    setAnnouncement(
      count === 0
        ? "No suggestions available."
        : `${count} suggestion${count === 1 ? "" : "s"} available.`,
    );
  }

  function onChange(next: string) {
    setValue(next);
    setHighlighted(-1);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (normalize(next).length < MIN_QUERY_LENGTH) {
      guardRef.current.invalidate();
      abortRef.current?.abort();
      setResult(null);
      setOpen(true); // recent searches, if any
      return;
    }
    timerRef.current = setTimeout(() => fetchSuggestions(next), DEBOUNCE_MS);
  }

  function moveHighlight(delta: 1 | -1) {
    if (rows.length === 0) return;
    setOpen(true);
    const next =
      highlighted < 0
        ? delta === 1
          ? 0
          : rows.length - 1
        : (highlighted + delta + rows.length) % rows.length;
    setHighlighted(next);
    const row = rows[next]!;
    const label = row.section === "recent" ? row.label : row.item.label;
    const kind =
      row.section === "recent"
        ? "recent search"
        : row.section === "suggestion"
          ? "search suggestion"
          : KIND_LABEL[row.item.kind].toLowerCase();
    setAnnouncement(`${label}, ${kind}, ${next + 1} of ${rows.length}.`);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        moveHighlight(-1);
        break;
      case "Enter":
        event.preventDefault();
        if (expanded && highlighted >= 0 && rows[highlighted]) {
          selectRow(rows[highlighted]!);
        } else {
          submitSearch(value);
        }
        break;
      case "Escape":
        // Dismiss without clearing the input (APG combobox pattern).
        if (open) {
          event.preventDefault();
          setOpen(false);
          setHighlighted(-1);
        }
        break;
      case "Home":
        if (expanded) {
          event.preventDefault();
          setHighlighted(0);
        }
        break;
      case "End":
        if (expanded) {
          event.preventDefault();
          setHighlighted(rows.length - 1);
        }
        break;
      default:
        break;
    }
  }

  let rowIndex = -1;
  const renderRow = (row: Row) => {
    rowIndex += 1;
    const index = rowIndex;
    const isHighlighted = index === highlighted;
    const label = row.section === "recent" ? row.label : row.item.label;
    return (
      <li
        key={`${row.section}-${label}-${index}`}
        id={optionId(index)}
        role="option"
        aria-selected={isHighlighted}
        // Keep DOM focus in the input: selection happens on mousedown,
        // before blur can close the dropdown.
        onMouseDown={(event) => {
          event.preventDefault();
          selectRow(row);
        }}
        onMouseEnter={() => setHighlighted(index)}
        className={`flex min-h-11 cursor-pointer items-baseline gap-2 px-3 py-2 text-sm ${
          isHighlighted
            ? "bg-slate-100 dark:bg-slate-800"
            : "bg-transparent"
        }`}
      >
        <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {row.section === "recent"
            ? "Recent"
            : row.section === "suggestion"
              ? "Search"
              : KIND_LABEL[row.item.kind]}
        </span>
        <span className="min-w-0">
          <span className="block truncate">
            <Highlighted label={label} query={value} />
          </span>
          {row.section !== "recent" && (
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
              {row.item.detail}
            </span>
          )}
        </span>
      </li>
    );
  };

  const suggestionRows = rows.filter((r) => r.section === "suggestion");
  const directRows = rows.filter((r) => r.section === "direct");
  const recentRows = rows.filter((r) => r.section === "recent");

  return (
    <div className={`relative ${className}`}>
      <label htmlFor={`${baseId}-input`} className="sr-only">
        Search the historical map
      </label>
      <input
        id={`${baseId}-input`}
        type="text"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listboxId}
        aria-activedescendant={
          expanded && highlighted >= 0 ? optionId(highlighted) : undefined
        }
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => {
          setRecents(readRecents());
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          setHighlighted(-1);
        }}
        className="min-h-11 w-full rounded-full border border-slate-300 bg-white/95 px-4 py-2 text-sm shadow-sm outline-none placeholder:text-slate-400 focus:border-slate-500 dark:border-slate-600 dark:bg-slate-900/95 dark:focus:border-slate-400"
      />
      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
      {expanded && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Search suggestions"
            className="max-h-[70vh] overflow-y-auto py-1"
          >
            {recentRows.length > 0 && (
              <li role="presentation">
                <div
                  role="group"
                  aria-label="Recent searches"
                >
                  <div
                    aria-hidden="true"
                    className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    Recent searches
                  </div>
                  <ul role="presentation">{recentRows.map(renderRow)}</ul>
                </div>
              </li>
            )}
            {suggestionRows.length > 0 && (
              <li role="presentation">
                <div role="group" aria-label="Search suggestions">
                  <div
                    aria-hidden="true"
                    className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    Suggestions
                  </div>
                  <ul role="presentation">{suggestionRows.map(renderRow)}</ul>
                </div>
              </li>
            )}
            {directRows.length > 0 && (
              <li role="presentation">
                <div role="group" aria-label="Direct matches">
                  <div
                    aria-hidden="true"
                    className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    Direct matches
                  </div>
                  <ul role="presentation">{directRows.map(renderRow)}</ul>
                </div>
              </li>
            )}
          </ul>
          {recentRows.length > 0 && (
            <button
              type="button"
              // mousedown, like the options, so blur does not close first.
              onMouseDown={(event) => {
                event.preventDefault();
                clearRecents();
              }}
              className="min-h-11 w-full border-t border-slate-200 px-3 py-2 text-left text-sm text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear recent searches
            </button>
          )}
        </div>
      )}
    </div>
  );
}
