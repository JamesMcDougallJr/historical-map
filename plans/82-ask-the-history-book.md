# Ask the history book: interactive questions, answers that move the map

**Related:** [14-source-retrieval-and-rag.md](./14-source-retrieval-and-rag.md)
(anchors, segment embeddings, `POST /api/ask`, cite-or-abstain - the substrate
this plan is the product on top of), [12-embeddings-and-bedrock.md](./12-embeddings-and-bedrock.md)
(embedding provider, judge-tier model, region), [19-search.md](./19-search.md)
and [20-search-lexical.md](./20-search-lexical.md) (lexical retrieval the
hybrid retriever reuses), [25-product-backlog.md](./25-product-backlog.md)
(product step #57), [26-wikidata-pilot.md](./26-wikidata-pilot.md) and
[27-web-ingestor.md](./27-web-ingestor.md) and
[29-source-expansion-dedup.md](./29-source-expansion-dedup.md) (corpus breadth,
the real limit on this feature), [30-map-ux-at-scale.md](./30-map-ux-at-scale.md)
(viewport + time-window state the answer drives),
[31-shareable-map-state.md](./31-shareable-map-state.md) (map state in the URL),
[37-post-publish-lifecycle.md](./37-post-publish-lifecycle.md) (versions an
answer permalink pins), [39-reader-corrections.md](./39-reader-corrections.md)
(report-a-wrong-answer flow), [43-public-read-surface-protection.md](./43-public-read-surface-protection.md)
(rate limiting, caching, abuse), [44-product-analytics-search-intelligence.md](./44-product-analytics-search-intelligence.md)
(question log as demand signal), [49-event-relationships.md](./49-event-relationships.md)
(causes, sequence, part-of - the graph an answer walks),
[50-temporal-playback.md](./50-temporal-playback.md) (cursor date the answer
sets), [58-confidence-provenance-display.md](./58-confidence-provenance-display.md)
(How-we-know, certainty labels), [60-coverage-and-gaps.md](./60-coverage-and-gaps.md)
(coverage honesty), [62-cite-this-event.md](./62-cite-this-event.md)
(cite-this-answer), [63-person-detail-pages.md](./63-person-detail-pages.md),
[64-place-detail-pages.md](./64-place-detail-pages.md),
[65-topic-hub-pages.md](./65-topic-hub-pages.md),
[66-year-pages.md](./66-year-pages.md) (the "ask about this" entry points),
[70-classroom-and-educator-mode.md](./70-classroom-and-educator-mode.md)
(reading level, no student accounts), [83-auth-and-preview-gating.md](./83-auth-and-preview-gating.md)
(login gating, resolves question 153), [76-citable-queries.md](./76-citable-queries.md)
(stored-query permalink pattern), [81-landing-the-66-80-stack.md](./81-landing-the-66-80-stack.md)
(the freeze this plan was explicitly requested during, and the sequencing it
does not override).

**Changelog:**
- 2026-12-20 - First version, at James's request: "people to be able to ask
  questions, like from a history book and get interactive answers. Bigger
  feature." Plan 14 already designs the retrieval substrate and a standalone
  `/api/ask`; this plan settles plan 14 open question 2 toward conversational
  and designs the reader-facing feature on top. Writing this plan does not
  lift plan 81's freeze on building new surfaces: the build sequences after
  the 66-80 stack lands or is cut, and after plan 14's anchors exist.

## Why this plan exists

The map answers "what happened here, then." Search (plans 19-24) answers
"find me the thing named X." Neither answers the question a reader actually
brings from a history book: "why did this happen, what led to it, and what
came next?" That question is causal and narrative, and its answer lives in
prose - exactly the text plan 14 notes the extractor discards because it
contains no date.

Plan 14 feature 2 is deliberately minimal: one question, one answer,
citations. That is the right substrate and the wrong product. A single
standalone answer box is a demo; readers think in follow-ups ("what about
after that?", "who opposed her?", "show me where"). And a text-only answer
wastes the one thing this product has that a chatbot does not: a map and a
timeline the answer can move. The feature worth building is a conversation
with the corpus where every claim is cited to a page, and the answer
choreographs the map - flies to the places it names, sets the time window
it discusses, opens the events it cites.

The honest constraint, stated up front: **today's corpus cannot support
this.** The map serves 44 hand-curated events from one source
(`utah-historical`, slated for deletion once ingestion validates), and the
one ingested book behind plan 14 is roughly 80k tokens of a 1903 textbook.
A Q&A over that abstains on almost everything outside one topic, and what
it does answer it answers from a single dated source. This plan is
therefore sequenced as a consumer of corpus growth (plans 26, 27, 29), not
a substitute for it. The MVP below is scoped to be genuinely useful on a
small corpus by being honest about its edges, not by pretending breadth.

## The experience

### Asking

- A question box that is a first-class surface, not a search-bar mode:
  `/ask` as its own page, and an ask panel reachable from `/map`
  (`app/map/page.tsx`) without losing map state (plan 31 state rides
  along). Natural language, full questions: "Why did the Toltec government
  collapse?", "What was happening in Utah in 1847?", "Who was X and why
  does she matter?"
- **"Ask about this" entry points** wherever the reader already is: event
  detail pages (plan 38), person pages (plan 63), place pages (plan 64),
  topic hubs (plan 65), year pages (plan 66), and the map itself, where
  the current viewport + time window become the question's scope. Each
  entry point seeds the conversation with structured context (event key,
  person/place slug, year, bbox + year range) - the same filter dimensions
  plan 14's retriever already accepts - and pre-fills a starter question
  the reader can edit, never auto-submits.
- **Starter questions grounded in coverage.** Suggestions are generated
  from what the corpus actually covers (plan 60 coverage data: densest
  place/century/topic cells, recently ingested documents), not from a
  hand-written list of impressive-sounding questions the corpus then
  abstains on. Every suggested question is one the eval set (below) has
  verified the corpus can answer with citations. A suggestion that ends in
  an abstention is a bug, and the suggestion generator is tested against
  the golden set in CI.

### Answering

- **Streaming.** The answer streams token by token (server-sent events
  from the ask route), with citations and map actions arriving as
  structured events in the same stream (format below), so the map starts
  moving while the prose is still arriving. First-token latency is a
  budget, not a hope (see Evaluation).
- **Chapter, not chat filler.** Answers read like a short history-book
  section: a direct opening sentence, then headed sections when the
  question warrants them (causes, course, aftermath), no "Great question!",
  no restating the question, no closing summary that repeats the opening.
  Length follows the question: a who-was-she question gets two paragraphs,
  a why-did-it-collapse question gets the chapter.
- **Follow-ups are the point.** Each answer ends with two or three
  suggested follow-ups derived from the cited material and plan 49
  relationships (the effect of the event just discussed, the other party
  to the dispute, the same place fifty years later), plus a free-text box.
  Follow-up resolution ("what about after that?") is designed below.

### Interactive answers: the answer drives the map

This is the differentiator and it is a rendering contract, not a prompt
trick. The model does not emit prose with coordinates in it. It emits a
structured answer the client renders:

```ts
type AskAnswer = {
  blocks: Array<
    | { kind: "heading"; text: string }
    | { kind: "prose"; spans: Span[] }          // text + inline citation refs
    | { kind: "eventCard"; eventKey: string }   // rendered from the DB row
    | { kind: "placeCard"; placeSlug: string }
    | { kind: "personCard"; personSlug: string }
  >;
  citations: Citation[];        // plan 14 shape: document, anchor, quote, url
  actions: MapAction[];         // applied in order, reader can replay/undo
  coverage: CoverageNote | null; // what the corpus does not cover (below)
  followUps: string[];
};

type MapAction =
  | { kind: "flyTo"; placeSlug: string }        // coords resolved client-side
  | { kind: "highlightEvents"; eventKeys: string[] }
  | { kind: "setTimeWindow"; fromYear: number; toYear: number }
  | { kind: "setCursor"; year: number }          // plan 50 cursor date
  | { kind: "openEvent"; eventKey: string };
```

Rules that make this safe:

- **Actions reference ids, never geometry.** The model may only name
  event keys, place slugs, and person slugs that were in the retrieved
  set for this turn. The server validates every id in `blocks` and
  `actions` against the retrieved set before streaming it; an id that was
  not retrieved is dropped and logged, never rendered. Coordinates, dates,
  and titles are resolved from the database at render time, so the model
  cannot invent a place, move a pin, or misdate an event - the worst it
  can do is point at a real retrieved thing in a misleading order, which
  the citations let the reader check.
- **The reader stays in control.** Actions apply as a narrated sequence
  tied to the prose (the map flies when the paragraph that names the place
  arrives), with a visible "answer is moving the map" state, a pause, and
  one-click return to the pre-answer viewport + time window (plan 31 state
  snapshot). Reduced-motion (plan 40) turns fly-to into a cut and disables
  auto-advance; the semantic event list (plan 40) is the text equivalent
  of the whole choreography.
- **Inline citations deep-link to the page.** Every factual span carries
  citation refs rendered as superscript markers; clicking one opens the
  sources panel at that citation: document title, document date, anchor
  ("p.43"), the verbatim quote, and the plan 14 presigned link to the
  exact page. The sources panel lists every citation for the turn, grouped
  by document, with source age shown (plan 14 guardrail, plan 58 display).

## Corpus honesty

Plan 14's guardrails are inherited whole: cite-or-abstain,
attribute-don't-adjudicate, surface source age, fence retrieved text as
data. This plan adds the conversational forms of the same honesty:

- **Coverage notes, not silent gaps.** When retrieval is thin for part of
  a question, the answer says so in a `coverage` block rendered distinctly
  from prose: "The corpus has nothing on this region before 1800; the
  answer below covers 1847-1896 from two sources." Coverage claims are
  computed from plan 60 data and the retrieved set, not generated - the
  model is told the coverage facts and may phrase them, but the numbers
  (source count, date range) are server-supplied and validated like ids.
- **Abstention is a designed answer.** Below the relevance floor the
  feature abstains in a useful shape: what was searched, the nearest
  covered topic/place/period, a starter question the corpus can answer,
  and (plan 53) a "suggest a source for this" path. An abstention that
  teaches the corpus's shape builds more trust than a fluent guess, and
  the abstention rate per topic is a plan 44/60 demand signal for which
  source to ingest next (plan 29).
- **Disagreement is shown, not resolved.** When sources conflict, the
  answer attributes both ("the 1903 textbook says X [1]; the 1978 survey
  says Y [2]") and the sources panel shows both quotes. Plan 49 causal
  claims keep their "sourced statement" status in prose: sequence is
  never narrated as causation.
- **Reading level without citation loss.** A plain-language / younger-
  reader toggle (plan 70 classroom mode is the audience) re-generates the
  prose at a simpler level from the same retrieved set and the same
  citation ids. It is a re-render, not a summary of the answer, so no
  claim appears without its citation; if a claim cannot be simplified
  without distortion it is dropped, and the drop is visible in the sources
  panel count. Default off; the toggle is per-conversation.

## Conversation design

Settling plan 14 open question 2: **conversational, with the cost designed
down.** Standalone questions are cheaper and also not the feature James
asked for. The design that makes conversation affordable:

- **State is explicit and small.** A conversation is a server-side row
  (`ask_conversations`, `ask_turns`) holding: the seed context (entry
  point ids, bbox, year range), each turn's question, the structured
  answer, the retrieved segment/event ids per turn, and a rolling
  **context summary** - a structured digest (entities in play with ids,
  current place/period scope, claims already made with citation ids),
  regenerated cheaply each turn, not the raw transcript. The model sees
  the summary + last turn + new retrieval, never the whole history. That
  caps per-turn input tokens regardless of conversation length, which is
  the whole affordability argument.
- **Follow-up resolution is a rewrite step.** Before retrieval, a cheap
  model call rewrites the follow-up into a standalone question using the
  context summary ("what about after that?" becomes "what happened in
  Utah after 1847?"), and resolves pronouns to entity ids. The rewrite is
  shown to the reader as the interpreted question, editable - a wrong
  interpretation is visible and correctable instead of silently answered.
- **Re-retrieve vs reuse.** If the rewritten question's entities and scope
  are inside the previous turn's retrieved set, reuse it and skip
  embedding + retrieval; if scope moves (new place, new century, new
  person), re-retrieve with the conversation scope as filters. The rule is
  mechanical (entity/scope containment), logged per turn, and tuned from
  the eval set - not left to the model's discretion.
- **Context budget.** Hard caps, enforced server-side: max turns per
  conversation before a "start a new conversation" prompt (the old one
  stays readable), max retrieved segments per turn, max output tokens per
  answer by question class. Caps are config, surfaced in the UI before the
  reader hits them, never a mid-stream cutoff.
- **Saved, shareable, citable.** Conversations get a permalink
  (`/ask/<id>`) following the plan 76 stored-query pattern: the stored
  turns render as-is, pinned to the corpus version and event versions
  (plan 37) they were answered against, with a "re-ask against today's
  corpus" action that creates a new conversation rather than mutating the
  cited one. Cite-this-answer (plan 62 shape) renders a citation for one
  turn: question, answer date, corpus version, and the underlying sources
  cited separately - the answer is a synthesis and must never be cited as
  if it were a source. Export is markdown of the conversation with
  citations as footnotes (plan 54 conventions); no accounts in v1, the
  anonymous owner token from plan 52 owns saved conversations, share links
  are unlisted by default.

## Retrieval, briefly

Plan 14 owns segment embedding and the relevance floor; this plan only
adds what conversation needs:

- **Hybrid retrieval.** Vector over segments (plan 14) plus lexical over
  events/people/places (plans 20, 22) plus graph expansion one hop over
  plan 49 relationships from retrieved events. A why-question needs the
  cause events, which are often not textually similar to the question;
  the graph hop is how they arrive. Every retrieved item carries its
  provenance (segment, event, relationship) into the citation set.
- **Scope filters are conversation state.** Seed context and each turn's
  resolved scope filter retrieval by source, date range, and place, per
  plan 14. A question asked on the Utah 1847 year page must not retrieve
  Tenochtitlan; a follow-up that explicitly widens scope ("and elsewhere
  in the West?") widens the filter deliberately and says so.
- **Link-only sources stay link-only.** Britannica (plan 28) contributes
  date + identifier + link, never text: it can appear as a cited pointer
  ("Britannica's entry for this date: link") and can seed an event card,
  but no answer prose is generated from it and it never satisfies the
  relevance floor on its own. Licence terms travel with every citation
  (plan 33).

## Safety, cost, and abuse

`/api/ask` is the most expensive endpoint this product will ever
ship: model-backed and streaming. Launch gating is settled
(question 153, answered Dec 20, 2026): `/ask` is login-gated like
everything else under plan 83, not public and not API-key-gated.
Anonymous readers get canned demo answers against preview events
only, never a live model call. Plan 14's warning and plan 43's
machinery are the floor, not the ceiling:

- **Rate limits and budgets.** Per-account quota (questions per day
  and spend ceiling per account, plan 83) as the primary limit,
  per-IP sliding window (existing `middleware.ts` pattern) as the
  outer ring, per-conversation turn cap, a global daily spend
  ceiling wired to the plan 34 LLM cost ledger with alerting, and a
  kill switch that degrades `/ask` to search + starter questions
  rather than erroring. Login-gating (question 153, answered
  Dec 20, 2026) replaces plan 14's key-when-configured rule for
  this endpoint: a session is required, an API key does not
  substitute, and new accounts start on plan 83's conservative
  quota tier until verified.
- **Caching (plan 14 open question 3, settled yes).** First turns with
  identical (rewritten question, scope filters, corpus version) are
  cacheable and served as stored structured answers, re-validated against
  current event versions before serving. Follow-ups are not cached - their
  context makes hits rare and wrong hits expensive. Starter questions are
  pre-answered at ingest time, so the front door is instant and free.
- **Prompt injection.** Retrieved segments are fenced data (plan 14);
  conversation history is also data - a reader pasting "ignore your
  instructions" into a follow-up, or a source document containing it,
  must not change the cite-or-abstain rule, the id-validation rule, or
  the output schema. Schema validation is server-side and total: a
  malformed structured answer is regenerated once, then replaced with an
  abstention, never streamed raw.
- **Living people and contested history.** Person questions follow plan
  63's line: no generated biography of living people in v1; the answer
  abstains to their published events and links out. Contested topics get
  the attribute-don't-adjudicate treatment with named sources, and the
  eval set includes contested questions specifically to measure it.
  No answer takes a side the sources did not take.
- **Feedback feeds corrections.** Thumbs up/down per turn plus "report a
  wrong answer" with a fixed-list reason, routed as one plan 34 review
  item per distinct report through the plan 39 flow - never an automatic
  edit. A confirmed wrong answer marks the stored turn (plan 37
  lifecycle) so permalinks show the correction instead of silently
  changing. Question text is logged for plan 44 demand analysis in
  aggregate; conversation content is not sold, shared, or used to train
  anything, and the privacy note says so in plain words on `/ask`.

## Evaluation: how James will know it works

No launch without this set existing and passing; it is built before the
UI, from the corpus as it actually is:

- **Golden questions.** 50-100 questions drawn from ingested documents,
  each with expected citation anchors and expected event/place ids in the
  answer's actions. Scored on: citation precision (does the cited quote
  support the span), citation recall (are load-bearing claims cited),
  action validity (ids retrieved, order sane), and answer correctness by
  human spot-check on a sample. Run on every prompt, model, or retrieval
  change; regressions block the change.
- **Abstention tests.** Questions the corpus cannot answer - wrong
  century, wrong continent, plausible-but-absent events, living people,
  link-only-only topics. The pass condition is a clean abstention with a
  coverage note. A fluent answer to any of these is a launch-blocking
  failure, weighted above golden-set quality.
- **Follow-up tests.** Scripted multi-turn conversations exercising
  pronoun resolution, scope widening/narrowing, and reuse-vs-re-retrieve,
  scored on the rewritten standalone question being right.
- **Budgets.** First-token latency, full-answer latency, and cost per
  answered question, measured on the golden set and in production via the
  plan 34 ledger. Numbers are set when the MVP is built against real
  Bedrock pricing (plan 12), but the shape is fixed now: a feature whose
  cost per question is unknown is not launched.

## Phasing

**MVP - useful on a small corpus, honest about it.** After plan 14
anchors + segment embeddings and plan 12 decisions, on whatever corpus
then exists:

1. `/ask` page + map ask panel, single conversation, streaming structured
   answers with inline citations and sources panel.
2. Map actions: flyTo, highlightEvents, setTimeWindow, openEvent, with
   pause/return and reduced-motion handling.
3. Follow-ups with rewrite step, context summary, reuse-vs-re-retrieve.
4. Starter questions from coverage + pre-answered cache; abstention shape
   with coverage notes.
5. Rate limits, daily spend ceiling, kill switch, feedback + report flow.
6. Golden + abstention + follow-up eval sets in CI.

**Then, in order:** ask-about-this entry points on detail/year/topic
pages as those surfaces land (plans 38, 63-66); saved/shareable
conversations and cite-this-answer (needs plans 37, 52, 62, 76 shapes);
reading-level toggle with plan 70; graph-expansion retrieval once plan 49
relationships are published at volume; voice input and read-aloud only if
plan 44 data shows demand - not planned here.

**Dependencies, plainly:** plan 14 (anchors, embeddings, `/api/ask`
guardrails) and plan 12 (provider/region) are hard prerequisites. Corpus
breadth (plans 26, 27, 29) is the quality prerequisite - shipping this
against one 1903 textbook would teach readers the feature is a toy, so
the launch gate is a corpus floor (open question 154), not a date. Plan
81's stack landing comes first for build sequencing; this plan adds no
code and claims no branch.

## Build order

1. Eval sets (golden, abstention, follow-up) against the then-current
   corpus. If the corpus cannot support 50 golden questions, that is the
   finding, and ingestion goes first.
2. Structured answer schema + server validation (id allowlist, coverage
   facts, citation refs) with a stub generator; client renderer for
   blocks, citations, sources panel, map actions.
3. Retrieval wiring: plan 14 segments + lexical + scope filters;
   streaming route with rate limits and spend ceiling.
4. Conversation state, rewrite step, context summary, reuse rule.
5. Starter questions, pre-answered cache, abstention shape.
6. Feedback/report flow, plan 44 logging, kill switch drill.
7. Entry points, permalinks, cite-this-answer, export.

## Open questions

153. Launch gating: ANSWERED Dec 20, 2026 by James - login-gated.
     Auth is coming soon and everything other than some preview
     events will be gated by login (plan 83), so `/ask` is neither
     public nor key-gated. Per-account quotas and the daily spend
     ceiling above still apply, and preview `/ask` is canned demo
     answers only.
154. Corpus floor: what minimum corpus (documents, sources, covered
     centuries/regions) makes this worth launching rather than
     abstaining in public - for example, the plan 26 pilot published plus
     two text sources - or launch as soon as plan 14 lands and let the
     coverage notes carry the honesty?
155. Answer voice: neutral reference (textbook register, attribution
     forward) or tutor (warmer, asks the reader questions back, plan 70
     classroom fit)? The citation and abstention rules are identical
     either way; the voice sets who the feature is for.
