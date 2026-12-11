import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col, countBy } from "@/utils/db";
import { batchNames, enrolledBatchIds } from "@/utils/studentTests";
import {
  computePhase,
  computeTiming,
  type StudentTestState,
} from "@/utils/test";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/student/tests — every published (or closed), non-archived test in the
// student's batches, each annotated with its window phase and the student's own
// attempt state. Powers the student dashboard; no correct answers or question
// bodies are returned.
export async function GET() {
  try {
    const { user } = await requireStudent();

    const batchIds = await enrolledBatchIds(user.id);
    if (batchIds.length === 0) return NextResponse.json([]);

    const quizzes = await (await col("quizzes"))
      .find(
        {
          batch_id: { $in: batchIds },
          archived_at: null,
          $or: [{ status: { $in: ["published", "closed"] } }, { is_published: true }],
        },
        {
          projection: {
            title: 1,
            scheduled_at: 1,
            duration_minutes: 1,
            total_questions: 1,
            marks_per_question: 1,
            negative_marking: 1,
            passing_marks: 1,
            status: 1,
            is_published: 1,
            batch_id: 1,
            created_at: 1,
            updated_at: 1,
          },
        }
      )
      .sort({ scheduled_at: -1 })
      .toArray();

    const quizIds = quizzes.map((q) => q._id);
    const [names, questionCounts, attempts] = await Promise.all([
      batchNames(quizzes.map((q) => q.batch_id as string)),
      countBy("questions", "quiz_id", quizIds),
      // The student's own attempts, keyed by quiz for a single lookup.
      (await col("quiz_attempts"))
        .find(
          { student_id: user.id },
          {
            projection: {
              quiz_id: 1,
              status: 1,
              score: 1,
              max_score: 1,
              correct_count: 1,
              is_late: 1,
              submitted_at: 1,
            },
          }
        )
        .toArray(),
    ]);
    const byQuiz = new Map(attempts.map((a) => [a.quiz_id as string, a]));

    const now = Date.now();
    const rows = quizzes.map((q) => {
      const phase = q.scheduled_at
        ? computePhase(
            computeTiming(q.scheduled_at, q.duration_minutes ?? 30),
            now,
            q.status
          )
        : "upcoming";

      const attempt = byQuiz.get(q._id);
      let state: StudentTestState;
      if (attempt?.status === "submitted") state = "submitted";
      else if (attempt?.status === "in_progress") state = "in_progress";
      else if (phase === "closed") state = "missed";
      else state = "not_started";

      return {
        id: q._id,
        title: q.title,
        batch_id: q.batch_id ?? null,
        batch_name: names.get(q.batch_id as string) ?? null,
        scheduled_at: q.scheduled_at ?? null,
        duration_minutes: q.duration_minutes ?? 30,
        marks_per_question: q.marks_per_question ?? 1,
        negative_marking: Number(q.negative_marking ?? 0),
        passing_marks: q.passing_marks ?? null,
        question_count: questionCounts.get(q._id) ?? 0,
        created_at: q.created_at ?? null,
        updated_at: q.updated_at ?? null,
        phase,
        state,
        score: attempt?.status === "submitted" ? Number(attempt.score) : null,
        max_score:
          attempt?.status === "submitted" ? Number(attempt.max_score) : null,
        correct_count:
          attempt?.status === "submitted" ? attempt.correct_count : null,
        is_late: attempt?.is_late ?? false,
      };
    });

    return NextResponse.json(rows);
  } catch (error) {
    return handleError(error);
  }
}
