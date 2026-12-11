// Server-only helpers for the per-item file collections (`study_material_files`,
// `homework_files`) introduced in DECISIONS D28 to let one note / one file-homework
// own SEVERAL PDFs/images. List APIs read public file metadata; the download/delete
// paths read the storage internals (provider + path) needed to sign or remove bytes.
//
// The parent's authorization is enforced by the CALLER before any of these run —
// these helpers only fetch documents.

import { byOrderThenCreated, col, type Doc } from "./db";
import type { StoredFileMeta } from "./studyMaterial";
import { toStoredFile, type StoredFile } from "./storage";

export type FileTable = "study_material_files" | "homework_files";

/** The parent reference field for each file collection. */
const PARENT_FK: Record<FileTable, string> = {
  study_material_files: "material_id",
  homework_files: "homework_id",
};

type FileDoc = Doc & {
  storage_provider: string | null;
  file_path: string | null;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  order: number | null;
  created_at: string;
};

async function fileDocs(table: FileTable, parentIds: string[]): Promise<FileDoc[]> {
  const docs = await (await col<FileDoc>(table))
    .find({ [PARENT_FK[table]]: { $in: parentIds } })
    .toArray();
  return docs.sort(byOrderThenCreated);
}

/**
 * Public file metadata (no storage internals) grouped by parent id, each parent's
 * files in display order. Used by the list/detail APIs to attach `files[]` to a row.
 */
export async function filesByParent(
  table: FileTable,
  parentIds: string[]
): Promise<Map<string, StoredFileMeta[]>> {
  const map = new Map<string, StoredFileMeta[]>();
  if (parentIds.length === 0) return map;
  const fk = PARENT_FK[table];

  for (const r of await fileDocs(table, parentIds)) {
    const pid = r[fk] as string;
    const list = map.get(pid) ?? [];
    list.push({
      id: r._id,
      file_name: r.file_name,
      file_size: r.file_size ?? null,
      mime_type: r.mime_type ?? null,
    });
    map.set(pid, list);
  }
  return map;
}

/** Convenience: the ordered file metadata for a SINGLE parent. */
export async function filesForParent(
  table: FileTable,
  parentId: string
): Promise<StoredFileMeta[]> {
  return (await filesByParent(table, [parentId])).get(parentId) ?? [];
}

/**
 * All stored-file references (provider + path) for the given parents — for bulk
 * deletion of the underlying bytes before the documents are deleted.
 */
export async function storedFilesForParents(
  table: FileTable,
  parentIds: string[]
): Promise<StoredFile[]> {
  if (parentIds.length === 0) return [];
  return (await fileDocs(table, parentIds))
    .filter((r) => !!r.file_path)
    .map((r) => toStoredFile(r.storage_provider, r.file_path as string));
}

/** Delete every file document belonging to the given parents. */
export async function deleteFilesForParents(
  table: FileTable,
  parentIds: string[]
): Promise<void> {
  if (parentIds.length === 0) return;
  await (await col(table)).deleteMany({ [PARENT_FK[table]]: { $in: parentIds } });
}

/**
 * Resolve which file a download request targets: the specific `fileId` when given
 * (verified to belong to `parentId`), otherwise the parent's first file. Returns the
 * stored reference + original filename, or null if there's no such file.
 * Authorization on the PARENT is the caller's responsibility and must already have passed.
 */
export async function resolveDownloadFile(
  table: FileTable,
  parentId: string,
  fileId: string | null
): Promise<{ file: StoredFile; fileName: string } | null> {
  let row: FileDoc | undefined;
  if (fileId) {
    row =
      (await (await col<FileDoc>(table)).findOne({ _id: fileId, [PARENT_FK[table]]: parentId })) ??
      undefined;
  } else {
    row = (await fileDocs(table, [parentId]))[0];
  }
  if (!row || !row.file_path) return null;

  return {
    file: toStoredFile(row.storage_provider, row.file_path),
    fileName: row.file_name || "file",
  };
}
