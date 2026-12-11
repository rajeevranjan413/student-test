import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col } from "@/utils/db";
import { enrolledBatchIds } from "@/utils/studentTests";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/student/batches — the batches the signed-in student is enrolled in.
// Powers the header batch switcher (shown only when a student has >1 batch) and
// is scoped to the student's own enrollments.
// Public-safe fields only — never `secret_pass`.
export async function GET() {
  try {
    const { user } = await requireStudent();

    const ids = await enrolledBatchIds(user.id);
    const rows =
      ids.length === 0
        ? []
        : await (await col("batches"))
            .find({ _id: { $in: ids } }, { projection: { name: 1, start_time: 1, end_time: 1 } })
            .toArray();

    const batches = rows
      .map((b) => ({
        id: b._id,
        name: (b.name as string | null) ?? null,
        start_time: (b.start_time as string | null) ?? null,
        end_time: (b.end_time as string | null) ?? null,
      }))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

    return NextResponse.json(batches);
  } catch (error) {
    return handleError(error);
  }
}
