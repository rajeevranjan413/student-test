import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import {
  finalizeAttempt,
  loadAttempt,
  loadPublicQuestions,
  requireStudentTest,
} from "@/utils/studentTests";
import { col, isDuplicateKey, newId } from "@/utils/db";
import {
  computePhase,
  computeTiming,
  personalDeadline,
  type Answer,
} from "@/utils/test";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// POST /api/student/tests/[id]/start — begin (or resume) the attempt. This is
// where the window lock and single-attempt rule are enforced:
//   • upcoming (before scheduled_at) → 403 (not open yet)
//   • closed (teacher closed the test) → 403 (locked)
//   • already-submitted attempt  → 409 (one attempt only)
//   • existing in-progress       → resumed (idempotent), never a second row
// There is no time-based lock (D21): a test stays startable after scheduled_at
// until the teacher closes it. Starting records started_at, from which the
// personal countdown (full duration) is derived.
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireStudent();
    const { id } = await params;
    const test = await requireStudentTest(user.id, id);

    if (!test.scheduled_at)
      return NextResponse.json(
        { error: "This test has no schedule and cannot be started." },
        { status: 409 }
      );

    const timing = computeTiming(test.scheduled_at, test.duration_minutes);
    const now = Date.now();
    const phase = computePhase(timing, now, test.status);

    if (phase === "upcoming")
      return NextResponse.json(
        { error: "This test has not opened yet." },
        { status: 403 }
      );
    if (phase === "closed")
      return NextResponse.json(
        { error: "This test is closed." },
        { status: 403 }
      );

    const existing = await loadAttempt(id, user.id);

    if (existing?.status === "submitted")
      return NextResponse.json(
        { error: "You have already submitted this test." },
        { status: 409 }
      );

    if (existing?.status === "in_progress" && existing.started_at) {
      const deadline = personalDeadline(
        existing.started_at,
        test.duration_minutes
      );
      if (now >= deadline) {
        // Their time already elapsed — finalize instead of resuming.
        await finalizeAttempt(
          test,
          existing.id,
          existing.answers as Answer[],
          deadline,
          timing
        );
        return NextResponse.json(
          { error: "Your time for this test has ended." },
          { status: 409 }
        );
      }
      const questions = await loadPublicQuestions(id);
      return NextResponse.json({
        resumed: true,
        started_at: existing.started_at,
        deadline: new Date(deadline).toISOString(),
        answers: existing.answers,
        questions,
      });
    }

    // No attempt yet → create one. The unique (quiz_id, student_id) index is the
    // backstop against a double-start race; on conflict we resume instead.
    const startedAt = new Date(now).toISOString();
    try {
      await (await col("quiz_attempts")).insertOne({
        _id: newId(),
        quiz_id: id,
        student_id: user.id,
        status: "in_progress",
        started_at: startedAt,
        submitted_at: null,
        answers: [],
        is_late: false,
        score: null,
        max_score: null,
        correct_count: null,
        created_at: startedAt,
      });
    } catch (insErr) {
      // Duplicate key: another request created the attempt first.
      if (isDuplicateKey(insErr)) {
        const raced = await loadAttempt(id, user.id);
        if (raced?.started_at) {
          const deadline = personalDeadline(
            raced.started_at,
            test.duration_minutes
          );
          const questions = await loadPublicQuestions(id);
          return NextResponse.json({
            resumed: true,
            started_at: raced.started_at,
            deadline: new Date(deadline).toISOString(),
            answers: raced.answers,
            questions,
          });
        }
      }
      throw insErr;
    }

    const deadline = personalDeadline(startedAt, test.duration_minutes);
    const questions = await loadPublicQuestions(id);
    return NextResponse.json({
      resumed: false,
      started_at: startedAt,
      deadline: new Date(deadline).toISOString(),
      answers: [],
      questions,
    });
  } catch (error) {
    return handleError(error);
  }
}
