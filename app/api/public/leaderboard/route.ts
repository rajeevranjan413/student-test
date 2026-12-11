import { NextResponse } from "next/server";
import { col, countBy } from "@/utils/db";

/**
 * Public, no-auth student ranking. Only public-safe fields leave the server:
 * display name + aggregate scores — never email/phone/answers.
 *
 * Metric (see DECISIONS.md D15): rank by total points (Σ score over `submitted`
 * attempts), tie-broken by overall accuracy (Σ correct_count / Σ questions in the
 * taken tests), then earliest submission. Optional `?batch=<id>` restricts to that
 * batch's tests.
 */
export async function GET(request: Request) {
  try {
    const batchFilter = new URL(request.url).searchParams.get("batch");

    // The allow-list of quizzes when a batch filter is applied.
    const allowedQuizIds = batchFilter
      ? (
          await (await col("quizzes"))
            .find({ batch_id: batchFilter }, { projection: { _id: 1 } })
            .toArray()
        ).map((q) => q._id)
      : null;
    if (allowedQuizIds && allowedQuizIds.length === 0)
      return NextResponse.json({ rows: [] });

    // Submitted attempts only (score/correct_count are set at submit).
    const rowsIn = await (await col("quiz_attempts"))
      .find(
        {
          status: "submitted",
          ...(allowedQuizIds ? { quiz_id: { $in: allowedQuizIds } } : {}),
        },
        { projection: { student_id: 1, quiz_id: 1, score: 1, correct_count: 1, submitted_at: 1 } }
      )
      .toArray();
    if (rowsIn.length === 0) return NextResponse.json({ rows: [] });

    // Question counts per quiz (accuracy denominator) — real counts, so negative
    // marking doesn't distort accuracy the way score/max_score would.
    const quizIds = Array.from(new Set(rowsIn.map((a) => a.quiz_id as string)));
    const questionCount = await countBy("questions", "quiz_id", quizIds);

    // Aggregate per student.
    type Agg = {
      points: number;
      tests: number;
      correct: number;
      questions: number;
      earliest: number; // ms epoch of earliest submission
    };
    const agg = new Map<string, Agg>();
    for (const a of rowsIn) {
      const sid = a.student_id as string;
      const cur =
        agg.get(sid) ?? { points: 0, tests: 0, correct: 0, questions: 0, earliest: Infinity };
      cur.points += a.score == null ? 0 : Number(a.score);
      cur.tests += 1;
      cur.correct += a.correct_count == null ? 0 : Number(a.correct_count);
      cur.questions += questionCount.get(a.quiz_id as string) ?? 0;
      const ts = a.submitted_at ? Date.parse(a.submitted_at) : Infinity;
      if (ts < cur.earliest) cur.earliest = ts;
      agg.set(sid, cur);
    }

    // Display names — students only, public-safe.
    const studentIds = Array.from(agg.keys());
    const profiles = await (await col("users"))
      .find({ _id: { $in: studentIds }, role: "student", status: { $ne: "pending" } }, { projection: { full_name: 1 } })
      .toArray();
    const nameById = new Map<string, string | null>();
    for (const p of profiles) nameById.set(p._id, (p.full_name as string | null) ?? null);

    const ranked = studentIds
      .filter((id) => nameById.has(id)) // drop any non-student rows defensively
      .map((id) => {
        const a = agg.get(id)!;
        const accuracy =
          a.questions > 0 ? Math.round((a.correct / a.questions) * 1000) / 10 : null;
        return {
          student_id: id,
          full_name: nameById.get(id) ?? "Student",
          points: Math.round(a.points * 10) / 10,
          tests_taken: a.tests,
          accuracy,
          earliest_submission: a.earliest === Infinity ? null : new Date(a.earliest).toISOString(),
        };
      })
      .sort((x, y) => {
        if (y.points !== x.points) return y.points - x.points;
        const xa = x.accuracy ?? -1;
        const ya = y.accuracy ?? -1;
        if (ya !== xa) return ya - xa;
        const xe = x.earliest_submission ? Date.parse(x.earliest_submission) : Infinity;
        const ye = y.earliest_submission ? Date.parse(y.earliest_submission) : Infinity;
        return xe - ye;
      })
      .map((r, i) => ({ rank: i + 1, ...r }));

    return NextResponse.json({ rows: ranked });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
