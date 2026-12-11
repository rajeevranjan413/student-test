import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireUser } from "@/utils/auth";
import { col } from "@/utils/db";
import { isEnrolled } from "@/utils/studentTests";
import { HOMEWORK_BUCKET } from "@/utils/homework";
import { signedUrl, toStoredFile } from "@/utils/storage";
import { resolveDownloadFile } from "@/utils/files";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

// GET /api/homework/[id]/download?mode=view|download
// Shared by teacher + student: authorizes the caller, then mints a short-lived
// signed URL to the private `file` homework object. Enrollment is re-checked here
// on every request, so access follows enrollment live. Only `file` homework has a
// downloadable object.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireUser();
    const { id } = await params;
    const url = new URL(request.url);
    const mode = url.searchParams.get("mode") === "view" ? "view" : "download";
    const fileId = url.searchParams.get("file");

    // Authorization is enforced explicitly below for each role.
    const hw = await (await col("homework")).findOne({ _id: id });
    if (!hw || hw.type !== "file")
      return NextResponse.json({ error: "Not found" }, { status: 404 });

    // --- Authorize ---
    if (user.role === "teacher") {
      if (hw.teacher_id !== user.id)
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    } else {
      // Student: homework must be live + published, and they must be enrolled.
      const visible =
        !hw.archived_at && (hw.is_published || hw.status !== "draft");
      if (!visible)
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (!(await isEnrolled(user.id, hw.batch_id as string)))
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // --- Resolve which file to serve: the requested `?file=` (verified to belong to
    // this homework) or the first file; fall back to a legacy inline file. ---
    const target = await resolveDownloadFile("homework_files", id, fileId);
    const stored = target
      ? { file: target.file, fileName: target.fileName }
      : hw.file_path
      ? {
          file: toStoredFile(hw.storage_provider, hw.file_path as string),
          fileName: (hw.file_name as string) || "homework",
        }
      : null;
    if (!stored) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // --- Mint a short-lived, authorized URL ---
    const signed = await signedUrl(stored.file, {
      bucket: HOMEWORK_BUCKET,
      mode,
      fileName: stored.fileName,
    });

    return NextResponse.json({ url: signed });
  } catch (error) {
    return handleError(error);
  }
}
