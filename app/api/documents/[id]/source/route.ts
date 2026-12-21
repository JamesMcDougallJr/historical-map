// Redirects to the original document an event was extracted from.
//
// Deliberately takes the DOCUMENT id, not the event id, and knows nothing
// about `anchor` (the page): the caller builds `href="…/source#page=43"` and
// the browser carries that fragment onto the redirect target itself — a
// fragment is never sent to the server, so this route has nothing to do with
// it. That also means one document can back links from many events, which is
// the shape fusion (plan 13) will need once an event has more than one source.
//
// A presigned URL rather than a proxy: `@aws-sdk/s3-request-presigner` mints a
// short-lived link the browser fetches directly from S3/MinIO. Proxying a
// multi-hundred-KB PDF through a serverless function on every click spends
// bandwidth and execution time for no benefit — the bytes are already public
// once presigned, and PDFs are exactly the kind of asset a browser caches well.

import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextRequest, NextResponse } from "next/server";
import * as storage from "@/lib/server-storage";

export const dynamic = "force-dynamic";

const PRESIGN_TTL_SECONDS = 900;

/**
 * Presigning `getSignedUrl` never actually connects to S3 — it's a pure SigV4
 * computation over the client's configured endpoint, region and credentials.
 * That matters here specifically: this route runs inside the `web` container,
 * where `S3_ENDPOINT` is `http://minio:9000` — a hostname only resolvable
 * *inside* the Docker network. The redirect target has to be resolvable by
 * the browser, which is outside it. `S3_PUBLIC_ENDPOINT` is that
 * browser-reachable origin (`http://localhost:9000` in dev compose); it
 * defaults to `S3_ENDPOINT` for the common case where server and browser can
 * reach the same URL — a real S3 bucket, or this route run outside Docker.
 */
function s3Client(): S3Client | null {
  const endpoint =
    process.env["S3_PUBLIC_ENDPOINT"] ?? process.env["S3_ENDPOINT"];
  const accessKeyId = process.env["S3_ACCESS_KEY_ID"];
  const secretAccessKey = process.env["S3_SECRET_ACCESS_KEY"];
  if (!accessKeyId || !secretAccessKey) return null;

  return new S3Client({
    ...(endpoint ? { endpoint } : {}),
    region: process.env["S3_REGION"] ?? "auto",
    // Required for MinIO — virtual-host addressing needs per-bucket DNS a
    // local container does not have. Harmless against real S3 too.
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
}

/**
 * Percent-encodes a filename for `filename*=` (RFC 5987/8187).
 * `encodeURIComponent` leaves ' ( ) * as they are, but a bare ' ends the
 * charset and language fields, so a title like "Lincoln's letter" made the
 * header invalid and browsers fell back to a generic name.
 */
function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id: documentId } = await params;

  const doc = await storage.getIngestedDocument(documentId);
  if (!doc?.originalKey) {
    return NextResponse.json(
      { error: "no source document found for this event" },
      { status: 404 },
    );
  }

  const bucket = process.env["S3_BUCKET"];
  const client = s3Client();
  if (!bucket || !client) {
    return NextResponse.json(
      { error: "object storage is not configured on this deployment" },
      { status: 501 },
    );
  }

  // The type and disposition are signed into the URL, overriding whatever the
  // stored object carries. Without them a browser *downloads* the PDF instead
  // of opening it — S3 serves an object copied without metadata as
  // `binary/octet-stream` — and the `#page=N` fragment goes nowhere.
  const filename = doc.title ?? "document";
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: doc.originalKey,
      ...(doc.contentType ? { ResponseContentType: doc.contentType } : {}),
      ResponseContentDisposition: `inline; filename*=UTF-8''${encodeRfc5987(filename)}`,
    }),
    { expiresIn: PRESIGN_TTL_SECONDS },
  );

  return NextResponse.redirect(url);
}
