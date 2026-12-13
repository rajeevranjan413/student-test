import { NextResponse } from "next/server";
import { col } from "@/utils/db";
import { notifyBatchStudents } from "@/utils/push";
import { testLiveNotice } from "@/utils/notifications";

// Scheduler hook (F15): push a "test is live" reminder for tests whose scheduled_at
// has just passed. Drive it from Vercel Cron (or any scheduler) every few minutes.
// Guarded by CRON_SECRET; notification_events dedupe makes repeated runs idempotent.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only look back a short window so a freshly-connected cron doesn't blast reminders
// for every historical test at once. Dedupe still prevents repeats within it.
const LOOKBACK_MS = 6 * 60 * 60 * 1000; // 6 hours

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // disabled until configured
  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const query = new URL(request.url).searchParams.get("secret");
  return bearer === secret || query === secret;
}

export async function GET(request: Request) {
  if (!authorized(request))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const now = new Date();
    const since = new Date(now.getTime() - LOOKBACK_MS).toISOString();

    // Published, non-archived tests that opened within the look-back window.
    // (scheduled_at is stored as a UTC ISO string, so string range = time range.)
    const candidates = await (await col("quizzes"))
      .find(
        {
          status: "published",
          archived_at: null,
          scheduled_at: { $lte: now.toISOString(), $gte: since },
        },
        { projection: { title: 1, batch_id: 1, duration_minutes: 1 } }
      )
      .toArray();

    for (const q of candidates) {
      await notifyBatchStudents(
        q.batch_id as string,
        testLiveNotice({
          refId: q._id,
          url: `/student/tests/${q._id}`,
          title: (q.title as string) || "Your scheduled test",
          durationMinutes: (q.duration_minutes as number | undefined) ?? undefined,
        })
      );
    }

    return NextResponse.json({ ok: true, checked: candidates.length });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
