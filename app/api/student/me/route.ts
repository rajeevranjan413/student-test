import { NextResponse } from "next/server";
import { AuthError, requireStudent, type UserDoc } from "@/utils/auth";
import { col } from "@/utils/db";
import { normalizePhone, validateAvatar } from "@/utils/registration";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

const MAX_NAME = 100;

async function loadMe(id: string) {
  const me = await (await col<UserDoc>("users")).findOne(
    { _id: id },
    { projection: { full_name: 1, email: 1, phone: 1, avatar: 1 } }
  );
  return me
    ? {
        // The caller's own id (F26: lets the public leaderboard highlight "You").
        id: me._id,
        full_name: me.full_name ?? null,
        email: me.email ?? null,
        phone: me.phone ?? null,
        avatar: me.avatar ?? null,
      }
    : null;
}

// GET /api/student/me — the signed-in student's own profile (F20): powers the home
// greeting and /student/profile. Only the caller's own record, only display/contact
// fields — never the password hash or another user's data.
export async function GET() {
  try {
    const { user } = await requireStudent();
    const me = await loadMe(user.id);
    if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(me);
  } catch (error) {
    return handleError(error);
  }
}

// PATCH /api/student/me — the student updates their own name, phone and/or picture
// (F21). Each field is optional; `avatar: null` removes the picture. Same validation
// as registration (D39). Email and password have their own, verified endpoints.
export async function PATCH(request: Request) {
  try {
    const { user } = await requireStudent();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const set: Partial<UserDoc> = {};

    if (has("fullName")) {
      const name = String(body.fullName ?? "").trim().replace(/\s+/g, " ");
      if (!name) return bad("Enter your name.");
      if (name.length > MAX_NAME) return bad(`Name must be at most ${MAX_NAME} characters.`);
      set.full_name = name;
    }
    if (has("phone")) {
      const phone = normalizePhone(body.phone);
      if (!phone) return bad("Enter a valid phone number (10–15 digits).");
      set.phone = phone;
    }
    if (has("avatar")) {
      const avatar = validateAvatar(body.avatar);
      if (!avatar.ok) return bad("The profile picture must be a small JPEG, PNG or WebP image.");
      set.avatar = avatar.value;
    }
    if (Object.keys(set).length === 0) return bad("Nothing to update.");

    await (await col<UserDoc>("users")).updateOne({ _id: user.id }, { $set: set });
    return NextResponse.json(await loadMe(user.id));
  } catch (error) {
    return handleError(error);
  }
}
