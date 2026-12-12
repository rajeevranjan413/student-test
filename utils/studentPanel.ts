// Client-side shapes + bucketing for the student panel (F20). The lists come from the
// existing, already batch-scoped endpoints; these helpers only sort/group them so the
// home "Up next", the tests filter and the homework filter agree with each other.

import type { StudentHomeworkItem } from "./homework";

export type TestState = "not_started" | "in_progress" | "submitted" | "missed";
export type TestPhase = "upcoming" | "open" | "closed";

/** A row from GET /api/student/tests. */
export type StudentTestRow = {
  id: string;
  title: string;
  batch_id: string | null;
  batch_name: string | null;
  scheduled_at: string | null;
  duration_minutes: number;
  marks_per_question: number;
  negative_marking: number;
  passing_marks: number | null;
  question_count: number;
  phase: TestPhase;
  state: TestState;
  score: number | null;
  max_score: number | null;
  correct_count: number | null;
  is_late: boolean;
  created_at: string | null;
  updated_at: string | null;
};

export type TestBucket = "todo" | "upcoming" | "past";

export function testBucket(r: StudentTestRow): TestBucket {
  if (r.state === "in_progress") return "todo";
  if (r.state === "not_started") return r.phase === "open" ? "todo" : "upcoming";
  return "past"; // submitted, or closed without an attempt
}

const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);

/** In-progress → open → upcoming (soonest first) → past (newest first). */
export function sortTests(rows: StudentTestRow[]): StudentTestRow[] {
  const rank = (r: StudentTestRow) =>
    r.state === "in_progress" ? 0 : testBucket(r) === "todo" ? 1 : testBucket(r) === "upcoming" ? 2 : 3;
  return [...rows].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    const ra = rank(a);
    // Upcoming: soonest first. Everything else: most recent schedule first.
    return ra === 2 ? ms(a.scheduled_at) - ms(b.scheduled_at) : ms(b.scheduled_at) - ms(a.scheduled_at);
  });
}

export type HomeworkBucket = "todo" | "done";

export function homeworkBucket(h: StudentHomeworkItem): HomeworkBucket {
  return h.attempt ? "done" : "todo";
}

/** Pending first (earliest due first, undated last), then done (newest first). */
export function sortHomework(items: StudentHomeworkItem[]): StudentHomeworkItem[] {
  return [...items].sort((a, b) => {
    const da = a.attempt ? 1 : 0;
    const db = b.attempt ? 1 : 0;
    if (da !== db) return da - db;
    if (!a.attempt) {
      const ta = a.due_at ? ms(a.due_at) : Number.POSITIVE_INFINITY;
      const tb = b.due_at ? ms(b.due_at) : Number.POSITIVE_INFINITY;
      if (ta !== tb) return ta - tb;
      return ms(b.created_at) - ms(a.created_at);
    }
    return ms(b.attempt?.submitted_at ?? null) - ms(a.attempt?.submitted_at ?? null);
  });
}

/** Whether a submitted test passed (null when the test has no pass mark). */
export function passed(r: { score: number | null; passing_marks: number | null }): boolean | null {
  if (r.passing_marks == null || r.score == null) return null;
  return r.score >= r.passing_marks;
}
