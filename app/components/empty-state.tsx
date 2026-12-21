// Teaching empty state (plan 79).
//
// Where a view has nothing to show, the empty state names what goes
// there and offers the one action that fills it or leads somewhere
// populated. It is the cheapest teaching in the plan: no tour, no coach
// mark, just the empty screen saying what to do. Rendered in place of
// the list that would be there, so the semantic structure (a labelled
// region with a heading) survives the emptiness.
//
// Server-safe on purpose: front-door pages are server-rendered and
// their empty states must not wait for hydration to teach.

import Link from "next/link";

export function EmptyState({
  title,
  children,
  actionHref,
  actionLabel,
}: {
  /** What goes here, in plain words. */
  title: string;
  /** Why it is empty and what would fill it. */
  children: React.ReactNode;
  /** The one next action. Omit only when there genuinely is none. */
  actionHref?: string;
  actionLabel?: string;
}): JSX.Element {
  return (
    <div
      role="note"
      aria-label={title}
      className="rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-600"
    >
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {children}
      </p>
      {actionHref && actionLabel && (
        <p className="mt-3">
          <Link
            href={actionHref}
            className="text-sm font-medium underline underline-offset-2"
          >
            {actionLabel}
          </Link>
        </p>
      )}
    </div>
  );
}
