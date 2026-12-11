import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col } from "@/utils/db";
import { batchNames } from "@/utils/studentTests";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/students — teacher-only roster of every student: profile + contact,
// enrolled (or requested) batches, #tests submitted, last activity, account status
// and picture. Includes pending registration requests (`status: "pending"`), which
// the admin UI shows in its Requests tab (D39).
export async function GET() {
  try {
    await requireTeacher();

    const students = await (await col("users"))
      .find(
        { role: "student" },
        {
          projection: {
            full_name: 1,
            email: 1,
            phone: 1,
            active: 1,
            status: 1,
            avatar: 1,
            created_at: 1,
          },
        }
      )
      .toArray();
    if (students.length === 0) return NextResponse.json([]);
    const ids = students.map((s) => s._id);

    // Enrollments → batch list per student.
    const enrollments = await (await col("student_batches"))
      .find({ student_id: { $in: ids } }, { projection: { student_id: 1, batch_id: 1 } })
      .toArray();
    const names = await batchNames(enrollments.map((e) => e.batch_id as string));
    const batchesByStudent = new Map<string, { id: string; name: string | null }[]>();
    for (const row of enrollments) {
      const bid = row.batch_id as string;
      if (!names.has(bid)) continue; // batch no longer exists
      const sid = row.student_id as string;
      const list = batchesByStudent.get(sid) ?? [];
      list.push({ id: bid, name: names.get(bid) ?? null });
      batchesByStudent.set(sid, list);
    }

    // Attempts → #submitted + last activity per student.
    const attempts = await (await col("quiz_attempts"))
      .find(
        { student_id: { $in: ids } },
        { projection: { student_id: 1, status: 1, submitted_at: 1, started_at: 1 } }
      )
      .toArray();
    const stats = new Map<string, { taken: number; last: number }>();
    for (const a of attempts) {
      const sid = a.student_id as string;
      const cur = stats.get(sid) ?? { taken: 0, last: 0 };
      if (a.status === "submitted") cur.taken += 1;
      const ts = a.submitted_at ?? a.started_at;
      if (ts) cur.last = Math.max(cur.last, Date.parse(ts));
      stats.set(sid, cur);
    }

    const rows = students.map((s) => {
      const id = s._id;
      const st = stats.get(id);
      return {
        id,
        full_name: (s.full_name as string | null) ?? null,
        email: (s.email as string | null) ?? null,
        phone: (s.phone as string | null) ?? null,
        batches: batchesByStudent.get(id) ?? [],
        tests_taken: st?.taken ?? 0,
        last_activity: st?.last ? new Date(st.last).toISOString() : null,
        created_at: (s.created_at as string | null) ?? null,
        active: s.active !== false,
        status: s.status === "pending" ? "pending" : "approved",
        avatar: (s.avatar as string | null) ?? null,
      };
    });

    // Newest students first by default.
    rows.sort((a, b) => {
      const at = a.created_at ? Date.parse(a.created_at) : 0;
      const bt = b.created_at ? Date.parse(b.created_at) : 0;
      return bt - at;
    });

    return NextResponse.json(rows);
  } catch (error) {
    return handleError(error);
  }
}
