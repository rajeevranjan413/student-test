import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import {
  ACCEPTED_MIMES,
  HOMEWORK_BUCKET,
  MAX_FILE_BYTES,
  MAX_FILE_LABEL,
  MAX_FILES_PER_ITEM,
  type HomeworkListItem,
  type StoredFileMeta,
} from "@/utils/homework";
import { extForUpload, isAcceptedFile } from "@/utils/studyMaterial";
import {
  copyObject,
  headObject,
  removeObjects,
  toStoredFile,
  type StoredFile,
} from "@/utils/storage";
import { filesByParent } from "@/utils/files";
import { col, countBy, newId, nowIso, toIso, type Doc } from "@/utils/db";
import { batchNames } from "@/utils/studentTests";
import { notifyBatchStudents } from "@/utils/push";
import { homeworkNotice } from "@/utils/notifications";

type IncomingOption = { key: string; text: string };
type IncomingQuestion = {
  text: string;
  options: IncomingOption[];
  correctOptionKey: string;
  explanation?: string;
  difficulty?: string;
};

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

/** Fields every new homework document carries (nullable legacy columns included). */
function homeworkDefaults(now: string) {
  return {
    total_questions: null as number | null,
    marks_per_question: 1,
    negative_marking: 0,
    file_path: null,
    file_name: null,
    file_size: null,
    mime_type: null,
    storage_provider: null,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };
}

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function mapRow(
  h: Doc,
  filesById: Map<string, StoredFileMeta[]>,
  names: Map<string, string>,
  questionCounts: Map<string, number>
): HomeworkListItem {
  const id = h._id;
  return {
    id,
    batch_id: h.batch_id as string,
    batch_name: names.get(h.batch_id as string) ?? null,
    type: h.type as "mcq" | "file",
    title: h.title as string,
    description: (h.description as string | null) ?? null,
    due_at: (h.due_at as string | null) ?? null,
    total_questions: (h.total_questions as number | null) ?? null,
    question_count: questionCounts.get(id) ?? 0,
    files: filesById.get(id) ?? [],
    status: h.status as "draft" | "published",
    is_published: Boolean(h.is_published),
    created_at: h.created_at as string,
  };
}

// GET /api/homework — the teacher's homework (optional ?batch=).
export async function GET(request: Request) {
  try {
    const { user } = await requireTeacher();
    const batchId = new URL(request.url).searchParams.get("batch");

    const rows = await (await col("homework"))
      .find({ teacher_id: user.id, archived_at: null, ...(batchId ? { batch_id: batchId } : {}) })
      .sort({ created_at: -1 })
      .toArray();

    const ids = rows.map((r) => r._id);
    const [filesById, names, questionCounts] = await Promise.all([
      filesByParent(
        "homework_files",
        rows.filter((r) => r.type === "file").map((r) => r._id)
      ),
      batchNames(rows.map((r) => r.batch_id as string)),
      countBy("homework_questions", "homework_id", ids),
    ]);
    return NextResponse.json(rows.map((r) => mapRow(r, filesById, names, questionCounts)));
  } catch (error) {
    return handleError(error);
  }
}

// POST /api/homework — create homework. Both kinds post JSON:
//  * `questions` present → an MCQ homework (`type:'mcq'`) with its questions.
//  * `type:'file'` / a `files` array → a FILE homework whose PDF/image bytes were
//    already uploaded DIRECTLY to R2 by the browser (presigned PUT, D35); the array
//    carries the resulting object keys to record.
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json"))
    return bad("Expected a JSON body.");
  const body = await request.json().catch(() => ({}));
  if (body?.type === "file" || Array.isArray(body?.files))
    return createFileHomework(body);
  return createMcqHomework(body);
}

// Normalise the multi-batch `batchIds` (≥1) or the legacy single `batchId` into a
// de-duplicated list of target batch ids (D33).
function resolveBatchIds(batchId?: string, batchIds?: string[]) {
  return Array.from(
    new Set([...(batchIds ?? []), ...(batchId ? [batchId] : [])].filter(Boolean))
  );
}

// Verify EVERY batch belongs to the caller. Returns a NextResponse on failure, or null.
async function assertBatchesOwned(batchIds: string[], userId: string) {
  const owned = await (await col("batches"))
    .find({ _id: { $in: batchIds } }, { projection: { teacher_id: 1 } })
    .toArray();
  if (owned.length !== batchIds.length)
    return bad("A selected batch was not found.", 404);
  if (owned.some((b) => b.teacher_id !== userId))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

async function createMcqHomework(body: Record<string, unknown>) {
  try {
    const { user } = await requireTeacher();
    const {
      title,
      batchId,
      batchIds,
      description,
      dueAt,
      totalQuestions,
      marksPerQuestion,
      negativeMarking,
      status,
      questions,
    } = body as {
      title?: string;
      batchId?: string;
      batchIds?: string[];
      description?: string;
      dueAt?: string | null;
      totalQuestions?: number;
      marksPerQuestion?: number;
      negativeMarking?: number;
      status?: "draft" | "published";
      questions?: IncomingQuestion[];
    };

    const targetBatchIds = resolveBatchIds(batchId, batchIds);

    if (!title?.trim()) return bad("A homework title is required.");
    if (targetBatchIds.length === 0) return bad("At least one batch must be selected.");
    if (!Array.isArray(questions) || questions.length === 0)
      return bad("At least one question is required.");

    const owned = await assertBatchesOwned(targetBatchIds, user.id);
    if (owned) return owned;

    const publish = status === "published";
    const cleanTitle = title.trim();
    const hwCol = await col("homework");

    // Fan out: one MCQ homework (+ its questions) per selected batch (D33).
    const created: { id: string; status: string }[] = [];
    for (const bId of targetBatchIds) {
      const now = nowIso();
      const hw = {
        ...homeworkDefaults(now),
        _id: newId(),
        batch_id: bId,
        teacher_id: user.id,
        type: "mcq",
        title: cleanTitle,
        description: description?.trim() || null,
        due_at: toIso(dueAt),
        total_questions: totalQuestions ?? questions.length,
        marks_per_question: marksPerQuestion ?? 1,
        negative_marking: negativeMarking ?? 0,
        status: publish ? "published" : "draft",
        is_published: publish,
      };
      await hwCol.insertOne(hw);

      const rows = questions.map((q, i) => ({
        _id: newId(),
        homework_id: hw._id,
        question_text: q.text,
        options: q.options,
        correct_answer: q.correctOptionKey,
        explanation: q.explanation ?? null,
        difficulty: q.difficulty ?? null,
        order: i,
        created_at: now,
      }));

      try {
        await (await col("homework_questions")).insertMany(rows);
      } catch (err) {
        // Roll back this batch's homework so it's never left with no questions.
        await (await col("homework_questions")).deleteMany({ homework_id: hw._id });
        await hwCol.deleteOne({ _id: hw._id });
        throw err;
      }

      created.push({ id: hw._id, status: hw.status });

      // Notify enrolled students of newly-published homework (F15; best-effort).
      if (publish) {
        await notifyBatchStudents(
          bId,
          homeworkNotice({
            refId: hw._id,
            url: `/student/homework/${hw._id}`,
            title: cleanTitle,
            dueAt: hw.due_at,
            questionCount: questions.length,
          })
        );
      }
    }

    return NextResponse.json({
      id: created[0].id,
      status: created[0].status,
      ids: created.map((c) => c.id),
      count: created.length,
    });
  } catch (error) {
    return handleError(error);
  }
}

type IncomingUpload = { key?: string; name?: string; size?: number; type?: string };

async function createFileHomework(body: Record<string, unknown>) {
  try {
    const { user } = await requireTeacher();

    const title = String(body?.title ?? "").trim();
    const description = String(body?.description ?? "").trim();
    const dueAt = String(body?.dueAt ?? "").trim();
    const statusRaw = String(body?.status ?? "draft").trim();
    const targetBatchIds = resolveBatchIds(
      String(body?.batchId ?? "").trim() || undefined,
      Array.isArray(body?.batchIds)
        ? (body.batchIds as unknown[]).map((b) => String(b).trim()).filter(Boolean)
        : []
    );
    const uploads: IncomingUpload[] = Array.isArray(body?.files)
      ? (body.files as IncomingUpload[])
      : [];

    if (!title) return bad("A homework title is required.");
    if (targetBatchIds.length === 0) return bad("At least one batch must be selected.");
    if (uploads.length === 0)
      return bad("At least one PDF or image file is required.");
    if (uploads.length > MAX_FILES_PER_ITEM)
      return bad(`You can attach up to ${MAX_FILES_PER_ITEM} files at once.`);
    for (const u of uploads) {
      const fileName = (u.name || "").trim() || "homework";
      if (!u.key || typeof u.key !== "string")
        return bad(`"${fileName}": upload was not completed.`);
      if (!isAcceptedFile(u.type || "", fileName))
        return bad(`"${fileName}": only PDF or image files are allowed.`);
    }

    const owned = await assertBatchesOwned(targetBatchIds, user.id);
    if (owned) return owned;

    // The browser uploaded to ONE batch's prefix; derive that origin batch from the keys
    // (`homework/<batchId>/…`) and require it to be one of the owned targets. Verify each
    // object exists in R2 (HEAD gives the authoritative size).
    const originBatchId = String(uploads[0].key).split("/")[1] ?? "";
    if (!targetBatchIds.includes(originBatchId))
      return bad("Upload keys do not match the selected batches.");
    const originPrefix = `${HOMEWORK_BUCKET}/${originBatchId}/`;
    const sources: {
      file: StoredFile;
      fileName: string;
      storedMime: string;
      size: number;
    }[] = [];
    for (const u of uploads) {
      const fileName = (u.name || "").trim() || "homework";
      const key = u.key as string;
      if (!key.startsWith(originPrefix))
        return bad(`"${fileName}": upload key does not match the selected batch.`);
      const mime = u.type || "";
      const storedMime = (ACCEPTED_MIMES as readonly string[]).includes(mime)
        ? mime
        : "application/pdf";
      const file = toStoredFile("r2", key);
      const head = await headObject(file);
      if (!head) return bad(`"${fileName}": the upload was not found — please retry.`);
      if (head.size > MAX_FILE_BYTES)
        return bad(`"${fileName}" is too large (max ${MAX_FILE_LABEL}).`);
      sources.push({ file, fileName, storedMime, size: head.size });
    }

    const publish = statusRaw === "published";
    const hwCol = await col("homework");

    // Fan out: one file homework per selected batch. The origin batch uses the uploaded
    // objects as-is; each other batch gets a server-side COPY (R2→R2, no bytes through
    // this server — D33), living under its own `<batch_id>/…` prefix.
    const created: { id: string; status: string }[] = [];
    for (const bId of targetBatchIds) {
      const isOrigin = bId === originBatchId;
      const now = nowIso();
      const hw = {
        ...homeworkDefaults(now),
        _id: newId(),
        batch_id: bId,
        teacher_id: user.id,
        type: "file",
        title,
        description: description || null,
        due_at: toIso(dueAt),
        status: publish ? "published" : "draft",
        is_published: publish,
      };
      await hwCol.insertOne(hw);

      // Attach each file (origin: the uploaded object; other: a copy) and record a child
      // row. Any failure rolls back this batch's own objects AND parent.
      const madeCopies: StoredFile[] = [];
      try {
        const childRows = [];
        for (let i = 0; i < sources.length; i++) {
          const s = sources[i];
          let stored = s.file;
          if (!isOrigin) {
            stored = await copyObject(s.file, {
              bucket: HOMEWORK_BUCKET,
              keyPrefix: bId,
              ext: extForUpload(s.storedMime, s.fileName),
            });
            madeCopies.push(stored);
          }
          childRows.push({
            _id: newId(),
            homework_id: hw._id,
            storage_provider: stored.provider,
            file_path: stored.path,
            file_name: s.fileName,
            file_size: s.size,
            mime_type: s.storedMime,
            order: i,
            created_at: now,
          });
        }

        await (await col("homework_files")).insertMany(childRows);
      } catch (err) {
        await removeObjects(HOMEWORK_BUCKET, isOrigin ? sources.map((s) => s.file) : madeCopies);
        await (await col("homework_files")).deleteMany({ homework_id: hw._id });
        await hwCol.deleteOne({ _id: hw._id });
        throw err;
      }

      created.push({ id: hw._id, status: hw.status });

      // Notify enrolled students of newly-published homework (F15; best-effort).
      if (publish) {
        await notifyBatchStudents(
          bId,
          homeworkNotice({
            refId: hw._id,
            url: `/student/homework/${hw._id}`,
            title,
            dueAt: hw.due_at,
            fileCount: sources.length,
          })
        );
      }
    }

    return NextResponse.json({
      id: created[0].id,
      status: created[0].status,
      ids: created.map((c) => c.id),
      count: created.length,
    });
  } catch (error) {
    return handleError(error);
  }
}
