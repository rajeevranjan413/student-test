import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col, countBy, fields, newId, nowIso, withId } from "@/utils/db";

// 1. READ ALL (GET) — teacher only. Excludes archived batches by default.
export async function GET(request: Request) {
  try {
    await requireTeacher();
    const includeArchived =
      new URL(request.url).searchParams.get("includeArchived") === "true";

    const batches = await (await col("batches"))
      .find(includeArchived ? {} : { status: "active" }, {
        projection: fields(
          "name",
          "start_time",
          "end_time",
          "description",
          "exam_level",
          "status",
          "created_at"
        ),
      })
      .sort({ created_at: -1 })
      .toArray();
    const ids = batches.map((b) => b._id);

    // Student & test counts per batch.
    const [studentCounts, testCounts] = await Promise.all([
      countBy("student_batches", "batch_id", ids),
      countBy("quizzes", "batch_id", ids),
    ]);

    const rows = batches.map((b) => ({
      ...withId(b),
      student_count: studentCounts.get(b._id) ?? 0,
      test_count: testCounts.get(b._id) ?? 0,
    }));

    return NextResponse.json(rows);
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

// 2. CREATE (POST) — teacher only.
export async function POST(request: Request) {
  try {
    const { user } = await requireTeacher();
    const { name, start_time, end_time, description, exam_level } = await request.json();

    if (!name || !start_time || !end_time) {
      return NextResponse.json(
        { error: "name, start_time and end_time are required" },
        { status: 400 }
      );
    }

    const doc = {
      _id: newId(),
      name,
      start_time,
      end_time,
      description: description ?? null,
      exam_level: exam_level ?? null,
      start_date: null,
      teacher_id: user.id,
      status: "active",
      archived_at: null,
      created_at: nowIso(),
    };
    await (await col("batches")).insertOne(doc);
    return NextResponse.json(withId(doc));
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
