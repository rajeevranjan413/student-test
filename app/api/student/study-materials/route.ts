import { NextResponse } from "next/server";
import { AuthError, requireStudent } from "@/utils/auth";
import { col, type Doc } from "@/utils/db";
import { batchNames, enrolledBatchIds } from "@/utils/studentTests";
import { filesByParent } from "@/utils/files";
import type { StoredFileMeta } from "@/utils/studyMaterial";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

function mapRow(
  m: Doc,
  filesById: Map<string, StoredFileMeta[]>,
  names: Map<string, string>
) {
  const id = m._id;
  return {
    id,
    subject_id: (m.subject_id as string | null) ?? null,
    batch_id: m.batch_id as string,
    batch_name: names.get(m.batch_id as string) ?? null,
    kind: m.kind as string,
    title: m.title as string,
    description: (m.description as string | null) ?? null,
    files: filesById.get(id) ?? [],
    created_at: m.created_at as string,
  };
}

// GET /api/student/study-materials — notes in a subject folder (`?subject=`, the
// folder view) or, without it, all notes in the student's enrolled batches
// (optional `?batch=`). Enrollment is re-checked: a `?subject=` is only honoured
// when its batch is one the student is enrolled in, and every query is limited to
// non-archived notes in enrolled batches.
export async function GET(request: Request) {
  try {
    const { user } = await requireStudent();
    const url = new URL(request.url);
    const subjectId = url.searchParams.get("subject");
    const batchFilter = url.searchParams.get("batch");

    const batchIds = await enrolledBatchIds(user.id);
    if (batchIds.length === 0) return NextResponse.json([]);

    let filter: Record<string, unknown>;
    if (subjectId) {
      // Verify the subject exists and belongs to an enrolled batch before listing.
      const subject = await (await col("subjects")).findOne(
        { _id: subjectId, archived_at: null },
        { projection: { batch_id: 1 } }
      );
      if (!subject || !batchIds.includes(subject.batch_id as string))
        return NextResponse.json([]);
      filter = { subject_id: subjectId, batch_id: { $in: batchIds } };
    } else {
      const scoped =
        batchFilter && batchIds.includes(batchFilter) ? [batchFilter] : batchIds;
      filter = { batch_id: { $in: scoped } };
    }

    const rows = await (await col("study_materials"))
      .find({ ...filter, archived_at: null })
      .sort({ created_at: -1 })
      .toArray();

    const [filesById, names] = await Promise.all([
      filesByParent("study_material_files", rows.map((r) => r._id)),
      batchNames(rows.map((r) => r.batch_id as string)),
    ]);
    return NextResponse.json(rows.map((r) => mapRow(r, filesById, names)));
  } catch (error) {
    return handleError(error);
  }
}
