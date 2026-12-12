import { NextResponse } from "next/server";
import { AuthError, requireStudent, verifyPassword, type UserDoc } from "@/utils/auth";
import { col } from "@/utils/db";
import { isMailConfigured, sendMail } from "@/utils/mail";
import { discardOtp, isValidEmail, issueOtp, normalizeEmail, OTP_TTL_MS } from "@/utils/registration";

/**
 * POST /api/student/me/email/otp — first step of a student changing their login
 * email (F21 / D41). Requires the current password, then emails a 6-digit code to the
 * NEW address (same store and limits as registration, D39). In development without
 * SMTP the code is logged to the server.
 */
export async function POST(request: Request) {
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

    const taken =
      email === process.env.TEACHER_EMAIL?.trim().toLowerCase() ||
      (await (await col<UserDoc>("users")).countDocuments({ email })) > 0;
    if (taken)
      return NextResponse.json(
        { error: "Another account already uses this email." },
        { status: 409 }
      );

    const devLog = !isMailConfigured() && process.env.NODE_ENV !== "production";
    if (!isMailConfigured() && !devLog)
      return NextResponse.json(
        { error: "Email verification is temporarily unavailable. Please contact the center." },
        { status: 503 }
      );

    const issued = await issueOtp(email);
    if ("retryAfter" in issued)
      return NextResponse.json(
        {
          error: `Please wait ${issued.retryAfter}s before requesting another code.`,
          retryAfter: issued.retryAfter,
        },
        { status: 429 }
      );

    const minutes = Math.round(OTP_TTL_MS / 60000);
    if (devLog) {
      console.log(`[dev] Email-change OTP for ${email}: ${issued.code}`);
    } else {
      try {
        await sendMail(
          email,
          `Your verification code: ${issued.code}`,
          `Use ${issued.code} to confirm this as the new email for your Neeraj Competitive Classes account.\n\nIt expires in ${minutes} minutes. If you didn't request it, you can ignore this email.`
        );
      } catch (err) {
        await discardOtp(email);
        throw err;
      }
    }

    return NextResponse.json({ sent: true, expiresInMinutes: minutes, resendAfter: 60 });
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Email-change OTP error:", error);
    return NextResponse.json(
      { error: "Could not send the verification code. Please try again." },
      { status: 500 }
    );
  }
}
