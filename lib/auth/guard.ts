// One-line gate for the heavy routes (document import and parsing).

import { NextResponse } from "next/server";
import { currentRequestHasFullAccess } from "./access";

/**
 * A 401 response when this request lacks full access, else null:
 *   const denied = await fullAccessRequired();
 *   if (denied) return denied;
 */
export async function fullAccessRequired(): Promise<NextResponse | null> {
  if (await currentRequestHasFullAccess()) return null;
  return NextResponse.json(
    { error: "Sign in with an allowed account to use this feature." },
    { status: 401 },
  );
}
