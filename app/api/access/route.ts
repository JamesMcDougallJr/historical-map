// What the current visitor may use: the map page reads this to decide between
// the preview data and the live database, and the menu to show Sign in / out.

import { NextResponse } from "next/server";
import { getAccess } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const access = await getAccess();
  return NextResponse.json(access, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
