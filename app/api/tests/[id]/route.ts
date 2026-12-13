import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { byOrderThenCreated, col, newId, nowIso, toIso } from "@/utils/db";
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

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// How many students have started/finished this test. Used to decide hard-delete vs
// archive, and to lock question edits once attempts exist.
async function attemptCount(quizId: string) {
  return (await col("quiz_attempts")).countDocuments({ quiz_id: quizId });
}

/** The quiz if it exists and belongs to this teacher, else null (callers 404). */
async function ownedQuiz(id: string, teacherId: string) {
  const quiz = await (await col("quizzes")).findOne({ _id: id });
  return quiz && quiz.teacher_id === teacherId ? quiz : null;
}

// GET /api/tests/[id] — full test + its questions (incl. answer fields) for the
// edit form. Teacher-only; a test that isn't the caller's returns 404 (no leak).
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    const quiz = await ownedQuiz(id, user.id);
    if (!quiz) return bad("Test not found.", 404);

    const [names, questions, attempts] = await Promise.all([
      batchNames([quiz.batch_id as string]),
      (await col("questions")).find({ quiz_id: id }).toArray(),
      attemptCount(id),
    ]);
    questions.sort(byOrderThenCreated);

    return NextResponse.json({
      id: quiz._id,
      title: quiz.title,
      batch_id: quiz.batch_id,
      batch_name: names.get(quiz.batch_id as string) ?? null,
      scheduled_at: quiz.scheduled_at ?? null,
      duration_minutes: quiz.duration_minutes ?? 30,
      total_questions: quiz.total_questions ?? null,
      marks_per_question: quiz.marks_per_question ?? 1,
      negative_marking: Number(quiz.negative_marking ?? 0),
      passing_marks: quiz.passing_marks ?? null,
      status: quiz.status,
      attempt_count: attempts,
      // Questions can only be replaced while nobody has attempted the test.
      questions_editable: attempts === 0,
      questions: questions.map((q) => ({
        uid: q._id,
        text: q.question_text as string,
        options: (q.options as IncomingOption[]) ?? [],
        correctOptionKey: q.correct_answer as string,
        explanation: (q.explanation as string | null) ?? "",
        difficulty: (q.difficulty as string | null) ?? undefined,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

// PUT /api/tests/[id] — update a test's settings (always) and, only while it has no
// attempts, replace its question set. Teacher-only; ownership re-checked.
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;
    const body = await request.json();
    const {
      title,
      batchId,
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
      scheduledAt?: string;
      durationMinutes?: number;
      totalQuestions?: number;
      marksPerQuestion?: number;
      negativeMarking?: number;
      passingMarks?: number | null;
      status?: "draft" | "published" | "closed";
      questions?: IncomingQuestion[];
    };

    // --- Validation ---
    if (!title?.trim()) return bad("A test title is required.");
    if (!batchId) return bad("A batch must be selected.");
    const scheduledIso = toIso(scheduledAt);
    if (!scheduledIso) return bad("A scheduled date & time is required.");
    if (status && !["draft", "published", "closed"].includes(status))
      return bad("Invalid status.");

    // Confirm the test exists and belongs to this teacher (404, don't leak).
    if (!(await ownedQuiz(id, user.id))) return bad("Test not found.", 404);

    // A changed batch must also belong to this teacher (no cross-teacher writes).
    const batch = await (await col("batches")).findOne(
      { _id: batchId },
      { projection: { teacher_id: 1 } }
    );
    if (!batch) return bad("Selected batch was not found.", 404);
    if (batch.teacher_id !== user.id)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    // Validate a replacement question set BEFORE writing anything.
    if (Array.isArray(questions)) {
      if (questions.length === 0)
        return bad("A test must keep at least one question.");

      // Guard: editing questions after students have attempted would corrupt scores.
      if ((await attemptCount(id)) > 0)
        return bad(
          "This test already has attempts — its questions can no longer be edited.",
          409
        );

      for (const q of questions) {
        if (!q.text?.trim()) return bad("Every question needs text.");
        if (!Array.isArray(q.options) || q.options.length !== 4)
          return bad("Every question needs exactly four options.");
        if (q.options.some((o) => !o.text?.trim()))
          return bad("Every option needs text.");
        if (!q.options.some((o) => o.key === q.correctOptionKey))
          return bad("Each question needs a valid correct option.");
      }
    }

    const nextStatus = status ?? "draft";
    const publish = nextStatus !== "draft";
    const now = nowIso();

    // --- Update the test settings ---
    await (await col("quizzes")).updateOne(
      { _id: id },
      {
        $set: {
          title: title.trim(),
          batch_id: batchId,
          scheduled_at: scheduledIso,
          duration_minutes: durationMinutes ?? 30,
          total_questions: totalQuestions ?? null,
          marks_per_question: marksPerQuestion ?? 1,
          negative_marking: negativeMarking ?? 0,
          passing_marks: passingMarks ?? null,
          status: nextStatus,
          is_published: publish,
          updated_at: now,
        },
      }
    );

    // --- Optionally replace the question set (delete-all-then-insert) ---
    if (Array.isArray(questions)) {
      const questionsCol = await col("questions");
      await questionsCol.deleteMany({ quiz_id: id });
      await questionsCol.insertMany(
        questions.map((q, i) => ({
          _id: newId(),
          quiz_id: id,
          question_text: q.text.trim(),
          options: q.options,
          correct_answer: q.correctOptionKey,
          explanation: q.explanation ?? null,
          difficulty: q.difficulty ?? null,
          order: i,
          created_at: now,
        }))
      );
    }

    // Notify enrolled students when a test becomes published (F15; best-effort).
    // Dedupe on (test_published, id) makes a re-publish / edit-and-save a no-op, so
    // students aren't spammed. Closing a test (publish but status='closed') is skipped.
    if (nextStatus === "published") {
      await notifyBatchStudents(
        batchId,
        testPublishedNotice({
          refId: id,
          url: `/student/tests/${id}`,
          title: title.trim(),
          scheduledAt: scheduledIso,
          durationMinutes: durationMinutes ?? 30,
          questionCount: Array.isArray(questions) ? questions.length : undefined,
        })
      );
    }

    return NextResponse.json({ id, status: nextStatus });
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/tests/[id] — teacher-only. Hard-delete a test with no attempts (and
// its questions); soft-delete (archive) one that has attempts so results and
// leaderboard history survive (D22).
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    if (!(await ownedQuiz(id, user.id))) return bad("Test not found.", 404);

    const quizzesCol = await col("quizzes");
    if ((await attemptCount(id)) > 0) {
      // Preserve history — archive instead of destroying.
      const now = nowIso();
      await quizzesCol.updateOne({ _id: id }, { $set: { archived_at: now, updated_at: now } });
      return NextResponse.json({ archived: true });
    }

    // No attempts — safe to hard-delete the test and its questions.
    await (await col("questions")).deleteMany({ quiz_id: id });
    await quizzesCol.deleteOne({ _id: id });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleError(error);
  }
}
