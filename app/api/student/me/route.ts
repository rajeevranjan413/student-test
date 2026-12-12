import { NextResponse } from "next/server";
import { AuthError, requireStudent, type UserDoc } from "@/utils/auth";
import { col } from "@/utils/db";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/student/me — the signed-in student's own profile (F20): powers the home
// greeting and /student/profile. Only the caller's own record, only display/contact
// fields — never the password hash or another user's data.
export async function GET() {
  try {
    const { user } = await requireStudent();
    const me = await (await col<UserDoc>("users")).findOne(
      { _id: user.id },
      { projection: { full_name: 1, email: 1, phone: 1, avatar: 1 } }
    );
    if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({
      full_name: me.full_name ?? null,
      email: me.email ?? null,
      phone: me.phone ?? null,
      avatar: me.avatar ?? null,
    });
  } catch (error) {
    return handleError(error);
  }
}
