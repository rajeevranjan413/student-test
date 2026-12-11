import { NextResponse } from "next/server";
import { col } from "@/utils/db";
import { isMailConfigured, sendMail } from "@/utils/mail";
import { discardOtp, isValidEmail, issueOtp, normalizeEmail, OTP_TTL_MS } from "@/utils/registration";

/**
 * POST /api/auth/register/otp — email a 6-digit code that proves the student owns the
 * address they are registering with (D39). Public; rate-limited to one send per
 * minute per email. In development without SMTP the code is logged to the server.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email))
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });

    const taken =
      email === process.env.TEACHER_EMAIL?.trim().toLowerCase() ||
      (await (await col("users")).countDocuments({ email })) > 0;
    if (taken)
      return NextResponse.json(
        { error: "An account (or request) with this email already exists. Please log in." },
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
        { error: `Please wait ${issued.retryAfter}s before requesting another code.`, retryAfter: issued.retryAfter },
        { status: 429 }
      );

    const minutes = Math.round(OTP_TTL_MS / 60000);
    if (devLog) {
      console.log(`[dev] Registration OTP for ${email}: ${issued.code}`);
    } else {
      try {
        await sendMail(
          email,
          `Your verification code: ${issued.code}`,
          `Your email verification code is ${issued.code}.\n\nIt expires in ${minutes} minutes. If you didn't request it, you can ignore this email.`
        );
      } catch (err) {
        await discardOtp(email);
        throw err;
      }
    }

    return NextResponse.json({ sent: true, expiresInMinutes: minutes, resendAfter: 60 });
  } catch (error) {
    console.error("OTP Error:", error);
    return NextResponse.json(
      { error: "Could not send the verification code. Please try again." },
      { status: 500 }
    );
  }
}
