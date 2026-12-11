import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { col } from "@/utils/db";
import { STUDY_BUCKET } from "@/utils/studyMaterial";
import { removeObjects, toStoredFile, type StoredFile } from "@/utils/storage";
import { deleteFilesForParents, storedFilesForParents } from "@/utils/files";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// DELETE /api/subjects/[id] — remove a subject (folder) and everything in it.
// A subject carries no results/history, so it is hard-deleted along with its notes
// and their file documents; the storage objects are removed first (best-effort) so
// no bytes are orphaned.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    // Load + ownership check (404 on mismatch, so existence isn't leaked).
    const subjectsCol = await col("subjects");
    const subject = await subjectsCol.findOne({ _id: id }, { projection: { teacher_id: 1 } });
    if (!subject || subject.teacher_id !== user.id)
      return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Remove the stored objects of this subject's notes: both the child files and
    // any legacy file recorded inline on a note.
    const materialsCol = await col("study_materials");
    const notes = await materialsCol
      .find({ subject_id: id }, { projection: { file_path: 1, storage_provider: 1 } })
      .toArray();

    const materialIds = notes.map((n) => n._id);
    const files: StoredFile[] = await storedFilesForParents("study_material_files", materialIds);
    for (const n of notes) {
      if (n.file_path) files.push(toStoredFile(n.storage_provider, n.file_path as string));
    }
    if (files.length > 0) {
      await removeObjects(STUDY_BUCKET, files);
    }

    await deleteFilesForParents("study_material_files", materialIds);
    await materialsCol.deleteMany({ subject_id: id });
    await subjectsCol.deleteOne({ _id: id });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
