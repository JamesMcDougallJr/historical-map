# Auth and preview gating: login for the map, preview events for everyone else

**Related:** [82-ask-the-history-book.md](./82-ask-the-history-book.md)
(answers its open question 153: `/ask` is login-gated like everything
else, not public and not API-key-gated),
[43-public-read-surface-protection.md](./43-public-read-surface-protection.md)
(rate limiting and caching, now per-account as well as per-IP),
[45-public-launch-readiness.md](./45-public-launch-readiness.md) (the
launch gate this plan rewrites),
[38-event-detail-pages-seo.md](./38-event-detail-pages-seo.md) and
[67-search-discoverability.md](./67-search-discoverability.md) (the
indexable surface that shrinks to the preview set),
[52-saved-collections.md](./52-saved-collections.md) and
[61-follow-place-or-period.md](./61-follow-place-or-period.md) (the
anonymous owner token this plan retires),
[55-embeddable-map-widget.md](./55-embeddable-map-widget.md),
[59-public-read-api.md](./59-public-read-api.md),
[44-product-analytics-search-intelligence.md](./44-product-analytics-search-intelligence.md)
(the cookieless assumption this plan ends),
[25-product-backlog.md](./25-product-backlog.md) (step 58, open
questions 156-158).

**Changelog:**
- 2026-12-20 - Created at James's decision, same day as plan 82:
  "we're adding auth here soon so, everything other than some preview
  events will be gated by login." Queued for the weekly batched plan
  push, not pushed on its own. This is a pivot, not an addition: a
  dozen plans were written for a public, no-accounts product, and
  this plan reconciles each of them explicitly instead of letting a
  coding agent discover the contradictions one surface at a time.

## The decision, and what it costs

Everything is behind login except a preview set of events. That
sentence reverses the load-bearing assumption of plans 38, 52, 53,
55, 56, 59, 61, 62, 66, 67, 70, 72, 76, 79 and 80, which is why it
gets a plan of its own rather than a note in plan 45.

What gating buys:

- **Cost control with a name on it.** `/api/ask` (plan 82), semantic
  search (plan 23) and the read API (plan 59) stop being billable by
  anonymous strangers. Per-account quotas replace per-IP guesswork,
  and abuse has a revocable identity attached.
- **An owner identity.** Collections (plan 52), follows (plan 61),
  saved conversations (plan 82), corrections history (plan 39) and
  API keys (plan 59) all currently invent their own anonymous token.
  One account replaces four tokens.
- **A reason to return that the product can see.** Plan 44's demand
  signal gets a denominator: not just what was searched, but by how
  many distinct readers, and whether they came back.

What gating costs, stated plainly so the preview design can pay it:

- **Discoverability collapses to the preview set.** Gated pages are
  not indexable. Plans 38, 63, 64, 65, 66 and 67 built a crawlable
  front door for every event, person, place, topic and year; under
  gating, search engines and AI crawlers see only what preview
  exposes. Long-tail search traffic ("what happened in [small town]
  in [year]") is exactly the traffic a history map would win, and
  most of it is surrendered. The preview set is therefore not a
  marketing garnish; it is the entire organic acquisition surface,
  and section 2 designs it that way.
- **Shared links stop working for strangers.** Plans 31, 62 and 76
  assume a recipient opens a link and sees the thing. Under gating
  the recipient sees a login wall unless the linked content is in
  preview or the link carries a scoped grant (section 4).
- **Friction at the exact moment of curiosity.** Plan 79's first
  visit was designed to land a stranger on a populated map with zero
  asks. Now the first ask is an account. Preview has to deliver the
  populated-map moment before the ask, or conversion is a bounce.

None of this reopens the decision. It sizes the preview tier.

## 1. The three tiers, and the reconciliation table

Every surface is exactly one of **preview** (no login, indexable),
**gated** (login required, server-enforced), or **exempt** (no
login by design, token- or licence-scoped, not indexable). No
surface is "sort of public". The table is the contract; a coding
agent adding a route classifies it here first.

| Surface | Tier | Why |
|---|---|---|
| Landing page, about, sources page (plan 33), coverage page (plan 60), pricing/terms/privacy if any | Preview | The pitch and the provenance story must be readable before signup; coverage honesty is a trust feature, not a gated one |
| Preview events: detail pages (plan 38), their map pins, their year/topic/person/place pages where the page's content is preview-only or preview-led | Preview | Section 2; the whole SEO surface |
| Full map `/map`, full timeline, search (plans 19-23, 68), compare (69), playback (50), near-me (71), what's new (73), on-this-day full set (56) | Gated | The product. Preview map shows preview events only |
| `/ask` and `/api/ask` (plan 82) | Gated | Answers backlog question 153. Preview gets canned demo answers only (section 2), never live model calls for anonymous traffic |
| Event/person/place/topic/year pages outside preview (38, 63, 64, 65, 66) | Gated | Same URL shape; logged-out request gets the gated response in section 3, not a 404 |
| Collections (52), follows (61), saved conversations (82), corrections/suggestions history (39, 53) | Gated, account-owned | The anonymous owner token is retired; claim-on-signup migrates existing ones (section 5) |
| Corrections and suggestions submission (39, 53) | Gated | Reverses the anonymous v1 in both plans and backlog questions 27 and 29. A correction from a known account is worth more in the plan 34 queue than an anonymous one, and spam stops being free. Logged-out readers see the form replaced by a login prompt, not a dead end |
| Embeds (55) | Exempt, preview-scoped | An embed on a teacher's site cannot demand our login. Embeds render preview events only, plus any events the embedding account explicitly published to that embed via a scoped embed token (section 4). Attribution bar unchanged |
| Public read API (59) | Exempt, key-scoped | Keys are issued to accounts and inherit the account's quota and standing; the API itself stays key-authenticated, never session-authenticated. Preview events are readable with a test key; full corpus needs a live key on a verified account |
| `/api/data/*` (internal read surface) | Gated | Session or internal key only. The current "missing key means allow" behaviour plan 14 flagged is deleted, not preserved |
| `/api/mcp` (plan 24) | Exempt, key-scoped | Same key model as plan 59, read-only as today. No anonymous MCP |
| Calendar feeds (80), follow feeds (61), what's-new RSS (73), on-this-day RSS (56) | Exempt, token-scoped | Feed readers cannot log in. Per-account unguessable feed tokens, revocable in settings, preview-only content for the public day feed. See section 4 |
| Webhooks (72) | Exempt, account-registered | Endpoints are registered by an account, signed as planned; delivery was never session-shaped |
| Data export (54) | Split | Monthly snapshot stays public (it is the licensing story and the bulk alternative to scraping); current-view export is gated, because it is a query over the full corpus |
| Cite-this-event (62), citable queries (76), share links (31) | Split | The citation text and metadata are always readable (a citation that 403s is broken); resolving the link to full content follows the tier of the content, with the logged-out shape in section 4 |
| Classroom student links (70) | Exempt, teacher-scoped | Students do not get accounts in v1. A teacher account issues a locked, expiring lesson link scoped to that lesson's events. See section 6 |
| Offline packs (57, 74) | Gated | Downloaded under an account, tied to it, expire with session policy; preview pack may ship in the service worker precache |
| Import/admin surfaces (`/map/import`, review queue plan 34) | Gated, admin role | Never merely logged-in; role-checked server-side |

Two rules fall out of the table and bind every future plan:

1. **Preview is a property of content, enforced in the query layer,**
   not a property of pages. An event is in preview or it is not
   (`events.preview` boolean plus the selection rule in section 2),
   and every read path - map query, search, detail page, sitemap,
   embed, feed, API test key - filters on it for anonymous callers.
   A page-level check with an unfiltered API behind it is a paywall
   made of CSS, and it will leak through `/api/data/search` within a
   week.
2. **Exempt means token-scoped, never anonymous-full-corpus.** Every
   exempt surface carries a revocable token tied to an account (or
   is preview-only). There is no anonymous path to non-preview
   content, including through feeds, embeds, exports, or OG-image
   and unfurl endpoints.

## 2. The preview tier: the whole front door

### Selection rule

"Some preview events" needs a rule a pipeline can apply and a
human can override, in that order:

- **Candidate pool:** published events in plan 46's highest
  significance band with a hero image (plan 48), a precise date
  (plan 32, no circa-only), a resolved place (plan 36 high band),
  and at least one citable source anchor (plan 14). Preview is the
  shop window; an event with no image, a fuzzy date and one weak
  source does not go in it no matter how significant.
- **Coverage constraint:** selection is stratified, not top-N. The
  set must span centuries and regions roughly in proportion to
  plan 60 coverage, with a floor per covered century, so the
  preview map does not read as "Utah plus the Second World War".
  Stratification is also the SEO compensation: preview year pages
  and topic pages exist across the timeline, so long-tail queries
  land somewhere real even when the specific event is gated.
- **Size:** start at 200-500 events, or 5-10% of the published
  corpus, whichever is smaller, and treat the number as a measured
  dial (plan 44 conversion by preview depth), not a constant.
  On today's 44-event corpus that arithmetic gives a handful of
  events, which is the honest signal that gating before corpus
  breadth (plans 26, 27, 29) leaves almost nothing to preview -
  sequencing in section 7 handles this; the rule does not bend to
  make the preview look bigger than the corpus is.
- **Stability:** preview membership changes on the plan 54 snapshot
  cadence, not continuously. An event leaving preview breaks
  indexed URLs and inbound links, so removals require the event to
  have been tombstoned or merged (plan 37), or a manual override
  with a recorded reason. Additions are free. Rotation for
  freshness ("preview of the month") is rejected: it trades indexed
  URLs for novelty, and novelty is what the gated product is for.
- **Manual override:** James can pin or exclude individual events
  (`preview_override` with reason, review-queue visible). The
  curated seed events are not preview by default; they retire per
  the standing directive and preview must not become their
  afterlife.

### What preview actually shows

- **Full content for preview events, not teasers.** A preview event
  page is the real plan 38 page: full text, sources, How-we-know
  block (plan 58), citation panel (plan 62), hero image. Blurred
  text and truncated paragraphs are dark-pattern territory and they
  also destroy the SEO value, since the indexable text is the
  product. The gate is on breadth, never on the honesty of what is
  shown.
- **Preview map:** `/map` logged out renders preview events with
  full plan 30 interaction - clustering, timeline, playback,
  semantic list (plan 40) - plus a coverage note in plan 60's shape:
  "Showing 312 preview events of 48,000. Log in to see the full
  map." The count is real and current, never inflated. Density
  honesty matters here: a preview map that looks complete teaches
  the reader the corpus is thin.
- **Preview front-door pages:** year, topic, person and place pages
  (63-66) render logged out when they contain at least one preview
  event, showing preview members in full and gated members as
  counted, titled stubs - title, date, place, no body text - each
  linking to login with a return URL. A stub is a table of contents,
  not a teaser: it proves the corpus has depth on this topic
  without giving the depth away, and stub titles are indexable
  text that carries some long-tail value honestly. Pages with zero
  preview members are gated outright.
- **Preview search:** lexical search (plan 20) over preview events
  plus stub-title matching over the full corpus, labelled as such.
  Semantic search (plan 23) is gated; it is a model-cost surface
  and a corpus-extraction surface.
- **Preview ask:** no live questions. `/ask` logged out shows 3-5
  canned demo conversations - real plan 82 answers, pre-generated
  against preview events, citations and map actions intact,
  labelled as examples - and the starter-question list with a login
  prompt on submit. A limited-free-questions tier is rejected for
  v1: it reintroduces anonymous model spend, the exact thing
  question 153 was decided against, for a demo the canned version
  already gives. Revisit only with plan 44 conversion data showing
  the canned demo underperforms.
- **Sitemaps and robots (plans 38, 67):** segmented sitemaps list
  preview URLs only. Gated URLs are excluded from sitemaps and
  carry `noindex` when rendered to a crawler-shaped request; they
  are not disallowed in robots.txt, because a crawler that cannot
  fetch the page cannot see the noindex or the preview stub, and
  the stub is the point. Structured data (plan 67's honest
  JSON-LD) ships on preview pages only. Plan 67's CI orphan check
  gains a sibling: no gated URL in any sitemap, and no preview page
  linking to a gated page without the stub treatment.
- **Conversion prompts:** one persistent, dismissible banner on
  preview surfaces ("You are seeing the preview map - log in for
  the full corpus"), login prompts at the moment of a gated action
  with return-to-where-you-were, and no modal on arrival, no
  countdown, no fake scarcity, no email capture before value.
  Plan 79's first-visit design now runs on the preview map, and its
  coach marks may not be spent on signup prompts.

## 3. Enforcement: server-side, in the query layer

- **Middleware is the coarse gate, not the only gate.** Next.js
  `middleware.ts` already exists (plan 43's limiter pattern); it
  gains session verification and route classification from the
  section 1 table: preview routes pass, gated routes redirect to
  `/login?return=<path>` for page requests and return 401 JSON for
  API requests, exempt routes pass to their token check. Middleware
  runs at the edge and cannot query Postgres per request cheaply,
  so it verifies the session token's signature and expiry only.
- **The API layer is the real gate.** Every route handler under
  `app/api/` resolves the caller to one of anonymous-preview,
  account, API key, feed/embed token, or admin, and passes that
  principal into the query layer (`lib/postgres-storage.ts` and its
  successors), which applies the preview filter for anonymous
  principals. A handler that forgets is caught by making the
  principal a required parameter, not an optional one with a
  permissive default. Plan 43's per-IP limits stay as the outer
  ring; per-account quotas (section 5) are the inner ring.
- **Gated page shape:** a logged-out request for a gated event page
  returns the stub treatment (title, date, place, source names,
  login prompt, `noindex`), HTTP 200. Not a redirect to a bare
  login form, which destroys the shared-link context, and not a
  404, which lies about the event existing and breaks plan 62
  citations. Merged and tombstoned semantics (301/410, plans 37,
  38) apply before the gate: a tombstoned event is 410 for
  everyone, preview or not.
- **Caching split (plan 43):** preview responses are CDN-cacheable
  as today. Gated responses are `private, no-store` unless the
  cache key includes the principal class; the plan 43 purge-on-
  publish hooks gain a purge-on-preview-change trigger. The failure
  mode being designed against is a CDN serving a logged-in full
  response to the next anonymous visitor, so the default for any
  route not explicitly classified preview is no-store.
- **Tests:** the e2e suite gains a gating matrix spec - for each
  route family in the table, anonymous, account, and token
  principals get the specified tier - run in the mocked suite, with
  the preview-filter leak test (anonymous search and map query
  return zero non-preview ids) in e2e-real. This matrix is a plan
  45 launch-gate item.

## 4. Tokens for the surfaces that cannot log in

Accounts issue scoped, revocable tokens; tokens never widen beyond
their scope, and every token names its account for quota and abuse
attribution:

- **API keys (plan 59):** issued from account settings, shown once,
  hashed at rest, `hm_live_` / `hm_test_` prefixes as planned. Test
  keys read preview only, so a developer can build against the API
  before verification; live keys read the full corpus under the
  account's quota. Key creation requires a verified email. Revoking
  a key is immediate and does not affect the session.
- **Feed tokens (plans 56, 61, 73, 80):** one token per feed
  subscription, embedded in the feed URL, rotatable from settings
  (rotation breaks the old URL loudly, with a 410 and a note in the
  feed body for one cycle). The public on-this-day feed carries
  preview events only and needs no token; a follow feed is
  account data and always token-scoped.
- **Embed tokens (plan 55):** the default embed is preview-only and
  tokenless, preserving plan 55's copy-paste shape. An account can
  mint an embed token scoped to a collection or a stored query
  (plan 76), which lets a teacher embed their lesson's events -
  including gated ones - on a class site. Token embeds are
  rate-limited per token (plan 43), carry the attribution bar, and
  can be domain-restricted by the owner. This is the one deliberate
  hole in the gate, and it is owner-consented, scoped, and
  revocable, which is what makes it a feature instead of a leak.
- **Share links (plans 31, 62, 76):** a share link to gated content
  resolves to the stub plus login prompt with return URL. An
  account can optionally mint a share grant - a signed, expiring
  (default 30 days), revocable link that shows that one view,
  collection, or conversation to whoever holds it. Grants are
  off by default, never created implicitly by copying a URL, and
  listed in settings so a forgotten grant is findable. Cite-this-
  event permalinks never carry grants; a citation resolves to the
  stub for strangers and the full version for accounts, which is
  the honest behaviour for a gated corpus.
- **Classroom lesson links (plan 70):** teacher-issued, scoped to
  the lesson's events and journey, expiring at term end by default,
  no student identity collected. Section 6.

## 5. Accounts as the owner identity

- **What an account owns:** collections (52), follows (61), saved
  conversations (82), correction/suggestion history (39, 53), API
  keys (59), feed and embed tokens, share grants, export history
  (54), and quota counters. One `users` table in the existing
  Postgres (plan 03's database, `lib/postgres-storage.ts`'s
  neighbours), foreign keys from each owned table, no second
  datastore.
- **Claim-on-signup migration:** plan 52's anonymous owner token
  and plan 61's follow token become claim credentials. When a
  reader signs up in a browser holding those tokens, the signup
  flow offers to attach the existing collections and follows to the
  new account; attaching re-keys the rows and retires the token.
  Tokens never claimed expire on plan 61's existing one-year rule.
  Device-local collections (plan 52 v1 localStorage) upload on
  first login with the same offer. Nobody loses a collection for
  having made it before accounts existed; that promise is in the
  signup copy.
- **Quotas, per account, replacing per-IP as the primary limit:**
  `/ask` questions per day and spend ceiling per account wired to
  the plan 34 cost ledger (plan 82's global ceiling stays as the
  outer bound); semantic search and API calls per minute/day by
  key; export rows per day. Quota exhaustion is a clear message
  with a reset time, never a silent degradation. New accounts start
  on a conservative tier that lifts after email verification and a
  short account age, which is the cheapest bot-farm defence that
  does not punish real readers.
- **Signup abuse:** email verification required before live API
  keys, embed tokens, or full `/ask` quota; disposable-email domain
  blocklist; per-IP and per-email signup rate limits (plan 43
  machinery); CAPTCHA only on velocity triggers, never on the
  default path, and an accessible alternative when it fires
  (plan 40). Passwords, if offered at all, get breached-password
  screening and Argon2id hashing via the provider - never hand-
  rolled, which is most of the provider argument below.
- **Recovery:** password reset and magic-link re-entry by email,
  session revocation ("log out everywhere") in settings, and a
  support path that does not involve James reading password hashes.
  Account recovery is also data recovery: collections and follows
  are the reader's work, and losing the account must not silently
  delete them (section 6 retention).

### Provider choice

The stack is Next.js 16 on Vercel (root package, `app/`, existing
`middleware.ts`), Postgres already in the repo, AWS already present
for S3 and planned Bedrock (plans 10, 12).

**Decided Dec 20, 2026: Auth0 is the provider** (James confirmed;
PR #39, "Add Auth0 login and keep the database and heavy features
behind it", merged the same day). What PR #39 already landed, and
what the rest of this plan builds on rather than replaces:
`@auth0/nextjs-auth0` v4, `middleware.ts` handing `/auth/*` to the
SDK and carrying its session cookie onto other responses,
`lib/auth/access.ts` deciding access, preview map for everyone,
and the database, live tiles, `/map/import`, `/api/parse*`,
`/api/fetch-content` and every write under `/api/data` requiring
either the API key or a signed-in user whose verified email is in
`ALLOWED_EMAILS`. Login stays off until `AUTH0_DOMAIN`,
`AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` and `AUTH0_SECRET` are all
set, so production, local dev and both E2E suites behave as before
until then. Known gap carried forward from PR #39: the admin app
ships `NEXT_PUBLIC_MAP_API_KEY` in its client bundle, so that key
is effectively public until it is rotated behind auth.

The allowlist is the v1 access rule, not open signup: an Auth0
account alone does not unlock the gated tier, a verified email on
the list does. Moving from allowlist to open signup is a later,
explicit step (section 7), taken only when quotas, abuse defences
and account export/deletion in this plan are in place. Sessions
resolve through the `lib/auth/access.ts` principal boundary, so
the rest of this plan stands as written.

Alternatives considered before the decision, kept for the record:

- **Auth0 (chosen, PR #39).** Hosted login, verified-email
  allowlist enforced in `lib/auth/access.ts`, session cookie via
  the Next.js SDK, no passwords or reset flows for us to run.
  Costs: per-user vendor pricing at scale, user identities in
  Auth0's cloud, and a hard dependency for the front door,
  accepted Dec 20 in exchange for not owning credential and
  deliverability surface while the corpus is small.
- **Auth.js (NextAuth) with the Postgres adapter.** Sessions and
  users in our own tables, email magic link and Google/Apple OAuth
  built in, no per-user vendor pricing, no new datastore. Costs:
  we own email deliverability for magic links and resets, and
  Auth.js's credentials (email/password) provider is deliberately
  thin - it expects you to bring hashing, throttling and reset
  flows. Best fit if login is magic-link plus OAuth and passwords
  are never offered.
- **Clerk.** Hosted UI, passwords, MFA, bot defence and account
  management done, Next.js middleware integration is first-class.
  Costs: per-monthly-active-user pricing that scales with exactly
  the growth gating is meant to create, user data in a vendor's
  cloud, and a hard dependency for the front door. Best fit if
  speed to a polished signup matters more than owning the user
  table.
- **Supabase Auth.** Postgres-native, row-level security story,
  magic link and OAuth included. Costs: it wants to be the database
  platform, and this repo already has Postgres, TypeORM migrations
  (plan 03) and a locked decision against a second datastore;
  adopting it for auth alone means running its auth schema beside
  ours and syncing identities. Weakest fit for this repo's shape.
- **Amazon Cognito.** Already in the AWS account that holds S3 and
  Bedrock, cheap at this scale, hosted UI available. Costs: the
  developer experience is the worst of the four, customising flows
  is painful, and local development against it is awkward for the
  e2e suites. Best fit only if consolidating vendors in AWS
  outweighs build speed.

**Decision: Auth0, confirmed by James Dec 20, 2026** (question
156 answered). The earlier draft of this plan recommended Auth.js
magic-link plus Google; PR #39 superseded that before this plan
landed, and the recommendation is withdrawn, not left standing
beside the decision. What Auth0 deletes is the same surface the
Auth.js recommendation was trying to avoid owning: password
storage, reset flows, breached-password screening and magic-link
deliverability are the provider's problem now. What it costs is
per-user pricing and vendor-held identities, revisited only if
pricing at real account counts says so; the principal boundary in
`lib/auth/access.ts` is where a future swap would land, not the
query layer.

Sessions: Auth0 session cookie as landed in PR #39, resolved to a
principal in `lib/auth/access.ts` on every request. "Revoke this
account's access now" is removing the email from `ALLOWED_EMAILS`
(or disabling the Auth0 user), effective on the next request
because access is decided server-side per request, not baked into
the cookie. Session lifetime and rolling expiry are Auth0 tenant
settings, reviewed at gate-flip time (section 7 step 4), not
defaults accepted blind.

## 6. Data, privacy, and the classroom exception

- **What is stored:** email, display name if given, auth provider
  ids, session rows, and the owned objects in section 5. No
  password hashes if magic-link-only. Search and ask history are
  stored only as plan 44 aggregates plus the reader's own saved
  conversations; raw question text follows plan 82's logging rule.
- **Analytics consent change (plan 44):** cookieless aggregate
  analytics can stay for preview traffic. Logged-in analytics is
  first-party and account-linked only where the feature needs it
  (quota, abuse, demand denominators); product analytics events
  carry a pseudonymous account id, never email, and the privacy
  note says which is which in plain words. The session cookie is
  strictly necessary; any non-essential cookie waits for consent
  where the launch jurisdictions require it (plan 45 gate).
- **Export and deletion:** account settings offer a full export
  (collections, follows, conversations, keys list, tokens list) in
  the plan 54 shapes, and account deletion that deletes owned rows
  and sessions, revokes tokens and keys, and anonymises correction/
  suggestion history rather than deleting review-queue records the
  corpus depends on. Deletion is self-serve, confirmed by email,
  effective immediately for access, with backups expiring on the
  plan 10 backup cadence and the privacy note stating that window.
- **Classroom (plan 70) and age:** plan 70's no-student-accounts
  design survives gating intact and becomes more important: a
  teacher account issues expiring lesson links (section 4), student
  answers stay device-local, no student data reaches the server.
  General signup carries an age floor (13, with the signup flow
  refusing below it) so COPPA-scope accounts are never created by
  accident; a classroom of under-13s uses the teacher link, which
  collects nothing. Whether schools later need managed student
  accounts is question 158, not a v1 build.
- **Admin is a role, not a flag on the reader account** James uses
  daily. Review queue (plan 34) and import surfaces require the
  admin role, granted out of band, with audit logging on review
  actions. The first admin account is seeded by migration, not by
  a signup race.

## 7. Sequencing: "adding auth soon" without breaking the front door

Auth lands before public launch (plan 45) and rewrites its gate;
it does not wait for the full corpus, but gating does not switch on
until preview can carry the front door. Order:

1. **Auth shell, gate off.** Provider integration, `users` and
   `sessions` tables, login/signup pages, `lib/auth.ts` principal
   resolution, account settings skeleton. Everything still public;
   accounts exist but unlock nothing yet. This is the reversible
   step and it can land any time.
2. **Preview machinery, gate still off.** `events.preview` plus
   selection job (section 2), preview filter in the query layer
   behind a feature flag, sitemap split, stub rendering, gating
   matrix tests. Verified against the full corpus while the gate
   is open, so leaks are found by tests, not readers.
3. **Claim-on-signup and quotas.** Collection/follow migration,
   per-account quotas in shadow mode (counted, not enforced),
   token issuance for feeds/embeds/API test keys.
4. **Gate on.** Middleware classification enforced, `/api/data/*`
   anonymous-allow deleted, CDN cache split live, conversion
   prompts on. One flag flip, rehearsed on a preview deployment
   with the gating matrix green, and reversible by the same flag
   for the first weeks. Plan 45's launch gate gains: gating matrix
   green, preview set populated and stratified, email
   deliverability verified, deletion/export working, privacy note
   published.
5. **Then:** live API keys at full corpus (59), embed tokens (55),
   share grants, classroom lesson links (70), `/ask` per-account
   quotas enforced when plan 82 builds. Each inherits the
   principal model; none re-invents it.

What breaks if gating ships before preview/SEO compensation, in
order of pain: indexed detail pages (38, 67) drop out of search
with nothing replacing them, and re-indexing preview later takes
weeks; shared links already in the wild (31, 62) hit a bare login
wall and the recipients never return; embeds (55) on third-party
sites break or demand login inside someone else's page; feed
subscribers (56, 61, 80) get 401s in readers that never surface
the error. Steps 2-3 exist so none of those are discovered in
production. Dependencies: plan 43 (limiter and cache machinery)
and plan 45 (launch gate) are hard prerequisites for step 4;
plans 52 and 61 must exist in at least token form before claim-on-
signup has anything to claim, but auth shell (step 1) waits for
nothing; the provider decision is made (Auth0, PR #39) and step 1
is partly landed already, so remaining step 1 work is the users
table, principal wiring into the query layer, and turning login
on in a preview deploy with the allowlist set.

## Open questions

156. Auth provider: ANSWERED Dec 20, 2026 - Auth0, confirmed by
     James, landed in PR #39 with verified-email allowlist access
     (`ALLOWED_EMAILS`) and login off until the Auth0 env vars are
     set. Auth.js, Clerk, Supabase Auth and Cognito were the
     considered alternatives; see Provider choice.
157. Preview size and authority: 200-500 events or 5-10% of corpus
     with stratified selection and manual pin/exclude (proposed),
     or a smaller hand-curated set James picks event by event, or a
     larger share if conversion data says the gate is starving the
     funnel? And who reviews preview membership changes at each
     snapshot - James, or the selection job alone with overrides
     only?
158. Classroom and age: teacher-issued expiring lesson links with
     no student accounts and a 13+ signup floor (proposed), or
     managed student accounts under a teacher/school admin from
     the start, with the COPPA and school-privacy obligations that
     brings?
