import { NextResponse } from "next/server";
import { AuthError, requireTeacher } from "@/utils/auth";
import {
  ACCEPTED_MIMES,
  MAX_FILE_BYTES,
  MAX_FILE_LABEL,
  MAX_FILES_PER_ITEM,
  STUDY_BUCKET,
  extForUpload,
  isAcceptedFile,
} from "@/utils/studyMaterial";
import {
  copyObject,
  headObject,
  removeObjects,
  toStoredFile,
  type StoredFile,
} from "@/utils/storage";
import { deleteFilesForParents, filesByParent } from "@/utils/files";
import { col, newId, nowIso, type Doc } from "@/utils/db";
import { batchNames } from "@/utils/studentTests";
import { notifyBatchStudents } from "@/utils/push";
import { studyMaterialNotice } from "@/utils/notifications";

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

function mapRow(
  m: Doc,
  filesById: Map<string, import("@/utils/studyMaterial").StoredFileMeta[]>,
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

// GET /api/study-materials — the teacher's notes (optional ?subject= / ?batch=).
export async function GET(request: Request) {
  try {
    const { user } = await requireTeacher();
    const url = new URL(request.url);
    const subjectId = url.searchParams.get("subject");
    const batchId = url.searchParams.get("batch");

    const rows = await (await col("study_materials"))
      .find({
        teacher_id: user.id,
        archived_at: null,
        ...(subjectId ? { subject_id: subjectId } : {}),
        ...(batchId ? { batch_id: batchId } : {}),
      })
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

// POST /api/study-materials — file one or MORE PDF/image notes under a subject. The
// bytes were already uploaded DIRECTLY to R2 by the browser via presigned PUT URLs
// (D35); this JSON finalize step records the rows. Several files become a single note
// owning many files (D28) — the parent row holds the title/description, each file a
// child row.
//
// Multi-batch (D33): an optional `batchIds` list also files the note into a
// **same-named subject in each selected batch** (created when missing). The origin
// subject is always included; the uploaded objects are COPIED server-side (R2→R2, no
// bytes through this server) per extra target.
type IncomingUpload = { key?: string; name?: string; size?: number; type?: string };

export async function POST(request: Request) {
  try {
    const { user } = await requireTeacher();

    const body = await request.json().catch(() => ({}));
    const title = String(body?.title ?? "").trim();
    const description = String(body?.description ?? "").trim();
    const subjectId = String(body?.subjectId ?? "").trim();
    const extraBatchIds: string[] = Array.isArray(body?.batchIds)
      ? body.batchIds.map((b: unknown) => String(b).trim()).filter(Boolean)
      : [];
    const uploads: IncomingUpload[] = Array.isArray(body?.files) ? body.files : [];

    // --- Validation ---
    if (!title) return bad("A title is required.");
    if (!subjectId) return bad("A subject must be selected.");
    if (uploads.length === 0) return bad("At least one PDF or image file is required.");
    if (uploads.length > MAX_FILES_PER_ITEM)
      return bad(`You can attach up to ${MAX_FILES_PER_ITEM} files at once.`);
    for (const u of uploads) {
      const fileName = (u.name || "").trim() || "notes";
      if (!u.key || typeof u.key !== "string")
        return bad(`"${fileName}": upload was not completed.`);
      if (!isAcceptedFile(u.type || "", fileName))
        return bad(`"${fileName}": only PDF or image files are allowed.`);
    }

    // Resolve the origin subject → its batch + name, and verify ownership.
    const subjectsCol = await col("subjects");
    const subject = await subjectsCol.findOne({ _id: subjectId });
    if (!subject) return bad("Selected subject was not found.", 404);
    if (subject.teacher_id !== user.id)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const originBatchId = subject.batch_id as string;
    const subjectName = subject.name as string;

    // Build the set of TARGET (batchId → subjectId) pairs. The origin batch uses the
    // origin subject; every other selected batch resolves a same-named subject
    // (created if missing) — verifying the teacher owns each batch first (D33).
    const targets: { batchId: string; subjectId: string }[] = [
      { batchId: originBatchId, subjectId },
    ];
    const otherBatchIds = Array.from(
      new Set(extraBatchIds.filter((b) => b !== originBatchId))
    );

    if (otherBatchIds.length > 0) {
      const ownedBatches = await (await col("batches"))
        .find({ _id: { $in: otherBatchIds } }, { projection: { teacher_id: 1 } })
        .toArray();
      if (ownedBatches.length !== otherBatchIds.length)
        return bad("A selected batch was not found.", 404);
      if (ownedBatches.some((b) => b.teacher_id !== user.id))
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });

      for (const bId of otherBatchIds) {
        // Find a live, teacher-owned subject with the same name in this batch (take
        // the earliest if a batch happens to have duplicate-named folders)…
        const [existing] = await subjectsCol
          .find(
            { batch_id: bId, teacher_id: user.id, name: subjectName, archived_at: null },
            { projection: { _id: 1 } }
          )
          .sort({ created_at: 1 })
          .limit(1)
          .toArray();

        let targetSubjectId = existing?._id;
        if (!targetSubjectId) {
          // …or create it so the note has a folder to live in.
          targetSubjectId = newId();
          await subjectsCol.insertOne({
            _id: targetSubjectId,
            batch_id: bId,
            teacher_id: user.id,
            name: subjectName,
            archived_at: null,
            created_at: nowIso(),
          });
        }
        targets.push({ batchId: bId, subjectId: targetSubjectId });
      }
    }

    // Verify each browser-uploaded object: it MUST live under this subject's origin
    // prefix (a key the sign route minted for this subject) and actually exist in R2.
    // HEAD gives the authoritative size (trusted over the client-reported one).
    const originPrefix = `${STUDY_BUCKET}/${originBatchId}/${subjectId}/`;
    const sources: {
      file: StoredFile;
      fileName: string;
      storedMime: string;
      size: number;
    }[] = [];
    for (const u of uploads) {
      const fileName = (u.name || "").trim() || "notes";
      const key = u.key as string;
      if (!key.startsWith(originPrefix))
        return bad(`"${fileName}": upload key does not match the selected subject.`);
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

    // Fan out: one note (+ its files) per target subject. The origin target uses the
    // uploaded objects as-is; each extra target gets a server-side COPY (R2→R2, D33).
    const materialsCol = await col("study_materials");
    const ids: string[] = [];
    for (const target of targets) {
      const isOrigin = target.subjectId === subjectId;

      // --- Insert the parent note row first (files hang off it) ---
      const now = nowIso();
      const row = {
        _id: newId(),
        subject_id: target.subjectId,
        batch_id: target.batchId,
        teacher_id: user.id,
        kind: "notes",
        title,
        description: description || null,
        storage_provider: null,
        file_path: null,
        file_name: null,
        file_size: null,
        mime_type: null,
        archived_at: null,
        created_at: now,
        updated_at: now,
      };
      await materialsCol.insertOne(row);

      // --- Attach each file (origin: the uploaded object; extra: a copy) and record a
      // child row. Any failure rolls back this target's COPIED objects AND its note.
      // (The origin objects are shared with the source and are only cleaned up if the
      // origin target itself fails, below.) ---
      const madeCopies: StoredFile[] = [];
      try {
        const childRows = [];
        for (let i = 0; i < sources.length; i++) {
          const s = sources[i];
          let stored = s.file;
          if (!isOrigin) {
            stored = await copyObject(s.file, {
              bucket: STUDY_BUCKET,
              keyPrefix: `${target.batchId}/${target.subjectId}`,
              ext: extForUpload(s.storedMime, s.fileName),
            });
            madeCopies.push(stored);
          }
          childRows.push({
            _id: newId(),
            material_id: row._id,
            storage_provider: stored.provider,
            file_path: stored.path,
            file_name: s.fileName,
            file_size: s.size,
            mime_type: s.storedMime,
            order: i,
            created_at: now,
          });
        }

        await (await col("study_material_files")).insertMany(childRows);
      } catch (err) {
        // Remove this target's own objects: its copies, plus the origin uploads when it
        // is the origin target that failed.
        await removeObjects(STUDY_BUCKET, isOrigin ? sources.map((s) => s.file) : madeCopies);
        await deleteFilesForParents("study_material_files", [row._id]);
        await materialsCol.deleteOne({ _id: row._id });
        throw err;
      }

      ids.push(row._id);

      // Notify enrolled students of the new note (F15; best-effort). Deep-link to the
      // subject folder so the student lands where the note lives.
      await notifyBatchStudents(
        target.batchId,
        studyMaterialNotice({
          refId: row._id,
          url: `/student/study-material/${target.subjectId}`,
          title,
          subjectName,
          fileCount: sources.length,
        })
      );
    }

    return NextResponse.json({
      id: ids[0],
      ids,
      count: ids.length,
      file_count: uploads.length,
    });
  } catch (error) {
    return handleError(error);
  }
}
