import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { col, isDuplicateKey, newId, nowIso, type Doc } from '@/utils/db';
import type { UserDoc } from '@/utils/auth';
import { getRegistrationSecret } from '@/utils/settings';

/**
 * Student self-registration (F1 / DECISIONS.md D18, D23, D35).
 *
 * The enrollment code the student enters depends on how many batches they pick:
 *   - EXACTLY ONE batch  → the code must match THAT batch's per-batch `secret_pass`.
 *   - MULTIPLE batches   → the code must match the center-wide multi-batch code: the
 *                          admin-editable `registration_secret_pass` setting when set,
 *                          else the `REGISTRATION_SECRET_PASS` env fallback
 *                          (`getRegistrationSecret`, D37). If neither is set,
 *                          multi-batch self-registration is disabled.
 * On success the student is enrolled in ALL selected batches. This supersedes the
 * D23 rule (one batch's code unlocked the others) — see D35.
 *
 * `batches.secret_pass` is read here server-side only and never reaches the client.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email: string | undefined = body.email?.trim().toLowerCase();
    const password: string | undefined = body.password;
    const fullName: string | undefined = body.fullName?.trim();
    const secretPass: string | undefined = body.secretPass;
    // Accept the new `batchIds` array; fall back to the legacy single `batchId`
    // so older clients keep working (additive, non-breaking — D23).
    const rawIds: unknown = Array.isArray(body.batchIds)
      ? body.batchIds
      : body.batchId != null
        ? [body.batchId]
        : [];
    const batchIds = Array.from(
      new Set(
        (rawIds as unknown[]).filter(
          (v): v is string => typeof v === 'string' && v.length > 0
        )
      )
    );
    // Role is server-decided: self-registration ALWAYS creates a student. Never
    // trust a client-supplied role (would be a privilege escalation to teacher).

    // 1. Validate input up front — before creating anything.
    if (!email || !password || !fullName || batchIds.length === 0 || !secretPass) {
      return NextResponse.json(
        { error: 'Email, full name, password, at least one batch, and enrollment code are all required.' },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }
    if (email === process.env.TEACHER_EMAIL?.trim().toLowerCase()) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please log in.' },
        { status: 409 }
      );
    }

    // 2. Resolve every chosen batch; they must all exist and be active.
    const batches = await (await col('batches'))
      .find({ _id: { $in: batchIds } }, { projection: { secret_pass: 1, status: 1 } })
      .toArray();

    const activeBatches = batches.filter((b) => b.status === 'active');
    if (activeBatches.length !== batchIds.length) {
      return NextResponse.json(
        { error: 'One or more selected batches are not available. Please pick valid batches.' },
        { status: 400 }
      );
    }

    // 3. Validate the enrollment code. One batch → that batch's own code; multiple
    //    batches → the global code. See D35.
    if (activeBatches.length === 1) {
      if (secretPass !== activeBatches[0].secret_pass) {
        return NextResponse.json(
          { error: 'Invalid enrollment code for the selected batch.' },
          { status: 400 }
        );
      }
    } else {
      const { value: globalPass } = await getRegistrationSecret();
      if (!globalPass) {
        return NextResponse.json(
          { error: 'Multi-batch registration is not available. Please register for one batch at a time.' },
          { status: 400 }
        );
      }
      if (secretPass !== globalPass) {
        return NextResponse.json(
          { error: 'Invalid registration code for multiple batches.' },
          { status: 400 }
        );
      }
    }

    // 4. Create the account (only now that the code is verified).
    const userId = newId();
    const createdAt = nowIso();
    const users = await col<UserDoc>('users');
    try {
      await users.insertOne({
        _id: userId,
        email,
        phone: null,
        password_hash: await bcrypt.hash(password, 10),
        role: 'student',
        full_name: fullName,
        active: true,
        created_at: createdAt,
      });
    } catch (err) {
      if (isDuplicateKey(err)) {
        return NextResponse.json(
          { error: 'An account with this email already exists. Please log in.' },
          { status: 409 }
        );
      }
      throw err;
    }

    // 5. Enroll in the batches. If that fails, roll back the account so the
    //    student can retry with the same email.
    try {
      await (await col<Doc>('student_batches')).insertMany(
        batchIds.map((batch_id) => ({
          _id: newId(),
          student_id: userId,
          batch_id,
          created_at: createdAt,
        })),
        { ordered: false }
      );
    } catch (err) {
      if (!isDuplicateKey(err)) {
        await users.deleteOne({ _id: userId }).catch(() => {});
        throw err;
      }
    }

    return NextResponse.json({
      message: 'Registration successful',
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
