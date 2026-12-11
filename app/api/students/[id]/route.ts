import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { contactFor } from "@/utils/students";
import { col } from "@/utils/db";
import { computePhase, computeTiming, deriveOutcome } from "@/utils/test";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

type AttemptRecord = {
  quiz_id: string;
  status: "in_progress" | "submitted" | "missed";
  started_at: string | null;
  submitted_at: string | null;
  is_late: boolean | null;
  score: number | null;
  max_score: number | null;
  correct_count: number | null;
};

// GET /api/students/[id] — teacher-only student detail: profile + contact,
// enrolled batches, and the full test history (every published test in the
// student's batches) with on-time/late/missed outcome + score. Read-only; the
// history covers non-attempted tests too, so missed tests surface.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;

    // Profile — must be a student (404 otherwise, don't leak teachers here).
    const profile = await (await col("users")).findOne(
      { _id: id },
      { projection: { full_name: 1, created_at: 1, role: 1 } }
    );
    if (!profile || profile.role !== "student")
      return NextResponse.json({ error: "Student not found." }, { status: 404 });

    // Enrolled batches.
    const enrollments = await (await col("student_batches"))
      .find({ student_id: id }, { projection: { batch_id: 1 } })
      .toArray();
    const batchDocs = await (await col("batches"))
      .find(
        { _id: { $in: enrollments.map((e) => e.batch_id as string) } },
        { projection: { name: 1, start_time: 1, end_time: 1 } }
      )
      .toArray();
    const batches = batchDocs.map((b) => ({
      id: b._id,
      name: (b.name as string | null) ?? null,
      start_time: (b.start_time as string | null) ?? null,
      end_time: (b.end_time as string | null) ?? null,
    }));
    const batchIds = batches.map((b) => b.id);

    // Published/closed tests in those batches (the student's assignable set).
    let quizzes: {
      id: string;
      title: string;
      scheduled_at: string | null;
      duration_minutes: number | null;
      passing_marks: number | null;
      status: "draft" | "published" | "closed";
      batch_id: string;
    }[] = [];
    if (batchIds.length > 0) {
      const q = await (await col("quizzes"))
        .find(
          {
            batch_id: { $in: batchIds },
            $or: [{ status: { $in: ["published", "closed"] } }, { is_published: true }],
          },
          {
            projection: {
              title: 1,
              scheduled_at: 1,
              duration_minutes: 1,
              passing_marks: 1,
              status: 1,
              batch_id: 1,
            },
          }
        )
        .sort({ scheduled_at: -1 })
        .toArray();
      quizzes = q.map(({ _id, ...rest }) => ({ id: _id, ...rest })) as typeof quizzes;
    }
    const names = new Map(batches.map((b) => [b.id, b.name]));

    // The student's attempts, keyed by quiz.
    const attempts = await (await col("quiz_attempts")).find({ student_id: id }).toArray();
    const byQuiz = new Map<string, AttemptRecord>(
      attempts.map((a) => [
        a.quiz_id as string,
        {
          quiz_id: a.quiz_id as string,
          status: a.status,
          started_at: a.started_at ?? null,
          submitted_at: a.submitted_at ?? null,
          is_late: a.is_late ?? null,
          score: a.score == null ? null : Number(a.score),
          max_score: a.max_score == null ? null : Number(a.max_score),
          correct_count: a.correct_count ?? null,
        },
      ])
    );

    const now = Date.now();
    const history = quizzes.map((q) => {
      const phase = q.scheduled_at
        ? computePhase(
            computeTiming(q.scheduled_at, q.duration_minutes ?? 30),
            now,
            q.status
          )
        : "upcoming";
      const attempt = byQuiz.get(q.id);
      const outcome = deriveOutcome(attempt, phase);
      const submitted = attempt?.status === "submitted";
      const score = submitted ? attempt!.score : null;
      const maxScore = submitted ? attempt!.max_score : null;
      const percent =
        submitted && maxScore && maxScore > 0
          ? Math.round(((score ?? 0) / maxScore) * 1000) / 10
          : null;
      return {
        test_id: q.id,
        title: q.title,
        batch_name: names.get(q.batch_id) ?? null,
        scheduled_at: q.scheduled_at ?? null,
        outcome,
        started_at: attempt?.started_at ?? null,
        submitted_at: attempt?.submitted_at ?? null,
        is_late: attempt?.is_late ?? false,
        score,
        max_score: maxScore,
        percent,
        passed:
          submitted && q.passing_marks != null ? (score ?? 0) >= q.passing_marks : null,
      };
    });

    const summary = {
      assigned: history.length,
      submitted: history.filter((h) => h.outcome === "on_time" || h.outcome === "late").length,
      on_time: history.filter((h) => h.outcome === "on_time").length,
      late: history.filter((h) => h.outcome === "late").length,
      missed: history.filter((h) => h.outcome === "missed").length,
    };
    const scored = history.filter((h) => h.percent != null);
    const averagePercent =
      scored.length > 0
        ? Math.round(
            (scored.reduce((s, h) => s + (h.percent ?? 0), 0) / scored.length) * 10
          ) / 10
        : null;

    const contact = await contactFor(id);

    return NextResponse.json({
      student: {
        id: profile._id,
        full_name: (profile.full_name as string | null) ?? null,
        email: contact.email,
        phone: contact.phone,
        active: contact.active,
        created_at: profile.created_at ?? null,
      },
      batches,
      history,
      summary: { ...summary, average_percent: averagePercent },
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * Confirm the id belongs to a **student** (not a teacher, not missing) before any
 * account-level action. Returns the profile row, or `null` to 404 — so these routes
 * can never activate/deactivate/delete a teacher account.
 */
async function assertStudent(id: string) {
  const profile = await (await col("users")).findOne({ _id: id }, { projection: { role: 1 } });
  if (!profile || profile.role !== "student") return null;
  return profile;
}

// PATCH /api/students/[id] — teacher-only: activate/deactivate a student account.
// Body: { active: boolean }. A deactivated account can't sign in and its existing
// session stops working on the next request (utils/auth.ts checks `active`);
// 404 for a non-student id so a teacher account is never touched.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;

    const student = await assertStudent(id);
    if (!student)
      return NextResponse.json({ error: "Student not found." }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as { active?: unknown };
    if (typeof body.active !== "boolean")
      return NextResponse.json(
        { error: "Body must include a boolean `active`." },
        { status: 400 }
      );

    await (await col("users")).updateOne({ _id: id }, { $set: { active: body.active } });

    return NextResponse.json({ id, active: body.active });
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/students/[id] — teacher-only: permanently remove a student account.
// Deletes the user and everything owned by them (enrollments, attempts, homework
// attempts, push subscriptions, notification log). Intentional hard-delete (F5) —
// the admin's explicit choice, gated by a confirm in the UI.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireTeacher();
    const { id } = await params;

    const student = await assertStudent(id);
    if (!student)
      return NextResponse.json({ error: "Student not found." }, { status: 404 });

    await Promise.all([
      (await col("student_batches")).deleteMany({ student_id: id }),
      (await col("quiz_attempts")).deleteMany({ student_id: id }),
      (await col("homework_attempts")).deleteMany({ student_id: id }),
      (await col("push_subscriptions")).deleteMany({ user_id: id }),
      (await col("notification_events")).deleteMany({ user_id: id }),
    ]);
    await (await col("users")).deleteOne({ _id: id });

    return NextResponse.json({ id, deleted: true });
  } catch (error) {
    return handleError(error);
  }
}
