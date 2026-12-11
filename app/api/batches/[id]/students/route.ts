import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col, isDuplicateKey, newId, nowIso } from "@/utils/db";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// Confirm the batch belongs to the caller (404 if not, to avoid leaking existence)
// and that the target user is a student. Returns nothing on success or a
// NextResponse to short-circuit on failure.
async function guard(
  userId: string,
  batchId: string,
  studentId: unknown
): Promise<{ ok: true; studentId: string } | { ok: false; res: NextResponse }> {
  if (typeof studentId !== "string" || !studentId)
    return {
      ok: false,
      res: NextResponse.json({ error: "student_id is required" }, { status: 400 }),
    };

  const batch = await (await col("batches")).findOne(
    { _id: batchId },
    { projection: { teacher_id: 1 } }
  );
  if (!batch || batch.teacher_id !== userId)
    return {
      ok: false,
      res: NextResponse.json({ error: "Batch not found." }, { status: 404 }),
    };

  const profile = await (await col("users")).findOne(
    { _id: studentId },
    { projection: { role: 1 } }
  );
  if (!profile || profile.role !== "student")
    return {
      ok: false,
      res: NextResponse.json({ error: "Student not found." }, { status: 404 }),
    };

  return { ok: true, studentId };
}

// POST /api/batches/[id]/students — enroll a student (idempotent).
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;
    const { student_id } = await request.json();

    const g = await guard(user.id, id, student_id);
    if (!g.ok) return g.res;

    try {
      await (await col("student_batches")).insertOne({
        _id: newId(),
        student_id: g.studentId,
        batch_id: id,
        created_at: nowIso(),
      });
    } catch (err) {
      // Duplicate key → already enrolled; treat as success (idempotent).
      if (!isDuplicateKey(err)) throw err;
    }

    return NextResponse.json({ message: "Student enrolled" });
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/batches/[id]/students — remove a student. Hard-deletes the enrollment
// link: it has no history of its own (results live in quiz_attempts).
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;
    const { student_id } = await request.json();

    const g = await guard(user.id, id, student_id);
    if (!g.ok) return g.res;

    await (await col("student_batches")).deleteOne({ batch_id: id, student_id: g.studentId });

    return NextResponse.json({ message: "Student removed" });
  } catch (error) {
    return handleError(error);
  }
}
