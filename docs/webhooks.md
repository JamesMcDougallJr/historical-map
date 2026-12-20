# Change notifications: webhooks for API consumers (plan 72)

Webhooks push a small signed notice when a published event changes, so API
consumers do not have to poll. Delivery is at-least-once and unordered.
Bootstrap from the plan 54 snapshot, then subscribe; a webhook feed is not
a way to backfill history, and a consumer that missed a month re-syncs from
the snapshot, not by replaying the dead-letter queue.

## Status of the foundations

This is the honest slice built on what exists. Plan 59 API keys, plan 37
version rows, plan 34 BullMQ queues, plan 43 limits, plan 44 analytics, and
plan 38 detail pages are plans, not code. What stands in for them:

- Auth is a bearer key from `WEBHOOK_API_KEYS` (comma-separated, one owner
  per key), falling back to `MAP_API_KEY` as a single owner. With neither
  set, the management API returns 501 rather than running open. Plan 59
  keys replace this without changing the routes.
- Changes are recorded in a `webhook_changes` log by the event mutation
  routes (`event.published` on add, `event.updated` on patch,
  `event.tombstoned` on delete). `event.merged` and `event.split` are
  accepted subscription types and fan out correctly, but nothing produces
  them until merge/split operations exist. `versionId` in payloads is the
  change id until plan 37 version rows land.
- Retries are driven by `POST /api/v1/webhooks/run-due` (cron; auth is
  `WEBHOOK_CRON_SECRET` when set, else a management key), not a queue
  worker. First attempts fire in-process at fan-out.
- Payload links point at `GET /api/v1/events/<id>` (the current public
  record) and `/map`. Plan 38 detail pages will replace the map link.
- Delivery-log retention is until endpoint deletion; the 90-day sweep is
  not built. Management rate limiting is an in-memory 60/minute per key.

## Managing endpoints

All routes need `Authorization: Bearer <key>` (or `x-api-key`).

- `POST /api/v1/webhooks/endpoints` with `{ url, eventTypes?, filter? }`.
  Returns the endpoint and its `secret`, shown exactly once. Only a hash
  of the secret is stored. `eventTypes` defaults to all five:
  `event.published`, `event.updated`, `event.merged`, `event.split`,
  `event.tombstoned`. `filter` is the plan 30 query shape minus free text:
  `{ bbox: [minLon, minLat, maxLon, maxLat], fromYear, toYear, sourceIds }`
  (years in astronomical numbering, 1 BCE = 0). The response reports how
  many currently published events the filter matches, so a subscription
  over a thin area is honest about expected silence.
- `GET /api/v1/webhooks/endpoints` lists your endpoints with queue depth
  and dead-letter counts.
- `PATCH /api/v1/webhooks/endpoints/<id>` with `{ enabled?, eventTypes?,
  filter? }`. Re-enabling replays nothing automatically.
- `DELETE /api/v1/webhooks/endpoints/<id>` removes the endpoint and its
  delivery log.
- `POST /api/v1/webhooks/endpoints/<id>/test` sends a signed test ping
  (`event.published` with `data.test: true`) so you can verify your
  signature check before real events flow.
- `POST /api/v1/webhooks/endpoints/<id>/rotate-secret` issues a new secret
  (shown once). For 24 hours deliveries carry both signatures.
- `GET /api/v1/webhooks/deliveries?endpointId=&state=&limit=` is the
  delivery log: state, attempt count, last status, latency, next retry.
- `POST /api/v1/webhooks/deliveries/<id>/replay` replays a dead-lettered
  delivery by hand, within 15 days, under the same delivery id.

Endpoint URLs must be public HTTPS. Non-HTTPS URLs, credentials in the
URL, localhost-style names, and private, loopback, link-local, or reserved
addresses are refused at creation and re-checked at delivery time (DNS can
change). Redirects are never followed; a 3xx is a failed attempt.

## Receiving deliveries

Each delivery is a POST with headers:

- `webhook-id`: stable delivery id, identical on every retry and replay.
  Store it under a unique constraint and skip events already seen; that is
  how you get exactly-once handling on an at-least-once feed.
- `webhook-timestamp`: Unix seconds. Reject deliveries whose timestamp is
  more than five minutes from your clock (replay protection).
- `webhook-signature`: `v1,<base64>` (two space-separated values during
  secret rotation). The signed content is `id.timestamp.payload` over the
  raw request bytes, HMAC-SHA256.

One deviation from stock Standard Webhooks, by design: secrets are stored
hashed server-side, so the signing key is `SHA-256(secret)` rather than the
decoded secret bytes. Derive it the same way when verifying:

```js
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function verify(secret, headers, rawBody) {
  const ts = Number(headers["webhook-timestamp"]);
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const key = createHash("sha256").update(secret, "utf8").digest();
  const signed = `${headers["webhook-id"]}.${ts}.${rawBody}`;
  const expected = "v1," + createHmac("sha256", key).update(signed).digest("base64");
  return headers["webhook-signature"].split(" ").some((candidate) => {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
```

Verify over the raw body, never a re-serialised parse of it.

## Payload

Payloads point, they do not copy. No title or description prose is ever
included, for any source, so link-only sources (Britannica "On This Day",
plan 33) stay link-only: date, identifier, and link.

```json
{
  "id": "msg_...",
  "type": "event.updated",
  "timestamp": "2026-12-13T12:00:00.000Z",
  "data": {
    "eventId": "evt-1",
    "versionId": "chg_...",
    "changeId": "chg_...",
    "changedFields": ["title", "date"],
    "date": "1850-06-01",
    "sourceId": "seed",
    "links": {
      "record": "https://example.org/api/v1/events/evt-1",
      "map": "https://example.org/map"
    }
  }
}
```

`changedFields` names the fields that moved, never their values. Fetch
`links.record` for the current state; do not treat the push as the state
of the world. A tombstoned or merged-away event returns 404 there.

## Retries and disabling

A delivery attempt gets 10 seconds; only a 2xx is success. Failures retry
on the Svix schedule (immediately, then 5 s, 5 min, 30 min, 2 h, 5 h,
10 h, 10 h; eight attempts over about 27 hours) with full jitter, then
dead-letter. Dead letters are replayable by hand for 15 days. An endpoint
whose every attempt has failed for 5 days is disabled and receives nothing
further until its owner re-enables it; re-enabling replays nothing
automatically. At most two deliveries per endpoint are in flight at once,
and endpoints are processed in parallel, so one dead server never delays
another consumer.

## Configuration

- `WEBHOOK_API_KEYS` or `MAP_API_KEY`: management auth (required, else 501).
- `WEBHOOK_CRON_SECRET`: optional auth for the retry driver.
- `POSTGRES_URL`: when set, endpoints, changes, and deliveries live in
  additive Postgres tables created on demand; otherwise a JSON file at
  `data/webhooks.json` (override with `WEBHOOK_DATA_PATH`) for local dev.
- `NEXT_PUBLIC_SITE_URL`: base for payload links (falls back to the Vercel
  deployment URL, then path-only links).

Verify locally with `npm run webhooks:verify`, which exercises signing,
SSRF guards, fan-out, filters, retries, the DLQ, disabling, rotation, and
owner isolation against a local stub receiver. It never contacts a real
external endpoint.
