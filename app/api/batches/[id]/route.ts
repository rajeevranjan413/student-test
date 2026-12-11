import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col, isDuplicateKey, withId } from "@/utils/db";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  if (isDuplicateKey(error))
    return NextResponse.json(
      { error: "That enrollment code is already used by another batch." },
      { status: 409 }
    );
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// 1. READ SINGLE (GET) — teacher only.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;

    const batch = await (await col("batches")).findOne({ _id: id });
    if (!batch) throw new AuthError("Batch not found.", 404);

    // Enrolled student ids, then every student split into enrolled / available.
    const enrollments = await (await col("student_batches"))
      .find({ batch_id: id }, { projection: { student_id: 1 } })
      .toArray();
    const enrolledIds = new Set(enrollments.map((r) => r.student_id as string));

    // Contact details (email/phone) are teacher-only; this route is teacher-gated.
    const allStudents = await (await col("users"))
      .find({ role: "student" }, { projection: { full_name: 1, email: 1, phone: 1 } })
      .toArray();

    const students = allStudents
      .filter((s) => enrolledIds.has(s._id))
      .map((s) => ({
        id: s._id,
        full_name: (s.full_name as string | null) ?? null,
        email: (s.email as string | null) ?? null,
        phone: (s.phone as string | null) ?? null,
      }));
    const available_students = allStudents
      .filter((s) => !enrolledIds.has(s._id))
      .map((s) => ({
        id: s._id,
        full_name: (s.full_name as string | null) ?? null,
        email: (s.email as string | null) ?? null,
      }));

    // The batch's tests.
    const tests = await (await col("quizzes"))
      .find({ batch_id: id }, { projection: { title: 1, status: 1, scheduled_at: 1 } })
      .sort({ scheduled_at: -1 })
      .toArray();

    return NextResponse.json({
      ...withId(batch),
      students,
      available_students,
      tests: tests.map(withId),
    });
  } catch (error) {
    return handleError(error);
  }
}

// 3. UPDATE (PUT) — teacher only.
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;
    const { name, start_time, end_time, secret_pass, description, exam_level } =
      await request.json();

    // Only set fields that were sent (undefined = leave unchanged).
    const update = Object.fromEntries(
      Object.entries({ name, start_time, end_time, secret_pass, description, exam_level }).filter(
        ([, v]) => v !== undefined
      )
    );

    const data = await (await col("batches")).findOneAndUpdate(
      { _id: id },
      { $set: update },
      { returnDocument: "after" }
    );
    if (!data) throw new AuthError("Batch not found.", 404);

    return NextResponse.json(withId(data));
  } catch (error) {
    return handleError(error);
  }
}

// 4. ARCHIVE (DELETE) — teacher only. Soft-delete to preserve results/history.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;

    await (await col("batches")).updateOne(
      { _id: id },
      { $set: { status: "archived", archived_at: new Date().toISOString() } }
    );

    return NextResponse.json({ message: "Batch archived successfully" });
  } catch (error) {
    return handleError(error);
  }
}
