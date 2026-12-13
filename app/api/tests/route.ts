import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col, countBy, newId, nowIso, toIso } from "@/utils/db";
import { notifyBatchStudents } from "@/utils/push";
import { testPublishedNotice } from "@/utils/notifications";
import { batchNames } from "@/utils/studentTests";

type IncomingOption = { key: string; text: string };
type IncomingQuestion = {
  text: string;
  options: IncomingOption[];
  correctOptionKey: string;
  explanation?: string;
  difficulty?: string;
};

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/tests — list the teacher's tests with batch name + question count.
export async function GET() {
  try {
    const { user } = await requireTeacher();

    const quizzes = await (await col("quizzes"))
      .find(
        { teacher_id: user.id, archived_at: null }, // hide soft-deleted tests (D22)
        {
          projection: {
            title: 1,
            scheduled_at: 1,
            duration_minutes: 1,
            total_questions: 1,
            status: 1,
            is_published: 1,
            created_at: 1,
            batch_id: 1,
          },
        }
      )
      .sort({ created_at: -1 })
      .toArray();

    const ids = quizzes.map((q) => q._id);
    const [names, questionCount] = await Promise.all([
      batchNames(quizzes.map((q) => q.batch_id as string)),
      countBy("questions", "quiz_id", ids),
    ]);

    const rows = quizzes.map((q) => ({
      id: q._id,
      title: q.title,
      scheduled_at: q.scheduled_at,
      duration_minutes: q.duration_minutes,
      total_questions: q.total_questions,
      status: q.status,
      is_published: q.is_published,
      created_at: q.created_at,
      batch_id: q.batch_id,
      batch_name: names.get(q.batch_id as string) ?? null,
      question_count: questionCount.get(q._id) ?? 0,
    }));

    return NextResponse.json(rows);
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/tests — persist a test + its approved questions, for one or MORE batches.
// Selecting several batches fan-outs into one independent quiz per batch (D33).
export async function POST(request: Request) {
  try {
    const { user } = await requireTeacher();
    const body = await request.json();
    const {
      title,
      batchId,
      batchIds,
      scheduledAt,
      durationMinutes,
      totalQuestions,
      marksPerQuestion,
      negativeMarking,
      passingMarks,
      status,
      questions,
    } = body as {
      title?: string;
      batchId?: string;
      batchIds?: string[];
      scheduledAt?: string;
      durationMinutes?: number;
      totalQuestions?: number;
      marksPerQuestion?: number;
      negativeMarking?: number;
      passingMarks?: number;
      status?: "draft" | "published";
      questions?: IncomingQuestion[];
    };

    // Accept the multi-batch `batchIds` (≥1) or the legacy single `batchId`.
    const targetBatchIds = Array.from(
      new Set([...(batchIds ?? []), ...(batchId ? [batchId] : [])].filter(Boolean))
    );

    // --- Validation ---
    if (!title?.trim()) return bad("A test title is required.");
    if (targetBatchIds.length === 0) return bad("At least one batch must be selected.");
    const scheduledIso = toIso(scheduledAt);
    if (!scheduledIso) return bad("A scheduled date & time is required.");
    if (!Array.isArray(questions) || questions.length === 0)
      return bad("At least one approved question is required.");

    // Verify every batch belongs to this teacher (no cross-teacher writes).
    const owned = await (await col("batches"))
      .find({ _id: { $in: targetBatchIds } }, { projection: { teacher_id: 1 } })
      .toArray();
    if (owned.length !== targetBatchIds.length)
      return bad("A selected batch was not found.", 404);
    if (owned.some((b) => b.teacher_id !== user.id))
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const publish = status !== "draft";
    const cleanTitle = title.trim();
    const quizzesCol = await col("quizzes");
    const questionsCol = await col("questions");

    // --- Fan out: one quiz (+ its questions) per selected batch (D33) ---
    const created: { id: string; status: string }[] = [];
    for (const bId of targetBatchIds) {
      const now = nowIso();
      const quiz = {
        _id: newId(),
        title: cleanTitle,
        batch_id: bId,
        teacher_id: user.id,
        scheduled_at: scheduledIso,
        duration_minutes: durationMinutes ?? 30,
        total_questions: totalQuestions ?? questions.length,
        marks_per_question: marksPerQuestion ?? 1,
        negative_marking: negativeMarking ?? 0,
        passing_marks: passingMarks ?? null,
        status: publish ? "published" : "draft",
        is_published: publish,
        archived_at: null,
        created_at: now,
        updated_at: now,
      };
      await quizzesCol.insertOne(quiz);

      const rows = questions.map((q, i) => ({
        _id: newId(),
        quiz_id: quiz._id,
        question_text: q.text,
        options: q.options, // [{ key, text }]
        correct_answer: q.correctOptionKey,
        explanation: q.explanation ?? null,
        difficulty: q.difficulty ?? null,
        order: i,
        created_at: now,
      }));

      try {
        await questionsCol.insertMany(rows);
      } catch (err) {
        // Roll back this batch's quiz so we never leave a test with no questions.
        await questionsCol.deleteMany({ quiz_id: quiz._id });
        await quizzesCol.deleteOne({ _id: quiz._id });
        throw err;
      }

      created.push({ id: quiz._id, status: quiz.status });

      // Notify enrolled students of a newly-published test (F15; best-effort). The
      // "test is live" reminder at scheduled_at is fired separately by the cron.
      if (publish) {
        await notifyBatchStudents(
          bId,
          testPublishedNotice({
            refId: quiz._id,
            url: `/student/tests/${quiz._id}`,
            title: cleanTitle,
            scheduledAt: scheduledIso,
            durationMinutes: durationMinutes ?? 30,
            questionCount: questions.length,
          })
        );
      }
    }

    // First id/status kept for back-compat; `ids`/`count` describe the fan-out.
    return NextResponse.json({
      id: created[0].id,
      status: created[0].status,
      ids: created.map((c) => c.id),
      count: created.length,
    });
  } catch (error) {
    return handleError(error);
  }
}

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
