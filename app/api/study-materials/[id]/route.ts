import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { STUDY_BUCKET } from "@/utils/studyMaterial";
import { removeObjects, toStoredFile, type StoredFile } from "@/utils/storage";
import { deleteFilesForParents, storedFilesForParents } from "@/utils/files";
import { col } from "@/utils/db";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// DELETE /api/study-materials/[id] — remove a material (storage object + row).
// A material carries no results/history, so it is hard-deleted (unlike tests).
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    // Load + ownership check (404 on mismatch, so existence isn't leaked).
    const materialsCol = await col("study_materials");
    const material = await materialsCol.findOne({ _id: id });
    if (!material || material.teacher_id !== user.id)
      return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Remove the stored objects first (best-effort), then the file documents and the
    // note. Include any legacy file recorded inline on the parent as well as all
    // child files.
    const objects: StoredFile[] = await storedFilesForParents("study_material_files", [id]);
    if (material.file_path) {
      objects.push(toStoredFile(material.storage_provider, material.file_path as string));
    }
    if (objects.length > 0) await removeObjects(STUDY_BUCKET, objects);

    await deleteFilesForParents("study_material_files", [id]);
    await materialsCol.deleteOne({ _id: id });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
