import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col, type Doc } from "@/utils/db";
import { enrolledBatchIds } from "@/utils/studentTests";
import {
  itemSignature,
  subjectSignature,
  type NewItem,
} from "@/utils/whatsNew";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

type Stamped = Doc & { created_at?: string | null; updated_at?: string | null };
const STAMPS = { projection: { created_at: 1, updated_at: 1 } };

// GET /api/student/whats-new — lightweight activity signatures for the student's
// three sections (tests / homework / study), powering the home-card alert counts
// (F16). Returns only { id, sig } per item — no titles, answers or private data. The
// browser diffs these against what it has already seen (localStorage) to badge the
// unseen. Scoped to the student's enrolled batches; mirrors each list endpoint's
// visibility filters so the counts match what they'll find inside.
export async function GET() {
  try {
    const { user } = await requireStudent();

    const batchIds = await enrolledBatchIds(user.id);
    if (batchIds.length === 0)
      return NextResponse.json({ tests: [], homework: [], study: [] });

    const [testRows, homeworkRows, subjectRows] = await Promise.all([
      // Tests — same visibility as GET /api/student/tests.
      (await col<Stamped>("quizzes"))
        .find(
          {
            batch_id: { $in: batchIds },
            archived_at: null,
            $or: [{ status: { $in: ["published", "closed"] } }, { is_published: true }],
          },
          STAMPS
        )
        .toArray(),
      // Homework — same visibility as GET /api/student/homework.
      (await col<Stamped>("homework"))
        .find(
          {
            batch_id: { $in: batchIds },
            archived_at: null,
            $or: [{ is_published: true }, { status: { $ne: "draft" } }],
          },
          STAMPS
        )
        .toArray(),
      // Study — subject folders + their latest note activity (see below).
      (await col("subjects"))
        .find({ batch_id: { $in: batchIds }, archived_at: null }, { projection: { _id: 1 } })
        .toArray(),
    ]);

    const tests: NewItem[] = testRows.map((r) => ({ id: r._id, sig: itemSignature(r) }));
    const homework: NewItem[] = homeworkRows.map((r) => ({ id: r._id, sig: itemSignature(r) }));

    // For study, a folder's signature folds in its latest note activity + note count,
    // so adding/editing a note marks the folder "updated" (mirrors the subject list).
    const subjectIds = subjectRows.map((s) => s._id);
    const latest = new Map<string, number>();
    const counts = new Map<string, number>();
    if (subjectIds.length > 0) {
      const notes = await (await col<Stamped>("study_materials"))
        .find(
          { subject_id: { $in: subjectIds }, archived_at: null },
          { projection: { subject_id: 1, created_at: 1, updated_at: 1 } }
        )
        .toArray();
      for (const n of notes) {
        const sid = n.subject_id as string | null;
        if (!sid) continue;
        counts.set(sid, (counts.get(sid) ?? 0) + 1);
        const ts = Number(itemSignature(n));
        if (ts > (latest.get(sid) ?? 0)) latest.set(sid, ts);
      }
    }
    const study: NewItem[] = subjectIds.map((id) => ({
      id,
      sig: subjectSignature(
        latest.has(id) ? new Date(latest.get(id) as number).toISOString() : null,
        counts.get(id) ?? 0
      ),
    }));

    return NextResponse.json({ tests, homework, study });
  } catch (error) {
    return handleError(error);
  }
}
