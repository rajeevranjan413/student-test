import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col, countBy } from "@/utils/db";
import { batchNames, enrolledBatchIds } from "@/utils/studentTests";
import { filesByParent } from "@/utils/files";
import type { StudentHomeworkItem } from "@/utils/homework";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/student/homework — published, non-archived homework in the student's
// enrolled batches (optional ?batch=), each with the student's own attempt state.
export async function GET(request: Request) {
  try {
    const { user } = await requireStudent();
    const batchFilter = new URL(request.url).searchParams.get("batch");

    const batchIds = await enrolledBatchIds(user.id);
    if (batchIds.length === 0) return NextResponse.json([]);
    const scoped =
      batchFilter && batchIds.includes(batchFilter) ? [batchFilter] : batchIds;

    const rows = await (await col("homework"))
      .find(
        {
          batch_id: { $in: scoped },
          archived_at: null,
          $or: [{ is_published: true }, { status: { $ne: "draft" } }],
        },
        {
          projection: {
            batch_id: 1,
            type: 1,
            title: 1,
            description: 1,
            due_at: 1,
            created_at: 1,
            updated_at: 1,
          },
        }
      )
      .sort({ created_at: -1 })
      .toArray();

    const ids = rows.map((r) => r._id);
    const [names, questionCounts, filesById, attempts] = await Promise.all([
      batchNames(rows.map((r) => r.batch_id as string)),
      countBy("homework_questions", "homework_id", ids),
      filesByParent(
        "homework_files",
        rows.filter((r) => r.type === "file").map((r) => r._id)
      ),
      // The student's own attempts for these homework rows.
      (await col("homework_attempts"))
        .find({ student_id: user.id, homework_id: { $in: ids } })
        .toArray(),
    ]);

    const attemptByHw = new Map<string, StudentHomeworkItem["attempt"]>();
    for (const a of attempts) {
      attemptByHw.set(a.homework_id as string, {
        status: a.status as "submitted" | "done",
        score: (a.score as number | null) ?? null,
        max_score: (a.max_score as number | null) ?? null,
        correct_count: (a.correct_count as number | null) ?? null,
        submitted_at: a.submitted_at as string,
      });
    }

    const items: StudentHomeworkItem[] = rows.map((h) => ({
      id: h._id,
      batch_id: h.batch_id as string,
      batch_name: names.get(h.batch_id as string) ?? null,
      type: h.type as "mcq" | "file",
      title: h.title as string,
      description: (h.description as string | null) ?? null,
      due_at: (h.due_at as string | null) ?? null,
      question_count: questionCounts.get(h._id) ?? 0,
      files: filesById.get(h._id) ?? [],
      created_at: h.created_at as string,
      updated_at: (h.updated_at as string | null) ?? null,
      attempt: attemptByHw.get(h._id) ?? null,
    }));

    return NextResponse.json(items);
  } catch (error) {
    return handleError(error);
  }
}
