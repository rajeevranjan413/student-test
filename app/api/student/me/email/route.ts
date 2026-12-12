import { NextResponse } from "next/server";
import { AuthError, requireStudent, verifyPassword, type UserDoc } from "@/utils/auth";
import { col, isDuplicateKey, nowIso } from "@/utils/db";
import { isValidEmail, normalizeEmail, verifyOtp } from "@/utils/registration";

/**
 * PUT /api/student/me/email — change the student's login email (F21 / D41).
 * Body `{ email, otp, currentPassword }`: the password is re-checked, the address must
 * be unused, and the code emailed to it by `/api/student/me/email/otp` must match.
 */
export async function PUT(request: Request) {
  try {
    const { user } = await requireStudent();
    const body = await request.json().catch(() => ({}));
    const email = normalizeEmail(body.email);

    if (!(await verifyPassword(user.id, body.currentPassword)))
      return NextResponse.json({ error: "Your current password is incorrect." }, { status: 403 });
    if (!isValidEmail(email))
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    if (email === user.email)
      return NextResponse.json({ error: "That's already your email." }, { status: 400 });

    const users = await col<UserDoc>("users");
    if (
      email === process.env.TEACHER_EMAIL?.trim().toLowerCase() ||
      (await users.countDocuments({ email })) > 0
    )
      return NextResponse.json({ error: "Another account already uses this email." }, { status: 409 });

    const otpError = await verifyOtp(email, body.otp);
    if (otpError) return NextResponse.json({ error: otpError }, { status: 400 });

    try {
      await users.updateOne({ _id: user.id }, { $set: { email, email_verified_at: nowIso() } });
    } catch (err) {
      // The unique email index catches a race with another signup/change.
      if (isDuplicateKey(err))
        return NextResponse.json({ error: "Another account already uses this email." }, { status: 409 });
      throw err;
    }
    return NextResponse.json({ email });
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not change your email." },
      { status: 500 }
    );
  }
}
