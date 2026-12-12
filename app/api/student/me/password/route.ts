import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { AuthError, requireStudent, verifyPassword, type UserDoc } from "@/utils/auth";
import { col } from "@/utils/db";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/utils/session";

/**
 * PUT /api/student/me/password — the student changes their password (F21 / D41).
 * Body `{ currentPassword, newPassword }`. Sets `password_changed_at`, which revokes
 * every existing session (see `sessionRevoked` in utils/auth.ts); this device then
 * gets a fresh session cookie so it stays signed in.
 */
export async function PUT(request: Request) {
  try {
    const { user } = await requireStudent();
    const body = await request.json().catch(() => ({}));
    const next = typeof body.newPassword === "string" ? body.newPassword : "";

    if (!(await verifyPassword(user.id, body.currentPassword)))
      return NextResponse.json({ error: "Your current password is incorrect." }, { status: 403 });
    if (next.length < 6)
      return NextResponse.json({ error: "New password must be at least 6 characters." }, { status: 400 });
    if (next === body.currentPassword)
      return NextResponse.json(
        { error: "Choose a password different from your current one." },
        { status: 400 }
      );

    // Whole-second timestamp so a token issued in this same second stays valid.
    const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    await (await col<UserDoc>("users")).updateOne(
      { _id: user.id },
      { $set: { password_hash: await bcrypt.hash(next, 10), password_changed_at: changedAt } }
    );

    (await cookies()).set(
      SESSION_COOKIE,
      await createSessionToken({ sub: user.id, role: "student" }),
      sessionCookieOptions()
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not change your password." },
      { status: 500 }
    );
  }
}
