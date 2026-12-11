import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col, newId, nowIso } from "@/utils/db";
import { batchNames } from "@/utils/studentTests";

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

// Count non-archived notes per subject.
async function noteCounts(subjectIds: string[]): Promise<Map<string, number>> {
  if (subjectIds.length === 0) return new Map();
  const rows = await (await col("study_materials"))
    .aggregate<{ _id: string; n: number }>([
      { $match: { subject_id: { $in: subjectIds }, archived_at: null } },
      { $group: { _id: "$subject_id", n: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((r) => [r._id, r.n]));
}

// GET /api/subjects — the teacher's subjects (optional ?batch=), with note counts.
export async function GET(request: Request) {
  try {
    const { user } = await requireTeacher();
    const batchId = new URL(request.url).searchParams.get("batch");

    const data = await (await col("subjects"))
      .find({ teacher_id: user.id, archived_at: null, ...(batchId ? { batch_id: batchId } : {}) })
      .sort({ created_at: 1 })
      .toArray();

    const [counts, names] = await Promise.all([
      noteCounts(data.map((s) => s._id)),
      batchNames(data.map((s) => s.batch_id as string)),
    ]);

    const rows = data.map((s) => ({
      id: s._id,
      batch_id: s.batch_id,
      batch_name: names.get(s.batch_id as string) ?? null,
      name: s.name,
      note_count: counts.get(s._id) ?? 0,
      created_at: s.created_at,
    }));

    return NextResponse.json(rows);
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/subjects — add a subject to one of the teacher's batches.
export async function POST(request: Request) {
  try {
    const { user } = await requireTeacher();
    const body = await request.json().catch(() => ({}));
    const name = String(body.name ?? "").trim();
    const batchId = String(body.batchId ?? "").trim();

    if (!name) return bad("A subject name is required.");
    if (!batchId) return bad("A batch must be selected.");

    // Verify the batch belongs to this teacher (no cross-teacher subjects).
    const batch = await (await col("batches")).findOne(
      { _id: batchId },
      { projection: { teacher_id: 1 } }
    );
    if (!batch) return bad("Selected batch was not found.", 404);
    if (batch.teacher_id !== user.id)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const id = newId();
    await (await col("subjects")).insertOne({
      _id: id,
      batch_id: batchId,
      teacher_id: user.id,
      name,
      archived_at: null,
      created_at: nowIso(),
    });

    return NextResponse.json({ id });
  } catch (error) {
    return handleError(error);
  }
}
