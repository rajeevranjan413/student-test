// Server-only helpers shared by the student take-test API routes. This is the
// single place that enforces "this student may see/take this test": it must be
// published, not archived, and belong to a batch the student is enrolled in.
// Correct answers are loaded only where noted (scoring / post-submit review) and
// never leaked before submission.

import { AuthError } from "./auth";
import { byOrderThenCreated, col, fields, type Doc } from "./db";
import {
  isLateSubmission,
  normalizeOptions,
  scoreAttempt,
  type Answer,
  type Option,
  type TestTiming,
} from "./test";

export type StudentTest = {
  id: string;
  title: string;
  status: "draft" | "published" | "closed";
  is_published: boolean;
  scheduled_at: string | null;
  duration_minutes: number;
  total_questions: number | null;
  marks_per_question: number;
  negative_marking: number;
  passing_marks: number | null;
  batch_id: string;
  batch_name: string | null;
};

export type AttemptRow = {
  id: string;
  quiz_id: string;
  student_id: string;
  status: "in_progress" | "submitted" | "missed";
  started_at: string | null;
  submitted_at: string | null;
  is_late: boolean;
  score: number | null;
  max_score: number | null;
  correct_count: number | null;
  answers: { questionId: string; optionKey: string | null }[];
};

/** A question shaped for the take UI — correct answer intentionally excluded. */
export type PublicQuestion = {
  id: string;
  text: string;
  options: Option[];
  order: number;
};

const TEST_FIELDS = fields(
  "title",
  "status",
  "is_published",
  "archived_at",
  "scheduled_at",
  "duration_minutes",
  "marks_per_question",
  "negative_marking",
  "passing_marks",
  "total_questions",
  "batch_id"
);

/** The set of batch ids this student is enrolled in. */
export async function enrolledBatchIds(studentId: string): Promise<string[]> {
  const rows = await (await col("student_batches"))
    .find({ student_id: studentId }, { projection: { batch_id: 1 } })
    .toArray();
  return rows.map((r) => r.batch_id as string);
}

/** Whether this student is enrolled in the batch. */
export async function isEnrolled(studentId: string, batchId: string): Promise<boolean> {
  return (await (await col("student_batches")).countDocuments({
    student_id: studentId,
    batch_id: batchId,
  })) > 0;
}

/** Batch id → name for the given batch ids. */
export async function batchNames(batchIds: string[]): Promise<Map<string, string>> {
  const ids = Array.from(new Set(batchIds.filter(Boolean)));
  if (ids.length === 0) return new Map();
  const rows = await (await col("batches"))
    .find({ _id: { $in: ids } }, { projection: { name: 1 } })
    .toArray();
  return new Map(rows.map((b) => [b._id, b.name as string]));
}

/**
 * Load a single test the student is allowed to take, or throw:
 *  - 404 if it doesn't exist, is archived, or isn't published (drafts are invisible)
 *  - 403 if the student isn't enrolled in the test's batch
 */
export async function requireStudentTest(
  studentId: string,
  testId: string
): Promise<StudentTest> {
  const data = await (await col("quizzes")).findOne({ _id: testId }, { projection: TEST_FIELDS });
  if (!data || data.archived_at) throw new AuthError("Test not found.", 404);

  const test: StudentTest = {
    id: data._id,
    title: data.title,
    status: data.status,
    is_published: data.is_published ?? false,
    scheduled_at: data.scheduled_at ?? null,
    duration_minutes: data.duration_minutes ?? 30,
    total_questions: data.total_questions ?? null,
    marks_per_question: data.marks_per_question ?? 1,
    negative_marking: Number(data.negative_marking ?? 0),
    passing_marks: data.passing_marks ?? null,
    batch_id: data.batch_id,
    batch_name: (await batchNames([data.batch_id])).get(data.batch_id) ?? null,
  };

  // Drafts must never be visible/takeable by students.
  if (test.status === "draft" || (!test.is_published && test.status !== "closed"))
    throw new AuthError("Test not found.", 404);

  const batchIds = await enrolledBatchIds(studentId);
  if (!batchIds.includes(test.batch_id))
    throw new AuthError("You are not enrolled in this test's batch.", 403);

  return test;
}

/** The student's attempt for a test, or null if they haven't started. */
export async function loadAttempt(
  testId: string,
  studentId: string
): Promise<AttemptRow | null> {
  const data = await (await col("quiz_attempts")).findOne({ quiz_id: testId, student_id: studentId });
  if (!data) return null;
  const { _id, ...rest } = data;
  return {
    ...rest,
    id: _id,
    answers: Array.isArray(data.answers) ? data.answers : [],
  } as AttemptRow;
}

type QuestionDoc = Doc & {
  question_text: string;
  options: unknown;
  correct_answer?: string;
  explanation?: string | null;
  order: number | null;
  created_at: string;
};

/**
 * Ordered questions for a test or homework. `withAnswers=false` projects the answer
 * fields OUT, so callers building student-facing payloads can't leak them.
 */
export async function questionDocs(
  table: "questions" | "homework_questions",
  parentField: "quiz_id" | "homework_id",
  parentId: string,
  withAnswers: boolean
): Promise<QuestionDoc[]> {
  const projection = withAnswers
    ? fields("question_text", "options", "correct_answer", "explanation", "order", "created_at")
    : fields("question_text", "options", "order", "created_at");
  const docs = await (await col<QuestionDoc>(table))
    .find({ [parentField]: parentId }, { projection })
    .toArray();
  return docs.sort(byOrderThenCreated);
}

/** Questions for the take UI — WITHOUT correct answers. */
export async function loadPublicQuestions(testId: string): Promise<PublicQuestion[]> {
  const data = await questionDocs("questions", "quiz_id", testId, false);
  return data.map((q, i) => ({
    id: q._id,
    text: q.question_text,
    options: normalizeOptions(q.options),
    order: q.order ?? i,
  }));
}

/**
 * Questions WITH correct answers + explanation — server scoring / post-submit
 * review only. It is the single place test answers are read; never call it before
 * submit, and never return its output to a student mid-attempt.
 */
export async function loadScorableQuestions(testId: string) {
  const data = await questionDocs("questions", "quiz_id", testId, true);
  return data.map((q, i) => ({
    id: q._id,
    text: q.question_text,
    options: normalizeOptions(q.options),
    correct_answer: q.correct_answer as string,
    explanation: q.explanation ?? null,
    order: q.order ?? i,
  }));
}

export type ScorableQuestionFull = Awaited<
  ReturnType<typeof loadScorableQuestions>
>[number];

/** Per-question review shown AFTER submission (safe to expose correct answers now). */
export type ReviewItem = {
  id: string;
  text: string;
  options: Option[];
  correctKey: string;
  chosenKey: string | null;
  isCorrect: boolean;
  explanation: string | null;
};

export function buildReview(
  questions: ScorableQuestionFull[],
  answers: Answer[]
): ReviewItem[] {
  const picked = new Map(answers.map((a) => [a.questionId, a.optionKey]));
  return questions.map((q) => {
    const chosenKey = picked.get(q.id) ?? null;
    return {
      id: q.id,
      text: q.text,
      options: q.options,
      correctKey: q.correct_answer,
      chosenKey,
      isCorrect: chosenKey != null && chosenKey === q.correct_answer,
      explanation: q.explanation,
    };
  });
}

export type FinalizeResult = {
  score: number;
  maxScore: number;
  correctCount: number;
  isLate: boolean;
  submittedAt: string;
  review: ReviewItem[];
};

/**
 * Score and finalize an in-progress attempt — the single authoritative path for
 * turning answers into a graded, submitted attempt. Shared by the explicit
 * submit route and the lazy auto-submit that fires when a student's window has
 * elapsed. Scoring reads correct answers here only; the answer list is trusted
 * only as *choices*, never as scores.
 */
export async function finalizeAttempt(
  test: StudentTest,
  attemptId: string,
  answers: Answer[],
  submittedAtMs: number,
  timing: TestTiming
): Promise<FinalizeResult> {
  const questions = await loadScorableQuestions(test.id);
  const { score, maxScore, correctCount } = scoreAttempt(
    questions,
    answers,
    test.marks_per_question,
    test.negative_marking
  );
  const isLate = isLateSubmission(submittedAtMs, timing);
  const submittedAt = new Date(submittedAtMs).toISOString();

  // Scores are only ever written here, server-side.
  await (await col("quiz_attempts")).updateOne(
    { _id: attemptId, status: "in_progress" }, // never re-finalize a submitted attempt
    {
      $set: {
        status: "submitted",
        submitted_at: submittedAt,
        is_late: isLate,
        score,
        max_score: maxScore,
        correct_count: correctCount,
        answers,
      },
    }
  );

  return {
    score,
    maxScore,
    correctCount,
    isLate,
    submittedAt,
    review: buildReview(questions, answers),
  };
}
