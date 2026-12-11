import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { col, isDuplicateKey, newId, nowIso, type Doc } from '@/utils/db';
import type { UserDoc } from '@/utils/auth';
import { trySendMail } from '@/utils/mail';
import {
  activeBatchIds,
  isValidEmail,
  normalizeEmail,
  normalizePhone,
  validateAvatar,
  verifyOtp,
} from '@/utils/registration';

/**
 * Student account REQUEST (F19 / DECISIONS.md D39).
 *
 * The student submits name, phone, email, one or more batches, a password, an optional
 * profile picture, and the OTP emailed by `/api/auth/register/otp`. A valid code creates
 * the account with `status: "pending"` and enrolls it in the chosen batches; the
 * student can't sign in until the admin approves it from /admin/students.
 * Role is server-decided: self-registration ALWAYS creates a student.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = normalizeEmail(body.email);
    const password: string = typeof body.password === 'string' ? body.password : '';
    const fullName = String(body.fullName ?? '').trim();
    const phone = normalizePhone(body.phone);
    // Accept `batchIds`; fall back to a legacy single `batchId`.
    const rawIds: unknown[] = Array.isArray(body.batchIds)
      ? body.batchIds
      : body.batchId != null
        ? [body.batchId]
        : [];
    const requestedIds = rawIds.filter((v): v is string => typeof v === 'string' && v.length > 0);
    const avatar = validateAvatar(body.avatar);

    // 1. Validate input up front — before touching the OTP or creating anything.
    if (!fullName || !email || !password || requestedIds.length === 0)
      return bad('Name, phone, email, at least one batch and a password are all required.');
    if (!isValidEmail(email)) return bad('Enter a valid email address.');
    if (!phone) return bad('Enter a valid phone number (10–15 digits).');
    if (password.length < 6) return bad('Password must be at least 6 characters.');
    if (!avatar.ok) return bad('The profile picture must be a small JPEG, PNG or WebP image.');

    const batchIds = await activeBatchIds(requestedIds);
    if (batchIds.length !== new Set(requestedIds).size)
      return bad('One or more selected batches are not available. Please pick valid batches.');

    if (email === process.env.TEACHER_EMAIL?.trim().toLowerCase())
      return NextResponse.json(
        { error: 'An account with this email already exists. Please log in.' },
        { status: 409 }
      );

    // 2. The email must be verified with the code we sent it.
    const otpError = await verifyOtp(email, body.otp);
    if (otpError) return bad(otpError);

    // 3. Create the pending account.
    const userId = newId();
    const createdAt = nowIso();
    const users = await col<UserDoc>('users');
    try {
      await users.insertOne({
        _id: userId,
        email,
        phone,
        password_hash: await bcrypt.hash(password, 10),
        role: 'student',
        full_name: fullName,
        status: 'pending',
        active: true,
        avatar: avatar.value,
        email_verified_at: createdAt,
        approved_at: null,
        created_at: createdAt,
      });
    } catch (err) {
      if (isDuplicateKey(err))
        return NextResponse.json(
          { error: 'An account (or request) with this email already exists. Please log in.' },
          { status: 409 }
        );
      throw err;
    }

    // 4. Enroll in the requested batches (roll back the account on failure).
    try {
      await (await col<Doc>('student_batches')).insertMany(
        batchIds.map((batch_id) => ({ _id: newId(), student_id: userId, batch_id, created_at: createdAt })),
        { ordered: false }
      );
    } catch (err) {
      if (!isDuplicateKey(err)) {
        await users.deleteOne({ _id: userId }).catch(() => {});
        throw err;
      }
    }

    // 5. Let the admin know (best-effort; the Requests tab is the source of truth).
    await trySendMail(
      process.env.ADMIN_NOTIFY_EMAIL,
      `New student registration request: ${fullName}`,
      `${fullName} (${email}, ${phone}) has requested a student account.\n\nReview it in the admin panel: Students → Requests.`
    );

    return NextResponse.json({
      message: 'Registration request submitted',
      status: 'pending',
      user: { id: userId, email },
    });
  } catch (error) {
    console.error('Registration Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Registration failed' },
      { status: 500 }
    );
  }
}

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
