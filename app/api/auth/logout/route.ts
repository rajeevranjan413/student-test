import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/utils/session";

/**
 * Sign the current user out on THIS device by expiring the session cookie (D38),
 * so the same person can switch accounts (e.g. teacher → student) cleanly.
 */
export async function POST() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
  return NextResponse.json({ message: "Logged out successfully" });
}
