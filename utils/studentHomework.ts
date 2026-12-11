// Server-only helpers shared by the student homework API routes. They enforce
// "this student may see/do this homework": it must be published, non-archived, and
// belong to a batch the student is enrolled in. Correct answers are loaded only for
// scoring / post-submit review and never leaked before submission.

import { AuthError } from "./auth";
import { col, fields, isDuplicateKey, newId, nowIso } from "./db";
import { batchNames, enrolledBatchIds, questionDocs } from "./studentTests";
import { filesForParent } from "./files";
import type { StoredFileMeta } from "./studyMaterial";
import { normalizeOptions, scoreAttempt, type Answer, type Option } from "./test";

export type StudentHomework = {
  id: string;
  batch_id: string;
  batch_name: string | null;
  type: "mcq" | "file";
  title: string;
  description: string | null;
  due_at: string | null;
  marks_per_question: number;
  negative_marking: number;
  /** Attached files (file-kind homework only; empty for MCQ). */
  files: StoredFileMeta[];
};

export type HomeworkAttemptRow = {
  id: string;
  homework_id: string;
  student_id: string;
  status: "submitted" | "done";
  score: number | null;
  max_score: number | null;
  correct_count: number | null;
  answers: { questionId: string; optionKey: string | null }[];
  submitted_at: string;
};

export type PublicHomeworkQuestion = {
  id: string;
  text: string;
  options: Option[];
  order: number;
};

const HOMEWORK_FIELDS = fields(
  "batch_id",
  "type",
  "title",
  "description",
  "due_at",
  "marks_per_question",
  "negative_marking",
  "status",
  "is_published",
  "archived_at"
);

/**
 * Load a single homework the student is allowed to see, or throw:
 *  - 404 if it doesn't exist, is archived, or isn't published
 *  - 403 if the student isn't enrolled in the homework's batch
 */
export async function requireStudentHomework(
  studentId: string,
  homeworkId: string
): Promise<StudentHomework> {
  const data = await (await col("homework")).findOne(
    { _id: homeworkId },
    { projection: HOMEWORK_FIELDS }
  );
  if (!data) throw new AuthError("Homework not found.", 404);

  const visible =
    !data.archived_at && (data.is_published || data.status !== "draft");
  if (!visible) throw new AuthError("Homework not found.", 404);

  const batchIds = await enrolledBatchIds(studentId);
  if (!batchIds.includes(data.batch_id))
    throw new AuthError("You are not enrolled in this homework's batch.", 403);

  const files =
    data.type === "file" ? await filesForParent("homework_files", data._id) : [];

  return {
    id: data._id,
    batch_id: data.batch_id,
    batch_name: (await batchNames([data.batch_id])).get(data.batch_id) ?? null,
    type: data.type,
    title: data.title,
    description: data.description ?? null,
    due_at: data.due_at ?? null,
    marks_per_question: data.marks_per_question ?? 1,
    negative_marking: Number(data.negative_marking ?? 0),
    files,
  };
}

/** The student's attempt for a homework, or null if they haven't done it. */
export async function loadHomeworkAttempt(
  homeworkId: string,
  studentId: string
): Promise<HomeworkAttemptRow | null> {
  const data = await (await col("homework_attempts")).findOne({
    homework_id: homeworkId,
    student_id: studentId,
  });
  if (!data) return null;
  const { _id, ...rest } = data;
  return {
    ...rest,
    id: _id,
    answers: Array.isArray(data.answers) ? data.answers : [],
  } as HomeworkAttemptRow;
}

/** MCQ questions for the take UI — WITHOUT correct answers. */
export async function loadPublicHomeworkQuestions(
  homeworkId: string
): Promise<PublicHomeworkQuestion[]> {
  const data = await questionDocs("homework_questions", "homework_id", homeworkId, false);
  return data.map((q, i) => ({
    id: q._id,
    text: q.question_text,
    options: normalizeOptions(q.options),
    order: q.order ?? i,
  }));
}

/** Questions WITH correct answers — server scoring / post-submit review only. */
async function loadScorableHomeworkQuestions(homeworkId: string) {
  const data = await questionDocs("homework_questions", "homework_id", homeworkId, true);
  return data.map((q, i) => ({
    id: q._id,
    text: q.question_text,
    options: normalizeOptions(q.options),
    correct_answer: q.correct_answer as string,
    explanation: q.explanation ?? null,
    order: q.order ?? i,
  }));
}

export type HomeworkReviewItem = {
  id: string;
  text: string;
  options: Option[];
  correctKey: string;
  chosenKey: string | null;
  isCorrect: boolean;
  explanation: string | null;
};

export type HomeworkResult = {
  score: number;
  maxScore: number;
  correctCount: number;
  submittedAt: string;
  review: HomeworkReviewItem[];
};

/**
 * Score and record a student's single MCQ homework attempt. Answers are trusted
 * only as *choices*, never as scores; correct answers are read here and the attempt
 * is written server-side only. The unique (homework_id, student_id) index enforces
 * the one-attempt rule.
 */
export async function submitHomeworkAttempt(
  hw: StudentHomework,
  studentId: string,
  answers: Answer[]
): Promise<HomeworkResult> {
  const questions = await loadScorableHomeworkQuestions(hw.id);
  const { score, maxScore, correctCount } = scoreAttempt(
    questions,
    answers,
    hw.marks_per_question,
    hw.negative_marking
  );
  const submittedAt = new Date().toISOString();

  try {
    await (await col("homework_attempts")).insertOne({
      _id: newId(),
      homework_id: hw.id,
      student_id: studentId,
      status: "submitted",
      score,
      max_score: maxScore,
      correct_count: correctCount,
      answers,
      submitted_at: submittedAt,
      created_at: nowIso(),
    });
  } catch (err) {
    // Duplicate key → they already submitted (one attempt only).
    if (isDuplicateKey(err))
      throw new AuthError("You have already submitted this homework.", 409);
    throw err;
  }

  const picked = new Map(answers.map((a) => [a.questionId, a.optionKey]));
  const review: HomeworkReviewItem[] = questions.map((q) => {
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

  return { score, maxScore, correctCount, submittedAt, review };
}

/**
 * Build the post-submission review (safe to expose correct answers now) for an
 * already-submitted MCQ homework attempt.
 */
export async function buildHomeworkReviewFor(
  homeworkId: string,
  answers: Answer[]
): Promise<HomeworkReviewItem[]> {
  const questions = await loadScorableHomeworkQuestions(homeworkId);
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

/** Mark a `file` homework as done for a student (no upload back). Idempotent. */
export async function markHomeworkDone(
  homeworkId: string,
  studentId: string
): Promise<{ submittedAt: string }> {
  const submittedAt = new Date().toISOString();
  try {
    await (await col("homework_attempts")).insertOne({
      _id: newId(),
      homework_id: homeworkId,
      student_id: studentId,
      status: "done",
      submitted_at: submittedAt,
      created_at: nowIso(),
    });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
  return { submittedAt };
}
