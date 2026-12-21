# Landing the 66-80 stack: merge order, gates, and a freeze on new surface plans

**Status (2026-12-21):** steps 4 and 6 done. Plans 66-71 and 73-80 are merged to main (PRs listed in 00-README.md), plan 72 is deferred with its branch kept (PR #29 closed). The freeze in step 7 stays until James lifts it; plan 82 was written during the freeze and is not started.

**Related:** [00-README.md](./00-README.md) (phases 05-09), [25-product-backlog.md](./25-product-backlog.md) (product steps 42-56, the stack this plan lands), [26-wikidata-pilot.md](./26-wikidata-pilot.md) (global pilot, still the publish path every front door waits on), [30-map-ux-at-scale.md](./30-map-ux-at-scale.md) (viewport and time-window query), [35-e2e-real-repair-merge-gate.md](./35-e2e-real-repair-merge-gate.md) (the red suite and the merge gate this plan depends on), [37-post-publish-lifecycle.md](./37-post-publish-lifecycle.md) (version rows, plan 77 is its reader surface), [38-event-detail-pages-seo.md](./38-event-detail-pages-seo.md) (detail pages several slices stub), [43-public-read-surface-protection.md](./43-public-read-surface-protection.md) (rate limits several slices only partly wire), [44-product-analytics-search-intelligence.md](./44-product-analytics-search-intelligence.md) (measurement), [45-public-launch-readiness.md](./45-public-launch-readiness.md) (launch gate, rollback), [57-offline-map-experience.md](./57-offline-map-experience.md) (duplicate of plan 74, fold candidate), [66-year-pages.md](./66-year-pages.md) (stack base, PR #22), [67-search-discoverability.md](./67-search-discoverability.md) (next in stack), [72-change-notifications-webhooks.md](./72-change-notifications-webhooks.md) (change-id stand-in plan 77 replaces), [74-offline-map.md](./74-offline-map.md) (offline build, binary icons), [76-citable-queries.md](./76-citable-queries.md) (fingerprint stand-in plan 77 replaces), [77-event-version-history.md](./77-event-version-history.md) (version rows the stack rewires onto).

## Why this plan exists

On 2026-12-13 James authorized building plans 66-80, each on a branch
with a PR and a Vercel preview, nothing merged until he reviews plan 66.
All fifteen were built locally and verified in isolation against the
plan-66 base. Plan docs landed on main (73ed988). Two PRs are open:
#21 (backlog literal-backslash-n fix) and #22 (plan 66 year pages,
head e3fa290f, Vercel preview deployment completed 2026-12-13). The
push stopped at plan 67 when its branch-creation approval expired
unanswered; plans 67-80 are still local, plan 67 integrated and staged,
68-80 not yet integrated. The E2E workflow run for PR #22 failed on
2026-12-13 (GitHub notification), on top of the e2e-real suite that has
been red since PR #19 and is owned by plan 35.

That state is the product risk now, not a missing feature. Fifteen
unmerged slices were each verified against a base that does not include
the other fourteen. Several depend on foundations that are plans, not
code (37, 38, 39, 43, 44, 47, 51, 53, 59, 61, 62, 63, 65), so they ship
as honest minimal slices with logged gaps: plan 72 signs webhooks with
a change-id standing in for a version id, plan 76 fingerprints results
standing in for version rows, plan 74 packs event data but not tiles,
plan 80 emits placeholder UIDs and a 0900-01-01 placeholder date, plan
75 carries a hebrew-arithmetic enum question, plan 74's PNG icons
cannot go through the connector at all (UTF-8 only) and need a manual
add. Every week the stack sits, main and the local trees drift further
apart and the integration cost compounds. Meanwhile the daily research
loop has produced 80 plans; plan 81 is deliberately not a new surface.

Pushback, stated plainly: stop adding reader surfaces until this stack
lands or is consciously cut. The backlog's open questions already run
to 152. The next unit of value is a merged, deployed slice a reader can
use, not plan 82.

## What landing the stack means

A bottom-up drain of a fifteen-deep stack, one PR at a time, each
re-verified on top of everything below it before it is pushed, each
merged only after James's review of the one below it has set the
pattern. Standard stacked-PR practice is explicit on the mechanics:
PR 1 targets main, PR N targets PR N-1's branch, merges proceed
bottom-up one at a time (never merge the tip and land everything at
once), each layer compiles, passes its tests, and is deployable on its
own, and when a lower layer changes after review, everything above it
is rebased and CI re-runs per layer. GitHub's own stacked-PR support
adds that a layer merges only when every PR below it is approved with
passing checks and the stack history is linear, with a cascading
rebase to restore linearity after the trunk moves.

Two constraints are specific to this repo:

- No merge queue. GitHub merge queues are available in public
  repositories owned by an organization, or private repositories on
  Enterprise Cloud. This is a personal-account public repo, so the
  queue is not an option; the substitute is the strict rule that a PR
  must include current main (or its stack parent, freshly rebased) and
  pass required checks on that exact head before merging.
- Approvals are the bottleneck, not code. Each plan costs roughly
  three approval cards (branch, push, PR) in the current connector
  flow, and an expired card stops the run. The drain therefore batches
  by session: James approves a sitting, the agent pushes as many
  layers as the approvals allow, and the state after each layer is
  written down before the next starts, so an expired card mid-stack
  loses nothing.

## Order of operations

1. **PR #21 first.** It is docs-only, fixes 176 literal backslash-n
   sequences in plans/25-product-backlog.md steps 42-56, and every
   later backlog edit (including this plan's step) conflicts with it
   until it lands. Merge it before touching the backlog again.
2. **Triage the PR #22 E2E failure before review.** Distinguish three
   cases and record which one it is in the PR: (a) the pre-existing
   e2e-real red from plan 35, unrelated to year pages; (b) a real
   regression from plan 66; (c) flake or environment. Case (b) gets
   fixed on the plan-66 branch. Case (a) does not block plan 66, but
   it must be named as known-red in the PR so "checks failing" never
   becomes background noise nobody reads. Plan 35 remains the owner of
   making e2e-real green and of the required-check decision; this plan
   only refuses to merge fifteen layers on top of an unexplained red.
3. **James reviews PR #22** (the trust step he set on 2026-12-13):
   preview URL, the five-event gate behaviour on the current 44 seed
   events (no single year clears it; the 1860s, 19th century, 20th
   century, and 2nd millennium rollups do), honest empty states for
   born/died and key topics. His verdict sets the bar for the other
   fourteen: merge as-is, merge with named fixes, or cut.
4. **Drain 67-80 in numeric order**, because the integration driver
   and the staged trees already assume it, with three exceptions
   handled explicitly rather than discovered mid-merge:
   - Plan 77 lands before the final wiring of 72 and 76 is judged:
     when 77's version rows exist in the stack, 72's change-id and
     76's fingerprint stand-ins are replaced, in their own follow-up
     commits on their branches if they merged earlier, or folded in
     before push if they have not. A stand-in that reaches main must
     carry a dated TODO naming plan 77, never silent permanence.
   - Plan 57 folds into plan 74. Plan 57 was drafted, never coded;
     plan 74's build is the offline implementation. Mark 57 superseded
     in the index and backlog in the same docs commit that registers
     this plan's backlog step, after PR #21 lands. Do not build 57.
   - Plan 74's PNG icons (public/icons/icon-192.png, icon-512.png)
     are added manually by James or via a local git push, since the
     connector push is UTF-8 only. The plan 74 PR states this in its
     body and is not mergeable until the icons are in the branch or
     the manifest references are removed.
5. **Re-verify each layer on its real base.** Isolation verification
   against the plan-66 base is not evidence about the stack. Before
   each push: type-check, production build, the plan's own verify
   script (years:verify, discoverability:verify, and their siblings),
   and a curl pass over the new routes on the preview deployment.
   Shared-file collisions are known in advance and checked by name:
   app/layout.tsx (74, 79), middleware.ts CSP and rate limits (68, 71,
   74, 76; plan 74's manifest-src 'self' must survive every CSP merge
   or the manifest silently breaks), MapView.tsx (69, 74, 76, 78, 79),
   lib/postgres-storage.ts ensureSchema (73, 75, 76, 77),
   lib/server-storage.ts mutation hooks (73, 77), package.json scripts
   (every layer; plan 80's calendar-feeds:verify rename is the
   precedent), and the sitemap (67's segmented sitemaps absorb 71's
   /near and 80's /calendars; app/sitemap.ts deletion rides with 67).
6. **Cut criteria, decided before sentiment sets in.** A layer is cut
   (branch kept, PR closed, plan marked deferred in the backlog) if
   integrating it on its real base takes more than one sitting, if its
   honest slice is so stubbed by missing foundations that a reader
   would meet mostly empty states, or if James's plan-66 review sets a
   bar it cannot meet. Cutting is a success outcome of this plan, not
   a failure; fifteen merged stubs are worse than eight merged
   features. Candidates to scrutinize first, on stub-depth grounds:
   75 (calendar conversion depth), 80 (placeholder UID and date), 72
   (no real external consumer yet).
7. **Freeze rule while draining.** No new surface plans (82+) until
   the stack is merged or cut to a named remainder. Daily research
   during the freeze goes to: ingestion sources and the curl ingestor
   (standing directives, plans 26-29), the curated-44 elimination
   path, E2E repair evidence for plan 35, and refining the foundation
   plans the slices stubbed (37, 38, 43, 59). A genuinely urgent bug
   fix plan is exempt; a new reader surface is not.

## What this plan is not

- Not a merge of the tip. Landing all fifteen at once via the top
  branch destroys per-layer review and makes any regression
  unbisectable.
- Not a substitute for plan 35. e2e-real green plus a required check
  is plan 35's deliverable; this plan only triages and labels the red.
- Not a launch. Merged layers deploy behind the same posture as
  today; plan 45 owns the public launch gate.
- Not permission to start plan 82 surfaces, and not a relitigation of
  standing directives: the 44 curated events are still eliminated,
  ingestion is still not PDF-only, the Wikidata pilot is still
  global, Britannica is still link-only, and dedup judging is still
  Jev with deterministic blocking in front. Splink stays out.

## Sequencing

Immediately, ahead of every other backlog step: this plan is the gate
the other steps wait behind. It needs James for exactly three things,
in order: merge PR #21, review PR #22, and approve push sittings for
67-80 (or cut them). Everything else is agent work with written state
after each layer. The plan 26 global Wikidata pilot is not blocked by
this plan and should proceed in parallel whenever James wants the
data side moving; front doors without ingested events are gates with
nothing behind them, which is the deeper reason to freeze new
surfaces.

## Done when

- PR #21 merged; backlog edits resume on clean text.
- PR #22's E2E failure classified in the PR as pre-existing,
  regression, or flake, with a fix if it is a regression.
- James's plan-66 verdict recorded, and the bar it sets written into
  the backlog.
- Every plan 67-80 is in exactly one state, recorded in the backlog:
  merged to main with preview verified, cut with a reason, or named
  remainder with a date to revisit. No plan is "local, awaiting
  approval" with no owner.
- Plan 57 marked superseded by plan 74 in index and backlog.
- No stand-in (72 change-id, 76 fingerprint, 80 placeholder UID/date)
  sits on main without a dated TODO naming its replacement plan.
- The freeze lifts explicitly, by James's word, not by drift.

## Open questions for James

1. Drain or cut: push all of 67-80 in sittings you approve, or cut
   the stub-heaviest layers (75, 80, 72 named above) now and drain
   the rest?
2. Merge bar: does plan 66 merge on your review plus known-red
   e2e-real labelled as plan 35's, or does nothing merge until
   e2e-real is green?
3. Freeze: do you accept no new surface plans until the stack lands,
   with daily research redirected to ingestion, curated-44
   elimination, and foundation plans?
