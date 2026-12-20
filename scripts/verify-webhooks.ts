// Verifies plan 72 webhooks against a local stub receiver. No real
// external endpoint is ever contacted: the only URLs delivered to are
// 127.0.0.1 stub ports, reached through the library-only urlGuard escape
// hatch that the HTTP API cannot set.
//
//   npm run webhooks:verify

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  isPrivateIp,
  validateEndpointUrl,
  verifyWebhookSignature,
  MAX_ATTEMPTS,
} from "../lib/webhooks/core";
import {
  createEndpoint,
  listEndpoints,
  ownerForKey,
  recordChange,
  replayDelivery,
  rotateSecret,
  runDueDeliveries,
  sendTestPing,
  updateEndpoint,
  WebhookError,
  type ServiceOptions,
} from "../lib/webhooks/service";
import { webhookStore } from "../lib/webhooks/store";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) console.log(`  ok  ${name}`);
  else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hm-webhooks-"));
let storeSeq = 0;
function freshStore(): string {
  storeSeq += 1;
  const p = path.join(tmpDir, `store-${storeSeq}.json`);
  process.env["WEBHOOK_DATA_PATH"] = p;
  delete process.env["POSTGRES_URL"];
  return p;
}

// Stub receiver with a switchable response mode.
interface Received {
  headers: http.IncomingHttpHeaders;
  body: string;
}
const received: Received[] = [];
let stubMode: { status: number; location?: string } = { status: 200 };
const stub = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    received.push({ headers: req.headers, body });
    if (stubMode.location) res.setHeader("location", stubMode.location);
    res.statusCode = stubMode.status;
    res.end("ok");
  });
});

async function main(): Promise<void> {
  await new Promise<void>((r) => stub.listen(0, "127.0.0.1", r));
  const port = (stub.address() as { port: number }).port;
  const stubUrl = `http://127.0.0.1:${port}/hook`;
  const guard = { allowHttp: true, allowPrivate: true };
  let clock = new Date("2026-12-13T12:00:00Z");
  const opts = (extra: ServiceOptions = {}): ServiceOptions => ({
    now: () => clock,
    rng: () => 1,
    urlGuard: guard,
    awaitDelivery: true,
    ...extra,
  });
  const owner = "key_testowner";

  console.log("SSRF guards (creation-time rules, no escape hatch)");
  for (const [name, url] of [
    ["plain http refused", "http://example.com/hook"],
    ["loopback refused", "https://127.0.0.1/hook"],
    ["private 10/8 refused", "https://10.0.0.5/hook"],
    ["metadata link-local refused", "https://169.254.169.254/latest/meta-data"],
    ["IPv6 loopback refused", "https://[::1]/hook"],
    ["IPv6 link-local refused", "https://[fe80::1]/hook"],
    ["IPv4-mapped loopback refused", "https://[::ffff:127.0.0.1]/hook"],
    ["localhost name refused", "https://localhost/hook"],
    ["credentials in URL refused", "https://user:pass@example.com/hook"],
  ] as const) {
    let refused = false;
    try {
      await validateEndpointUrl(url, { resolveDns: false });
    } catch {
      refused = true;
    }
    check(name, refused);
  }
  check("public IP is not private", !isPrivateIp("8.8.8.8") && !isPrivateIp("2606:4700:4700::1111"));
  check("172.16/12 is private, 172.32 is not", isPrivateIp("172.20.1.1") && !isPrivateIp("172.32.1.1"));

  console.log("auth (plan 59 stand-in)");
  process.env["WEBHOOK_API_KEYS"] = "alpha-key,beta-key";
  const ownerA = ownerForKey("alpha-key");
  const ownerB = ownerForKey("beta-key");
  check("distinct keys get distinct owners", Boolean(ownerA && ownerB && ownerA !== ownerB));
  check("wrong key rejected", ownerForKey("gamma") === null);
  check("missing key rejected", ownerForKey(null) === null);

  console.log("endpoint creation, secret handling, test ping");
  const storePath = freshStore();
  stubMode = { status: 200 };
  received.length = 0;
  const created = await createEndpoint(owner, { url: stubUrl }, opts());
  check("secret shown once at creation", created.secret.startsWith("whsec_"));
  const storedRaw = fs.readFileSync(storePath, "utf8");
  check("raw secret is not stored", !storedRaw.includes(created.secret));
  check("secret hash is stored", storedRaw.includes("secretHash"));
  const ping = await sendTestPing(owner, created.endpoint.id, opts());
  check("test ping delivered", ping.state === "delivered", ping.state);
  const pingReq = received[received.length - 1]!;
  const pingPayload = JSON.parse(pingReq.body) as Record<string, unknown>;
  check(
    "ping payload is a marked test event.published",
    pingPayload["type"] === "event.published" &&
      (pingPayload["data"] as Record<string, unknown>)["test"] === true,
  );
  check(
    "signature verifies over raw body",
    verifyWebhookSignature(
      created.secret,
      {
        id: String(pingReq.headers["webhook-id"]),
        timestamp: String(pingReq.headers["webhook-timestamp"]),
        signature: String(pingReq.headers["webhook-signature"]),
      },
      pingReq.body,
      { nowSec: Math.floor(clock.getTime() / 1000) },
    ),
  );
  check(
    "tampered body fails verification",
    !verifyWebhookSignature(
      created.secret,
      {
        id: String(pingReq.headers["webhook-id"]),
        timestamp: String(pingReq.headers["webhook-timestamp"]),
        signature: String(pingReq.headers["webhook-signature"]),
      },
      pingReq.body + " ",
      { nowSec: Math.floor(clock.getTime() / 1000) },
    ),
  );
  check(
    "stale timestamp fails verification (replay protection)",
    !verifyWebhookSignature(
      created.secret,
      {
        id: String(pingReq.headers["webhook-id"]),
        timestamp: String(pingReq.headers["webhook-timestamp"]),
        signature: String(pingReq.headers["webhook-signature"]),
      },
      pingReq.body,
      { nowSec: Math.floor(clock.getTime() / 1000) + 3600 },
    ),
  );

  console.log("fan-out, filters, deterministic delivery ids");
  freshStore();
  const utah = await createEndpoint(
    owner,
    {
      url: stubUrl,
      eventTypes: ["event.published", "event.updated"],
      filter: { bbox: [-114, 37, -109, 42], fromYear: 1800, toYear: 1899 },
    },
    opts(),
  );
  check(
    "coverage count reported for filtered subscription",
    typeof utah.matchedExistingEvents === "number",
    String(utah.matchedExistingEvents),
  );
  await createEndpoint(owner, { url: stubUrl, eventTypes: ["event.tombstoned"] }, opts());
  received.length = 0;
  const change = await recordChange(
    {
      changeId: "chg_verify_1",
      type: "event.updated",
      eventId: "evt-1",
      changedFields: ["title", "date"],
      snapshot: { date: "1850-06-01", coordinates: [-111.9, 40.76], sourceId: "seed" },
    },
    opts(),
  );
  check("one delivery for the matching endpoint only", change.deliveries.length === 1);
  const fanReq = received[received.length - 1]!;
  const fanPayload = JSON.parse(fanReq.body) as { data: Record<string, unknown> };
  check(
    "payload carries field names and links, no prose",
    JSON.stringify(fanPayload.data["changedFields"]) === '["title","date"]' &&
      !("title" in fanPayload.data) &&
      !("description" in fanPayload.data) &&
      String((fanPayload.data["links"] as Record<string, string>)["record"]).endsWith(
        "/api/v1/events/evt-1",
      ),
  );
  const rerun = await recordChange(
    {
      changeId: "chg_verify_1",
      type: "event.updated",
      eventId: "evt-1",
      changedFields: ["title", "date"],
      snapshot: { date: "1850-06-01", coordinates: [-111.9, 40.76], sourceId: "seed" },
    },
    opts(),
  );
  check("fan-out re-run cannot double-enqueue", rerun.deliveries.length === 0);
  const outside = await recordChange(
    {
      type: "event.updated",
      eventId: "evt-2",
      changedFields: ["title"],
      snapshot: { date: "1950-01-01", coordinates: [-74, 40.7] },
    },
    opts(),
  );
  check("filter excludes out-of-window, out-of-bbox change", outside.deliveries.length === 0);

  console.log("link-only payload (Britannica rule)");
  received.length = 0;
  await recordChange(
    {
      type: "event.published",
      eventId: "evt-brit",
      changedFields: ["title", "description"],
      snapshot: { date: "1850-06-01", coordinates: [-111.9, 40.76], sourceId: "britannica-on-this-day" },
    },
    opts(),
  );
  const britPayload = JSON.parse(received[received.length - 1]!.body) as {
    data: Record<string, unknown>;
  };
  check(
    "britannica payload has no changed fields and no prose",
    JSON.stringify(britPayload.data["changedFields"]) === "[]" &&
      britPayload.data["date"] === "1850-06-01" &&
      !("description" in britPayload.data),
  );

  console.log("validation refuses unsupported shapes loudly");
  for (const [name, input] of [
    ["free-text filter refused", { url: stubUrl, filter: { q: "utah" } }],
    ["inverted bbox refused", { url: stubUrl, filter: { bbox: [-109, 37, -114, 42] } }],
    ["unknown event type refused", { url: stubUrl, eventTypes: ["event.exploded"] }],
  ] as const) {
    let refused = false;
    try {
      await createEndpoint(owner, input as never, opts());
    } catch (err) {
      refused = err instanceof WebhookError && err.status === 400;
    }
    check(name, refused);
  }

  console.log("owner isolation");
  check("other owner sees no endpoints", (await listEndpoints("key_someone_else", opts())).length === 0);
  let isolation404 = false;
  try {
    await updateEndpoint("key_someone_else", utah.endpoint.id, { enabled: false }, opts());
  } catch (err) {
    isolation404 = err instanceof WebhookError && err.status === 404;
  }
  check("other owner cannot touch the endpoint (404)", isolation404);

  console.log("retries, DLQ, replay");
  freshStore();
  clock = new Date("2026-12-13T12:00:00Z");
  const retryEp = await createEndpoint(owner, { url: stubUrl }, opts());
  stubMode = { status: 500 };
  const failing = await recordChange(
    { type: "event.published", eventId: "evt-retry", snapshot: { date: "1900-01-01" } },
    opts(),
  );
  const deliveryId = failing.deliveries[0]!.id;
  let delivery = (await webhookStore().getDelivery(deliveryId))!;
  check("first failure recorded with status", delivery.attempts === 1 && delivery.lastStatus === 500);
  check(
    "next retry follows the Svix schedule (5s, rng=1)",
    delivery.nextRetryAt === new Date(clock.getTime() + 5_000).toISOString(),
    String(delivery.nextRetryAt),
  );
  // Exhaust the schedule: step the clock past each retry delay.
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    clock = new Date(clock.getTime() + 11 * 3600 * 1000);
    await runDueDeliveries(opts({ rng: () => 0 }));
  }
  delivery = (await webhookStore().getDelivery(deliveryId))!;
  check(
    `dead-lettered after ${MAX_ATTEMPTS} attempts`,
    delivery.state === "dead" && delivery.attempts === MAX_ATTEMPTS,
    `${delivery.state} attempts=${delivery.attempts}`,
  );
  stubMode = { status: 200 };
  const replayed = await replayDelivery(owner, deliveryId, opts());
  check(
    "manual replay delivers with the same delivery id",
    replayed.state === "delivered" && replayed.id === deliveryId,
  );

  console.log("redirects are failures and are never followed");
  freshStore();
  await createEndpoint(owner, { url: stubUrl }, opts());
  received.length = 0;
  stubMode = { status: 302, location: `${stubUrl}/elsewhere` };
  const redirected = await recordChange(
    { type: "event.published", eventId: "evt-redir", snapshot: {} },
    opts(),
  );
  const redirDelivery = (await webhookStore().getDelivery(redirected.deliveries[0]!.id))!;
  check(
    "3xx counts as a failed attempt",
    redirDelivery.state === "pending" && redirDelivery.lastStatus === 302,
  );
  check("redirect target was not POSTed to", received.length === 1);

  console.log("five-day disable policy and re-enable");
  freshStore();
  clock = new Date("2026-12-13T12:00:00Z");
  const disableEp = await createEndpoint(owner, { url: stubUrl }, opts());
  stubMode = { status: 500 };
  const doomed = await recordChange(
    { type: "event.published", eventId: "evt-doomed", snapshot: {} },
    opts(),
  );
  const doomedId = doomed.deliveries[0]!.id;
  clock = new Date(clock.getTime() + 5 * 24 * 3600 * 1000 + 1000);
  const sweep = await runDueDeliveries(opts());
  check("endpoint disabled after 5 days of failures", sweep.disabledEndpoints.includes(disableEp.endpoint.id));
  let ep = (await webhookStore().getEndpoint(disableEp.endpoint.id))!;
  check("disabled state and reason recorded", !ep.enabled && ep.disabledReason === "failing_for_5_days");
  let doomedDelivery = (await webhookStore().getDelivery(doomedId))!;
  check("pending delivery dead-lettered on disable", doomedDelivery.state === "dead");
  const afterDisable = await recordChange(
    { type: "event.published", eventId: "evt-after", snapshot: {} },
    opts(),
  );
  check("disabled endpoint receives nothing further", afterDisable.deliveries.length === 0);
  stubMode = { status: 200 };
  received.length = 0;
  await updateEndpoint(owner, disableEp.endpoint.id, { enabled: true }, opts());
  await runDueDeliveries(opts());
  doomedDelivery = (await webhookStore().getDelivery(doomedId))!;
  check(
    "re-enabling replays nothing automatically",
    doomedDelivery.state === "dead" && received.length === 0,
  );
  const manualReplay = await replayDelivery(owner, doomedId, opts());
  check("manual replay after re-enable delivers", manualReplay.state === "delivered");
  ep = (await webhookStore().getEndpoint(disableEp.endpoint.id))!;
  check("success clears the failing run", ep.failingSince === null && ep.lastSuccessAt !== null);

  console.log("replay window closes after 15 days");
  freshStore();
  clock = new Date("2026-12-13T12:00:00Z");
  await createEndpoint(owner, { url: stubUrl }, opts());
  stubMode = { status: 500 };
  const stale = await recordChange(
    { type: "event.published", eventId: "evt-stale", snapshot: {} },
    opts({ rng: () => 0 }),
  );
  for (let i = 0; i < MAX_ATTEMPTS; i++) await runDueDeliveries(opts({ rng: () => 0 }));
  clock = new Date(clock.getTime() + 16 * 24 * 3600 * 1000);
  let gone = false;
  try {
    await replayDelivery(owner, stale.deliveries[0]!.id, opts());
  } catch (err) {
    gone = err instanceof WebhookError && err.status === 410;
  }
  check("replay after 15 days refused with 410", gone);

  console.log("secret rotation dual validity");
  freshStore();
  clock = new Date("2026-12-13T12:00:00Z");
  stubMode = { status: 200 };
  const rotEp = await createEndpoint(owner, { url: stubUrl }, opts());
  const rotated = await rotateSecret(owner, rotEp.endpoint.id, opts());
  received.length = 0;
  await sendTestPing(owner, rotEp.endpoint.id, opts());
  const rotReq = received[received.length - 1]!;
  const sigHeader = String(rotReq.headers["webhook-signature"]);
  check("both v1 signatures sent during rotation", sigHeader.split(" ").length === 2, sigHeader);
  const verifyWith = (secret: string) =>
    verifyWebhookSignature(
      secret,
      {
        id: String(rotReq.headers["webhook-id"]),
        timestamp: String(rotReq.headers["webhook-timestamp"]),
        signature: sigHeader,
      },
      rotReq.body,
      { nowSec: Math.floor(clock.getTime() / 1000) },
    );
  check("old secret still verifies", verifyWith(rotEp.secret));
  check("new secret verifies", verifyWith(rotated.secret));

  console.log("merge/split types fan out (producer is plan 37, not built)");
  freshStore();
  await createEndpoint(owner, { url: stubUrl, eventTypes: ["event.merged", "event.split"] }, opts());
  const merged = await recordChange(
    { type: "event.merged", eventId: "evt-survivor", snapshot: {} },
    opts(),
  );
  check("event.merged delivery created", merged.deliveries.length === 1);

  console.log("one dead endpoint does not block another");
  freshStore();
  clock = new Date("2026-12-13T12:00:00Z");
  await createEndpoint(owner, { url: "http://127.0.0.1:9/slow" }, opts());
  await createEndpoint(owner, { url: stubUrl }, opts());
  stubMode = { status: 200 };
  received.length = 0;
  const slowFetch: typeof fetch = async (input, init) => {
    if (String(input).includes(":9/")) {
      await new Promise((r) => setTimeout(r, 400));
      throw new Error("connection refused (simulated)");
    }
    return fetch(input, init);
  };
  const startedAt = Date.now();
  const both = await recordChange(
    { type: "event.published", eventId: "evt-isolation", snapshot: {} },
    opts({ fetchFn: slowFetch }),
  );
  check("both endpoints got a delivery", both.deliveries.length === 2);
  check("healthy endpoint received its delivery", received.length === 1);
  check(
    "healthy delivery was not serialised behind the dead one",
    Date.now() - startedAt < 800,
    `${Date.now() - startedAt}ms`,
  );

  stub.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nall webhook checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
