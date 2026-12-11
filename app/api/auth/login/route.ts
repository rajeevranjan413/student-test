import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { col, isDuplicateKey, newId, nowIso } from "@/utils/db";
import { accountState, type Role, type UserDoc } from "@/utils/auth";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/utils/session";

/**
 * Email + password sign-in (D38). The single teacher account is bootstrapped from
 * TEACHER_EMAIL / TEACHER_PASSWORD on first login. `expectedRole` enforces the
 * "door": a teacher must sign in from the teacher page and a student from the
 * student page.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email: string = String(body.email ?? "").trim().toLowerCase();
    const password: string = String(body.password ?? "");
    const expectedRole: Role | undefined = body.expectedRole;

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    const users = await col<UserDoc>("users");
    const teacherEmail = process.env.TEACHER_EMAIL?.trim().toLowerCase();

    let user: UserDoc | null;

    // --- 1. TEACHER LOGIN (env-defined credentials) ---
    if (teacherEmail && email === teacherEmail) {
      if (password !== process.env.TEACHER_PASSWORD) {
        return NextResponse.json({ error: "Invalid teacher credentials" }, { status: 401 });
      }
      user = await users.findOne({ email });
      if (!user) {
        // First login: create the teacher account.
        const doc: UserDoc = {
          _id: newId(),
          email,
          phone: null,
          password_hash: await bcrypt.hash(password, 10),
          role: "teacher",
          full_name: "Admin Teacher",
          active: true,
          created_at: nowIso(),
        };
        try {
          await users.insertOne(doc);
          user = doc;
        } catch (err) {
          if (!isDuplicateKey(err)) throw err;
          user = await users.findOne({ email }); // created concurrently
        }
      }
    } else {
      // --- 2. STANDARD LOGIN ---
      user = await users.findOne({ email });
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return NextResponse.json({ error: "Invalid login credentials" }, { status: 401 });
      }
    }

    if (!user) throw new Error("Could not load the account.");
    // The password checked out, so it's safe to say WHY there's no session (D39): the
    // login page renders a dedicated screen for each state.
    const state = accountState(user);
    if (state === "pending")
      return NextResponse.json(
        {
          error: "Your account request is waiting for approval from the center.",
          accountState: "pending",
          name: user.full_name,
        },
        { status: 403 }
      );
    if (state === "deactivated")
      return NextResponse.json(
        {
          error: "This account has been deactivated. Please contact the center.",
          accountState: "deactivated",
          name: user.full_name,
        },
        { status: 403 }
      );

    const role: Role = user.role === "teacher" ? "teacher" : "student";

    // Enforce the door: the account's actual role must match the page the user
    // signed in from. (Omitted expectedRole keeps the any-role path.)
    if (expectedRole && expectedRole !== role) {
      return NextResponse.json(
        { error: `Please use the ${role} login page.` },
        { status: 403 }
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(
      SESSION_COOKIE,
      await createSessionToken({ sub: user._id, role }),
      sessionCookieOptions()
    );

    return NextResponse.json({
      user: { id: user._id, email: user.email },
      role,
      ...(role === "teacher" ? { message: "Teacher logged in successfully" } : {}),
    });
  } catch (error) {
    console.error("Login Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Login failed" },
      { status: 500 }
    );
  }
}
