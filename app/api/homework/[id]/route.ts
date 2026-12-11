import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import { byOrderThenCreated, col, nowIso } from "@/utils/db";
import { HOMEWORK_BUCKET } from "@/utils/homework";
import { removeObjects, toStoredFile, type StoredFile } from "@/utils/storage";
import { deleteFilesForParents, filesForParent, storedFilesForParents } from "@/utils/files";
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

async function attemptCount(homeworkId: string) {
  return (await col("homework_attempts")).countDocuments({ homework_id: homeworkId });
}

// GET /api/homework/[id] — full homework for the admin detail view. For MCQ it
// includes the questions WITH answers. Teacher-only; a homework that isn't the
// caller's returns 404 (no leak).
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    const hw = await (await col("homework")).findOne({ _id: id });
    if (!hw || hw.teacher_id !== user.id) return bad("Homework not found.", 404);

    let questions: unknown[] = [];
    if (hw.type === "mcq") {
      const qs = await (await col("homework_questions")).find({ homework_id: id }).toArray();
      questions = qs.sort(byOrderThenCreated).map((q) => ({
        uid: q._id,
        text: q.question_text as string,
        options: (q.options as { key: string; text: string }[]) ?? [],
        correctOptionKey: q.correct_answer as string,
        explanation: (q.explanation as string | null) ?? "",
        difficulty: (q.difficulty as string | null) ?? undefined,
      }));
    }

    const files = hw.type === "file" ? await filesForParent("homework_files", id) : [];

    return NextResponse.json({
      id: hw._id,
      batch_id: hw.batch_id,
      batch_name: (await batchNames([hw.batch_id as string])).get(hw.batch_id as string) ?? null,
      type: hw.type,
      title: hw.title,
      description: hw.description ?? null,
      due_at: hw.due_at ?? null,
      total_questions: hw.total_questions ?? null,
      marks_per_question: hw.marks_per_question ?? 1,
      negative_marking: Number(hw.negative_marking ?? 0),
      files,
      status: hw.status,
      is_published: Boolean(hw.is_published),
      attempt_count: await attemptCount(id),
      questions,
    });
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/homework/[id] — teacher-only. Hard-delete when it has no attempts
// (questions + files removed, file objects deleted); soft-delete (archive) once it
// has attempts so student completion/score history survives.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireTeacher();
    const { id } = await params;

    const hwCol = await col("homework");
    const hw = await hwCol.findOne({ _id: id });
    if (!hw || hw.teacher_id !== user.id) return bad("Homework not found.", 404);

    if ((await attemptCount(id)) > 0) {
      const now = nowIso();
      await hwCol.updateOne({ _id: id }, { $set: { archived_at: now, updated_at: now } });
      return NextResponse.json({ archived: true });
    }

    // No attempts — safe to hard-delete. Remove the file objects first (best-effort):
    // all child files + any legacy inline file.
    if (hw.type === "file") {
      const objects: StoredFile[] = await storedFilesForParents("homework_files", [id]);
      if (hw.file_path)
        objects.push(toStoredFile(hw.storage_provider, hw.file_path as string));
      if (objects.length > 0) await removeObjects(HOMEWORK_BUCKET, objects);
    }
    await deleteFilesForParents("homework_files", [id]);
    await (await col("homework_questions")).deleteMany({ homework_id: id });
    await hwCol.deleteOne({ _id: id });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleError(error);
  }
}
