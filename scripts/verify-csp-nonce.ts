// Verifies that middleware.ts hands the CSP nonce to Next the way Vercel
// needs it.
//
//   npx tsx scripts/verify-csp-nonce.ts
//
// Next adds the nonce to its own inline scripts only when the *request* has a
// Content-Security-Policy header. Middleware request-header overrides travel
// as `x-middleware-override-headers` plus one `x-middleware-request-<name>`
// header each; that is all Vercel applies. `next start` also copies the
// middleware's response headers onto the request, which is why a missing
// request CSP worked locally and in CI but broke the live site: every inline
// script was blocked and /map never got past "Loading map...".
//
// No server, no browser: calls the middleware directly.

import { NextRequest } from "next/server";
import { middleware } from "../middleware";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

async function main(): Promise<void> {
  for (const path of ["/map", "/years", "/"]) {
    console.log(`\n${path}`);
    const response = await middleware(
      new NextRequest(`https://example.test${path}`, {
        headers: { "user-agent": "Mozilla/5.0 verify-csp-nonce" },
      }),
    );

    const nonce = response.headers.get("x-nonce") ?? "";
    const responseCsp = response.headers.get("content-security-policy") ?? "";
    check("response has a nonce", nonce.length > 0);
    check(
      "response CSP allows scripts with that nonce",
      responseCsp.includes(`'nonce-${nonce}'`),
      responseCsp,
    );

    const overridden = (
      response.headers.get("x-middleware-override-headers") ?? ""
    )
      .split(",")
      .map((name) => name.trim().toLowerCase());
    check(
      "the request's CSP header is overridden",
      overridden.includes("content-security-policy"),
      `overridden: ${overridden.join(", ") || "(none)"}`,
    );
    const requestCsp =
      response.headers.get("x-middleware-request-content-security-policy") ??
      "";
    check(
      "the request CSP carries the same nonce Next will stamp on its scripts",
      requestCsp === responseCsp && requestCsp.includes(`'nonce-${nonce}'`),
      requestCsp || "(missing)",
    );
    check(
      "the request carries x-nonce for app/layout.tsx",
      response.headers.get("x-middleware-request-x-nonce") === nonce,
    );
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll CSP nonce checks passed");
}

void main();
