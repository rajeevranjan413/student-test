import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col } from "@/utils/db";
import { batchNames, enrolledBatchIds } from "@/utils/studentTests";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/student/subjects — non-archived subject folders in the student's
// enrolled batches (optional ?batch= filter), each with a non-archived note count.
export async function GET(request: Request) {
  try {
    const { user } = await requireStudent();
    const batchFilter = new URL(request.url).searchParams.get("batch");

    const batchIds = await enrolledBatchIds(user.id);
    if (batchIds.length === 0) return NextResponse.json([]);

    const scoped =
      batchFilter && batchIds.includes(batchFilter) ? [batchFilter] : batchIds;

    const data = await (await col("subjects"))
      .find({ batch_id: { $in: scoped }, archived_at: null })
      .sort({ name: 1 })
      .toArray();

    // Non-archived note counts + latest activity per subject. `activity_at` powers
    // the F16 "new notes" indicator.
    const subjectIds = data.map((s) => s._id);
    const counts = new Map<string, number>();
    const latest = new Map<string, number>();
    if (subjectIds.length > 0) {
      const notes = await (await col("study_materials"))
        .find(
          { subject_id: { $in: subjectIds }, batch_id: { $in: scoped }, archived_at: null },
          { projection: { subject_id: 1, created_at: 1, updated_at: 1 } }
        )
        .toArray();
      for (const note of notes) {
        const sid = note.subject_id as string | null;
        if (!sid) continue;
        counts.set(sid, (counts.get(sid) ?? 0) + 1);
        const ts = Math.max(
          note.created_at ? Date.parse(note.created_at) : 0,
          note.updated_at ? Date.parse(note.updated_at) : 0
        );
        if (ts > (latest.get(sid) ?? 0)) latest.set(sid, ts);
      }
    }

    const names = await batchNames(data.map((s) => s.batch_id as string));
    const rows = data.map((s) => {
      const ts = latest.get(s._id);
      return {
        id: s._id,
        batch_id: s.batch_id,
        batch_name: names.get(s.batch_id as string) ?? null,
        name: s.name,
        note_count: counts.get(s._id) ?? 0,
        created_at: s.created_at,
        activity_at: ts ? new Date(ts).toISOString() : null,
      };
    });

    return NextResponse.json(rows);
  } catch (error) {
    return handleError(error);
  }
}
