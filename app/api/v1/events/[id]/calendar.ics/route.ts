// GET /api/v1/events/<id>/calendar.ics (plan 80): the single-event
// download, generated on demand because the reader expects it now.
//
// Addressed by the event's stable internal id under the plan 59 read-API
// family, not by slug under /events/: event detail pages and their slugs
// (plan 38) do not exist yet, and inventing a slug scheme here would
// either collide with plan 38's or strand downloaded links when it
// lands. The VEVENT UID is the same one the subscription feed carries,
// so downloading an event already in the reader's calendar updates it
// instead of duplicating it.
//
// An event with no honest calendar day (year-only, circa, season, BCE)
// gets a 422 with the reason, never a file pinned to 1 January.
//
// No Cache-Control here: next.config.mjs forces no-store on /api/:path*
// and config headers win over route headers (verified live). A download
// is generated on demand anyway; the subscription feed, which is the
// polled surface, lives outside /api/ and caches for a day.

import {
  calendarBase,
  getSingleEventCalendar,
} from "../../../../../../lib/calendar-feed-data";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const result = await getSingleEventCalendar(id, calendarBase(request));

  if (result.status === "not-found") {
    return Response.json(
      { error: "event_not_found", message: `No event with id "${id}".` },
      { status: 404 },
    );
  }
  if (result.status === "no-calendar-day") {
    return Response.json(
      { error: "no_calendar_day", message: result.reason },
      { status: 422 },
    );
  }

  const { document: doc, filename } = result;
  const headers = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    ETag: doc.etag,
    "X-Robots-Tag": "noindex",
  };
  if (request.headers.get("if-none-match") === doc.etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(doc.body, { headers });
}
